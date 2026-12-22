'use strict';

const { createCipheriv, createDecipheriv, createHmac, randomBytes } = require('node:crypto');
const { OAuth2Client } = require('google-auth-library');
const { generateSecret, generateURI, verify } = require('otplib');
const QRCode = require('qrcode');
const M = require('./model.cjs');

const CALLBACK = '/auth/google/callback';
const FLOW_AGE = 10 * 60;
const SESSION_AGE = 8 * 60 * 60;
const OPAQUE_TOKEN = /^[a-f0-9]{64}$/;

function readOwnerConfig(origin, env = process.env) {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  const email = env.OWNER_GOOGLE_EMAIL?.trim().toLowerCase();
  const encryptionKey = env.TOTP_ENCRYPTION_KEY?.trim();
  if (![clientId, clientSecret, email, encryptionKey].some(Boolean)) return null;
  if (!clientId?.endsWith('.apps.googleusercontent.com') || !clientSecret ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email ?? '') ||
      !OPAQUE_TOKEN.test(encryptionKey ?? '')) {
    throw new Error('Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, OWNER_GOOGLE_EMAIL and a 64-digit lowercase hexadecimal TOTP_ENCRYPTION_KEY.');
  }
  const redirectUri = origin + CALLBACK;
  if (env.GOOGLE_REDIRECT_URI && env.GOOGLE_REDIRECT_URI !== redirectUri) {
    throw new Error('GOOGLE_REDIRECT_URI must equal PUBLIC_ORIGIN followed by /auth/google/callback.');
  }
  return { clientId, clientSecret, email, redirectUri, key: Buffer.from(encryptionKey, 'hex') };
}

function seal(key, sub, secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(sub, 'utf8'));
  const data = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]);
}

function unseal(key, sub, box) {
  const data = Buffer.from(box);
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  decipher.setAAD(Buffer.from(sub, 'utf8'));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
}

