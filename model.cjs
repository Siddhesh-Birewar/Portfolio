'use strict';
const {DatabaseSync}=require('node:sqlite');
const {randomBytes,createHash}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const defaults={
 brand:'Siddhesh.',heroRole:'AI & Machine Learning Engineer',heroFirst:'Siddhesh',heroLast:'Deore.',heroBio:'Exploring intelligence through code. Building projects that bring ideas, data and machine learning together.',
 aboutLabel:'About',aboutLine1:'Curiosity.',aboutLine2:'Creation.',aboutBody:'Exploring intelligence through code, data and machine learning. A space for the things I build and the ideas I am curious about.',
 skillsLabel:'Skills & interests',skillsTitle:'How I build.',skill1Title:'AI & ML',skill1Body:'Intelligence, data and experiments.',skill2Title:'Development',skill2Body:'Interfaces and full-stack applications.',skill3Title:'Creative tech',skill3Body:'Combining design, motion and code.',
 workTitle:'Selected work.',workHint:'Scroll to explore →',project1Visual:'AI / ML.',project1Title:'Intelligence',project1Body:'Project placeholder',project2Visual:'Full stack.',project2Title:'Web applications',project2Body:'Project placeholder',project3Visual:'Creative code.',project3Title:'Experiments',project3Body:'Project placeholder',
 achievementsLabel:'Achievements & certificates',achievementsTitle:'The archive.',achievementsBody:'A collection of milestones along my journey through artificial intelligence and machine learning.',memoriesTitle:'Memories.',memoriesBody:'Hackathons, life beyond the screen, and moments along the way.',contactLabel:'Contact',contactTitle:'Let\'s connect.',contactBody:'Contact details will go here.',footer:'Siddhesh Deore · Portfolio'};
