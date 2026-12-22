'use strict';
const $=id=>document.getElementById(id),mk=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
let session=null,draft=null,tab='copy',dirty=false,busy=false,pick=null,history=[];
const galleryPageSize=12;
const photoTypes=['image/jpeg','image/png','image/webp','image/avif','image/heic','image/heif'];
const photoAccept=[...photoTypes,'.jpg','.jpeg','.png','.webp','.avif','.heic','.heif'].join(',');
const photoHint='JPEG, PNG, WebP, AVIF or HEIC · Up to 25 MB per photo';
const galleryPages={achievements:0,memories:0};
const sections=[['Hero',['brand','heroRole','heroFirst','heroLast','heroBio']],['About',['aboutLabel','aboutLine1','aboutLine2']],['Skills & interests',['skillsLabel','skillsTitle','skill1Title','skill1Body','skill2Title','skill2Body','skill3Title','skill3Body']],['Gallery introductions',['achievementsLabel','achievementsTitle','memoriesTitle','memoriesBody']],['Contact',['contactTitle','footer']]];
const labels={brand:'Navigation name',heroRole:'Role',heroFirst:'First name / first line',heroLast:'Last name / second line',heroBio:'Hero description',aboutLabel:'Section label',aboutLine1:'Heading line one',aboutLine2:'Heading line two',aboutWhoTitle:'Who am I? · Heading',aboutWhoBody:'Who am I? · Content',aboutAcademicsTitle:'Academics · Heading',aboutAcademicsBody:'Academics · Content',aboutWinsTitle:'Wins · Heading',aboutWinsBody:'Wins · Content',aboutBeyondTitle:'Beyond the Classroom · Heading',aboutBeyondBody:'Beyond the Classroom · Content',aboutStatusTitle:'Current Status · Heading',aboutStatusBody:'Current Status · Content',skillsLabel:'Section label',skillsTitle:'Heading',skill1Title:'Skill 1 title',skill1Body:'Skill 1 description',skill2Title:'Skill 2 title',skill2Body:'Skill 2 description',skill3Title:'Skill 3 title',skill3Body:'Skill 3 description',achievementsLabel:'Achievements label',achievementsTitle:'Achievements heading',memoriesTitle:'Memories heading',memoriesBody:'Memories description',contactTitle:'Contact heading',footer:'Footer text',workTitle:'Projects heading',workHint:'Scrolling instruction'};
const pages={copy:['Website text.','Update the public text without touching the animation code.'],projects:['Projects.','Edit the three project cards and their images.'],achievements:['Achievements.','Organize certificates and milestone photos.'],memories:['Memories.','Create your public photo wall.'],media:['Photo library.','Uploaded photos are private until a published section references them.'],history:['Publication history.','Restore one of the last ten saved publications as a draft.']};
pages.social=['Social links.','Manage the cards in Let’s Connect. Publish changes when you’re ready for visitors to see them.'];
const socialAccents=[['blue','Blue'],['orange','Orange'],['neutral','Charcoal']];
const msg=(t,err=false)=>{$('message').textContent=t;$('message').className='status'+(err?' error':'')};
function version(){$('version').textContent=`Draft v${session.revision} · Published v${session.publishedRevision}${dirty?' · Unsaved edits':session.revision!==session.publishedRevision?' · Unpublished changes':' · Published'}`;$('save').disabled=busy||!dirty;$('publish').disabled=busy||(!dirty&&session.revision===session.publishedRevision);for(const editor of document.querySelectorAll('#social-editor,#gallery-editor,#photo-library-editor'))editor.disabled=busy}
function changed(){dirty=true;version()}
function action(text,fn,cls='outline'){const b=mk('button',text,cls);b.type='button';b.addEventListener('click',fn);return b}
function panel(title){const d=mk('section',undefined,'panel');d.append(mk('h2',title));return d}
function field(name,val,on,wide=false,max=180){const l=mk('label');if(wide)l.className='wide';l.append(mk('span',name));const isLong=max>180,i=mk(isLong?'textarea':'input');if(!isLong)i.type='text';i.maxLength=max;i.value=val||'';i.addEventListener('input',()=>{on(i.value);changed()});l.append(i);return l}
function copyFields(keys){const grid=mk('div',undefined,'field-grid');for(const k of keys){const long=/Body|Bio/.test(k);grid.append(field(labels[k]||k,draft.copy[k],v=>draft.copy[k]=v,long,long?1500:180))}return grid}
function img(id){const i=mk('img');i.src='/api/admin/media/'+id;i.alt='Uploaded photo';i.loading='lazy';return i}
function slot(id){const d=mk('div',undefined,'image-slot');d.append(id?img(id):mk('small','No photo','muted'));return d}
async function api(p,method='GET',data,rawType){const h={};if(method!=='GET'){h['X-CSRF-Token']=session?.csrf||'';if(data!==undefined)h['Content-Type']=rawType||'application/json'}const r=await fetch('/api/admin'+p,{method,headers:h,body:data===undefined?undefined:rawType?data:JSON.stringify(data),credentials:'same-origin'});if(r.status===401){location.assign('/login');throw Error('Session expired')};const result=await r.json();if(!r.ok)throw Error(result.error||'Request failed');return result}
function applyState(s){session={...s,csrf:s.csrf||session.csrf};draft=structuredClone(session.draft);dirty=false;version()}
async function saveDraft(){if(!dirty)return;validateSocialDraft();const result=await api('/draft','PUT',{revision:session.revision,content:draft});applyState(result)}
async function guarded(fn){if(busy)return;busy=true;version();msg('');try{await fn()}catch(e){msg(e.message,true)}finally{busy=false;version()}}
function openPicker(fn){pick=fn;$('upload-status').textContent='';renderPicker();$('image-dialog').showModal()}
function renderPicker(){const el=$('photo-picker');el.replaceChildren();for(const p of session.media){const btn=mk('button');btn.type='button';btn.replaceChildren(img(p.id),mk('small',Math.round(p.size/1024)+' KB'));btn.addEventListener('click',()=>{pick(p.id);changed();$('image-dialog').close();render()});el.append(btn)}if(!session.media.length)el.append(mk('p','Upload your first photo above.','muted'))}
async function upload(file){
 if(file.size>25*1024*1024)throw Error('This photo exceeds 25 MB. Choose a smaller copy.');
 const type=photoTypes.includes(file.type)?file.type:'application/octet-stream';
 const data=await api('/media','POST',file,type);
 session.media.unshift({id:data.id,size:data.size,created:Date.now()});
 return data.id;
}
function renderAboutFields(){
 const sections=[['aboutWhoTitle','aboutWhoBody','Add your introduction. This area can grow as your story changes.'],['aboutAcademicsTitle','aboutAcademicsBody','Put your degree on the first line. Add each result on a new line using Label: value, e.g. FY CGPA: 8.95. Plain milestones work too.'],['aboutWinsTitle','aboutWinsBody','Add one win per line: Award — Event. To add a View more section, use Award — Event | More details.'],['aboutBeyondTitle','aboutBeyondBody','One card per line. Use Title | credits or result | optional context. For example: 2 academic internships | 2 academic credits each.'],['aboutStatusTitle','aboutStatusBody','Update this whenever your focus or current work changes. Use paragraphs as needed.']];
 const grid=mk('div',undefined,'about-copy-grid');
 for(const [titleKey,bodyKey,hint] of sections){
  const item=mk('section',undefined,'about-copy-item');
  item.append(mk('h3',draft.copy[titleKey]||labels[titleKey]));
  const fields=mk('div',undefined,'field-grid');
  fields.append(field('Section name',draft.copy[titleKey],value=>draft.copy[titleKey]=value,false,120));
  fields.append(field('Content',draft.copy[bodyKey],value=>draft.copy[bodyKey]=value,true,10000));
  fields.append(mk('small',hint,'muted wide'));
  item.append(fields);grid.append(item);
 }
 return grid;
}
function renderCopy(){for(const [title,keys] of sections){const p=panel(title);p.append(copyFields(keys));if(title==='About'){p.append(mk('p','Five content areas · Add more lines and paragraphs whenever you need.','muted'));p.append(renderAboutFields())}$('editor').append(p)}}
function validateSocialDraft(){
 for(const [index,link] of draft.socialLinks.entries()){
  if(!link.platform.trim()||!link.label.trim())throw Error(`Enter a platform and a handle or display name for social link ${index+1}.`);
  const address=link.url.trim();
  const url=URL.parse(address);
  if(!/^https?:\/\//i.test(address)||/[\s\\\u0000-\u001f\u007f]/.test(address)||!url||url.username||url.password||url.href.length>2048){
   throw Error(`Enter a valid URL starting with https:// or http:// for social link ${index+1}.`);
  }
 }
}
function renderSocial(){
 const links=draft.socialLinks,limit=session.socialLinkLimit;
 const editor=mk('fieldset',undefined,'social-editor');
 editor.id='social-editor';
 editor.setAttribute('aria-label','Social link editor');
 const summary=panel('Contact cards');
 summary.append(mk('p',`${links.length} of ${limit} links · ${links.filter(link=>link.enabled).length} enabled`,'muted'));
 function updateOrder(focusIndex){
  links.forEach((link,index)=>{link.displayOrder=index+1});
  changed();
  render();
  ($(`social-platform-${focusIndex}`)||$('social-add')).focus();
 }
 const add=action('Add social link',()=>{
  if(links.length>=limit)return;
  links.push({platform:'',label:'',url:'',accent:'blue',enabled:true,displayOrder:links.length+1,image:null});
  updateOrder(links.length-1);
 },'primary');
 add.id='social-add';
 add.disabled=links.length>=limit;
 const toolbar=mk('div',undefined,'button-row');
 toolbar.append(add);
 summary.append(toolbar);
 editor.append(summary);

 for(const [index,link] of links.entries()){
  const card=panel(`Social link ${index+1}`);
  const grid=mk('div',undefined,'field-grid');
  const platform=field('Platform',link.platform,value=>{link.platform=value},false,40);
  platform.querySelector('input').id=`social-platform-${index}`;
  const name=field('Handle or display name',link.label,value=>{link.label=value},false,80);
  const urlLabel=mk('label',undefined,'wide');
  const url=mk('input');
  url.type='url';
  url.maxLength=2048;
  url.value=link.url;
  url.placeholder='https://';
  url.addEventListener('input',()=>{link.url=url.value;changed()});
  urlLabel.append(mk('span','Profile URL'),url);

  const accentLabel=mk('label');
  const accent=mk('select');
  for(const [value,label] of socialAccents){
   const option=mk('option',label);
   option.value=value;
   accent.append(option);
  }
  accent.value=link.accent;
  accent.addEventListener('change',()=>{link.accent=accent.value;changed()});
  accentLabel.append(mk('span','Accent colour'),accent);
  const enabledLabel=mk('label',undefined,'social-enabled');
  const enabled=mk('input');
  enabled.type='checkbox';
  enabled.checked=link.enabled;
  enabled.addEventListener('change',()=>{
   link.enabled=enabled.checked;
   summary.querySelector('.muted').textContent=`${links.length} of ${limit} links · ${links.filter(item=>item.enabled).length} enabled`;
   changed();
  });
  enabledLabel.append(enabled,mk('span','Show when published'));
  grid.append(platform,name,urlLabel,accentLabel,enabledLabel);

  const photo=mk('div',undefined,'social-image');
  const photoOptions=mk('div');
  photoOptions.append(mk('strong','Card image'));
  const photoActions=mk('div',undefined,'button-row');
  photoActions.append(action(link.image?'Replace image':'Add image',()=>openPicker(id=>{link.image=id})));
  if(link.image)photoActions.append(action('Remove image',()=>{
   link.image=null;
   changed();
   render();
  }));
  photoOptions.append(photoActions);
  photo.append(slot(link.image),photoOptions);

  function move(offset){
   const target=index+offset;
   [links[index],links[target]]=[links[target],links[index]];
   updateOrder(target);
  }
  const row=mk('div',undefined,'button-row');
  const earlier=action('Move earlier ↑',()=>move(-1)),later=action('Move later ↓',()=>move(1));
  earlier.disabled=index===0;
  later.disabled=index===links.length-1;
  row.append(earlier,later,action('Delete link',()=>{
   links.splice(index,1);
   updateOrder(Math.min(index,links.length-1));
  }));
  card.append(grid,photo,row);
  editor.append(card);
 }
 $('editor').append(editor);
}
function renderProjects(){const top=panel('Section');top.append(copyFields(['workTitle','workHint']));$('editor').append(top);for(let n=1;n<=3;n++){const p=panel('Project '+n),row=mk('div',undefined,'item'),left=mk('div'),right=mk('div'),grid=mk('div',undefined,'field-grid');left.append(slot(draft.projectImages[n-1]),action('Choose image',()=>openPicker(id=>draft.projectImages[n-1]=id)));if(draft.projectImages[n-1])left.append(action('Remove',()=>{draft.projectImages[n-1]=null;changed();render()}));for(const [suffix,label] of [['Visual','Card heading'],['Title','Project title'],['Body','Description']]){const k='project'+n+suffix;grid.append(field(label,draft.copy[k],v=>draft.copy[k]=v,suffix==='Body',suffix==='Body'?1500:180))}right.append(grid);row.append(left,right);p.append(row);$('editor').append(p)}}
function addGalleryItem(collection,image,title){
 if(draft[collection]===null)draft[collection]=[];
 draft[collection].push({
  id:crypto.randomUUID().replaceAll('-',''),image,title,
  category:collection==='achievements'?'Achievement':'Memory',
  description:''
 });
 galleryPages[collection]=Math.floor((draft[collection].length-1)/galleryPageSize);
 changed();
}

