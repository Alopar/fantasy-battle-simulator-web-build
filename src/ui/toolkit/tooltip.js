let nextTooltipId = 0;

/** Shared placement for component previews and in-game contextual hints. */
export function positionTooltip(bubble, anchor, tipPoint = null) {
   const x=tipPoint?.x??(anchor.left+anchor.width/2),y=tipPoint?.y??anchor.bottom;
   const viewport=window.visualViewport;
   const left=viewport?.offsetLeft??0,top=viewport?.offsetTop??0;
   const right=left+(viewport?.width??document.documentElement.clientWidth);
   const bottom=top+(viewport?.height??document.documentElement.clientHeight);
   const margin=8,gap=30,w=bubble.offsetWidth,h=bubble.offsetHeight;
   let px=x-w/2,py=y+gap,placement='bottom';
   if(py+h>bottom-margin) {
    const above=(tipPoint?.y??anchor.top)-gap-h;
    if(above>=top+margin) {py=above;placement='top';}
    else {const fitsRight=x+gap+w<=right-margin;px=fitsRight?x+gap:x-gap-w;py=y-h/2;placement=fitsRight?'right':'left';}
   }
   bubble.style.left=`${Math.max(left+margin,Math.min(px,right-margin-w))}px`;
   bubble.style.top=`${Math.max(top+margin,Math.min(py,bottom-margin-h))}px`;
   bubble.dataset.placement=placement;
}

/** Delegation also covers controls created after the screen has mounted. */
export function bindSystemTooltips(root) {
 const abort = new AbortController();
 const on = (target, type, fn, capture = false) => target.addEventListener(type, fn, {signal:abort.signal,capture});
 const host = document.createElement('div');
 host.className = 'k-tip';
 const bubble = document.createElement('div');
 bubble.className = 'k-tip-bubble';
 bubble.id = `k-system-tooltip-${++nextTooltipId}`;
 bubble.setAttribute('role','tooltip');
 bubble.setAttribute('popover','manual');
 host.append(bubble);
 let active = null, point = null, hovered = null;
 const targetOf = target => target instanceof Element ? target.closest('[data-tooltip]') : null;
 function close() {
  if(active) {
   const ids=(active.getAttribute('aria-describedby')||'').split(/\s+/).filter(id=>id && id!==bubble.id);
   if(ids.length)active.setAttribute('aria-describedby',ids.join(' '));else active.removeAttribute('aria-describedby');
  }
  active=null;
  host.dataset.kState='closed';
  if(bubble.matches(':popover-open'))bubble.hidePopover();
 }
 function update() {
  if(!active)return;
  if(!root.contains(active)||!active.getClientRects().length||!active.dataset.tooltip || (document.querySelector('dialog[open]') && !active.closest('dialog[open]'))) {close();return;}
  if(bubble.textContent!==active.dataset.tooltip)bubble.textContent=active.dataset.tooltip;
  positionTooltip(bubble,active.getBoundingClientRect(),point);
 }
 function show(target, cursor) {
  if(!target || !root.contains(target) || !target.dataset.tooltip)return;
  if(active!==target) {
   close();active=target;
   const ids=(active.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean);
   active.setAttribute('aria-describedby',[...ids,bubble.id].join(' '));
  }
  point=cursor;
  if(!host.isConnected)root.append(host);
  host.dataset.kState='open';
  if(bubble.showPopover && !bubble.matches(':popover-open'))bubble.showPopover();
  update();
 }
 on(root,'pointerover',event=>{
  if(event.pointerType==='touch')return;
  hovered=targetOf(event.target);show(hovered,{x:event.clientX,y:event.clientY});
 });
 on(root,'pointermove',event=>{
  if(active && hovered===active) {point={x:event.clientX,y:event.clientY};update();}
 });
 on(root,'pointerout',event=>{
  const next=targetOf(event.relatedTarget);
  if(next===hovered)return;
  hovered=next;
  if(active && next!==active)close();
 });
 on(root,'focusin',event=>show(targetOf(event.target),null));
 on(root,'focusout',()=>{if(!hovered)close();});
 on(document,'keydown',event=>{if(event.key==='Escape')close();});
 on(document,'pointerdown',close);
 on(document,'click',close);
 on(document,'scroll',close,true);
 on(window,'resize',close);
 on(window,'blur',close);
 const observer = new MutationObserver(update);
 observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['data-tooltip','hidden','open']});
 return () => {abort.abort();observer.disconnect();close();host.remove();};
}
