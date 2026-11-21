import { positionTooltip as positionTooltipBubble, bindSystemTooltips } from './tooltip.js';
import { normalizeScroll } from './scroll-model.js';
import { SLICES, assetUrl } from './catalog.js';
import { normalizeBorder, hasExtra, paintCanvas } from './slice-model.js';
import { bindLocale, t } from '../../i18n/index.js';
const mounts = new WeakMap();
/**
 * @typedef {object} ToolkitController
 * @property {() => string|number} getValue Text, number, checkbox state or zero-based selection index.
 * @property {(value:string|number|boolean) => void} setValue Silent programmatic update.
 * @property {() => string} getState
 * @property {(state:string) => void} setState Silent update; popup open/closed also manages focus.
 * @property {() => object} getScrollOptions Scrollbar configuration.
 * @property {(options:object) => void} setScrollOptions Silent scrollbar orientation/range/visibleRatio/value update.
 * @property {() => void} dispose
 */
/** Mount components in a container. Idempotent for the same root.
 * @param {HTMLElement} root
 * @returns {{get:(el:HTMLElement)=>ToolkitController|undefined, refresh:()=>void, dispose:()=>void}}
 */
export function mountToolkit(root) {
 if (mounts.has(root)) return mounts.get(root);
 let disposed = false;
 const addedClass = !root.classList.contains('k-toolkit');
 root.classList.add('k-toolkit');
 const instances = new Map();
 const abort = new AbortController();
 const on = (target, type, fn) => target.addEventListener(type, fn, { signal: abort.signal });
const SLICE_QUERY = '.k-btn, .k-panel, .k-upright, .k-sprite, .k-slider-input';
const SLICE_SIDES = ['top', 'right', 'bottom', 'left'];

function assetFromImage(value) {
	const match = value.match(/assets\/ui\/toolkit\/([^/)"'\s]+)/);
	if (!match) return '';
	try {
		return decodeURIComponent(match[1]);
	} catch {
		return match[1];
	}
}

const spriteImages = new Map();
const sliceObserver = new ResizeObserver((entries) => {
	for (const entry of entries) {
		if (entry.target instanceof Element) redrawSlice(entry.target);
	}
});

function sliceCanvasOf(el) {
	for (const child of el.children) {
		if (child.classList.contains('k-slice-canvas')) return child;
	}
	return null;
}

function loadSprite(file) {
	let slot = spriteImages.get(file);
	if (slot) return slot;
	const img = new Image();
	slot = { img, ready: false };
	img.onerror = () => { if (!disposed) root.dispatchEvent(new CustomEvent('k-error', { detail: { file, message: 'Image failed to load' } })); };
	img.onload = () => {
        if (disposed) return;
		slot.ready = true;
		for (const el of [root, ...root.querySelectorAll('.k-sliced')]) {
			if (el instanceof HTMLElement && el.dataset.kSliceFile === file) redrawSlice(el);
		}
	};
	img.src = assetUrl(file);
	spriteImages.set(file, slot);
	return slot;
}

function clearMulti(el) {
	if (!el.classList.contains('k-sliced')) return;
	el.classList.remove('k-sliced');
	delete el.dataset.kSliceFile;
	delete el.dataset.kSlicePos;
	sliceCanvasOf(el)?.remove();
	sliceObserver.unobserve(el);
}

function redrawSlice(el) {
	const file = el.dataset.kSliceFile;
	const slot = file ? spriteImages.get(file) : null;
	const canvas = sliceCanvasOf(el);
	if (!file || !canvas || !el.isConnected) return;
	if (!slot?.ready) {
		const ctx = canvas.getContext('2d');
		ctx?.clearRect(0, 0, canvas.width, canvas.height);
		return;
	}
	const width = el.offsetWidth;
	const height = el.offsetHeight;
	if (width < 1 || height < 1) return;
	const style = getComputedStyle(el);
	canvas.style.left = `-${style.borderLeftWidth}`;
	canvas.style.top = `-${style.borderTopWidth}`;
	canvas.style.width = `${width}px`;
	canvas.style.height = `${height}px`;
	paintCanvas(canvas, slot.img, normalizeBorder(SLICES[file]), width, height);
}

function mountMulti(el, file) {
	el.classList.add('k-sliced');
	el.dataset.kSliceFile = file;
	if (getComputedStyle(el).position === 'static') el.dataset.kSlicePos = 'rel';
	else delete el.dataset.kSlicePos;
	if (!sliceCanvasOf(el)) {
		const canvas = document.createElement('canvas');
		canvas.className = 'k-slice-canvas';
		canvas.setAttribute('aria-hidden', 'true');
		el.prepend(canvas);
		sliceObserver.observe(el);
	}
	loadSprite(file);
	redrawSlice(el);
}

function paintSlice(el) {
	const file = assetFromImage(getComputedStyle(el).getPropertyValue('--k-image'));
	const raw = SLICES[file];
	const border = raw ? normalizeBorder(raw) : null;
	for (const side of SLICE_SIDES) {
		if (border) el.style.setProperty(`--k-slice-${side}`, String(border[side]));
		else el.style.removeProperty(`--k-slice-${side}`);
	}
	if (!border || !hasExtra(border) || el.matches('.k-slider-input')) {
		clearMulti(el);
		return;
	}
	mountMulti(el, file);
}

function paintSlices(scope = root) {
	const list = [];
	if (scope instanceof Element && scope.matches(SLICE_QUERY)) list.push(scope);
	list.push(...scope.querySelectorAll(SLICE_QUERY));
	for (const el of list) paintSlice(el);
}

 const owner = (el) => el?.closest('[data-k-id]');
 function setup(el) {
  const kind = el.dataset.kId;
  const parts = (name) => [...el.querySelectorAll(`[data-k-part="${name}"]`)].filter((p) => owner(p) === el);
  const part = (name) => parts(name)[0];
  const local = new AbortController();
  const listen = (target, type, fn) => target?.addEventListener(type, fn, { signal: local.signal });
  let drag = null;
  let tipPoint = null;
  const resize = new ResizeObserver(() => layout());
  const input = part('input') || part('control');
  const options = () => parts('option');
  const enabled = () => options().filter((p) => !p.disabled && p.getAttribute('aria-disabled') !== 'true');
  let menuScroll=null;
  if(kind==='dropdown'){
   menuScroll=document.createElement('div');menuScroll.className='k-scroll k-dropdown-scroll';menuScroll.dataset.kId='scroll';menuScroll.setAttribute('role','scrollbar');menuScroll.tabIndex=0;
   menuScroll.setAttribute('aria-label',t('toolkit.scroll.label'));menuScroll.setAttribute('aria-orientation','vertical');menuScroll.setAttribute('aria-valuemin','0');menuScroll.setAttribute('aria-valuemax','0');menuScroll.setAttribute('aria-valuenow','0');menuScroll.dataset.kVisibleRatio='1';menuScroll.hidden=true;
   menuScroll.innerHTML='<div class="k-scroll-track" data-k-part="track"><div class="k-scroll-thumb" data-k-part="thumb"></div></div>';el.append(menuScroll);
   listen(part('menu'),'scroll',()=>layout());resize.observe(part('menu'));
   listen(menuScroll,'k-change',event=>{event.stopPropagation();part('menu').scrollTop=Number(event.detail.value);});
  }

  function notify(type, extra = {}) {
   el.dispatchEvent(new CustomEvent(type, { bubbles: true, detail: { component: kind, value: getValue(), state: getState(), ...extra } }));
  }
  function getState() {
   if (el.disabled) return 'disabled';
   return el.dataset.kState || 'default';
  }
  function getValue() {
   if (kind === 'checkbox') return el.getAttribute('aria-checked') === 'true' ? 'checked' : 'empty';
   if (kind === 'scroll') return scrollOptions().value;
   if (kind === 'progress') return Number(el.getAttribute('aria-valuenow') || 0) / 100;
   if (input) return ['stepper','slider'].includes(kind) ? Number(input.value) : input.value;
   return options().findIndex((p) => p.getAttribute(kind === 'choice' ? 'aria-checked' : 'aria-selected') === 'true');
  }
  function setState(state) {
   if (kind === 'checkbox' && ['empty','checked','cross'].includes(state)) {
    const checked = state === 'checked'; el.dataset.kState = checked ? 'checked' : 'empty'; el.setAttribute('aria-checked',String(checked)); return;
   }
   if ('disabled' in el && ['disabled','default'].includes(state)) el.disabled = state === 'disabled';
   if (['button','icon-button'].includes(kind) && ['on','off'].includes(state)) el.setAttribute('aria-pressed',String(state === 'on'));
   el.dataset.kState = state;
   if(kind==='scroll') {el.setAttribute('aria-disabled',String(state==='disabled'));if(state==='disabled')drag=null;}
   const open = state === 'open';
   if (kind === 'tooltip') {
    const bubble = part('bubble');
    if (bubble?.showPopover) {
     if (open && !bubble.matches(':popover-open')) bubble.showPopover();
     else if (!open && bubble.matches(':popover-open')) bubble.hidePopover();
    }
    if (open) positionTooltip();
   }
   if (kind === 'dropdown') { part('menu').hidden = !open; part('trigger').setAttribute('aria-expanded', String(open)); layout(); }
  }

  function setValue(value) {
   if (kind === 'checkbox') { setState(value === true ? 'checked' : value === false ? 'empty' : value); return; }
   if (kind === 'scroll') { setScrollOptions({value}); return; }
   if (kind === 'progress') {
    const number = Number(value); const v = Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : 0;
    el.style.setProperty('--k-value', String(v)); el.setAttribute('role','progressbar');
    el.setAttribute('aria-label', el.getAttribute('aria-label') || 'Progress');
    el.setAttribute('aria-valuemin','0'); el.setAttribute('aria-valuemax','100'); el.setAttribute('aria-valuenow',String(v * 100)); return;
   }
   if (input) {
    input.value = String(value);
    if (kind === 'stepper') {
     let n = Number(input.value); if (!Number.isFinite(n)) n = input.min !== '' ? Number(input.min) : 0;
     if (input.min !== '') n = Math.max(n, Number(input.min));
     if (input.max !== '') n = Math.min(n, Number(input.max));
     input.value = String(n);
    }
    if (kind === 'slider') {
     const min = Number(input.min || 0), max = Number(input.max || 100), n = Number(input.value);
     input.style.setProperty('--p', `${max > min ? (n-min)/(max-min)*100 : 0}%`);
     input.style.setProperty('--k-ratio', String(max > min ? (n-min)/(max-min) : 0));
     el.style.setProperty('--k-ratio', String(max > min ? (n-min)/(max-min) : 0));
     if (part('value')) part('value').textContent = input.value;
    }
    return;
   }
   const all = options(), index = Number(value);
   if (!all[index] || all[index].disabled) return;
   all.forEach((p,i) => {
    const selected = i === index;
    p.setAttribute(kind === 'choice' ? 'aria-checked' : 'aria-selected', String(selected));
    if (kind === 'choice') p.dataset.kState = selected ? 'checked' : 'empty';
    if (['choice','dropdown'].includes(kind)) p.tabIndex = selected ? 0 : -1;
    const mark = p.querySelector('[data-k-part="mark"]'); if (mark) mark.dataset.kState = selected ? 'checked' : 'empty';
   });
   if (kind === 'dropdown') part('trigger').textContent = all[index].textContent;
  }
  function scrollOptions() {
   return normalizeScroll({orientation:el.getAttribute('aria-orientation'),min:el.getAttribute('aria-valuemin')??0,max:el.getAttribute('aria-valuemax')??100,value:el.getAttribute('aria-valuenow')??0,visibleRatio:el.dataset.kVisibleRatio??.25});
  }
  function setScrollOptions(options) {
   if(kind!=='scroll')return;
   const config=normalizeScroll({...scrollOptions(),...options});
   for(const [key,value] of Object.entries({'aria-orientation':config.orientation,'aria-valuemin':config.min,'aria-valuemax':config.max,'aria-valuenow':config.value,'data-k-visible-ratio':config.visibleRatio})) if(el.getAttribute(key)!==String(value))el.setAttribute(key,String(value));
   layout();
  }
  function positionTooltip() {
   const bubble=part('bubble');if(!bubble)return;
   const anchor=(part('trigger')||el).getBoundingClientRect();
   positionTooltipBubble(bubble,anchor,tipPoint);
  }
  function layout() {
   if(kind==='dropdown'&&menuScroll){
    const menu=part('menu'),max=Math.max(0,menu.scrollHeight-menu.clientHeight),control=instances.get(menuScroll);
    menuScroll.hidden=menu.hidden||max<=1;
    menuScroll.style.height=`${Math.max(0,menu.clientHeight-12)}px`;
    if(control)control.setScrollOptions({min:0,max,value:menu.scrollTop,visibleRatio:menu.scrollHeight?Math.min(1,menu.clientHeight/menu.scrollHeight):1});
   }

   if(kind==='tooltip' && getState()==='open')positionTooltip();
   if(kind!=='scroll')return;
   const track=part('track'),thumb=part('thumb');if(!track||!thumb)return;
   const config=scrollOptions(),vertical=config.orientation==='vertical',length=vertical?track.clientHeight:track.clientWidth;
   const size=Math.min(length,Math.max(24,length*(config.max===config.min?1:config.visibleRatio)));
   const ratio=config.max>config.min && config.visibleRatio<1 ? (config.value-config.min)/(config.max-config.min):0;
   thumb.style.width=vertical?'100%':`${size}px`;thumb.style.height=vertical?`${size}px`:'100%';
   thumb.style.transform=`translate${vertical?'Y':'X'}(${ratio*(length-size)}px)`;
  }
  listen(el,'click',(event) => {
   if (owner(event.target) !== el || event.target.closest(':disabled,[aria-disabled="true"]')) return;
   const p = event.target.closest('[data-k-part="option"]') || event.target.closest('[data-k-part]'), name = p?.dataset.kPart;
   if (kind === 'checkbox') setValue(getValue() !== 'checked');
   else if (options().includes(p)) { setValue(options().indexOf(p)); if (kind === 'dropdown') { setState('closed'); part('trigger').focus(); } }
   else if (kind === 'dropdown' && name === 'trigger') setState(getState() === 'open' ? 'closed' : 'open');
   else if (kind === 'stepper' && ['inc','dec'].includes(name)) {
    const step = Number(p.dataset.kStep || input.step || 1); setValue(Number((Number(input.value) + (name === 'inc' ? 1 : -1)*(Number.isFinite(step) && step > 0 ? step : 1)).toPrecision(12)));
   }
   notify('k-action', { action: name || 'activate' });
   if (['checkbox','choice','dropdown','stepper'].includes(kind)) notify('k-change');
  });
  listen(el,'keydown',(event) => {
   if (event.defaultPrevented || owner(event.target) !== el) return;
   if (event.key === 'Escape' && kind === 'dropdown') { event.preventDefault(); event.stopPropagation(); setState('closed'); part('trigger').focus(); return; }
   if (!['choice','dropdown'].includes(kind) || !['ArrowRight','ArrowLeft','ArrowUp','ArrowDown','Home','End'].includes(event.key)) return;
   const all = enabled(); if (!all.length) return; event.preventDefault();
   let i = all.indexOf(document.activeElement);
   if (i < 0) i = all.indexOf(options()[getValue()]);
   i = event.key === 'Home' ? 0 : event.key === 'End' ? all.length-1 : (i + (['ArrowLeft','ArrowUp'].includes(event.key) ? -1 : 1) + all.length)%all.length;
   if (kind === 'dropdown') setState('open');
   setValue(options().indexOf(all[i])); all[i].focus(); notify('k-change');
  });
  if (input) {
   listen(input,'input',() => { setValue(input.value); notify('k-change'); });
   listen(input,'change',() => { setValue(input.value); });
   setValue(input.value);
  }
  if (kind === 'checkbox') setState(getValue());
  if (kind === 'tooltip') {
   const bubble=part('bubble');
   if(bubble) {bubble.setAttribute('popover','manual');resize.observe(bubble);}
   let hovering=false;
   const follow=event=>{if(event.pointerType==='touch')return;hovering=true;tipPoint={x:event.clientX,y:event.clientY};if(getState()!=='open')setState('open');else positionTooltip();};
   listen(el,'pointerenter',follow);
   listen(el,'pointermove',follow);
   listen(el,'pointerleave',()=>{hovering=false;tipPoint=null;if(!el.contains(document.activeElement))setState('closed');else positionTooltip();});
   listen(el,'focusin',()=>{if(!hovering)tipPoint=null;setState('open');});
   listen(el,'focusout',event=>{if(!el.contains(event.relatedTarget)&&!hovering)setState('closed');});
   listen(el,'keydown',event=>{if(event.key==='Escape')setState('closed');});
   listen(window,'resize',()=>{if(getState()==='open')positionTooltip();});
   listen(document,'scroll',()=>{if(getState()==='open')positionTooltip();});
   if(window.visualViewport) {listen(window.visualViewport,'resize',()=>layout());listen(window.visualViewport,'scroll',()=>layout());}
   setState(el.dataset.kState==='open'?'open':'closed');
  }
  if (kind === 'progress') setValue(Number(el.style.getPropertyValue('--k-value') || 0));
  if (options().length) setValue(Math.max(0,getValue()));
  if (kind === 'scroll') {
   const track=part('track'),thumb=part('thumb');
   const blocked=()=>el.dataset.kState==='disabled'||el.getAttribute('aria-disabled')==='true';
   const changeValue=value=>{const before=getValue();setValue(value);if(getValue()!==before)notify('k-change');};
   const geometry=()=>{const c=scrollOptions(),vertical=c.orientation==='vertical',rect=track.getBoundingClientRect(),grip=thumb.getBoundingClientRect();return {c,vertical,start:vertical?rect.top:rect.left,size:vertical?grip.height:grip.width,travel:vertical?rect.height-grip.height:rect.width-grip.width};};
   if(track&&thumb) {
    resize.observe(track);
    listen(thumb,'pointerdown',event=>{
     if(event.button!==0||blocked())return;event.preventDefault();el.focus();
     const g=geometry();if(g.travel<=0||g.c.visibleRatio>=1)return;
     drag={id:event.pointerId,coordinate:g.vertical?event.clientY:event.clientX,value:getValue()};thumb.setPointerCapture(event.pointerId);
    });
    listen(thumb,'pointermove',event=>{
     if(!drag||drag.id!==event.pointerId||blocked())return;
     const g=geometry();if(g.travel>0)changeValue(drag.value+((g.vertical?event.clientY:event.clientX)-drag.coordinate)/g.travel*(g.c.max-g.c.min));
    });
    for(const name of ['pointerup','pointercancel','lostpointercapture'])listen(thumb,name,()=>{drag=null;});
    listen(track,'pointerdown',event=>{
     if(event.button!==0||blocked()||thumb.contains(event.target))return;event.preventDefault();el.focus();
     const g=geometry();if(g.travel>0&&g.c.visibleRatio<1)changeValue(((g.vertical?event.clientY:event.clientX)-g.start-g.size/2)/g.travel*(g.c.max-g.c.min)+g.c.min);
    });
    listen(el,'keydown',event=>{
     if(blocked())return;const c=scrollOptions(),vertical=c.orientation==='vertical';
     const minus=vertical?'ArrowUp':'ArrowLeft',plus=vertical?'ArrowDown':'ArrowRight';
     if(![minus,plus,'Home','End','PageUp','PageDown'].includes(event.key))return;
     event.preventDefault();if(c.visibleRatio>=1)return;
     const step=(c.max-c.min)/100,page=(c.max-c.min)*Math.max(.01,c.visibleRatio/Math.max(.01,1-c.visibleRatio));
     changeValue(event.key==='Home'?c.min:event.key==='End'?c.max:c.value+(event.key===minus?-step:event.key===plus?step:event.key==='PageUp'?-page:page));
    });
    setScrollOptions({});
   }
  }
  return { getValue, getState, setValue, setState, getScrollOptions:scrollOptions, setScrollOptions, layout, dispose() { if(kind==='tooltip' && part('bubble')?.matches(':popover-open'))part('bubble').hidePopover(); local.abort(); resize.disconnect(); menuScroll?.remove(); } };
 }
 function refresh() {
  if (disposed) return;
  for (const [el,controller] of instances) if (!root.contains(el) && el !== root) { controller.dispose(); instances.delete(el); }
  const elements = [...root.querySelectorAll('[data-k-id]')]; if (root.matches('[data-k-id]')) elements.unshift(root);
  for (const el of elements) if (!instances.has(el)) instances.set(el,setup(el));
  for (const controller of instances.values()) controller.layout();
  paintSlices();
  for (const el of observedSlices) if (!root.contains(el)) { clearMulti(el); observedSlices.delete(el); }
 }
 const observedSlices = new Set();
 const originalObserve = sliceObserver.observe.bind(sliceObserver);
 sliceObserver.observe = (el) => { observedSlices.add(el); originalObserve(el); };
 let queued = false;
 const observer = new MutationObserver((records) => {
  // Ignore canvas insertion and text-only readout updates produced by this runtime.
  const relevant = records.some((r) => r.type === 'attributes' || [...r.addedNodes,...r.removedNodes].some((n) => n.nodeType === 1 && !n.classList.contains('k-slice-canvas')));
  if (!relevant || queued) return;
  queued=true; queueMicrotask(() => { queued=false; refresh(); });
 });
 observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['data-k-variant','data-k-state','aria-orientation','data-k-visible-ratio','aria-valuemin','aria-valuemax']});
 on(document,'pointerdown',(e) => { for (const [el,c] of instances) if(el.dataset.kId === 'dropdown' && !el.contains(e.target) && c.getState() === 'open') c.setState('closed'); });
 const unbindTooltips = bindSystemTooltips(root);
 const unbindLocale = bindLocale(root, () => {
  for (const el of root.querySelectorAll('[data-k-i18n-label]')) el.setAttribute('aria-label',t(el.dataset.kI18nLabel));
  for (const [el,c] of instances) if (el.dataset.kId === 'dropdown') c.setValue(c.getValue());
 });
 const api = { get: (el) => { if (!instances.has(el)) refresh(); return instances.get(el); }, refresh, dispose() {
  if (disposed) return; disposed=true; observer.disconnect(); abort.abort(); unbindLocale(); unbindTooltips();
  for (const c of instances.values()) c.dispose(); instances.clear(); sliceObserver.disconnect();
  for (const el of observedSlices) clearMulti(el); observedSlices.clear();
  for (const slot of spriteImages.values()) { slot.img.onload=null; slot.img.onerror=null; } spriteImages.clear();
  if (addedClass) root.classList.remove('k-toolkit'); mounts.delete(root);
 } };
 mounts.set(root,api); refresh(); return api;
}
export { createComponent, COMPONENTS, findComponent, assetUrl, getComponentSkins, getDefaultAppearance, getSavedAppearance, applyComponentAppearance } from './catalog.js';