async function uploadGalleryFiles(collection,files){
 const available=session.galleryLimit-(draft[collection]?.length||0);
 const selected=files.slice(0,available);
 let added=0;
 for(const file of selected){
  msg(`Uploading ${added+1} of ${selected.length}…`);
  try{
   const id=await upload(file);
   const title=file.name.replace(/\.[^.]+$/,'').replace(/[\p{Cc}]/gu,' ').trim().slice(0,180);
   addGalleryItem(collection,id,title||'Untitled photo');
   added++;
  }catch(error){
   render();
   throw Error(`${added} added to the draft. Upload stopped at ${file.name}: ${error.message}`);
  }
 }
 render();
 const skipped=files.length-selected.length;
 msg(`${added} added to the draft. Publish changes to show them on the site.${skipped?` ${skipped} skipped because the gallery is full.`:''}`);
}

function renderGallery(){
 const collection=tab;
 const isCertificate=collection==='achievements';
 const itemName=isCertificate?'certificate':'memory';
 const list=draft[collection];
 const count=list?.length||0;
 const limit=session.galleryLimit;
 const pageCount=Math.max(1,Math.ceil(count/galleryPageSize));
 const page=galleryPages[collection]=Math.min(galleryPages[collection],pageCount-1);
 const start=page*galleryPageSize;
 const editor=mk('fieldset',undefined,'gallery-editor');
 editor.id='gallery-editor';
 editor.setAttribute('aria-label',isCertificate?'Certificate editor':'Memory editor');
 const toolbar=panel(isCertificate?'Certificate collection':'Memory collection');
 toolbar.append(mk('p',`${count} of ${limit} ${isCertificate?'certificates':'memories'}`,'muted'));
 if(list===null)toolbar.append(mk('p','Your first upload replaces the sample gallery when you publish.','muted'));

 const uploadLabel=mk('label',undefined,'upload-label');
 uploadLabel.append(mk('span',isCertificate?'Upload certificates':'Upload memories'));
 const files=mk('input');
 files.type='file';
 files.accept=photoAccept;
 files.multiple=true;
 files.disabled=count>=limit;
 files.addEventListener('change',()=>{
  const selection=Array.from(files.files);
  files.value='';
  if(selection.length)guarded(()=>uploadGalleryFiles(collection,selection));
 });
 uploadLabel.append(files,mk('small',photoHint,'muted'));
 toolbar.append(uploadLabel);

 const actions=mk('div',undefined,'button-row');
 const choose=action('Choose from photo library',()=>openPicker(id=>addGalleryItem(collection,id,'Untitled '+itemName)));
 choose.disabled=count>=limit;
 actions.append(choose);
 if(list!==null){
  actions.append(action('Restore sample gallery',()=>{
   if(!confirm('Replace this gallery draft with the original samples?'))return;
   draft[collection]=null;
   changed();
   render();
  }));
 }else{
  actions.append(action('Hide samples',()=>{draft[collection]=[];changed();render()}));
 }
 toolbar.append(actions);
 editor.append(toolbar);

 function pagination(){
  const nav=mk('nav',undefined,'gallery-pagination');
  nav.setAttribute('aria-label','Gallery editor pages');
  function openPage(nextPage){
   galleryPages[collection]=nextPage;
   render();
   $('gallery-editor').querySelector('.gallery-page-summary')?.focus();
  }
  const previous=action('Previous page',()=>openPage(page-1));
  const next=action('Next page',()=>openPage(page+1));
  previous.disabled=page===0;
  next.disabled=page===pageCount-1;
  const summary=mk('span',`${start+1}–${Math.min(start+galleryPageSize,count)} of ${count}`,'muted gallery-page-summary');
  summary.tabIndex=-1;
  nav.append(previous,summary,next);
  return nav;
 }

 if(pageCount>1)editor.append(pagination());
 for(const [offset,entry] of (list||[]).slice(start,start+galleryPageSize).entries()){
  const index=start+offset;
  const card=panel(`${isCertificate?'Certificate':'Memory'} ${index+1}`);
  const row=mk('div',undefined,'item');
  const preview=mk('div');
  preview.append(slot(entry.image),action('Replace image',()=>openPicker(id=>{entry.image=id})));
  const info=mk('div');
  const grid=mk('div',undefined,'field-grid');
  grid.append(
   field('Title',entry.title,value=>{entry.title=value}),
   field('Category',entry.category,value=>{entry.category=value},false,120),
   field('Description',entry.description,value=>{entry.description=value},true,1500)
  );
  function move(direction){
   const to=index+direction;
   if(to<0||to>=count)return;
   [list[index],list[to]]=[list[to],list[index]];
   galleryPages[collection]=Math.floor(to/galleryPageSize);
   changed();
   render();
  }
  const controls=mk('div',undefined,'button-row');
  const earlier=action('Earlier ↑',()=>move(-1));
  const later=action('Later ↓',()=>move(1));
  earlier.disabled=index===0;
  later.disabled=index===count-1;
  controls.append(earlier,later,action('Remove from gallery',()=>{
   if(!confirm(`Remove “${entry.title}” from the gallery draft?`))return;
   list.splice(index,1);
   changed();
   render();
   msg(`Removed from the draft. Publish changes to remove this ${itemName} from the site.`);
  },'outline gallery-remove'));
  info.append(grid,controls);
  row.append(preview,info);
  card.append(row);
  editor.append(card);
 }
 if(pageCount>1)editor.append(pagination());
 $('editor').append(editor);
}
function confirmPhoto(title,message){
 const dialog=$('photo-confirm');
 $('photo-confirm-title').textContent=title;
 $('photo-confirm-text').textContent=message;
 $('photo-confirm-action').textContent=title;
 dialog.returnValue='';
 return new Promise(resolve=>{
  dialog.addEventListener('close',()=>resolve(dialog.returnValue==='confirm'),{once:true});
  dialog.showModal();
 });
}

