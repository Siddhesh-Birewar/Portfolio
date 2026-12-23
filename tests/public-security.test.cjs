'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const net=require('node:net');
const http=require('node:http');
const {execFileSync}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');
const sharp=require('sharp');
const {OAuth2Client}=require('google-auth-library');
const M=require('../model.cjs');
const {createServer}=require('../server.cjs');
const {readOwnerConfig}=require('../owner-auth.cjs');
const {createPreviewCache}=require('../public-media.cjs');

async function fixture(t,options={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'portfolio-public-security-'));
 const db=M.openDB(dir);
 const probe=net.createServer();
 await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));
 const port=probe.address().port;
 await new Promise(resolve=>probe.close(resolve));
 const address='http://127.0.0.1:'+port;
 const origin=options.origin||address;
 const server=createServer({db,origin,ownerConfig:options.config||null,googleClient:options.google});
 await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));
 t.after(async()=>{
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  db.close();
  fs.rmSync(dir,{recursive:true,force:true});
 });
 const request=(url,headers={})=>new Promise((resolve,reject)=>{
  const req=http.get(address+url,{headers:{Host:new URL(origin).host,...headers}},response=>{
   const chunks=[];
   response.on('data',chunk=>chunks.push(chunk));
   response.on('end',()=>resolve(new Response(Buffer.concat(chunks),{
    status:response.statusCode,headers:response.headers
   })));
   response.on('error',reject);
  });
  req.on('error',reject);
 });
 return {db,request};
}

test('public gallery previews are watermarked and private media stays owner-only',async t=>{
 const {db,request}=await fixture(t);
 const bytes=await sharp({create:{width:320,height:240,channels:3,background:'#899878'}}).webp().toBuffer();
 const publishedId='a'.repeat(32),privateId='b'.repeat(32);
 for(const id of [publishedId,privateId])db.prepare('INSERT INTO media VALUES(?,?,?,?)').run(id,bytes,bytes.length,Date.now());
 const state=M.initial();
 state.achievements=[{id:'c'.repeat(32),image:publishedId,title:'Fixture certificate',category:'Certificate',description:''}];
 db.prepare('UPDATE state SET draft=?,published=?,revision=1,published_revision=1').run(JSON.stringify(state),JSON.stringify(state));
 const page=await (await request('/')).text();
 assert.ok(Buffer.byteLength(page)<600*1024);
 assert.ok(!page.includes('data:image/'));
 const embedded=page.match(/\/assets\/embedded\/[a-f0-9]{32}\.(?:png|webp|jpeg)/)[0];
 const art=await request(embedded);
 assert.equal(art.status,200);
 assert.match(art.headers.get('cache-control'),/immutable/);
 assert.equal((await request('/.env')).status,404);
 assert.equal((await request('/data/portfolio.sqlite')).status,404);
 assert.equal((await request('/media/'+privateId)).status,404);
 assert.equal((await request('/api/admin/media/'+publishedId)).status,401);
 assert.equal((await request('/admin')).status,303);
 assert.equal((await request('/api/admin/state')).headers.get('x-robots-tag'),'noindex, nofollow, noarchive');
 const response=await request('/media/'+publishedId);
 assert.equal(response.status,200);
 assert.equal(response.headers.get('content-type'),'image/webp');
 assert.equal(response.headers.get('cache-control'),'no-store');
 assert.match(response.headers.get('content-disposition'),/^inline/);
 assert.match(response.headers.get('x-robots-tag'),/noimageindex/);
 const preview=Buffer.from(await response.arrayBuffer());
 assert.notDeepEqual(preview,bytes);
 assert.equal((await sharp(preview).metadata()).format,'webp');
 assert.equal((await request('/media/'+publishedId,{'Sec-Fetch-Site':'cross-site'})).status,403);
 state.achievements=[];
 db.prepare('UPDATE state SET published=?,revision=2,published_revision=2').run(JSON.stringify(state));
 assert.equal((await request('/media/'+publishedId)).status,404);
});

