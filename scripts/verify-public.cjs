'use strict';

const fs=require('node:fs');
const path=require('node:path');
const {parseEnv}=require('node:util');
const {createHash}=require('node:crypto');
const {publicAssets}=require('../server.cjs');

const secretKeys=['GOOGLE_CLIENT_SECRET','TOTP_ENCRYPTION_KEY','REACTBITS_LICENSE_KEY','CLOUDFLARE_API_TOKEN'];
function configuredSecrets(){
 const values=new Set();
 const sources=[process.env];
 for(const name of ['.env','.env.local']){
  const file=path.join(__dirname,'..',name);
  if(fs.existsSync(file))sources.push(parseEnv(fs.readFileSync(file,'utf8')));
 }
 for(const source of sources){
  for(const key of secretKeys)if(source[key]?.length>=8)values.add(source[key]);
 }
 return [...values];
}

function verifyPublic(directory,{authorizedMedia,forbiddenValues=configuredSecrets()}={}){
 const allowed=new Set(['index.html','404.html','_headers','.portfolio-public-export']);
 for(const address of publicAssets().keys())allowed.add(address.slice(1));
 let files=0,photos=0;
 function visit(folder){
  for(const entry of fs.readdirSync(folder,{withFileTypes:true})){
   const file=path.join(folder,entry.name);
   const relative=path.relative(directory,file).split(path.sep).join('/');
   if(entry.isSymbolicLink())throw Error('Symbolic link in public output: '+relative);
   if(entry.isDirectory()){
    if(!['assets','media'].includes(relative.split('/')[0]))throw Error('Unexpected public directory: '+relative);
    visit(file);
    continue;
   }
   if(!entry.isFile())throw Error('Unexpected public file type: '+relative);
   const media=relative.match(/^media\/([a-f0-9]{32})$/);
   if(media){
    if(authorizedMedia&&!authorizedMedia.has(media[1]))throw Error('Unpublished photo in public output.');
    photos++;
   }else if(!allowed.has(relative)){
    throw Error('Unexpected file in public output: '+relative);
   }
   const bytes=fs.readFileSync(file);
   if(forbiddenValues.some(value=>bytes.includes(value))){
    throw Error('Sensitive configuration value detected in '+relative);
   }
   const text=bytes.toString('utf8');
   if(/GOCSPX-[A-Za-z0-9_-]{12,}|-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/.test(text)){
    throw Error('Credential pattern detected in '+relative);
   }
   files++;
  }
 }
 visit(directory);
 if(authorizedMedia&&photos!==authorizedMedia.size)throw Error('The export is missing a published photo preview.');
 for(const file of ['index.html','404.html','_headers']){
  if(!fs.existsSync(path.join(directory,file)))throw Error('Missing required public file: '+file);
 }
 const headers=fs.readFileSync(path.join(directory,'_headers'),'utf8');
 if(headers.split(/\r?\n/).some(line=>line.length>2000))throw Error('A Pages header exceeds the 2,000 character limit.');
 if(!headers.includes("frame-ancestors 'none'")||!headers.includes('X-Content-Type-Options: nosniff')){
  throw Error('Required public security headers are missing.');
 }
 const html=fs.readFileSync(path.join(directory,'index.html'),'utf8');
 for(const [,script] of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)){
  if(!script.trim())continue;
  const hash="'sha256-"+createHash('sha256').update(script).digest('base64')+"'";
  if(!headers.includes(hash))throw Error('An inline script is missing its Content Security Policy hash.');
 }
 if(/(?:src|href)=["']\/(?:api\/admin|admin|login|auth)(?:[/"'?#]|$)/.test(html)){
  throw Error('Owner route linked from the public export.');
 }
 return {files,photos};
}

if(require.main===module){
 try{
  const {DatabaseSync}=require('node:sqlite');
  const M=require('../model.cjs');
  const data=path.resolve(process.env.DATA_DIR||path.join(__dirname,'../data'));
  const db=new DatabaseSync(path.join(data,'portfolio.sqlite'),{readOnly:true});
  try{
   const authorizedMedia=M.mediaRefs(M.state(db).published,{publicOnly:true});
   const result=verifyPublic(path.join(__dirname,'../dist'),{authorizedMedia});
   console.log(`Public export verified: ${result.files} files and ${result.photos} published photo previews.`);
  }finally{db.close()}
 }catch(error){console.error(error.message);process.exitCode=1}
}

module.exports={verifyPublic};
