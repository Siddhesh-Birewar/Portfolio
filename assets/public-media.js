'use strict';

// Discourage casual copying. Browser-visible pixels remain capturable.
(() => {
 const mediaEvent=event=>event.composedPath().some(node=>node instanceof Element&&node.matches('img,canvas'));
 const style='img,canvas{-webkit-user-drag:none;-webkit-touch-callout:none;user-select:none}';
 const mainStyle=document.createElement('style');
 mainStyle.textContent=style;
 document.head.append(mainStyle);
 for(const element of document.querySelectorAll('[id$="-component"]')){
  if(!element.shadowRoot)continue;
  const scoped=document.createElement('style');
  scoped.textContent=style;
  element.shadowRoot.append(scoped);
 }
 document.addEventListener('dragstart',event=>{
  if(mediaEvent(event))event.preventDefault();
 },{capture:true});
 document.addEventListener('contextmenu',event=>{
  if(mediaEvent(event))event.preventDefault();
 },{capture:true});
})();