function createOwnerAuth({
  db, secure, config, googleClient, templates,
  respond, html, json, redirect, readJSON, csrf, throttle, fail
}) {
  const client = config && (googleClient ?? new OAuth2Client({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    redirectUri: config.redirectUri
  }));

  const prefix = secure ? '__Host-portfolio-' : 'portfolio-';
  const names = { oauth: prefix + 'oauth', totp: prefix + 'totp', session: prefix + 'owner' };
  function cookie(name, value, age, sameSite) {
    return `${names[name]}=${value}; Path=/; HttpOnly; SameSite=${sameSite}; Max-Age=${age}${secure ? '; Secure' : ''}`;
  }

  function tokenHash(req, name) {
    if (!config) return null;
    const value = (req.headers.cookie || '').split(';').map(part => part.trim())
      .find(part => part.startsWith(names[name] + '='))?.slice(names[name].length + 1);
    if (!OPAQUE_TOKEN.test(value ?? '')) return null;
    return boundHash(name, value);
  }
  function boundHash(name, value) {
    return createHmac('sha256', config.key)
      .update(JSON.stringify([config.clientId, config.email, config.redirectUri, name, value]))
      .digest('hex');
  }

  function session(req) {
    const hash = tokenHash(req, 'session');
    if (!hash) return null;
    const row = db.prepare('SELECT * FROM mfa_sessions WHERE token=?').get(hash);
    if (!row) return null;
    const now = Date.now();
    if (row.expires <= now || row.touched <= now - 30 * 60_000) {
      db.prepare('DELETE FROM mfa_sessions WHERE token=?').run(hash);
      return null;
    }
    db.prepare('UPDATE mfa_sessions SET touched=? WHERE token=?').run(now, hash);
    return row;
  }

  const clearSession = () => cookie('session', '', 0, 'Strict');
  const boundOwner = () => db.prepare('SELECT * FROM google_owner WHERE id=1').get();
  const nextLogin = (res, reason, ...cookies) =>
    redirect(res, '/login?notice=' + reason, cookies.length ? { 'Set-Cookie': cookies } : {});

  async function startGoogle(req, res) {
    if (!client) return nextLogin(res, 'unavailable');
    if (req.headers['sec-fetch-site'] === 'cross-site') fail(403, 'Open the owner sign-in page first');
    if (session(req)) return redirect(res, '/admin');
    throttle('oauth-start:' + req.socket.remoteAddress, 15, 60_000);
    const now = Date.now();
    db.prepare('DELETE FROM google_flows WHERE expires<=?').run(now);
    db.prepare('DELETE FROM totp_flows WHERE expires<=?').run(now);
    const prior = tokenHash(req, 'oauth');
    if (prior) db.prepare('DELETE FROM google_flows WHERE token=?').run(prior);
    const raw = M.token();
    const state = M.token();
    const nonce = M.token();
    const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
    db.prepare('INSERT INTO google_flows VALUES (?,?,?,?,?)')
      .run(boundHash('oauth', raw), M.hashToken(state), nonce, codeVerifier, now + FLOW_AGE * 1000);
    const url = client.generateAuthUrl({
      scope: ['openid', 'email'], access_type: 'online', prompt: 'select_account',
      state, nonce, code_challenge_method: 'S256', code_challenge: codeChallenge
    });
    return redirect(res, url, { 'Set-Cookie': cookie('oauth', raw, FLOW_AGE, 'Lax') });
  }

  async function googleCallback(req, res, query) {
    const clear = cookie('oauth', '', 0, 'Lax');
    const rawHash = tokenHash(req, 'oauth');
    const state = query.get('state');
    if (!client || !rawHash || !OPAQUE_TOKEN.test(state ?? '') || query.getAll('state').length !== 1) {
      return nextLogin(res, 'expired', clear);
    }
    const flow = db.prepare('DELETE FROM google_flows WHERE token=? AND state=? AND expires>? RETURNING *')
      .get(rawHash, M.hashToken(state), Date.now());
    if (!flow) return nextLogin(res, 'expired', clear);
    const code = query.get('code');
    if (query.has('error') || !code || query.getAll('code').length !== 1) {
      return nextLogin(res, 'cancelled', clear);
    }

    let claims;
    try {
      const { tokens } = await client.getToken({ code, codeVerifier: flow.verifier });
      if (!tokens.id_token) return nextLogin(res, 'google', clear);
      const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: config.clientId });
      claims = ticket.getPayload();
    } catch {
      return nextLogin(res, 'google', clear);
    }

    const owner = boundOwner();
    const email = typeof claims?.email === 'string' ? claims.email.toLowerCase() : '';
    const authoritative = email.endsWith('@gmail.com') ||
      (typeof claims?.hd === 'string' && claims.hd.length > 0);
    if (claims?.nonce !== flow.nonce || claims.email_verified !== true || email !== config.email ||
        !authoritative || typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255 ||
        (owner && owner.sub !== claims.sub)) {
      M.audit(db, 'Google owner identity rejected');
      return nextLogin(res, 'account', clear);
    }

    if (secure && !owner?.seed) {
      return nextLogin(res, 'enroll-locally', clear);
    }

    const prior = tokenHash(req, 'totp');
    if (prior) db.prepare('DELETE FROM totp_flows WHERE token=?').run(prior);
    const raw = M.token();
    const seed = owner?.seed ? null : seal(config.key, claims.sub, generateSecret());
    db.prepare('INSERT INTO totp_flows VALUES (?,?,?,?,?)')
      .run(boundHash('totp', raw), claims.sub, M.token(), seed, Date.now() + FLOW_AGE * 1000);
    return redirect(res, '/auth/totp', { 'Set-Cookie': [clear, cookie('totp', raw, FLOW_AGE, 'Lax')] });
  }

  function pendingTotp(req) {
    const hash = tokenHash(req, 'totp');
    if (!hash) return null;
    const row = db.prepare('SELECT * FROM totp_flows WHERE token=? AND expires>?').get(hash, Date.now());
    if (!row) return null;
    const owner = boundOwner();
    if ((owner && owner.sub !== row.sub) || (!owner?.seed && !row.seed)) return null;
    return { row, owner, enrolling: !owner?.seed };
  }

  async function totpPage(req, res) {
    if (session(req)) return redirect(res, '/admin');
    const pending = pendingTotp(req);
    if (!pending) return nextLogin(res, 'expired', cookie('totp', '', 0, 'Lax'));
    const { row, enrolling } = pending;
    let setup = '';
    if (enrolling) {
      const secret = unseal(config.key, row.sub, row.seed);
      const uri = generateURI({ issuer: 'Siddhesh Portfolio', label: config.email, secret });
      const qr = await QRCode.toDataURL(uri, { width: 240, margin: 3 });
      setup = `<p>In Google Authenticator, tap <strong>+</strong> and choose <strong>Scan a QR code</strong>.</p>
<img class="totp-qr" src="${qr}" width="240" height="240" alt="Scan this code in Google Authenticator">
<details><summary>Enter a setup key instead</summary><p>Choose a time-based key and enter <code>${secret}</code>.</p></details>`;
    }
    const page = templates.totp()
      .replaceAll('[[title]]', enrolling ? 'Set up Google Authenticator' : 'Enter your authenticator code')
      .replace('[[csrf]]', row.csrf)
      .replace('[[setup]]', setup);
    return html(res, page);
  }

  async function finishTotp(req, res) {
    const pending = pendingTotp(req);
    if (!pending) fail(401, 'Sign in with Google again to continue.');
    const { row, owner, enrolling } = pending;
    if (secure && enrolling) fail(403, 'Enroll Google Authenticator on the local host first.');
    csrf(req, row);
    throttle('totp-flow:' + row.token, 5, FLOW_AGE * 1000);
    throttle('totp-owner', 15, FLOW_AGE * 1000);
    const input = await readJSON(req, 256);
    if (typeof input?.code !== 'string' || !/^\d{6}$/.test(input.code)) fail(400, 'Enter a six-digit code.');
    const seed = enrolling ? row.seed : owner.seed;
    const secret = unseal(config.key, row.sub, seed);
    const result = await verify({ secret, token: input.code, epochTolerance: 15 });
    if (!result.valid) {
      M.audit(db, 'Authenticator verification rejected');
      fail(401, 'Code invalid or expired. Try the current code.');
    }
    const now = Date.now();
    const raw = M.token();

    db.exec('BEGIN IMMEDIATE');
    try {
      const consumed = db.prepare('DELETE FROM totp_flows WHERE token=? AND expires>?').run(row.token, now);
      if (!consumed.changes) fail(401, 'Sign in with Google again to continue.');
      if (enrolling) {
        const saved = db.prepare(`INSERT INTO google_owner VALUES (1,?,?,?)
          ON CONFLICT(id) DO UPDATE SET seed=excluded.seed,last_step=excluded.last_step
          WHERE google_owner.sub=excluded.sub AND google_owner.seed IS NULL`)
          .run(row.sub, seed, result.timeStep);
        if (!saved.changes) fail(409, 'Enrollment changed. Sign in with Google again.');
      } else {
        const saved = db.prepare(`UPDATE google_owner SET last_step=?
          WHERE id=1 AND sub=? AND seed=? AND last_step<?`)
          .run(result.timeStep, row.sub, seed, result.timeStep);
        if (!saved.changes) fail(401, 'That code was already used. Wait for a new code.');
      }
      db.exec('DELETE FROM mfa_sessions');
      db.prepare('INSERT INTO mfa_sessions VALUES (?,?,?,?)')
        .run(boundHash('session', raw), M.token(), now + SESSION_AGE * 1000, now);
      db.prepare('DELETE FROM failures WHERE bucket IN (?,?)').run('totp-owner', 'totp-flow:' + row.token);
      M.audit(db, enrolling ? 'Owner authenticator enrolled and signed in' : 'Owner signed in with Google and TOTP');
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return json(res, 200, { ok: true }, {
      'Set-Cookie': [cookie('totp', '', 0, 'Lax'), cookie('session', raw, SESSION_AGE, 'Strict')]
    });
  }

  function loginPage(req, res, query) {
    if (session(req)) return redirect(res, '/admin');
    const notices = new Map([
      ['enroll-locally', 'Enroll Google Authenticator on the local host before enabling owner sign-in on the public domain.'],
      ['expired', 'Sign-in expired. Start again with Google.'],
      ['cancelled', 'Google sign-in was cancelled.'],
      ['google', 'Google sign-in could not be verified. Try again.'],
      ['account', 'This Google account is not authorized for owner access.']
    ]);
    const notice = client ? notices.get(query.get('notice')) || '' : 'Owner sign-in needs local configuration.';
    const action = client ? '<a class="primary sign-in" href="/auth/google">Continue with Google</a>' : '';
    return html(res, templates.login().replace('[[notice]]', notice).replace('[[action]]', action));
  }

  function handle(req, res, url) {
    const { pathname, searchParams } = url;
    if (req.method === 'GET' && pathname === '/login') return loginPage(req, res, searchParams);
    if (req.method === 'GET' && pathname === '/auth/google') return startGoogle(req, res);
    if (req.method === 'GET' && pathname === CALLBACK) return googleCallback(req, res, searchParams);
    if (req.method === 'GET' && pathname === '/auth/totp') return totpPage(req, res);
    if (req.method === 'POST' && pathname === '/auth/totp') return finishTotp(req, res);
    return respond(res, 404, 'Not found');
  }

  return { handle, session, clearSession };
}

module.exports = { createOwnerAuth, readOwnerConfig };
