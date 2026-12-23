'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),{randomBytes,timingSafeEqual,createHash}=require('node:crypto');
const M=require('./model.cjs');
const {MAX_UPLOAD_BYTES,uploadTypes,preparePhoto}=require('./media.cjs');
const {publicPreview,createPreviewCache}=require('./public-media.cjs');
const {createOwnerAuth,readOwnerConfig}=require('./owner-auth.cjs');
const embeddedAssets=new Map();
const template=fs.readFileSync(path.join(__dirname,'private/public.template.html'),'utf8')
 .replace(/data:image\/(png|webp|jpeg);base64,([A-Za-z0-9+/=]+)/g,(_,format,data)=>{
  const bytes=Buffer.from(data,'base64');
  const digest=createHash('sha256').update(bytes).digest('hex').slice(0,32);
  const address=`/assets/embedded/${digest}.${format}`;
  embeddedAssets.set(address,{bytes,type:'image/'+format});
  return address;
 });
const adminHTML=()=>fs.readFileSync(path.join(__dirname,'private/admin.html'),'utf8');
const loginHTML=()=>fs.readFileSync(path.join(__dirname,'private/login.html'),'utf8');
const totpHTML=()=>fs.readFileSync(path.join(__dirname,'private/totp.html'),'utf8');
const assets={
 '/assets/owner.css':['owner.css','text/css; charset=utf-8'],
 '/assets/login.js':['login.js','text/javascript; charset=utf-8'],
 '/assets/admin.js':['admin.js','text/javascript; charset=utf-8'],
 '/assets/public-media.js':['public-media.js','text/javascript; charset=utf-8'],
 '/assets/about.css':['about.css','text/css; charset=utf-8'],
 '/assets/about.js':['about.js','text/javascript; charset=utf-8'],
 '/assets/work.css':['work.css','text/css; charset=utf-8'],
 '/assets/work-cropnet.webp':['work-cropnet.webp','image/webp',{'Cache-Control':'public, max-age=86400'}],
 '/assets/work-fitbitgo.webp':['work-fitbitgo.webp','image/webp',{'Cache-Control':'public, max-age=86400'}],
 '/assets/work-homely.webp':['work-homely.webp','image/webp',{'Cache-Control':'public, max-age=86400'}],
 '/assets/contact-orbit.css':['contact-orbit.css','text/css; charset=utf-8'],
 '/assets/contact-orbit.js':['contact-orbit.js','text/javascript; charset=utf-8'],
 '/assets/car-route.js':['car-route.js','text/javascript; charset=utf-8'],
 '/assets/intro-flicker.mp3':['intro-flicker.mp3','audio/mpeg',{'Cache-Control':'public, max-age=86400'}],
 '/assets/portfolio-music.mp3':['portfolio-music.mp3','audio/mpeg',{'Cache-Control':'public, max-age=86400'}],
 '/assets/Gambarino-Regular.woff2':['Gambarino-Regular.woff2','font/woff2',{'Cache-Control':'public, max-age=86400'}]
};
const eHTML=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const eJSON=o=>JSON.stringify(o).replace(/[<>&\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
const aboutLines=body=>body.split(/\r?\n/).map(line=>line.trim().replace(/^(?:[-*•]|\d+[.)])\s+/, '')).filter(Boolean);
const aboutParagraphs=body=>body.split(/\r?\n[^\S\r\n]*\r?\n/).map(block=>block.trim()).filter(Boolean).map(block=>`<p>${eHTML(block)}</p>`).join('');

function aboutRail(id,title,intro,items){
 const controls=items.length>1?`<div class="about-rail-controls" hidden>
  <button type="button" data-step="-1" aria-controls="${id}-entries" aria-label="Previous ${id} entries" aria-disabled="true">‹</button>
  <button type="button" data-step="1" aria-controls="${id}-entries" aria-label="Next ${id} entries">›</button>
 </div>`:'';
 const rail=items.length?`<ul id="${id}-entries" class="about-rail about-rail-${id}" aria-labelledby="about-${id}-title" data-about-rail>${items.join('')}</ul>`:'';
 return `<div class="about-panel" id="about-${id}" data-about-topic="${id}">
  <div class="about-rail-heading"><h3 id="about-${id}-title">${eHTML(title)}</h3>${controls}</div>
  ${intro}${rail}
  ${controls?`<progress class="about-rail-progress" aria-label="Position in ${id} entries" max="1" value="0" hidden></progress>`:''}
 </div>`;
}

function aboutDisplayTitle(first,second){
 const colorLine=(text,color)=>text?`<span class="about-display-${color}">${eHTML(text)}</span>`:'';
 return [colorLine(first,'cobalt'),colorLine(second,'saffron')].filter(Boolean).join(' ');
}

function renderAboutExperience(copy){
 const legacy=copy.aboutBeyondBody===M.defaults.aboutBeyondBody;
 const lines=legacy
  ? ['2 academic internships | 2 academic credits each | College facilitated, first year']
  : aboutLines(copy.aboutBeyondBody);
 const tiles=lines.map(line=>{
  const [title,credit,...details]=line.split(/\s+\|\s+/);
  return `<li class="about-experience-tile">
   <div class="about-experience-card">
    <h4>${eHTML(title)}</h4>
    ${credit?`<p class="about-experience-credit">${eHTML(credit)}</p>`:''}
    ${details.length?`<p class="about-experience-context">${eHTML(details.join(' | '))}</p>`:''}
   </div>
  </li>`;
 });
 return `<div class="about-panel" id="about-experience" data-about-topic="experience">
  <h3>${eHTML(copy.aboutBeyondTitle||'Experience')}</h3>
  ${tiles.length?`<ul class="about-experience-list">${tiles.join('')}</ul>`:''}
 </div>`;
}

function renderAbout(copy){
 const academicTitle=copy.aboutAcademicsTitle||'Academics';
 const winsTitle=copy.aboutWinsTitle||'Wins';
 const academics=aboutLines(copy.aboutAcademicsBody);
 const score=/^(.+?):\s*(\d+(?:\.\d+)?(?:%|\s*\/\s*\d+(?:\.\d+)?)?)$/;
 // Earlier entries may have multiple grades joined with a pipe on one line.
 const metricParts=line=>line.split(/\s*\|\s*/);
 const hasMetrics=line=>metricParts(line).every(part=>score.test(part));
 const intro=academics.length&&!hasMetrics(academics[0])?`<p>${eHTML(academics.shift())}</p>`:'';
 const academicItems=academics.flatMap(line=>hasMetrics(line)?metricParts(line).map(part=>{
  const [,label,value]=part.match(score);
  return `<li><strong>${eHTML(value)}</strong><span>${eHTML(label)}</span></li>`;
 }):[`<li><span>${eHTML(line)}</span></li>`]);

 const wins=aboutLines(copy.aboutWinsBody).map(line=>{
  const detailIndex=line.indexOf(' | ');
  const headline=detailIndex<0?line:line.slice(0,detailIndex);
  const description=detailIndex<0?'':line.slice(detailIndex+3).trim();
  const separator=headline.indexOf(' — ');
  const title=separator<0?headline:headline.slice(0,separator);
  const event=separator<0?'':headline.slice(separator+3);
  const rings=Array.from({length:5},()=>'<span></span>').join('');
  return `<li class="about-win-tile"><article class="about-win-card">
   <div class="about-win-glass" aria-hidden="true"></div>
   <div class="about-win-rings" aria-hidden="true">${rings}</div>
   <div class="about-win-copy"><h4>${eHTML(title)}</h4>${event?`<p>${eHTML(event)}</p>`:''}
   ${description?`<details><summary>View more</summary><p>${eHTML(description)}</p></details>`:''}</div>
  </article></li>`;
 });

 const legacyHeading=!copy.aboutLine2&&copy.aboutLine1.match(/^(Curiosity Gives)\s+(Birth to Innovation\.?)$/i);
 const [,headlineFirst,headlineSecond]=legacyHeading||['',copy.aboutLine1,copy.aboutLine2];
 const [statusFirst,...statusRest]=copy.aboutStatusTitle.trim().split(/\s+/);
 const statusTitle=aboutDisplayTitle(statusFirst,statusRest.join(' '));
 return {
  'about-headline':aboutDisplayTitle(headlineFirst,headlineSecond),
  'about-lead':`${copy.aboutWhoTitle?`<h3>${eHTML(copy.aboutWhoTitle)}</h3>`:''}${aboutParagraphs(copy.aboutWhoBody)}`,
  'about-status':`${statusTitle?`<h3 class="about-status-title">${statusTitle}</h3>`:''}${aboutParagraphs(copy.aboutStatusBody)}`,
  'about-academics':aboutRail('academics',academicTitle,intro,academicItems),
  'about-wins':aboutRail('wins',winsTitle,'',wins),
  'about-experience':renderAboutExperience(copy)
 };
}

const projectCovers={
 'cropnetai':'cropnet',
 'cropnet':'cropnet',
 'fitbitgo':'fitbitgo',
 'homely':'homely'
};

function renderProject(site,index){
 const title=site.copy[`project${index}Title`];
 const category=site.copy[`project${index}Visual`].replace(/\.$/,'');
 const description=site.copy[`project${index}Body`];
 const coverKey=title.toLowerCase().replace(/[^a-z0-9]/g,'');
 const cover=Object.hasOwn(projectCovers,coverKey)?projectCovers[coverKey]:null;
 const image=site.projectImages[index-1];
 const art=cover||image?`<figure class="project-art">
  ${cover?`<img src="/assets/work-${cover}.webp" alt="" class="project-cover" width="1200" height="800" fetchpriority="low">`:''}
  ${image?`<img class="project-image" src="/media/${image}" alt="${eHTML(title)} project image" decoding="async" fetchpriority="low">`:''}
  ${cover?'<figcaption>Concept illustration</figcaption>':''}
 </figure>`:'';
 return `<article class="project${art?' has-art':''}" id="project-${index}" data-project-theme="${cover||'neutral'}">
  <div class="project-copy">
   ${category?`<p class="project-category">${eHTML(category)}</p>`:''}
   <h3>${eHTML(title)}</h3>
   <div class="project-description">${aboutParagraphs(description)}</div>
  </div>
  ${art}
 </article>`;
}

function renderPublic(s){
 const about=renderAbout(s.copy);
 return template.replace(/\[\[(?:copy:([A-Za-z0-9]+)|project:([123])|(about-[a-z]+|public-name|public-data))\]\]/g,(_,key,project,data)=>{
  if(key)return eHTML(s.copy[key]??'');
  if(project)return renderProject(s,Number(project));
  if(Object.hasOwn(about,data))return about[data];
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
 const previews=createPreviewCache();
 let publicCache=null;
 function publishedPage(){
  const {published_revision:revision}=db.prepare('SELECT published_revision FROM state WHERE id=1').get();
  if(publicCache?.revision===revision)return publicCache;
  const {published}=M.state(db);
  const galleries=[...(published.achievements||[]),...(published.memories||[])];
  publicCache={
   revision,content:published,markup:renderPublic(published),
   media:M.mediaRefs(published,{publicOnly:true}),
   galleryMedia:new Set(galleries.map(entry=>entry.image)),
   label:[published.copy.heroFirst,published.copy.heroLast].filter(Boolean).join(' ').trim()
  };
  return publicCache;
 }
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
 function stateResponse(){
  const state=M.state(db);
  const historicalPhotos=new Set();
  for(const row of db.prepare('SELECT content FROM history').iterate()){
   for(const id of M.mediaRefs(JSON.parse(row.content)))historicalPhotos.add(id);
  }
  return {
   ...state,socialLinkLimit:M.MAX_SOCIAL_LINKS,galleryLimit:M.MAX_GALLERY_ITEMS,
   media:db.prepare('SELECT id,size,created FROM media ORDER BY created DESC').all(),
   historicalPhotos:[...historicalPhotos],
   audit:db.prepare('SELECT created,event FROM audit ORDER BY id DESC LIMIT 20').all()
  };
 }
 function deletePhoto(id,removeFromHistory){
  db.exec('BEGIN IMMEDIATE');
  try{
   const {draft,published}=M.state(db);
   if(M.mediaRefs(draft).has(id))error(409,'This photo is in the saved draft. Remove its uses and save the draft first.');
   if(M.mediaRefs(published).has(id))error(409,'This photo is on the published site. Publish the draft removal first.');
   const entries=db.prepare('SELECT id,content FROM history').all()
    .map(row=>({id:row.id,content:JSON.parse(row.content)}))
    .filter(row=>M.mediaRefs(row.content).has(id));
   if(entries.length&&!removeFromHistory)error(409,'This photo is used in publication history. Confirm deletion from previous versions.');
   const update=db.prepare('UPDATE history SET content=? WHERE id=?');
   for(const entry of entries){
    update.run(JSON.stringify(M.removeMediaRef(entry.content,id)),entry.id);
   }
   if(!db.prepare('DELETE FROM media WHERE id=?').run(id).changes)error(404,'Photo not found.');
   M.audit(db,entries.length?'Photo deleted from library and publication history':'Unused photo deleted');
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e}
 }
 function revision(v,s){if(!Number.isSafeInteger(v)||v!==s.revision)error(409,'Content changed in another tab. Reload the dashboard before saving.')}
 const ownerAuth=createOwnerAuth({
  db,secure,config:ownerConfig,googleClient,templates:{login:loginHTML,totp:totpHTML},
  respond,html,json,redirect,readJSON,csrf,throttle,fail:error
 });
 const server=http.createServer({maxHeaderSize:16384,requestTimeout:20000,headersTimeout:10000},async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=(), usb=()');res.setHeader('Cross-Origin-Resource-Policy','same-origin');res.setHeader('Cross-Origin-Opener-Policy','same-origin');res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; base-uri 'none'");if(secure)res.setHeader('Strict-Transport-Security','max-age=31536000');
  try{
   if(req.headers.host!==url.host)error(400,'Unexpected host');if(!req.url?.startsWith('/')||req.url.startsWith('//'))error(400,'Invalid path');const requestURL=new URL(req.url,origin),p=requestURL.pathname,method=req.method;
   if(p==='/admin'||p==='/login'||p.startsWith('/auth/')||p.startsWith('/api/admin/')||p==='/assets/admin.js'){
    res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive');
   }
   if(method==='GET'&&p==='/')return html(res,publishedPage().markup);
   if(method==='GET'&&p==='/api/social-links')return json(res,200,{links:publishedPage().content.socialLinks.filter(link=>link.enabled)});
   if(p==='/login'||p.startsWith('/auth/'))return await ownerAuth.handle(req,res,requestURL);
   if(method==='GET'&&p==='/admin')return ownerAuth.session(req)?html(res,adminHTML()):redirect(res,'/login');
   if(method==='GET'&&embeddedAssets.has(p)){
    const {bytes,type}=embeddedAssets.get(p);
    return respond(res,200,bytes,type,{'Cache-Control':'public, max-age=31536000, immutable'});
   }
   if(method==='GET'&&Object.hasOwn(assets,p)){
    if(p==='/assets/admin.js')requireOwner(req);
    const [name,type,headers]=assets[p];
    try{
     const file=fs.readFileSync(path.join(__dirname,'assets',name));
     return type==='audio/mpeg'?serveAudio(req,res,file,headers):respond(res,200,file,type,headers);
    }
    catch(e){if(e.code==='ENOENT')error(404,'Asset not found');throw e}
   }
   const publicMedia=p.match(/^\/media\/([a-f0-9]{32})$/);
   if(method==='GET'&&publicMedia){
    if(req.headers['sec-fetch-site']==='cross-site')error(403,'Cross-site embedding blocked');
    const id=publicMedia[1],page=publishedPage();
    if(!page.media.has(id))error(404,'Not found');
    const row=db.prepare('SELECT bytes FROM media WHERE id=?').get(id);
    if(!row)error(404,'Not found');
    const bytes=await previews.get(page.revision+':'+id,()=>publicPreview(Buffer.from(row.bytes),page.label,page.galleryMedia.has(id)));
    if(publishedPage().revision!==page.revision)error(409,'The gallery changed. Reload the page.');
    return respond(res,200,bytes,'image/webp',{
     'Content-Disposition':'inline; filename="portfolio-preview.webp"',
     'X-Robots-Tag':'noindex, noimageindex, noarchive'
    });
   }
   if(!p.startsWith('/api/admin/'))error(404,'Not found');const session=requireOwner(req);if(method!=='GET'){csrf(req,session);
    if(method==='POST'&&p==='/api/admin/media')throttle('upload-owner',150,60000);
    else throttle('write-owner',120,60000);
   }
   if(method==='GET'&&p==='/api/admin/state')return json(res,200,{...stateResponse(),csrf:session.csrf});
   if(method==='POST'&&p==='/api/admin/logout'){db.prepare('DELETE FROM mfa_sessions WHERE token=?').run(session.token);M.audit(db,'Owner signed out');return json(res,200,{ok:true},{'Set-Cookie':ownerAuth.clearSession()})}
   if(method==='PUT'&&p==='/api/admin/draft'){const input=await readJSON(req,4*1024*1024);const s=M.state(db);revision(input?.revision,s);const draft=M.content(db,input.content,s.draft.socialLinks);db.prepare('UPDATE state SET draft=?,revision=revision+1 WHERE id=1').run(JSON.stringify(draft));M.audit(db,'Draft saved');return json(res,200,stateResponse())}
   if(method==='POST'&&p==='/api/admin/publish'){const input=await readJSON(req,2048);const s=M.state(db);revision(input?.revision,s);M.content(db,s.draft);db.exec('BEGIN IMMEDIATE');try{db.prepare('INSERT INTO history(created,content) VALUES(?,?)').run(Date.now(),JSON.stringify(s.published));db.exec('DELETE FROM history WHERE id NOT IN (SELECT id FROM history ORDER BY id DESC LIMIT 10); UPDATE state SET published=draft,published_revision=revision WHERE id=1;');db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}M.audit(db,'Portfolio published');return json(res,200,stateResponse())}
   if(method==='GET'&&p==='/api/admin/history')return json(res,200,db.prepare('SELECT id,created FROM history ORDER BY id DESC').all());
   if(method==='POST'&&p==='/api/admin/restore'){const input=await readJSON(req,2048),s=M.state(db);revision(input?.revision,s);if(!Number.isSafeInteger(input.id))error(400,'Invalid version');const h=db.prepare('SELECT content FROM history WHERE id=?').get(input.id);if(!h)error(404,'Version not found');const draft=M.content(db,JSON.parse(h.content));db.prepare('UPDATE state SET draft=?,revision=revision+1 WHERE id=1').run(JSON.stringify(draft));M.audit(db,'Previous publication restored to draft');return json(res,200,stateResponse())}
   if(method==='POST'&&p==='/api/admin/media'){
    if(!uploadTypes.has(req.headers['content-type']))error(415,'Choose a JPEG, PNG, WebP, AVIF or HEIC photo.');
    if(uploadBusy)error(429,'Another photo is still uploading. Try again when it finishes.');
    uploadBusy=true;
    try{
     const bytes=await preparePhoto(await body(req,MAX_UPLOAD_BYTES));
     const id=randomBytes(16).toString('hex');
     db.exec('BEGIN IMMEDIATE');
     try{
      const quota=db.prepare('SELECT count(*) n,coalesce(sum(size),0) total FROM media').get();
      if(quota.n>=M.MAX_MEDIA_COUNT||quota.total+bytes.length>M.MAX_MEDIA_BYTES)error(413,'The photo library is full. Remove unused photos before uploading more.');
      db.prepare('INSERT INTO media VALUES(?,?,?,?)').run(id,bytes,bytes.length,Date.now());
      M.audit(db,'Photo uploaded to private library');
      db.exec('COMMIT');
     }catch(e){db.exec('ROLLBACK');throw e}
     return json(res,201,{id,size:bytes.length});
    }finally{uploadBusy=false}
   }
   const privateMedia=p.match(/^\/api\/admin\/media\/([a-f0-9]{32})$/);
   if(privateMedia){const id=privateMedia[1];if(method==='GET'){const r=db.prepare('SELECT bytes FROM media WHERE id=?').get(id);if(!r)error(404,'Not found');return respond(res,200,Buffer.from(r.bytes),'image/webp')}
    if(method==='DELETE'){
     const options=req.headers['content-type']?await readJSON(req,1024):null;
     deletePhoto(id,options?.removeFromHistory===true);
     return json(res,200,{ok:true});
    }}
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
function publicAssets(){
 const files=new Map(embeddedAssets);
 const publicNames=new Set([
  '/assets/about.css','/assets/about.js','/assets/work.css',
  '/assets/work-cropnet.webp','/assets/work-fitbitgo.webp','/assets/work-homely.webp',
  '/assets/contact-orbit.css','/assets/contact-orbit.js','/assets/car-route.js',
  '/assets/public-media.js','/assets/intro-flicker.mp3','/assets/portfolio-music.mp3',
  '/assets/Gambarino-Regular.woff2'
 ]);
 for(const [address,[name,type]] of Object.entries(assets)){
  if(!publicNames.has(address))continue;
  if(name==='Gambarino-Regular.woff2'&&!fs.existsSync(path.join(__dirname,'assets',name)))continue;
  files.set(address,{bytes:fs.readFileSync(path.join(__dirname,'assets',name)),type});
 }
 return files;
}
module.exports={createServer,renderPublic,publicAssets};
