import {bindSortable} from './input/sortable.js';
import {UNIT_TYPE_LIST} from '../data/units.js';
import {unitName, getLocale} from '../i18n/index.js';
import {escapeHtml} from './format.js';
import {createComponent, getSavedAppearance} from './toolkit/index.js';

/** Composition is a draft until Apply; closing never mutates the army. */
export function openSquadComposition(parent,{toolkit,groups,icons,onApply,onClose}) {
 const ru=getLocale()==='ru',label=(a,b)=>ru?a:b;
 let draft=structuredClone(groups);
 const previousFocus=document.activeElement;
 const backdropInput=new AbortController();
 const overlay=document.createElement('div');overlay.className='modal settings-modal squad-composition';
 const portrait=type=>`<canvas class="squad-portrait" width="80" height="80" data-portrait="${escapeHtml(type)}" aria-hidden="true"></canvas>`;
 overlay.innerHTML=`<section class="modal-window settings-window squad-composition-window" role="dialog" aria-modal="true" aria-labelledby="squad-composition-title" tabindex="-1">
 <header class="squad-composition-heading"><span class="deployment-eyebrow">${label('Подготовка армии','Army preparation')}</span><h2 id="squad-composition-title">${label('Состав отряда','Squad composition')}</h2><div data-close-slot></div></header>
 <div class="squad-composition-body"><div class="squad-composition-library"><h3 class="deployment-section-title">${label('Типы юнитов','Unit types')}</h3><div data-search-slot></div><div class="squad-palette-scrollarea"><div class="squad-palette" id="squad-composition-types"></div><div data-scroll-slot></div></div><p class="squad-search-empty" hidden>${label('Ничего не найдено','No matching units')}</p></div>
 <div class="squad-composition-roster"><h3 class="deployment-section-title">${label('Боевой порядок','Battle order')}</h3><div class="squad-composition-direction">◇ ${label('Фронт','Front')} ◇</div><div class="squad-groups-scrollarea"><div class="squad-composition-groups" id="squad-composition-group-list"></div><div data-groups-scroll-slot></div></div><div class="squad-composition-direction">◇ ${label('Тыл','Rear')} ◇</div></div></div>
 <p class="menu-error" role="alert"></p><footer class="modal-actions"><span class="squad-composition-total"></span><div class="squad-composition-actions" data-actions-slot></div></footer></section>`;
 parent.append(overlay);
 const dialog=overlay.querySelector('[role="dialog"]'),list=overlay.querySelector('.squad-composition-groups'),error=overlay.querySelector('.menu-error');
 function button(caption,attributes={}) {
  const appearance=getSavedAppearance('button');delete appearance.text;
  const fragment=createComponent('button',{appearance:{...appearance,border:{top:6,right:6,bottom:6,left:6}}}),el=fragment.querySelector('button');
  el.replaceChildren();el.textContent=caption;
  for(const [key,value] of Object.entries(attributes))el.setAttribute(key,value);
  return el;
 }
 const closeButton=document.createElement('button');closeButton.type='button';closeButton.className='k-stepper-button squad-composition-close';closeButton.dataset.compose='cancel';closeButton.setAttribute('aria-label',label('Закрыть','Close'));closeButton.textContent='×';
 overlay.querySelector('[data-close-slot]').append(closeButton);
 overlay.querySelector('[data-actions-slot]').append(button(label('Отмена','Cancel'),{'data-compose':'cancel'}),button(label('Готово','Done'),{'data-compose':'apply'}));
 const searchFragment=createComponent('field'),searchField=searchFragment.querySelector('.k-field'),search=searchField.querySelector('input');
 searchField.classList.add('squad-search');searchField.querySelector('[data-k-part="caption"]').remove();
 search.type='search';search.value='';search.placeholder=label('Поиск юнитов','Search units');search.setAttribute('aria-label',search.placeholder);search.removeAttribute('data-k-i18n-value');
 overlay.querySelector('[data-search-slot]').append(searchFragment);
 const types=UNIT_TYPE_LIST.filter(d=>!d.neutral&&!d.archived&&!d.nonRecruitable),palette=overlay.querySelector('.squad-palette');
 palette.innerHTML=types.map(d=>`<button type="button" class="palette-item" data-add="${escapeHtml(d.id)}">${portrait(d.id)}<span class="palette-caption">${escapeHtml(unitName(d.id))}</span><span class="k-stepper-button squad-add-marker" aria-hidden="true">+</span></button>`).join('');
 function paintPortraits(scope){for(const canvas of scope.querySelectorAll('[data-portrait]')){const icon=icons.get(UNIT_TYPE_LIST.findIndex(d=>d.id===canvas.dataset.portrait),72,false,devicePixelRatio||1,true);canvas.getContext('2d').drawImage(icon.canvas,(80-icon.width)/2,4,icon.width,icon.height);}}
 paintPortraits(palette);
 const scrollFragment=createComponent('scroll'),scrollbar=scrollFragment.querySelector('.k-scroll');
 scrollbar.classList.add('squad-palette-scrollbar');scrollbar.setAttribute('aria-orientation','vertical');scrollbar.setAttribute('aria-controls',palette.id);scrollbar.setAttribute('aria-label',label('Прокрутка типов юнитов','Scroll unit types'));scrollbar.removeAttribute('data-k-i18n-label');
 overlay.querySelector('[data-scroll-slot]').replaceWith(scrollFragment);
 const scrollControl=toolkit.get(scrollbar);
 function syncPaletteScroll(){
  const max=Math.max(0,palette.scrollHeight-palette.clientHeight);scrollbar.hidden=max<=1;
  scrollControl.setScrollOptions({min:0,max,value:palette.scrollTop,visibleRatio:palette.scrollHeight?Math.min(1,palette.clientHeight/palette.scrollHeight):1});
  scrollControl.setState(max>1?'default':'disabled');
 }
 palette.addEventListener('scroll',syncPaletteScroll);
 scrollbar.addEventListener('k-change',()=>{palette.scrollTop=Number(scrollControl.getValue());});
 const paletteResize=new ResizeObserver(syncPaletteScroll);paletteResize.observe(palette);syncPaletteScroll();

 const groupsScrollFragment=createComponent('scroll'),groupsScrollbar=groupsScrollFragment.querySelector('.k-scroll');
 groupsScrollbar.classList.add('squad-groups-scrollbar');groupsScrollbar.setAttribute('aria-orientation','vertical');groupsScrollbar.setAttribute('aria-controls',list.id);groupsScrollbar.setAttribute('aria-label',label('Прокрутка групп отряда','Scroll squad groups'));groupsScrollbar.removeAttribute('data-k-i18n-label');
 overlay.querySelector('[data-groups-scroll-slot]').replaceWith(groupsScrollFragment);
 const groupsScrollControl=toolkit.get(groupsScrollbar);
 function syncGroupsScroll(){
  const max=Math.max(0,list.scrollHeight-list.clientHeight);groupsScrollbar.hidden=max<=1;
  groupsScrollControl.setScrollOptions({min:0,max,value:list.scrollTop,visibleRatio:list.scrollHeight?Math.min(1,list.clientHeight/list.scrollHeight):1});
  groupsScrollControl.setState(max>1?'default':'disabled');
 }
 list.addEventListener('scroll',syncGroupsScroll);
 groupsScrollbar.addEventListener('k-change',()=>{list.scrollTop=Number(groupsScrollControl.getValue());});
 const groupsResize=new ResizeObserver(syncGroupsScroll);groupsResize.observe(list);

 // Keep the first forty figures literal, then compress growth continuously.
 // The logarithmic tail never removes figures when the count increases.
 function paintUnits(canvas) {
  const group=draft[Number(canvas.closest('[data-group]').dataset.group)];if(!group)return;
  const symbols=Math.round(group.count<=40?group.count:40+10*Math.log1p((group.count-40)/10));
  canvas.dataset.symbols=symbols;
  const width=canvas.clientWidth,height=canvas.clientHeight,dpr=devicePixelRatio||1;if(!width||!height)return;
  canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);
  const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,height);
  const icon=icons.get(UNIT_TYPE_LIST.findIndex(d=>d.id===group.type),68,false,dpr,true),iconWidth=Math.min(78,icon.width),iconHeight=icon.height*iconWidth/icon.width;
  const step=Math.min(42,(width-iconWidth-8)/Math.max(1,symbols-1));
  for(let i=0;i<symbols;i++){const x=4+i*step,y=(height-iconHeight)/2;ctx.drawImage(icon.canvas,x,y,iconWidth,iconHeight);}
  canvas.parentElement.setAttribute('aria-label',`${unitName(group.type)}: ${group.count}`);
  canvas.parentElement.title=unitName(group.type);
 }
 const previewResize=new ResizeObserver(entries=>{for(const entry of entries)paintUnits(entry.target);});
 function render() {
  sorting.cancel();
  previewResize.disconnect();
  list.innerHTML=draft.map((g,i)=>`<div class="squad-composition-group" data-group="${i}"><div class="squad-group-count"></div><div class="squad-group-figures" tabindex="0" role="group" aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"><canvas class="squad-group-preview" data-type="${escapeHtml(g.type)}" aria-hidden="true"></canvas></div><div class="squad-group-actions preset-card-actions"></div></div>`).join('')||`<div class="squad-composition-empty"><span aria-hidden="true">◇</span><strong>${label('Отряд пока пуст','Your squad is empty')}</strong><p>${label('Добавьте юнитов из списка слева.','Add units from the list on the left.')}</p></div>`;
  for(const [i,row] of [...list.querySelectorAll('[data-group]')].entries()) {
   const countFragment=createComponent('field'),countField=countFragment.querySelector('.k-field'),input=countField.querySelector('input');
   countField.classList.add('squad-count-field');countField.querySelector('[data-k-part="caption"]').remove();
   input.type='number';input.min='1';input.max='10000';input.step='1';input.value=draft[i].count;input.removeAttribute('data-k-i18n-value');input.setAttribute('aria-label',`${unitName(draft[i].type)} · ${label('Численность','Count')}`);
   const countBox=row.querySelector('.squad-group-count');
   for(const step of [-1,1]){const adjust=document.createElement('button');adjust.type='button';adjust.className='k-stepper-button';adjust.dataset.countStep=step;adjust.textContent=step<0?'−1':'+1';adjust.setAttribute('aria-label',label(step<0?'Уменьшить на 1':'Увеличить на 1',step<0?'Decrease by 1':'Increase by 1'));countBox.append(adjust);}
   countBox.insertBefore(countFragment,countBox.lastElementChild);
   const remove=document.createElement('button');remove.type='button';remove.className='deployment-danger';remove.dataset.remove=i;remove.setAttribute('aria-label',label('Удалить группу','Remove group'));
   remove.innerHTML='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 10v8m4-8v8"/></svg>';
   row.querySelector('.squad-group-actions').append(remove);
   previewResize.observe(row.querySelector('.squad-group-preview'));
  }
  for(const canvas of list.querySelectorAll('.squad-group-preview'))paintUnits(canvas);toolkit.refresh();total();syncGroupsScroll();
 }
 function total(){const invalid=[...list.querySelectorAll('input[type="number"]')].some(input=>!input.value||!input.validity.valid);const count=draft.reduce((n,g)=>n+g.count,0);overlay.querySelector('.squad-composition-total').innerHTML=`<strong>${count.toLocaleString(ru?'ru':'en')}</strong><span>${label('бойцов в отряде','units in squad')}</span>`;overlay.querySelector('[data-compose="apply"]').disabled=invalid||!count||count>10000;}
 function dispose(){backdropInput.abort();sorting.dispose();previewResize.disconnect();paletteResize.disconnect();groupsResize.disconnect();overlay.remove();toolkit.refresh();}
 function close(){dispose();previousFocus?.focus();onClose();}
 function move(from,to){const [g]=draft.splice(from,1);draft.splice(to,0,g);render();}
 document.addEventListener('mousedown',e=>{if(!dialog.contains(e.target))e.preventDefault();},{capture:true,signal:backdropInput.signal});
 overlay.addEventListener('click',e=>{
  const el=e.target.closest('button');if(!el)return;
  error.textContent='';
  if(el.dataset.add){const existing=draft.find(g=>g.type===el.dataset.add);if(existing)existing.count=Math.min(10000,existing.count+1);else draft.push({type:el.dataset.add,count:1});render();return;}
  const row=el.closest('[data-group]'),i=Number(row?.dataset.group);
  if(el.dataset.countStep){const input=row.querySelector('input[type="number"]'),base=input.value&&input.validity.valid?Number(input.value):draft[i].count;input.value=String(Math.max(1,Math.min(10000,base+Number(el.dataset.countStep))));updateCount(row,input.value);return;}
  if(el.dataset.remove!==undefined){draft.splice(i,1);render();}
  if(el.dataset.compose==='cancel')close();
  if(el.dataset.compose==='apply'){try{const message=onApply(structuredClone(draft));if(message)error.textContent=message;else close();}catch(err){error.textContent=err.message;}}
 });
 function updateCount(row,value){
  const count=Number(value);if(Number.isInteger(count)&&count>=1&&count<=10000){draft[Number(row.dataset.group)].count=count;error.textContent='';}else error.textContent=label('Численность: целое число от 1 до 10 000.','Count must be an integer from 1 to 10,000.');
  paintUnits(row.querySelector('.squad-group-preview'));
  total();overlay.querySelector('[data-compose="apply"]').disabled ||= !!error.textContent;
 }
 overlay.addEventListener('k-change',e=>e.stopPropagation());
 overlay.addEventListener('input',e=>{
  if(e.target===search){const query=e.target.value.trim().toLocaleLowerCase();for(const el of palette.children)el.hidden=!el.textContent.toLocaleLowerCase().includes(query);overlay.querySelector('.squad-search-empty').hidden=[...palette.children].some(el=>!el.hidden);syncPaletteScroll();return;}
  const row=e.target.closest('[data-group]');if(row&&e.target.type==='number')updateCount(row,e.target.value);
 });
 const sorting=bindSortable({
  list,layer:overlay,itemSelector:'[data-group]',
  itemFromTarget:target=>target.closest('.squad-group-figures')?.closest('[data-group]'),
  ghostClass:'squad-group-drag-ghost',sortingClass:'squad-group-reordering',
  onReorder:(_row,from,to)=>move(from,to),
 });
 overlay.addEventListener('keydown',e=>{
  e.stopPropagation();if(e.key==='Escape'){e.preventDefault();close();return;}
  const row=e.target.closest('[data-group]');if(row&&e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();const from=Number(row.dataset.group),to=from+(e.key==='ArrowUp'?-1:1);if(to>=0&&to<draft.length){move(from,to);list.children[to].querySelector('.squad-group-figures').focus();}}
  if(e.key==='Tab'){const focusable=[...dialog.querySelectorAll('button:not(:disabled),input')].filter(el=>!el.closest('[hidden]'));const first=focusable[0],last=focusable.at(-1);if(e.shiftKey&&(document.activeElement===first||document.activeElement===dialog)){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}
 });
 render();dialog.focus();
 return {dispose};
}
