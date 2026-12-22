'use strict';

const sharp=require('sharp');

const xml=value=>String(value).replace(/[&<>"']/g,char=>({
 '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'
}[char]));

async function publicPreview(bytes,label,watermark){
 const {width,height}=await sharp(bytes).metadata();
 const scale=Math.min(1,1800/Math.max(width,height));
 const w=Math.max(1,Math.round(width*scale));
 const h=Math.max(1,Math.round(height*scale));
 let image=sharp(bytes).resize(w,h);
 if(watermark){
  const name=xml(label.slice(0,80));
  const size=Math.max(12,Math.min(30,Math.round(w/34)));
  const overlay=Buffer.from(`<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">
   <g transform="rotate(-22 ${w/2} ${h/2})" font-family="sans-serif" font-size="${size}" text-anchor="middle">
    <text x="${w/2}" y="${h*.37}" fill="white" stroke="black" stroke-width=".5" opacity=".17">${name}</text>
    <text x="${w/2}" y="${h*.68}" fill="white" stroke="black" stroke-width=".5" opacity=".17">${name}</text>
   </g>
   <rect x="0" y="${h-size*1.8}" width="${w}" height="${size*1.8}" fill="#121113" opacity=".72"/>
   <text x="${w/2}" y="${h-size*.54}" text-anchor="middle" font-family="sans-serif" font-size="${size*.75}" fill="white">${name} · Portfolio</text>
  </svg>`);
  image=image.composite([{input:overlay}]);
 }
 return image.webp({quality:80}).toBuffer();
}

// Bound both retained bytes and concurrent conversion work on the public route.
function createPreviewCache(){
 const entries=new Map();
 const pending=new Map();
 let usedBytes=0,active=0;
 const waiting=[];
 const MAX_BYTES=32*1024*1024;
 async function convert(job){
  if(active>=2){
   if(waiting.length>=24)throw Object.assign(Error('Photo previews are busy. Please retry.'),{status:503});
   await new Promise(resolve=>waiting.push(resolve));
  }else active++;
  try{return await job();}
  finally{
   const next=waiting.shift();
   if(next)next();
   else active--;
  }
 }
 return {
  async get(key,job){
   const existing=entries.get(key);
   if(existing){entries.delete(key);entries.set(key,existing);return existing}
   if(pending.has(key))return pending.get(key);
   const operation=convert(job);
   pending.set(key,operation);
   let value;
   try{value=await operation;}
   finally{pending.delete(key);}
   if(!entries.has(key)){
    while(usedBytes+value.length>MAX_BYTES&&entries.size){
     const oldest=entries.keys().next().value;
     usedBytes-=entries.get(oldest).length;
     entries.delete(oldest);
    }
    if(value.length<=MAX_BYTES){entries.set(key,value);usedBytes+=value.length}
   }
   return value;
  }
 };
}

module.exports={publicPreview,createPreviewCache};
