'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),{randomBytes,timingSafeEqual}=require('node:crypto');
const sharp=require('sharp'); const M=require('./model.cjs');
const {createOwnerAuth,readOwnerConfig}=require('./owner-auth.cjs');
const template=fs.readFileSync(path.join(__dirname,'private/public.template.html'),'utf8');
const adminHTML=()=>fs.readFileSync(path.join(__dirname,'private/admin.html'),'utf8');
const loginHTML=()=>fs.readFileSync(path.join(__dirname,'private/login.html'),'utf8');
const totpHTML=()=>fs.readFileSync(path.join(__dirname,'private/totp.html'),'utf8');
const assets={
 '/assets/owner.css':['owner.css','text/css; charset=utf-8'],
 '/assets/login.js':['login.js','text/javascript; charset=utf-8'],
 '/assets/admin.js':['admin.js','text/javascript; charset=utf-8'],
 '/assets/contact-orbit.css':['contact-orbit.css','text/css; charset=utf-8'],
 '/assets/contact-orbit.js':['contact-orbit.js','text/javascript; charset=utf-8'],
 '/assets/car-route.js':['car-route.js','text/javascript; charset=utf-8'],
 '/assets/intro-flicker.mp3':['intro-flicker.mp3','audio/mpeg',{'Cache-Control':'public, max-age=86400'}],
 '/assets/portfolio-music.mp3':['portfolio-music.mp3','audio/mpeg',{'Cache-Control':'public, max-age=86400'}],
 '/assets/Gambarino-Regular.woff2':['Gambarino-Regular.woff2','font/woff2',{'Cache-Control':'public, max-age=86400'}]
};
const eHTML=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const eJSON=o=>JSON.stringify(o).replace(/[<>&\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
const aboutHeadings=new Map([
 ['who am i','Who am I?'],
 ['the academic side','The Academic Side'],
 ['the wins','The Wins'],
 ['beyond the classroom','Beyond the Classroom'],
 ['current status','Current Status']
]);
const aboutLists=new Set(['The Academic Side','The Wins']);

function renderAbout(text=''){
 const groups=[{heading:'',blocks:[]}];
 for(const block of text.trim().split(/\r?\n(?:[^\S\r\n]*\r?\n)+/)){
  if(!block.trim())continue;
  const plain=block.trim();
  const marker=plain.match(/^#{1,3}[ \t]+([^\r\n]+)$/);
  const legacy=aboutHeadings.get(plain.replace(/[\s?.]+$/,'').toLowerCase());
  const heading=marker?.[1]||legacy;
  if(heading)groups.push({heading,blocks:[]});
  else groups.at(-1).blocks.push(plain);
 }
 const cards=groups.filter(({heading,blocks})=>heading||blocks.length).map(({heading,blocks})=>{
  const label=heading?`<h3>${eHTML(heading)}</h3>`:'';
  const body=aboutLists.has(heading)&&blocks.length
   ? `<ul>${blocks.map(block=>`<li>${eHTML(block)}</li>`).join('')}</ul>`
   : blocks.map(block=>`<p>${eHTML(block)}</p>`).join('');
  return label+body;
 });
 const [lead='',...details]=cards;
 return {
  lead,
  details:details.length?`<div class="about-details">${details.map(card=>`<div class="about-panel">${card}</div>`).join('')}</div>`:''
 };
}

function renderPublic(s){
 const about=renderAbout(s.copy.aboutBody);
 return template.replace(/\[\[(?:copy:([A-Za-z0-9]+)|project:([123])|(about-lead|about-details|public-name|public-data))\]\]/g,(_,key,project,data)=>{
  if(key)return eHTML(s.copy[key]??'');
  if(project){
   const id=s.projectImages[+project-1];
   return id?`<img src="/media/${id}" alt="Project image" loading="lazy">`:'<div class="diagram" aria-hidden="true"><i></i><i></i><i></i></div>';
  }
  if(data==='about-lead')return about.lead;
  if(data==='about-details')return about.details;
  if(data==='public-name')return eHTML([s.copy.heroFirst,s.copy.heroLast].filter(Boolean).join(' ')||s.copy.brand||'Portfolio');
  return eJSON({achievements:s.achievements,memories:s.memories});
 });
}
function error(status,message){const err=Error(message);err.status=status;throw err}
const safeEqual=(a,b)=>{const x=Buffer.from(String(a??'')),y=Buffer.from(String(b??''));return x.length===y.length&&timingSafeEqual(x,y)};
function createServer({db,origin='http://127.0.0.1:3000',ownerConfig=readOwnerConfig(origin),googleClient}={}){
 const url=new URL(origin);if(url.pathname!=='/'||url.search||url.hash||url.username||url.password||!['http:','https:'].includes(url.protocol)||url.origin!==origin)throw Error('PUBLIC_ORIGIN must be an exact origin, without trailing slash or path');
 const secure=url.protocol==='https:';if(!secure&&!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw Error('HTTPS is required except for local loopback testing');
 let uploadBusy=false;
 const requireOwner=req=>{const user=ownerAuth.session(req);if(!user)error(401,'Sign in as the owner');return user};
 const sameOrigin=req=>{if(req.headers.origin!==origin||req.headers['sec-fetch-site']==='cross-site')error(403,'Cross-origin request blocked')};
 const csrf=(req,s)=>{sameOrigin(req);if(!safeEqual(req.headers['x-csrf-token'],s.csrf))error(403,'Invalid request token')};
 function respond(res,status,body,type='text/plain; charset=utf-8',extra={}){res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store',...extra});res.end(body)}
 function serveAudio(req,res,file,headers){
  const size=file.length;
  const extra={...headers,'Accept-Ranges':'bytes'};
  const range=!req.headers['if-range']&&req.headers.range?.match(/^bytes=(\d*)-(\d*)$/i);
  if(!range||(!range[1]&&!range[2]))return respond(res,200,file,'audio/mpeg',{...extra,'Content-Length':size});
  const start=range[1]?Number(range[1]):Math.max(0,size-Number(range[2]));
  const end=range[1]&&range[2]?Math.min(size-1,Number(range[2])):size-1;
  if(start>end)return respond(res,416,'','audio/mpeg',{...extra,'Content-Range':`bytes */${size}`});
  const chunk=file.subarray(start,end+1);
  return respond(res,206,chunk,'audio/mpeg',{
   ...extra,'Content-Length':chunk.length,'Content-Range':`bytes ${start}-${end}/${size}`
  });
 }
 function json(res,status,data,extra={}){respond(res,status,JSON.stringify(data),'application/json; charset=utf-8',extra)}
 function html(res,body){const nonce=randomBytes(18).toString('base64');body=body.replace(/<script(?=[\s>])/g,`<script nonce="${nonce}"`);res.setHeader('Content-Security-Policy',`default-src 'none'; script-src 'nonce-${nonce}' 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'`);respond(res,200,body,'text/html; charset=utf-8')}
 const redirect=(res,to,headers)=>respond(res,303,'','text/plain; charset=utf-8',{Location:to,...headers});
 async function body(req,max){const len=req.headers['content-length'];if(len!==undefined&&(!/^\d+$/.test(len)||+len>max))error(413,'Request too large');const chunks=[];let n=0;for await(const chunk of req){n+=chunk.length;if(n>max){error(413,'Request too large')}chunks.push(chunk)}return Buffer.concat(chunks,n)}
 async function readJSON(req,max=128*1024){if((req.headers['content-type']||'').split(';')[0].trim()!=='application/json')error(415,'Expected JSON');try{return JSON.parse((await body(req,max)).toString('utf8'))}catch(e){if(e.status)throw e;error(400,'Malformed JSON')}}
 function throttle(bucket,limit,windowMs){const now=Date.now();db.prepare('DELETE FROM failures WHERE start<?').run(now-24*60*60*1000);const r=db.prepare('SELECT * FROM failures WHERE bucket=?').get(bucket);if(r&&now-r.start<windowMs){if(r.count>=limit)error(429,'Too many attempts. Please try again later.');db.prepare('UPDATE failures SET count=count+1 WHERE bucket=?').run(bucket)}else db.prepare('INSERT INTO failures VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET start=excluded.start,count=1').run(bucket,now)}
 function stateResponse(){const s=M.state(db);return {...s,socialLinkLimit:M.MAX_SOCIAL_LINKS,media:db.prepare('SELECT id,size,created FROM media ORDER BY created DESC').all(),audit:db.prepare('SELECT created,event FROM audit ORDER BY id DESC LIMIT 20').all()}}
 function revision(v,s){if(!Number.isSafeInteger(v)||v!==s.revision)error(409,'Content changed in another tab. Reload the dashboard before saving.')}
 const ownerAuth=createOwnerAuth({
  db,secure,config:ownerConfig,googleClient,templates:{login:loginHTML,totp:totpHTML},
  respond,html,json,redirect,readJSON,csrf,throttle,fail:error
 });
 const server=http.createServer({maxHeaderSize:16384,requestTimeout:20000,headersTimeout:10000},async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=(), usb=()');res.setHeader('Cross-Origin-Resource-Policy','same-origin');res.setHeader('Cross-Origin-Opener-Policy','same-origin');res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; base-uri 'none'");if(secure)res.setHeader('Strict-Transport-Security','max-age=31536000');
  try{
   if(req.headers.host!==url.host)error(400,'Unexpected host');if(!req.url?.startsWith('/')||req.url.startsWith('//'))error(400,'Invalid path');const requestURL=new URL(req.url,origin),p=requestURL.pathname,method=req.method;
   if(method==='GET'&&p==='/')return html(res,renderPublic(M.state(db).published));
   if(method==='GET'&&p==='/api/social-links')return json(res,200,{links:M.state(db).published.socialLinks.filter(link=>link.enabled)});
   if(p==='/login'||p.startsWith('/auth/'))return await ownerAuth.handle(req,res,requestURL);
   if(method==='GET'&&p==='/admin')return ownerAuth.session(req)?html(res,adminHTML()):redirect(res,'/login');
   if(method==='GET'&&Object.hasOwn(assets,p)){
    if(p==='/assets/admin.js')requireOwner(req);
    const [name,type,headers]=assets[p];
    try{
     const file=fs.readFileSync(path.join(__dirname,'assets',name));
     return type==='audio/mpeg'?serveAudio(req,res,file,headers):respond(res,200,file,type,headers);
    }
    catch(e){if(e.code==='ENOENT')error(404,'Asset not found');throw e}
   }
   const publicMedia=p.match(/^\/media\/([a-f0-9]{32})$/);if(method==='GET'&&publicMedia){if(!M.mediaRefs(M.state(db).published,{publicOnly:true}).has(publicMedia[1]))error(404,'Not found');const r=db.prepare('SELECT bytes FROM media WHERE id=?').get(publicMedia[1]);if(!r)error(404,'Not found');return respond(res,200,Buffer.from(r.bytes),'image/webp')}
   if(!p.startsWith('/api/admin/'))error(404,'Not found');const session=requireOwner(req);if(method!=='GET'){csrf(req,session);throttle('write-owner',120,60000)}
   if(method==='GET'&&p==='/api/admin/state')return json(res,200,{...stateResponse(),csrf:session.csrf});
   if(method==='POST'&&p==='/api/admin/logout'){db.prepare('DELETE FROM mfa_sessions WHERE token=?').run(session.token);M.audit(db,'Owner signed out');return json(res,200,{ok:true},{'Set-Cookie':ownerAuth.clearSession()})}
   if(method==='PUT'&&p==='/api/admin/draft'){const input=await readJSON(req);const s=M.state(db);revision(input?.revision,s);const draft=M.content(db,input.content,s.draft.socialLinks);db.prepare('UPDATE state SET draft=?,revision=revision+1 WHERE id=1').run(JSON.stringify(draft));M.audit(db,'Draft saved');return json(res,200,stateResponse())}
   if(method==='POST'&&p==='/api/admin/publish'){const input=await readJSON(req,2048);const s=M.state(db);revision(input?.revision,s);M.content(db,s.draft);db.exec('BEGIN IMMEDIATE');try{db.prepare('INSERT INTO history(created,content) VALUES(?,?)').run(Date.now(),JSON.stringify(s.published));db.exec('DELETE FROM history WHERE id NOT IN (SELECT id FROM history ORDER BY id DESC LIMIT 10); UPDATE state SET published=draft,published_revision=revision WHERE id=1;');db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}M.audit(db,'Portfolio published');return json(res,200,stateResponse())}
   if(method==='GET'&&p==='/api/admin/history')return json(res,200,db.prepare('SELECT id,created FROM history ORDER BY id DESC').all());
   if(method==='POST'&&p==='/api/admin/restore'){const input=await readJSON(req,2048),s=M.state(db);revision(input?.revision,s);if(!Number.isSafeInteger(input.id))error(400,'Invalid version');const h=db.prepare('SELECT content FROM history WHERE id=?').get(input.id);if(!h)error(404,'Version not found');const draft=M.content(db,JSON.parse(h.content));db.prepare('UPDATE state SET draft=?,revision=revision+1 WHERE id=1').run(JSON.stringify(draft));M.audit(db,'Previous publication restored to draft');return json(res,200,stateResponse())}
   if(method==='POST'&&p==='/api/admin/media'){
    if(!['image/jpeg','image/png','image/webp'].includes(req.headers['content-type']))error(415,'JPEG, PNG or WebP only');if(uploadBusy)error(429,'One image at a time');uploadBusy=true;
    try{const input=await body(req,10*1024*1024);let bytes;try{const source=sharp(input,{limitInputPixels:16_000_000,failOn:'error'});const meta=await source.metadata();if(!['jpeg','png','webp'].includes(meta.format)||meta.pages>1||!meta.width||!meta.height||meta.width*meta.height>16_000_000)error(400,'Invalid or unsupported image');bytes=await source.rotate().resize({width:2000,height:2000,fit:'inside',withoutEnlargement:true}).webp({quality:82}).toBuffer()}catch(e){if(e.status)throw e;error(400,'Invalid or unsupported image')}
     if(bytes.length>3*1024*1024)error(413,'Processed image is too large');const quota=db.prepare('SELECT count(*) n,coalesce(sum(size),0) total FROM media').get();if(quota.n>=150||quota.total+bytes.length>120*1024*1024)error(413,'Media quota reached');const id=randomBytes(16).toString('hex');db.prepare('INSERT INTO media VALUES(?,?,?,?)').run(id,bytes,bytes.length,Date.now());M.audit(db,'Photo uploaded to private library');return json(res,201,{id,size:bytes.length})
    }finally{uploadBusy=false}
   }
   const privateMedia=p.match(/^\/api\/admin\/media\/([a-f0-9]{32})$/);
   if(privateMedia){const id=privateMedia[1];if(method==='GET'){const r=db.prepare('SELECT bytes FROM media WHERE id=?').get(id);if(!r)error(404,'Not found');return respond(res,200,Buffer.from(r.bytes),'image/webp')}
    if(method==='DELETE'){const s=M.state(db);if(M.mediaRefs(s.draft).has(id)||M.mediaRefs(s.published).has(id)||db.prepare('SELECT content FROM history').all().some(h=>M.mediaRefs(JSON.parse(h.content)).has(id)))error(409,'Image is referenced by a draft, publication or retained backup version');const r=db.prepare('DELETE FROM media WHERE id=?').run(id);if(!r.changes)error(404,'Not found');M.audit(db,'Unused photo deleted');return json(res,200,{ok:true})}}
   error(404,'Not found');
  }catch(e){if(res.headersSent||res.destroyed)return;if(e.status){if(e.status===429)res.setHeader('Retry-After','60');return json(res,e.status,{error:e.message})}console.error('Server operation failed:',e.code||e.name);json(res,500,{error:'Server error'})}
 });server.keepAliveTimeout=5000;server.maxRequestsPerSocket=100;return server;
}
if(require.main===module){
 const port=Number(process.env.PORT||3000);
 const origin=process.env.PUBLIC_ORIGIN||`http://127.0.0.1:${port}`;
 try {
  const ownerConfig=readOwnerConfig(origin);
  const dir=path.resolve(process.env.DATA_DIR||path.join(__dirname,'data'));
  const db=M.openDB(dir);
  const server=createServer({db,origin,ownerConfig});
  server.listen(port,'127.0.0.1',()=>{
   console.log(`Portfolio listening on ${origin}`);
   if(!ownerConfig)console.log('Owner sign-in is unavailable until the Google and TOTP settings are configured.');
  });
 } catch(e) {
  console.error(e.message);
  process.exitCode=1;
 }
}
module.exports={createServer,renderPublic};