function photoUses(content,id){
 const uses=[];
 if(content.projectImages.includes(id))uses.push('Projects');
 if(content.achievements?.some(entry=>entry.image===id))uses.push('Achievements');
 if(content.memories?.some(entry=>entry.image===id))uses.push('Memories');
 if(content.socialLinks?.some(link=>link.image===id))uses.push('Social links');
 return uses;
}

function detachDraftPhoto(id){
 draft.projectImages=draft.projectImages.map(image=>image===id?null:image);
 for(const gallery of ['achievements','memories']){
  if(draft[gallery])draft[gallery]=draft[gallery].filter(entry=>entry.image!==id);
 }
 for(const link of draft.socialLinks){
  if(link.image===id)link.image=null;
 }
 changed();
 render();
 msg('Removed from the draft. Publish changes to update the website.');
}

async function uploadLibraryPhotos(files){
 let uploaded=0;
 const failures=[];
 for(const [index,file] of files.entries()){
  msg(`Uploading ${index+1} of ${files.length}…`);
  try{
   await upload(file);
   uploaded++;
  }catch(error){
   failures.push(`${file.name}: ${error.message}`);
   if(['Session expired','Another photo is still uploading. Try again when it finishes.'].includes(error.message))break;
  }
 }
 render();
 if(failures.length){
  const extra=failures.length>1?` (${failures.length} errors)`:'';
  msg(`${uploaded} added. ${failures[0]}${extra}`,true);
 }else{
  msg(`${uploaded} ${uploaded===1?'photo':'photos'} added to the library.`);
 }
}

