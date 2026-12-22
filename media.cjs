'use strict';

const sharp=require('sharp');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');

const run=promisify(execFile);
const MAX_UPLOAD_BYTES=25*1024*1024;
const MAX_PIXELS=50_000_000;
const MAX_WEBP_BYTES=3*1024*1024;
const uploadTypes=new Set([
 'image/jpeg','image/png','image/webp','image/avif','image/heic','image/heif','application/octet-stream'
]);

function imageError(message,status=400){
 return Object.assign(Error(message),{status});
}

async function convertHeic(input){
 if(process.platform!=='darwin'){
  throw imageError('This server cannot open HEIC photos. Export the photo as JPEG and try again.');
 }
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'portfolio-heic-'));
 try{
  const original=path.join(dir,'photo.heic');
  const converted=path.join(dir,'photo.png');
  await fs.writeFile(original,input,{mode:0o600});
  await run('/usr/bin/sips',['-Z','2000','-s','format','png',original,'--out',converted],{
   cwd:dir,timeout:12000,maxBuffer:32*1024
  });
  return await fs.readFile(converted);
 }catch{
  throw imageError('Could not read this HEIC photo. Export it as JPEG and try again.');
 }finally{
  await fs.rm(dir,{force:true,recursive:true});
 }
}

async function preparePhoto(input){
 const options={limitInputPixels:MAX_PIXELS,failOn:'error'};
 try{
  let source=sharp(input,options);
  const metadata=await source.metadata();
  if(!['jpeg','png','webp','heif'].includes(metadata.format)){
   throw imageError('Choose a JPEG, PNG, WebP, AVIF or HEIC photo.');
  }
  if(!metadata.width||!metadata.height||metadata.width*metadata.height>MAX_PIXELS){
   throw imageError('Choose a photo up to 50 megapixels.');
  }
  if(metadata.pages>1)throw imageError('Choose a still photo. Animated images are unsupported.');
  if(metadata.format==='heif'&&metadata.compression==='hevc'){
   source=sharp(await convertHeic(input),options);
  }
  const bytes=await source.rotate().resize({
   width:2000,height:2000,fit:'inside',withoutEnlargement:true
  }).webp({quality:82}).toBuffer();
  if(bytes.length>MAX_WEBP_BYTES)throw imageError('The processed photo exceeds 3 MB. Try a smaller copy.',413);
  return bytes;
 }catch(error){
  if(error.status)throw error;
  if(/pixel limit/i.test(error.message))throw imageError('Choose a photo up to 50 megapixels.');
  throw imageError('This photo could not be decoded. Try exporting a fresh JPEG or PNG.');
 }
}

module.exports={MAX_UPLOAD_BYTES,uploadTypes,preparePhoto};
