'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net'),sharp=require('sharp');const M=require('../model.cjs'),{createServer}=require('../server.cjs');
const {createHash,randomBytes}=require('node:crypto');
const {OAuth2Client}=require('google-auth-library');
const {generateSync}=require('otplib');
const {readOwnerConfig}=require('../owner-auth.cjs');

test('owner-only editing, Google identity, TOTP, uploads and draft publication',async t=>{
 const initialTime=Date.UTC(2026,0,1);
 t.mock.timers.enable({apis:['Date'],now:initialTime});
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'portfolio-security-'));
 const db=M.openDB(dir);
 const probe=net.createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));const origin='http://127.0.0.1:'+port;
 const config=readOwnerConfig(origin,{
  GOOGLE_CLIENT_ID:'fixture.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET:'test-only-client-secret',
  OWNER_GOOGLE_EMAIL:'portfolio-owner@gmail.com',
  TOTP_ENCRYPTION_KEY:randomBytes(32).toString('hex')
 });
 const google=new OAuth2Client({clientId:config.clientId,redirectUri:config.redirectUri});
 let challenge,claims;
 google.getToken=async ({code,codeVerifier})=>{
  assert.equal(code,'fixture-code');
  assert.equal(createHash('sha256').update(codeVerifier).digest('base64url'),challenge);
  return {tokens:{id_token:'fixture-id-token'}};
 };
 google.verifyIdToken=async ({audience,idToken})=>{
  assert.equal(audience,config.clientId);
  assert.equal(idToken,'fixture-id-token');
  return {getPayload:()=>claims};
 };
 const server=createServer({db,origin,ownerConfig:config,googleClient:google});
 await new Promise(r=>server.listen(port,'127.0.0.1',r));
 let cookie='',csrf='';
 const req=(p,method='GET',data,options={})=>{const headers={...options.headers};if(options.auth!==false&&cookie)headers.Cookie=cookie;if(method!=='GET'){if(options.origin!==false)headers.Origin=options.origin||origin;if(options.csrf!==false&&csrf)headers['X-CSRF-Token']=csrf;if(data!==undefined)headers['Content-Type']=options.type||'application/json'}return fetch(origin+p,{method,redirect:'manual',headers,body:data===undefined?undefined:options.type?data:JSON.stringify(data)})};
 const start=async()=>{
  const r=await req('/auth/google');
  assert.equal(r.status,303);
  const url=new URL(r.headers.get('location'));
  assert.equal(url.origin,'https://accounts.google.com');
  assert.equal(url.searchParams.get('redirect_uri'),config.redirectUri);
  assert.equal(url.searchParams.get('code_challenge_method'),'S256');
  assert.equal(url.searchParams.get('scope'),'openid email');
  assert.match(r.headers.get('set-cookie'),/SameSite=Lax/);
  challenge=url.searchParams.get('code_challenge');
  claims={nonce:url.searchParams.get('nonce'),email:config.email,email_verified:true,sub:'test-owner-sub'};
  cookie=r.headers.get('set-cookie').split(';')[0];
  return config.redirectUri.slice(origin.length)+'?code=fixture-code&state='+url.searchParams.get('state');
 };
 const enterTotp=async callback=>{
  const r=await req(callback);
  assert.equal(r.status,303);
  assert.equal(r.headers.get('location'),'/auth/totp');
  const cookies=r.headers.getSetCookie();
  assert.match(cookies[0],/Max-Age=0/);
  assert.match(cookies[1],/HttpOnly; SameSite=Lax/);
  cookie=cookies[1].split(';')[0];
  const page=await req('/auth/totp');
  assert.equal(page.status,200);
  assert.equal(page.headers.get('cache-control'),'no-store');
  const markup=await page.text();
  csrf=markup.match(/data-csrf="([a-f0-9]{64})"/)[1];
  return markup;
 };
 try{
  let r=await req('/');assert.equal(r.status,200);assert.match(r.headers.get('content-security-policy'),/script-src 'nonce-/);assert.equal(r.headers.get('x-frame-options'),'DENY');let html=await r.text();assert.match(html,/Siddhesh login/);assert.ok(!html.includes('indexedDB')&&!html.includes('id="manager"')&&!html.includes('type="file"'));assert.ok(!html.includes(config.clientSecret));assert.ok(!html.includes('[[copy:'));
  assert.equal((await req('/admin')).status,303);assert.equal((await req('/assets/admin.js')).status,401);assert.equal((await req('/api/admin/state')).status,401);assert.equal((await req('/api/admin/draft','PUT',{})).status,401);assert.equal((await req('/api/admin/media','POST',Buffer.from('fake'),{type:'image/png'})).status,401);assert.equal((await req('/data/portfolio.sqlite')).status,404);
  assert.equal((await req('/api/login','POST',{password:'legacy-fixture'})).status,404);
  let callback=await start();
  assert.match((await req(callback,'GET',undefined,{auth:false})).headers.get('location'),/expired/);
  assert.match((await req(callback.replace(/state=.*/,'state='+'a'.repeat(64)))).headers.get('location'),/expired/);
  claims.email_verified=false;
  assert.match((await req(callback)).headers.get('location'),/account/);
  assert.match((await req(callback)).headers.get('location'),/expired/);
  callback=await start();
  claims.nonce='wrong-nonce';
  assert.match((await req(callback)).headers.get('location'),/account/);
  callback=await start();
  claims.email='other-account@gmail.com';
  assert.match((await req(callback)).headers.get('location'),/account/);
  html=await enterTotp(await start());
  assert.match(html,/Set up Google Authenticator/);
  assert.match(html,/data:image\/png;base64,/);
  const secret=html.match(/<code>([A-Z2-7]+)<\/code>/)[1];
  const enrolledCode=generateSync({secret});
  assert.equal((await req('/api/admin/state')).status,401);
  assert.equal((await req('/assets/admin.js')).status,401);
  assert.equal((await req('/auth/totp','POST',{code:enrolledCode},{csrf:false})).status,403);
  assert.equal((await req('/auth/totp','POST',{code:enrolledCode},{origin:'https://another.example'})).status,403);
  const wrongCode=String((Number(enrolledCode)+1)%1000000).padStart(6,'0');
  assert.equal((await req('/auth/totp','POST',{code:wrongCode})).status,401);
  r=await req('/auth/totp','POST',{code:enrolledCode});
  assert.equal(r.status,200);
  let setCookie=r.headers.getSetCookie()[1];
  assert.match(setCookie,/HttpOnly; SameSite=Strict/);
  assert.equal((await req('/auth/totp','POST',{code:enrolledCode})).status,401);
  assert.equal(db.prepare('SELECT sub FROM google_owner WHERE id=1').get().sub,claims.sub);
  assert.ok(!Buffer.from(db.prepare('SELECT seed FROM google_owner WHERE id=1').get().seed).includes(secret));
  cookie=setCookie.split(';')[0];
  assert.equal((await req('/admin')).status,200);
  assert.equal((await req('/assets/admin.js')).status,200);
  r=await req('/api/admin/state');let state=await r.json();csrf=state.csrf;assert.equal(csrf.length,64);assert.equal((await req('/api/admin/draft','PUT',{revision:state.revision,content:state.draft},{csrf:false})).status,403);assert.equal((await req('/api/admin/publish','POST',{revision:state.revision},{origin:'https://another.example'})).status,403);
  assert.equal((await req('/api/admin/media','POST',Buffer.from('<svg onload="alert(1)"/>'),{type:'image/png'})).status,400);assert.equal((await req('/api/admin/media','POST',Buffer.from('<svg/>'),{type:'image/svg+xml'})).status,415);
  const png=await sharp({create:{width:64,height:48,channels:3,background:'#899878'}}).png().toBuffer();r=await req('/api/admin/media','POST',png,{type:'image/png'});assert.equal(r.status,201);const uploaded=await r.json();assert.match(uploaded.id,/^[a-f0-9]{32}$/);assert.equal((await req('/media/'+uploaded.id)).status,404);assert.equal((await req('/api/admin/media/'+uploaded.id,'GET',undefined,{auth:false})).status,401);r=await req('/api/admin/media/'+uploaded.id);assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'image/webp');assert.equal((await sharp(Buffer.from(await r.arrayBuffer())).metadata()).format,'webp');
  const attack='</script><img src=x onerror=alert(1)>';state.draft.copy.heroBio=attack;state.draft.projectImages[0]=uploaded.id;state.draft.achievements=[{id:'a'.repeat(32),image:uploaded.id,title:'Test '+attack,category:'Example',description:'Test'}];state.draft.memories=[{id:'b'.repeat(32),image:uploaded.id,title:'Private photo',category:'Memory',description:'Test'}];
  r=await req('/api/admin/draft','PUT',{revision:state.revision,content:state.draft});assert.equal(r.status,200);state=await r.json();html=await(await req('/')).text();assert.ok(!html.includes('Private photo'));assert.ok(!html.includes(uploaded.id));assert.equal((await req('/api/admin/draft','PUT',{revision:0,content:state.draft})).status,409);assert.equal((await req('/api/admin/media/'+uploaded.id,'DELETE')).status,409);
  r=await req('/api/admin/publish','POST',{revision:state.revision});assert.equal(r.status,200);state=await r.json();html=await(await req('/')).text();assert.ok(html.includes('Private photo'));assert.ok(html.includes('&lt;/script&gt;&lt;img'));assert.ok(html.includes('\\u003c/script\\u003e'));assert.ok(!html.includes(attack));assert.equal((await req('/media/'+uploaded.id,'GET',undefined,{auth:false})).status,200);
  // Test private state mutation is denied even if a visitor knows the route and payload.
  assert.equal((await req('/api/admin/publish','POST',{revision:state.revision},{auth:false})).status,401);const bad=structuredClone(state.draft);bad.projectImages[0]='../../portfolio.sqlite';assert.equal((await req('/api/admin/draft','PUT',{revision:state.revision,content:bad})).status,400);
  r=await req('/api/admin/history');const history=await r.json();assert.equal(history.length,1);r=await req('/api/admin/restore','POST',{revision:state.revision,id:history[0].id});assert.equal(r.status,200);state=await r.json();assert.equal(state.draft.projectImages[0],null);assert.equal((await req('/media/'+uploaded.id)).status,200);r=await req('/api/admin/publish','POST',{revision:state.revision});assert.equal(r.status,200);assert.equal((await req('/media/'+uploaded.id)).status,404);
  assert.equal((await req('/api/admin/logout','POST',{})).status,200);assert.equal((await req('/api/admin/state')).status,401);cookie='';csrf='';
  callback=await start();
  claims.sub='different-sub';
  assert.match((await req(callback)).headers.get('location'),/account/);
  html=await enterTotp(await start());
  assert.match(html,/Enter your authenticator code/);
  assert.doesNotMatch(html,/data:image\/png|<code>/);
  assert.ok(!html.includes(secret));
  assert.equal((await req('/auth/totp','POST',{code:enrolledCode})).status,401);
  t.mock.timers.setTime(initialTime+30_000);
  const nextCode=generateSync({secret});
  r=await req('/auth/totp','POST',{code:nextCode});
  assert.equal(r.status,200);
  cookie=r.headers.getSetCookie()[1].split(';')[0];
  assert.equal((await req('/admin')).status,200);
  csrf='';
  cookie='';
  await enterTotp(await start());
  const wrongNextCode=String((Number(nextCode)+1)%1000000).padStart(6,'0');
  for(let i=0;i<5;i++)assert.equal((await req('/auth/totp','POST',{code:wrongNextCode})).status,401);
  assert.equal((await req('/auth/totp','POST',{code:nextCode})).status,429);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));db.close();fs.rmSync(dir,{recursive:true,force:true})}
});