function renderMedia(){
 const editor=mk('fieldset',undefined,'gallery-editor');
 editor.id='photo-library-editor';
 editor.setAttribute('aria-label','Photo library');
 const panelEl=panel('Your images');
 const label=mk('label',undefined,'upload-label');
 label.append(mk('span','Upload photos'));
 const input=mk('input');
 input.type='file';
 input.accept=photoAccept;
 input.multiple=true;
 input.addEventListener('change',()=>{
  const files=Array.from(input.files);
  input.value='';
  if(files.length)guarded(()=>uploadLibraryPhotos(files));
 });
 label.append(input,mk('small',photoHint,'muted'));
 panelEl.append(label);
 const grid=mk('div',undefined,'media-grid');
 const history=new Set(session.historicalPhotos);
 for(const photo of session.media){
  const card=mk('div',undefined,'media-tile');
  card.append(img(photo.id),mk('small',Math.max(1,Math.round(photo.size/1024))+' KB'));
  const inDraft=photoUses(draft,photo.id);
  const inSavedDraft=photoUses(session.draft,photo.id).length>0;
  const inPublished=photoUses(session.published,photo.id);
  const inHistory=history.has(photo.id);
  if(inDraft.length){
   card.append(mk('small','Draft · '+inDraft.join(', '),'muted'));
   card.append(action('Remove from draft',async()=>{
    const approved=await confirmPhoto('Remove from draft',`Remove this photo from ${inDraft.join(', ')} in the draft. The website updates when you publish.`);
    if(approved)detachDraftPhoto(photo.id);
   },'outline gallery-remove'));
  }
  if(inPublished.length)card.append(mk('small','Published · '+inPublished.join(', '),'muted'));
  if(!inDraft.length&&(inSavedDraft||inPublished.length)){
   card.append(mk('small',inPublished.length?'Publish changes before deleting.':'Save the draft before deleting.','muted'));
  }else if(!inDraft.length){
   if(inHistory)card.append(mk('small','Used in a previous publication','muted'));
   card.append(action('Delete photo',()=>guarded(async()=>{
    const prompt=inHistory?'Permanently delete this photo and remove it from saved publications?':'Permanently delete this photo from the library?';
    if(!await confirmPhoto('Delete photo',prompt))return;
    await api('/media/'+photo.id,'DELETE',{removeFromHistory:inHistory});
    session.media=session.media.filter(item=>item.id!==photo.id);
    render();
    msg('Photo deleted.');
   }),'outline gallery-remove'));
  }
  grid.append(card);
 }
 if(!session.media.length)panelEl.append(mk('p','Your uploaded photos will appear here.','muted'));
 panelEl.append(grid);
 editor.append(panelEl);
 $('editor').append(editor);
}
function renderHistory(){const p=panel('Previous publications');if(!history.length)p.append(mk('p','No previous versions yet.','muted'));for(const e of history){const row=mk('div',undefined,'history-line');row.append(mk('span',new Date(e.created).toLocaleString()),action('Restore to draft',()=>guarded(async()=>{if(!confirm('Replace your current draft with this saved publication?'))return;applyState(await api('/restore','POST',{id:e.id,revision:session.revision}));render();msg('Restored to draft. Publish when ready.')})));p.append(row)}$('editor').append(p);const audit=panel('Recent owner activity');for(const e of session.audit){const row=mk('div',undefined,'history-line');row.append(mk('span',e.event),mk('span',new Date(e.created).toLocaleString(),'muted'));audit.append(row)}$('editor').append(audit)}
function render(){$('page-title').textContent=pages[tab][0];$('page-desc').textContent=pages[tab][1];$('editor').replaceChildren();if(tab==='copy')renderCopy();else if(tab==='projects')renderProjects();else if(tab==='achievements'||tab==='memories')renderGallery();else if(tab==='social')renderSocial();else if(tab==='media')renderMedia();else renderHistory();version()}
$('tabs').addEventListener('click',async e=>{const b=e.target.closest('[data-tab]');if(!b||busy||!session)return;tab=b.dataset.tab;for(const el of $('tabs').querySelectorAll('button'))el.classList.toggle('active',el===b);if(tab==='history'){try{history=await api('/history')}catch(err){msg(err.message,true)}}render()});
$('close-photos').addEventListener('click',()=>$('image-dialog').close());$('dialog-upload').addEventListener('change',async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;const status=$('upload-status');status.textContent='Processing…';try{await upload(file);renderPicker();status.textContent='Saved privately. Select the photo below.'}catch(err){status.textContent=err.message}});
$('save').addEventListener('click',()=>guarded(async()=>{await saveDraft();render();msg('Draft saved privately.')}));
$('publish').addEventListener('click',()=>guarded(async()=>{if(!confirm('Publish these changes to everyone who visits your website?'))return;await saveDraft();applyState(await api('/publish','POST',{revision:session.revision}));render();msg('Published. Your public portfolio is up to date.')}));
$('logout').addEventListener('click',()=>guarded(async()=>{if(dirty&&!confirm('You have unsaved edits. Sign out anyway?'))return;await api('/logout','POST',{});location.assign('/login')}));
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
(async()=>{try{const initial=await api('/state');session=initial;applyState(initial);$('logout').disabled=false;render()}catch(e){msg(e.message,true)}})();