const initial=()=>({copy:{...defaults},projectImages:[null,null,null],achievements:null,memories:null,socialLinks:[]});
const MAX_SOCIAL_LINKS=5;
const socialAccents=new Set(['blue','orange','neutral']);
const hexId=/^[0-9a-f]{32}$/;
function openDB(dir){fs.mkdirSync(dir,{recursive:true,mode:0o700});const f=path.join(dir,'portfolio.sqlite');const db=new DatabaseSync(f);try{fs.chmodSync(f,0o600)}catch{};db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=4000; CREATE TABLE IF NOT EXISTS failures(bucket TEXT PRIMARY KEY, start INTEGER NOT NULL, count INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS state(id INTEGER PRIMARY KEY CHECK(id=1), draft TEXT NOT NULL, published TEXT NOT NULL, revision INTEGER NOT NULL, published_revision INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY, bytes BLOB NOT NULL, size INTEGER NOT NULL, created INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, created INTEGER NOT NULL, event TEXT NOT NULL); CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY, created INTEGER NOT NULL, content TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS google_owner (id INTEGER PRIMARY KEY CHECK(id=1), sub TEXT NOT NULL, seed BLOB, last_step INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS google_flows (token TEXT PRIMARY KEY, state TEXT NOT NULL, nonce TEXT NOT NULL, verifier TEXT NOT NULL, expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS totp_flows (token TEXT PRIMARY KEY, sub TEXT NOT NULL, csrf TEXT NOT NULL, seed BLOB, expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS mfa_sessions (token TEXT PRIMARY KEY, csrf TEXT NOT NULL, expires INTEGER NOT NULL, touched INTEGER NOT NULL);
 `);const init=JSON.stringify(initial());db.prepare('INSERT OR IGNORE INTO state VALUES(1,?,?,0,0)').run(init,init);return db}
const token=()=>randomBytes(32).toString('hex');const hashToken=t=>createHash('sha256').update(t).digest('hex');
function state(db){const r=db.prepare('SELECT * FROM state WHERE id=1').get();return {draft:{socialLinks:[],...JSON.parse(r.draft)},published:{socialLinks:[],...JSON.parse(r.published)},revision:r.revision,publishedRevision:r.published_revision}}
function bad(message){const e=Error(message);e.status=400;throw e}
const isPlain=o=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.getPrototypeOf(o)===Object.prototype;
function fields(obj,required){if(!isPlain(obj)||Object.keys(obj).length!==required.length||required.some(k=>!Object.hasOwn(obj,k)))bad('Unexpected or missing fields')}
function str(value,max,allowEmpty=false){if(typeof value!=='string'||value.length>max||(!allowEmpty&&!value.trim())||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value))bad('Invalid text or text length');return value.trim()}
function image(db,id){if(id===null)return null;if(typeof id!=='string'||!hexId.test(id)||!db.prepare('SELECT 1 FROM media WHERE id=?').get(id))bad('Unknown image');return id}
function socialLinks(db,links){
 if(!Array.isArray(links)||links.length>MAX_SOCIAL_LINKS)bad(`A maximum of ${MAX_SOCIAL_LINKS} social links is allowed.`);
 return links.map((link,index)=>{
  if(isPlain(link)&&!Object.hasOwn(link,'image'))link={...link,image:null};
  fields(link,['platform','label','url','enabled','displayOrder','accent','image']);
  const platform=str(link.platform,40),label=str(link.label,80);
  const message=`Social link ${index+1} needs a valid URL starting with https:// or http://.`;
  const address=typeof link.url==='string'?link.url.trim():'';
  if(address.length>2048||!/^(https?):\/\//i.test(address)||/[\s\\\u0000-\u001f\u007f]/.test(address))bad(message);
  const url=URL.parse(address);
  if(!url||url.username||url.password||url.href.length>2048)bad(message);
  if(typeof link.enabled!=='boolean'||link.displayOrder!==index+1||!socialAccents.has(link.accent))bad(`Invalid options for social link ${index+1}.`);
  return {platform,label,url:url.href,enabled:link.enabled,displayOrder:index+1,accent:link.accent,image:image(db,link.image)};
 });
}
function content(db,value,previousSocialLinks=[]){
 if(isPlain(value)&&!Object.hasOwn(value,'socialLinks'))value={...value,socialLinks:previousSocialLinks};
 fields(value,['copy','projectImages','achievements','memories','socialLinks']);fields(value.copy,Object.keys(defaults));const copy={};for(const k of Object.keys(defaults))copy[k]=str(value.copy[k],/Body|Bio/.test(k)?1500:180,true);if(!Array.isArray(value.projectImages)||value.projectImages.length!==3)bad('Exactly three project image slots');const projectImages=value.projectImages.map(x=>image(db,x));const gallery=a=>{if(a===null)return null;if(!Array.isArray(a)||a.length>30)bad('Maximum 30 images per gallery');const ids=new Set();return a.map(e=>{fields(e,['id','image','title','category','description']);if(typeof e.id!=='string'||!hexId.test(e.id)||ids.has(e.id))bad('Invalid gallery item ID');ids.add(e.id);const i=image(db,e.image);if(!i)bad('An image is required');return {id:e.id,image:i,title:str(e.title,180),category:str(e.category,120,true),description:str(e.description,1500,true)}})};return {copy,projectImages,achievements:gallery(value.achievements),memories:gallery(value.memories),socialLinks:socialLinks(db,value.socialLinks)};
}
function mediaRefs(c,{publicOnly=false}={}){
 const social=c.socialLinks||[];
 return new Set([
  ...c.projectImages,
  ...(c.achievements||[]).map(entry=>entry.image),
  ...(c.memories||[]).map(entry=>entry.image),
  ...social.filter(link=>!publicOnly||link.enabled).map(link=>link.image)
 ].filter(Boolean));
}
function audit(db,event){db.prepare('INSERT INTO audit(created,event) VALUES(?,?)').run(Date.now(),event);db.exec('DELETE FROM audit WHERE id NOT IN (SELECT id FROM audit ORDER BY id DESC LIMIT 1000)')}
module.exports={defaults,initial,openDB,state,content,mediaRefs,token,hashToken,hexId,audit,MAX_SOCIAL_LINKS};