test('public preview cache coalesces concurrent requests and limits queued work',async()=>{
 const cache=createPreviewCache();
 let calls=0;
 const job=async()=>{calls++;await new Promise(resolve=>setTimeout(resolve,5));return Buffer.from('preview')};
 const result=await Promise.all(Array.from({length:12},()=>cache.get('same-photo',job)));
 assert.equal(calls,1);
 assert.equal(result.length,12);
 const overloaded=createPreviewCache();
 const work=await Promise.allSettled(Array.from({length:40},(_,i)=>overloaded.get('photo-'+i,job)));
 assert.ok(work.some(result=>result.status==='rejected'&&result.reason.status===503));
 assert.ok(work.some(result=>result.status==='fulfilled'));
});

test('restored backups revoke transient login state and require local enrollment',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'portfolio-backup-security-'));
 const data=path.join(dir,'source'),snapshots=path.join(dir,'backups'),restored=path.join(dir,'restored');
 let db=M.openDB(data);
 try{
  db.prepare('INSERT INTO google_owner VALUES(1,?,?,?)').run('fixture-owner',Buffer.alloc(48),10);
  db.prepare('INSERT INTO mfa_sessions VALUES(?,?,?,?)').run('fixture-token','fixture-csrf',Date.now()+100000,Date.now());
  db.close();
  db=null;
  execFileSync(process.execPath,['scripts/backup.cjs'],{
   cwd:path.join(__dirname,'..'),
   env:{...process.env,DATA_DIR:data,BACKUP_DIR:snapshots},
   stdio:'pipe'
  });
  const file=path.join(snapshots,fs.readdirSync(snapshots)[0]);
  const snapshot=new DatabaseSync(file);
  assert.equal(snapshot.prepare('SELECT count(*) n FROM mfa_sessions').get().n,0);
  snapshot.close();
  assert.equal(fs.statSync(file).mode&0o777,0o600);
  fs.mkdirSync(restored);
  fs.copyFileSync(file,path.join(restored,'portfolio.sqlite'));
  db=M.openDB(restored);
  const owner=db.prepare('SELECT sub,seed FROM google_owner').get();
  assert.equal(owner.sub,'fixture-owner');
  assert.equal(owner.seed,null);
  assert.equal(db.prepare('SELECT count(*) n FROM mfa_sessions').get().n,0);
 }finally{db?.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('HTTPS owner enrollment is blocked until authenticator setup on the local host',async t=>{
 const origin='https://portfolio.example.com';
 const config=readOwnerConfig(origin,{
  GOOGLE_CLIENT_ID:'fixture.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET:'synthetic-client-secret',
  OWNER_GOOGLE_EMAIL:'fixture-owner@gmail.com',
  TOTP_ENCRYPTION_KEY:'a'.repeat(64)
 });
 let claims;
 const google=new OAuth2Client({clientId:config.clientId,redirectUri:config.redirectUri});
 google.getToken=async()=>({tokens:{id_token:'fixture-id-token'}});
 google.verifyIdToken=async()=>({getPayload:()=>claims});
 const {db,request}=await fixture(t,{origin,config,google});
 const started=await request('/auth/google');
 assert.equal(started.status,303);
 assert.match(started.headers.get('set-cookie'),/Secure/);
 const location=new URL(started.headers.get('location'));
 claims={nonce:location.searchParams.get('nonce'),email:config.email,email_verified:true,sub:'fixture-sub'};
 const response=await request('/auth/google/callback?code=fixture-code&state='+location.searchParams.get('state'),{
  Cookie:started.headers.get('set-cookie').split(';')[0]
 });
 assert.equal(response.status,303);
 assert.equal(response.headers.get('location'),'/login?notice=enroll-locally');
 assert.equal(db.prepare('SELECT count(*) n FROM totp_flows').get().n,0);
});

test('Pages export contains only published previews and a complete public asset graph',async t=>{
 const {db}=await fixture(t);
 const {exportPublic}=require('../scripts/export-public.cjs');
 const {verifyPublic}=require('../scripts/verify-public.cjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'portfolio-pages-test-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const bytes=await sharp({create:{width:160,height:120,channels:3,background:'#313745'}}).webp().toBuffer();
 const image='d'.repeat(32),privateImage='e'.repeat(32);
 for(const id of [image,privateImage])db.prepare('INSERT INTO media VALUES(?,?,?,?)').run(id,bytes,bytes.length,Date.now());
 const published=M.initial();
 published.achievements=[{id:'f'.repeat(32),image,title:'Public certificate',category:'Certificate',description:'Public description'}];
 const draft=structuredClone(published);
 draft.memories=[{id:'a'.repeat(32),image:privateImage,title:'PRIVATE-DRAFT-SENTINEL',category:'Private',description:''}];
 db.prepare('UPDATE state SET draft=?,published=?,revision=1,published_revision=0').run(JSON.stringify(draft),JSON.stringify(published));
 const target=path.join(dir,'dist');
 await exportPublic(db,target);
 const markup=fs.readFileSync(path.join(target,'index.html'),'utf8');
 const headers=fs.readFileSync(path.join(target,'_headers'),'utf8');
 assert.ok(markup.includes('PORTFOLIO_STATIC_SOCIAL'));
 assert.ok(!markup.includes('PRIVATE-DRAFT-SENTINEL'));
 assert.ok(!markup.includes('href="/login"'));
 assert.ok(!fs.existsSync(path.join(target,'media',privateImage)));
 assert.ok(!fs.existsSync(path.join(target,'.env')));
 assert.ok(!fs.existsSync(path.join(target,'data')));
 assert.ok(!fs.existsSync(path.join(target,'assets','admin.js')));
 const preview=fs.readFileSync(path.join(target,'media',image));
 assert.notDeepEqual(preview,bytes);
 for(const [,file] of markup.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)){
  assert.ok(fs.existsSync(path.join(target,file.slice(1))),file);
 }
 const {createHash}=require('node:crypto');
 for(const [,body] of markup.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)){
  if(body.trim())assert.ok(headers.includes(createHash('sha256').update(body).digest('base64')));
 }
 const verify=()=>verifyPublic(target,{authorizedMedia:new Set([image]),forbiddenValues:['fixture-secret-value-123456']});
 assert.equal(verify().photos,1);
 const accidentalConfig=path.join(target,'.env');
 fs.writeFileSync(accidentalConfig,'SECRET=fixture');
 assert.throws(verify,/Unexpected file/);
 fs.unlinkSync(accidentalConfig);
 const accidentalPhoto=path.join(target,'media',privateImage);
 fs.writeFileSync(accidentalPhoto,bytes);
 assert.throws(verify,/Unpublished photo/);
 fs.unlinkSync(accidentalPhoto);
 fs.writeFileSync(path.join(target,'index.html'),markup+'fixture-secret-value-123456');
 assert.throws(verify,/Sensitive configuration value/);
 fs.writeFileSync(path.join(target,'index.html'),markup);
 fs.writeFileSync(path.join(target,'index.html'),markup+'<script>window.fixtureChanged=true;</script>');
 assert.throws(verify,/Content Security Policy hash/);
 fs.writeFileSync(path.join(target,'index.html'),markup);
 fs.writeFileSync(path.join(target,'_headers'),headers+'\n'+'x'.repeat(2001));
 assert.throws(verify,/2,000 character limit/);
 fs.writeFileSync(path.join(target,'_headers'),headers);
 const linked=path.join(target,'linked-file');
 fs.symlinkSync(path.join(target,'index.html'),linked);
 assert.throws(verify,/Symbolic link/);
 fs.unlinkSync(linked);
 // Re-export is supported, while unrelated output directories stay intact.
 await exportPublic(db,target);
 const unrelated=path.join(dir,'unrelated');
 fs.mkdirSync(unrelated);
 fs.writeFileSync(path.join(unrelated,'keep.txt'),'keep');
 await assert.rejects(exportPublic(db,unrelated),/unrelated files/);
 assert.equal(fs.readFileSync(path.join(unrelated,'keep.txt'),'utf8'),'keep');
});
