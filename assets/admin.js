'use strict';
const $=id=>document.getElementById(id),mk=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
let session=null,draft=null,tab='copy',dirty=false,busy=false,pick=null,history=[];
const sections=[['Hero',['brand','heroRole','heroFirst','heroLast','heroBio']],['About',['aboutLabel','aboutLine1','aboutLine2','aboutBody']],['Skills & interests',['skillsLabel','skillsTitle','skill1Title','skill1Body','skill2Title','skill2Body','skill3Title','skill3Body']],['Gallery introductions',['achievementsLabel','achievementsTitle','achievementsBody','memoriesTitle','memoriesBody']],['Contact',['contactTitle','footer']]];
const labels={brand:'Navigation name',heroRole:'Role',heroFirst:'First name / first line',heroLast:'Last name / second line',heroBio:'Hero description',aboutLabel:'Section label',aboutLine1:'Heading line one',aboutLine2:'Heading line two',aboutBody:'About description',skillsLabel:'Section label',skillsTitle:'Heading',skill1Title:'Skill 1 title',skill1Body:'Skill 1 description',skill2Title:'Skill 2 title',skill2Body:'Skill 2 description',skill3Title:'Skill 3 title',skill3Body:'Skill 3 description',achievementsLabel:'Achievements label',achievementsTitle:'Achievements heading',achievementsBody:'Achievements description',memoriesTitle:'Memories heading',memoriesBody:'Memories description',contactTitle:'Contact heading',footer:'Footer text',workTitle:'Projects heading',workHint:'Scrolling instruction'};
const pages={copy:['Website text.','Update the public text without touching the animation code.'],projects:['Projects.','Edit the three project cards and their images.'],achievements:['Achievements.','Organize certificates and milestone photos.'],memories:['Memories.','Create your public photo wall.'],media:['Photo library.','Uploaded photos are private until a published section references them.'],history:['Publication history.','Restore one of the last ten saved publications as a draft.']};
pages.social=['Social links.','Manage the cards in Let’s Connect. Publish changes when you’re ready for visitors to see them.'];
const socialAccents=[['blue','Blue'],['orange','Orange'],['neutral','Charcoal']];
const msg=(t,err=false)=>{$('message').textContent=t;$('message').className='status'+(err?' error':'')};
function version(){$('version').textContent=`Draft v${session.revision} · Published v${session.publishedRevision}${dirty?' · Unsaved edits':session.revision!==session.publishedRevision?' · Unpublished changes':' · Published'}`;$('save').disabled=busy||!dirty;$('publish').disabled=busy||(!dirty&&session.revision===session.publishedRevision);const editor=$('social-editor');if(editor)editor.disabled=busy}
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
async function upload(file){if(!file)return;if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10*1024*1024)throw Error('Choose a JPEG, PNG or WebP under 10 MB.');const data=await api('/media','POST',file,file.type);session.media.unshift({id:data.id,size:data.size,created:Date.now()});return data.id}
function renderCopy(){for(const [title,keys] of sections){const p=panel(title);p.append(copyFields(keys));$('editor').append(p)}}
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
function renderGallery(){const list=draft[tab];const toolbar=panel(tab==='achievements'?'Certificate collection':'Memory collection');toolbar.append(mk('p',list===null?'The public page currently shows sample artwork. Adding your first photo replaces all samples when published.':`${list.length} of 30 available photo slots.`, 'muted'));const actions=mk('div',undefined,'button-row');actions.append(action('Add photo',()=>{if((draft[tab]?.length||0)>=30)return msg('Gallery limit is 30.',true);const target=tab;openPicker(image=>{if(draft[target]===null)draft[target]=[];draft[target].push({id:crypto.randomUUID().replaceAll('-',''),image,title:'Untitled photo',category:target==='memories'?'Memory':'Achievement',description:''})})},'primary'));if(list!==null)actions.append(action('Restore sample gallery',()=>{if(confirm('Replace this gallery draft with the original samples?')){draft[tab]=null;changed();render()}}));else actions.append(action('Hide samples',()=>{draft[tab]=[];changed();render()}));toolbar.append(actions);$('editor').append(toolbar);for(const [n,e] of (list||[]).entries()){const p=panel(`Photo ${n+1}`),row=mk('div',undefined,'item'),left=mk('div'),right=mk('div'),grid=mk('div',undefined,'field-grid');left.append(slot(e.image),action('Replace',()=>openPicker(id=>e.image=id)));grid.append(field('Title',e.title,v=>e.title=v),field('Category',e.category,v=>e.category=v,false,120),field('Description',e.description,v=>e.description=v,true,1500));right.append(grid);const buttons=mk('div',undefined,'button-row');const move=d=>{const newIndex=n+d;if(newIndex<0||newIndex>=list.length)return;[list[n],list[newIndex]]=[list[newIndex],list[n]];changed();render()};const up=action('Earlier ↑',()=>move(-1)),down=action('Later ↓',()=>move(1));up.disabled=n===0;down.disabled=n===list.length-1;buttons.append(up,down,action('Remove',()=>{if(confirm('Remove this photo from the draft gallery?')){list.splice(n,1);changed();render()}}));right.append(buttons);row.append(left,right);p.append(row);$('editor').append(p)}}
function renderMedia(){const p=panel('Your images'),l=mk('label',undefined,'upload-label');l.append(mk('span','Upload JPEG, PNG or WebP · 10 MB maximum'));const input=mk('input');input.type='file';input.accept='image/jpeg,image/png,image/webp';input.addEventListener('change',()=>guarded(async()=>{await upload(input.files[0]);msg('Photo uploaded. It is not public until used in a publication.');render()}));l.append(input);p.append(l);const grid=mk('div',undefined,'media-grid');for(const photo of session.media){const card=mk('div',undefined,'media-tile');card.append(img(photo.id),mk('small',Math.round(photo.size/1024)+' KB'),action('Delete unused',()=>guarded(async()=>{if(!confirm('Permanently delete this unused photo?'))return;await api('/media/'+photo.id,'DELETE');session.media=session.media.filter(x=>x.id!==photo.id);render();msg('Photo deleted.')})));grid.append(card)}p.append(grid);$('editor').append(p)}
function renderHistory(){const p=panel('Previous publications');if(!history.length)p.append(mk('p','No previous versions yet.','muted'));for(const e of history){const row=mk('div',undefined,'history-line');row.append(mk('span',new Date(e.created).toLocaleString()),action('Restore to draft',()=>guarded(async()=>{if(!confirm('Replace your current draft with this saved publication?'))return;applyState(await api('/restore','POST',{id:e.id,revision:session.revision}));render();msg('Restored to draft. Publish when ready.')})));p.append(row)}$('editor').append(p);const audit=panel('Recent owner activity');for(const e of session.audit){const row=mk('div',undefined,'history-line');row.append(mk('span',e.event),mk('span',new Date(e.created).toLocaleString(),'muted'));audit.append(row)}$('editor').append(audit)}
function render(){$('page-title').textContent=pages[tab][0];$('page-desc').textContent=pages[tab][1];$('editor').replaceChildren();if(tab==='copy')renderCopy();else if(tab==='projects')renderProjects();else if(tab==='achievements'||tab==='memories')renderGallery();else if(tab==='social')renderSocial();else if(tab==='media')renderMedia();else renderHistory();version()}
$('tabs').addEventListener('click',async e=>{const b=e.target.closest('[data-tab]');if(!b||busy||!session)return;tab=b.dataset.tab;for(const el of $('tabs').querySelectorAll('button'))el.classList.toggle('active',el===b);if(tab==='history'){try{history=await api('/history')}catch(err){msg(err.message,true)}}render()});
$('close-photos').addEventListener('click',()=>$('image-dialog').close());$('dialog-upload').addEventListener('change',async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;const status=$('upload-status');status.textContent='Processing…';try{await upload(file);renderPicker();status.textContent='Saved privately. Select the photo below.'}catch(err){status.textContent=err.message}});
$('save').addEventListener('click',()=>guarded(async()=>{await saveDraft();render();msg('Draft saved privately.')}));
$('publish').addEventListener('click',()=>guarded(async()=>{if(!confirm('Publish these changes to everyone who visits your website?'))return;await saveDraft();applyState(await api('/publish','POST',{revision:session.revision}));render();msg('Published. Your public portfolio is up to date.')}));
$('logout').addEventListener('click',()=>guarded(async()=>{if(dirty&&!confirm('You have unsaved edits. Sign out anyway?'))return;await api('/logout','POST',{});location.assign('/login')}));
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
(async()=>{try{const initial=await api('/state');session=initial;applyState(initial);$('logout').disabled=false;render()}catch(e){msg(e.message,true)}})();
