'use strict';

const fs=require('node:fs');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createHash}=require('node:crypto');
const M=require('../model.cjs');
const {renderPublic,publicAssets}=require('../server.cjs');
const {publicPreview}=require('../public-media.cjs');
const {verifyPublic}=require('./verify-public.cjs');

const marker='.portfolio-public-export';
const safeJSON=value=>JSON.stringify(value).replace(/[<>&\u2028\u2029]/g,char=>
 '\\u'+char.charCodeAt(0).toString(16).padStart(4,'0'));

async function exportPublic(db,destination){
 const parent=path.dirname(destination);
 fs.mkdirSync(parent,{recursive:true});
 if(fs.existsSync(destination)&&!fs.existsSync(path.join(destination,marker))){
  throw Error('The output directory already contains unrelated files. Choose an empty export directory.');
 }
 const stage=fs.mkdtempSync(path.join(parent,'.public-export-'));
 const previous=stage+'-previous';
 let moved=false;
 try{
  const {published, publishedRevision}=M.state(db);
  const social={links:published.socialLinks.filter(link=>link.enabled)};
  let markup=renderPublic(published);
  markup=markup.replace(/<a class="owner-login" href="\/login">[\s\S]*?<\/a>/,'');
  markup=markup.replace('</head>',`<script>window.PORTFOLIO_STATIC_SOCIAL=${safeJSON(social)};</script></head>`);
  fs.writeFileSync(path.join(stage,'index.html'),markup);
  fs.writeFileSync(path.join(stage,'404.html'),'<!doctype html><html lang="en"><meta charset="utf-8"><title>Page not found</title><h1>Page not found</h1><a href="/">Return to portfolio</a></html>');
  for(const [address,{bytes}] of publicAssets()){
   const file=path.join(stage,address.slice(1));
   fs.mkdirSync(path.dirname(file),{recursive:true});
   fs.writeFileSync(file,bytes);
  }
  const galleryIds=new Set([...(published.achievements||[]),...(published.memories||[])].map(entry=>entry.image));
  const publicIds=M.mediaRefs(published,{publicOnly:true});
  const label=[published.copy.heroFirst,published.copy.heroLast].filter(Boolean).join(' ').trim();
  fs.mkdirSync(path.join(stage,'media'),{recursive:true});
  for(const id of publicIds){
   const row=db.prepare('SELECT bytes FROM media WHERE id=?').get(id);
   if(!row)throw Error('A published photo is missing from the library. Repair it before exporting.');
   const preview=await publicPreview(Buffer.from(row.bytes),label,galleryIds.has(id));
   fs.writeFileSync(path.join(stage,'media',id),preview);
  }
  const hashes=[...markup.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)]
   .filter(([,body])=>body.trim())
   .map(([,body])=>"'sha256-"+createHash('sha256').update(body).digest('base64')+"'");
  const csp=[
   "default-src 'none'","script-src 'self' "+hashes.join(' '),
   "style-src 'self' 'unsafe-inline'","img-src 'self' data: blob:",
   "media-src 'self' blob:","font-src 'self'","connect-src 'self'",
   "frame-ancestors 'none'","base-uri 'none'","form-action 'none'","object-src 'none'"
  ].join('; ');
  fs.writeFileSync(path.join(stage,'_headers'),`/*
  Content-Security-Policy: ${csp}
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
  Cross-Origin-Resource-Policy: same-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
  Strict-Transport-Security: max-age=31536000

/
  Cache-Control: no-cache

/media/*
  Content-Type: image/webp
  Cache-Control: no-store
  Content-Disposition: inline
  X-Robots-Tag: noindex, noimageindex, noarchive
`);
  fs.writeFileSync(path.join(stage,marker),'Published portfolio export\n');
  verifyPublic(stage,{authorizedMedia:publicIds});
  if(fs.existsSync(destination)){
   fs.renameSync(destination,previous);
   moved=true;
  }
  fs.renameSync(stage,destination);
  if(moved)fs.rmSync(previous,{recursive:true,force:true});
  return {revision:publishedRevision,photos:publicIds.size};
 }catch(error){
  fs.rmSync(stage,{recursive:true,force:true});
  if(moved&&!fs.existsSync(destination))fs.renameSync(previous,destination);
  throw error;
 }
}

if(require.main===module){
 (async()=>{
  const data=path.resolve(process.env.DATA_DIR||path.join(__dirname,'../data'));
  const db=new DatabaseSync(path.join(data,'portfolio.sqlite'),{readOnly:true});
  try{
   db.exec('BEGIN');
   const target=path.join(__dirname,'../dist');
   const result=await exportPublic(db,target);
   db.exec('COMMIT');
   console.log(`Public export ready in ${target}. Published version ${result.revision}, ${result.photos} photos.`);
  }finally{db.close()}
 })().catch(error=>{console.error(error.message);process.exitCode=1});
}

module.exports={exportPublic};
