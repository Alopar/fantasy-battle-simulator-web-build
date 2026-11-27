import {openSquadComposition} from './squadComposition.js';
import {SQUAD_ORDERS, TARGET_PRIORITIES, SPELL_PRIORITIES, squadOrder} from '../core/orders.js';
import {BATTLE_ZONES} from '../core/battle-zones.js';
import {stageScale} from './stage.js';
import {bindDeploymentField} from './input/deploymentField.js';
import {pointerPoint} from './input/pointers.js';
/** Formation-based army editor. All mutations are validated before entering history. */
import {normalizeArmy, armyToJson, armyDeployment, formationLayout, squadGroups, squadSize, squadHasShooters, squadHasCasters, squadSupportsOrder, entityId, ARMY_FORMATIONS} from '../core/army.js';
import {UNIT_TYPE_LIST, footprintOf} from '../data/units.js';
import {unitName, t, getLocale} from '../i18n/index.js';
import {escapeHtml} from './format.js';
import {createDeploymentIcons} from './deploymentIcons.js';
import {mountBattlePlanEditor} from './battlePlanEditor.js';
import {createComponent, mountToolkit, applyComponentAppearance, getSavedAppearance} from './toolkit/index.js';

export function createEditor(container,{preset,onSave,onBack}) {
 const ru=getLocale()==='ru', label=(a,b)=>ru?a:b;
 if(preset.officers?.length)console.warn('Discarding unsupported independent officers',preset.officers);
 let army=normalizeArmy({...preset,officers:[]}), selected=null, placing=null, hover=null, zoom=7, panX=0, panY=0, viewSize=null, drag=null, editGroup=null;
 let draftGroups=[{type:'warrior',count:60}], composition=null;
 const undo=[],redo=[], icons=createDeploymentIcons();
 const formationNames={block:label('Квадрат','Square'),'block-front':label('Блок фронт','Front block'),'block-flank':label('Блок фланг','Flank block'),line:label('Линия','Line'),'double-line':label('Двойная линия','Double line'),'triple-line':label('Тройная линия','Triple line')};
 const orderNames={attack:label('Атаковать','Attack'),'hold-3':label('Стоять 3 хода','Hold 3 turns'),'hold-5':label('Стоять 5 ходов','Hold 5 turns'),'hold-10':label('Стоять 10 ходов','Hold 10 turns'),'stand-shoot':label('Стоять и стрелять','Stand and shoot'),'advance-shoot':label('Держать дистанцию и стрелять','Keep distance and shoot'),'stand-cast':label('Стоять и колдовать','Stand and cast'),'advance-cast':label('Держать дистанцию и колдовать','Keep distance and cast')};
 const priorityNames={nearest:label('Ближайшие','Nearest'),infantry:label('Пехота','Infantry'),cavalry:label('Кавалерия','Cavalry'),ranged:label('Стрелки','Ranged'),large:label('Крупные цели (колоссы/титаны)','Large targets (colossi/titans)')};
 const spellPriorityNames={standard:label('Стандартный выбор','Standard selection'),defensive:label('Защитные заклинания','Defensive spells'),offensive:label('Атакующие заклинания','Offensive spells'),summoning:label('Вызывающие заклинания','Summoning spells')};
 const zoneNames={front:label('Фронт','Front'),center:label('Центр','Center'),rear:label('Тыл','Rear')};
 Object.assign(orderNames,{'breakthrough-front':label('Прорыв к фронту','Breakthrough — front'),'breakthrough-center':label('Прорыв в центр','Breakthrough — center'),'breakthrough-rear':label('Прорыв в тыл','Breakthrough — rear')});
 const root=document.createElement('section'); root.className='editor deployment-ui k-toolkit squad-editor';
 const portrait=type=>`<canvas class="squad-portrait" data-portrait="${escapeHtml(type)}" width="80" height="80" aria-hidden="true"></canvas>`;
 root.innerHTML=`<header class="deployment-header"><button class="k-action" data-action="back">${t('editor.back')}</button><div class="deployment-heading"><span class="deployment-eyebrow">${label('Подготовка армии','Army preparation')}</span><label class="editor-field editor-name"><input name="name" maxlength="80" aria-label="${t('editor.name')}" value="${escapeHtml(army.name)}"></label></div><div class="squad-total"></div><button class="k-btn deployment-primary" data-k-id="button" data-action="save">${t('editor.save')}</button></header>
 <div class="squad-editor-body">
 <aside class="squad-library"><div class="squad-roster"><h3 class="deployment-section-title">${label('Состав армии','Army roster')} <span class="squad-roster-count"></span></h3><div class="squad-list"><div class="squad-list-entries"></div><div class="preset-create-slot squad-create-slot"><button type="button" data-action="new" aria-label="${label('Новый отряд','New squad')}" title="${label('Новый отряд','New squad')}">+</button></div></div></div><input type="hidden" name="type" value="warrior"></aside>
 <div class="squad-workspace"><div class="deployment-toolbar"><span class="deployment-section-title">${label('Расстановка','Deployment')}</span><div class="edit-actions"><button class="k-action" data-action="undo" title="${label('Отменить','Undo')} · Ctrl+Z" aria-label="${label('Отменить','Undo')}">↶</button><button class="k-action" data-action="redo" title="${label('Вернуть','Redo')} · Ctrl+Y" aria-label="${label('Вернуть','Redo')}">↷</button></div><div class="zoom-group"><button class="k-action" data-action="zoom-out" aria-label="${label('Отдалить','Zoom out')}">−</button><span class="zoom-value"></span><button class="k-action" data-action="zoom-in" aria-label="${label('Приблизить','Zoom in')}">＋</button><button class="k-action" data-action="fit">${label('Всё поле','Fit field')}</button></div></div>
 <div class="squad-stage"><canvas tabindex="0" aria-label="${label('Поле армии','Army field')}"></canvas><div class="squad-placement-bar" hidden><span class="squad-mode" role="status"></span><button class="k-action" data-action="cancel" hidden>${label('Отменить','Cancel')} <kbd>Esc</kbd></button></div></div><section class="battle-plan"></section></div>
 <aside class="squad-details"><div class="squad-inspector"><header class="squad-inspector-header"><h3 class="deployment-section-title squad-inspector-title"></h3><button type="button" class="k-action k-action-icon" data-action="squad-menu" aria-haspopup="menu" aria-label="${label('Действия с отрядом','Squad actions')}" hidden>⋯</button></header><div class="squad-selection"></div><div class="squad-parameters">

 <label>${label('Формация','Formation')}<select name="formation">${ARMY_FORMATIONS.map(value=>`<option value="${value}">${formationNames[value]}</option>`).join('')}</select></label>
 <label>${label('Строй','Spacing')}<select name="density"><option value="closed">${label('Плотный','Dense')}</option><option value="open">${label('Редкий','Sparse')}</option><option value="scattered">${label('Рассеянный','Scattered')}</option></select></label>
 <label>${label('Приказ','Order')}<select name="order">${SQUAD_ORDERS.map(value=>`<option value="${value}">${orderNames[value]}</option>`).join('')}</select></label>
 <label>${label('Приоритет целей','Target priority')}<select name="targetPriority">${TARGET_PRIORITIES.map(value=>`<option value="${value}">${priorityNames[value]}</option>`).join('')}</select></label>
 <label>${label('Приоритет заклинаний','Spell priority')}<select name="spellPriority">${SPELL_PRIORITIES.map(value=>`<option value="${value}">${spellPriorityNames[value]}</option>`).join('')}</select></label></div>

 <p class="menu-error" role="alert"></p></div></aside></div><div class="squad-context-menu" role="menu" aria-label="${label('Действия с отрядом','Squad actions')}" hidden><button class="k-action" role="menuitem" data-action="copy">${label('Копировать','Copy')}</button><button class="k-action deployment-danger" role="menuitem" data-action="delete">${label('Удалить','Delete')}</button></div>`;
 // Reuse the toolkit field rails; only the main Save action uses a decorative frame.
 for(const field of root.querySelectorAll('input:not([type="hidden"])')) {
  field.classList.add('k-field-input');
  const box=document.createElement('span');box.className='k-field-box';field.replaceWith(box);box.append(field);
 }
 const dropdowns=new Map();
 for(const select of root.querySelectorAll('select')) {
  const name=select.name,values=[...select.options].map(option=>option.value),parent=select.parentElement;
  const caption=document.createElement('span');caption.id=`army-${army.id}-${name}-label`;caption.textContent=parent.firstChild.textContent;
  const group=document.createElement('div');group.className=`squad-parameter squad-${name}`;parent.replaceWith(group);
  const fragment=createComponent('dropdown'),dropdown=fragment.querySelector('[data-k-id="dropdown"]');dropdown.dataset.parameter=name;
  const trigger=dropdown.querySelector('[data-k-part="trigger"]'),menu=dropdown.querySelector('[data-k-part="menu"]');
  trigger.id=`army-${army.id}-${name}-trigger`;trigger.setAttribute('aria-labelledby',`${caption.id} ${trigger.id}`);menu.setAttribute('aria-labelledby',caption.id);
  menu.replaceChildren(...[...select.options].map(option=>{const button=document.createElement('button');button.type='button';button.className='k-menu-option';if(name==='order'&&['stand-shoot','stand-cast'].includes(option.value))button.classList.add('squad-ranged-orders-start');button.dataset.kPart='option';button.setAttribute('role','option');button.setAttribute('aria-selected',String(option.selected));button.textContent=option.textContent;return button;}));
  const value=document.createElement('input');value.type='hidden';value.name=name;value.value=select.value;
  group.append(caption,fragment,value);dropdowns.set(name,{element:dropdown,values});
 }
 for(const button of root.querySelectorAll('.edit-actions button,.zoom-group button:not([data-action="fit"])')) button.classList.add('k-action-icon');
 const save=root.querySelector('[data-action="save"]');
 const {text:savedCaption,...saveAppearance}=getSavedAppearance('button');
 applyComponentAppearance(save,saveAppearance);
 container.append(root); const toolkit=mountToolkit(root);
 const rosterList=root.querySelector('.squad-list'),rosterScrollArea=document.createElement('div');rosterScrollArea.className='squad-roster-scrollarea';rosterList.replaceWith(rosterScrollArea);rosterScrollArea.append(rosterList);
 const rosterScrollFragment=createComponent('scroll'),rosterScrollbar=rosterScrollFragment.querySelector('.k-scroll');
 rosterScrollbar.classList.add('squad-roster-scrollbar');rosterScrollbar.setAttribute('aria-orientation','vertical');rosterScrollbar.setAttribute('aria-label',label('Прокрутка отрядов','Scroll squads'));rosterScrollbar.removeAttribute('data-k-i18n-label');rosterList.id=`army-${army.id}-roster`;rosterScrollbar.setAttribute('aria-controls',rosterList.id);rosterScrollArea.append(rosterScrollFragment);
 const rosterScrollControl=toolkit.get(rosterScrollbar);
 function syncRosterScroll(){const max=Math.max(0,rosterList.scrollHeight-rosterList.clientHeight);rosterScrollbar.hidden=max<=1;rosterScrollControl.setScrollOptions({min:0,max,value:rosterList.scrollTop,visibleRatio:rosterList.scrollHeight?Math.min(1,rosterList.clientHeight/rosterList.scrollHeight):1});rosterScrollControl.setState(max>1?'default':'disabled');}
 rosterList.addEventListener('scroll',syncRosterScroll);rosterScrollbar.addEventListener('k-change',()=>{rosterList.scrollTop=Number(rosterScrollControl.getValue());});
 const rosterResize=new ResizeObserver(syncRosterScroll);rosterResize.observe(rosterList);

 const field=root.querySelector('.squad-stage canvas'), ctx=field.getContext('2d'), stage=field.parentElement;
 const input=name=>root.querySelector(`[name="${name}"]`), error=root.querySelector('.menu-error');
 const battlePlanEditor=mountBattlePlanEditor(root.querySelector('.battle-plan'), {
  toolkit,
  onChange:battlePlan=>commit({...army,battlePlan})?'':error.textContent,
 });
 const entries=()=>army.squads;
 const current=()=>entries().find(s=>s.id===selected);
 const firstType=s=>s.groups?.[0]?.type??s.type;
 const bounds=s=>formationLayout(s);
 function paintPortraits(scope=root) {
  for(const canvas of scope.querySelectorAll('[data-portrait]')) {
   const icon=icons.get(UNIT_TYPE_LIST.findIndex(d=>d.id===canvas.dataset.portrait),72,false,devicePixelRatio||1,true);
   const context=canvas.getContext('2d');context.clearRect(0,0,80,80);context.drawImage(icon.canvas,(80-icon.width)/2,4,icon.width,icon.height);
  }
 }
 function rosterPacks(s) {
  const groups=squadGroups(s),copies=groups.map(()=>0),budget=Math.max(groups.length,16);
  let remaining=budget,added=true;
  while(remaining&&added){added=false;for(let i=0;i<groups.length&&remaining;i++)if(copies[i]<groups[i].count){copies[i]++;remaining--;added=true;}}
  return groups.map((g,i)=>`<span class="squad-roster-pack" style="--pack-size:${copies[i]}" title="${escapeHtml(unitName(g.type))}"><span class="squad-roster-pack-art">${Array.from({length:copies[i]},()=>portrait(g.type)).join('')}</span><span>× ${g.count}</span></span>`).join('');
 }
 function refresh() {
  battlePlanEditor.refresh(army.battlePlan);
  const list=root.querySelector('.squad-list-entries');
  list.innerHTML=entries().map(s=>`<div class="squad-roster-card${s.id===selected?' selected':''}"><button class="squad-roster-item" data-select="${escapeHtml(s.id)}" aria-pressed="${s.id===selected}"><span class="squad-roster-units">${rosterPacks(s)}</span></button><div class="preset-card-actions"><button type="button" data-action="composition" data-edit-squad="${escapeHtml(s.id)}" aria-label="${label('Изменить состав','Edit composition')}">✎</button></div></div>`).join('')||`<p class="squad-empty">${label('Нажмите «＋», чтобы создать отряд.','Click + to create a squad.')}</p>`;
  const s=current();
  root.querySelector('.squad-selection').innerHTML=s?`<div class="squad-selection-units" aria-label="${label('Состав отряда','Squad composition')}">${squadGroups(s).map(g=>`<span class="squad-unit-chip" title="${escapeHtml(unitName(g.type))}" aria-label="${escapeHtml(unitName(g.type))}: ${g.count}">${portrait(g.type)}<span>× ${g.count}</span></span>`).join('')}</div>`:`<p>${label('Создайте отряд и укажите его состав.','Create a squad and choose its composition.')}</p>`;
  root.querySelector('.squad-parameters').hidden=!s;
  root.querySelector('.squad-inspector-title').textContent=s?label('Выбранный отряд','Selected squad'):label('Новый отряд','New squad');
  root.querySelector('[data-action="squad-menu"]').hidden=!s;
  root.querySelector('.squad-total').innerHTML=`<strong>${army.units.length.toLocaleString(ru?'ru':'en')}</strong><span>/ 10 000 · ${label('бойцов','units')}</span>`;
  root.querySelector('.squad-roster-count').textContent=entries().length;
  root.querySelector('[data-action="undo"]').disabled=!undo.length;root.querySelector('[data-action="redo"]').disabled=!redo.length;
  root.querySelector('[data-action="cancel"]').hidden=!placing;
  root.querySelector('.squad-placement-bar').hidden=!placing;
  root.querySelector('.squad-mode').textContent=placing?label('Укажите место на поле · зелёный — можно разместить','Choose a position · green means placement is valid'):'';
  stage.classList.toggle('placing',!!placing);stage.classList.toggle('dragging',!!drag?.active);controls();paintPortraits(list);paintPortraits(root.querySelector('.squad-selection'));draw();syncRosterScroll();
 }
 function commit(next,group=null) {
  try {
   const valid=normalizeArmy(next),before=armyToJson(army);
   if(JSON.stringify(before)===JSON.stringify(armyToJson(valid))) {error.textContent='';return true;}
   if(!group?.recorded) {undo.push(before);if(undo.length>100)undo.shift();if(group)group.recorded=true;}
   redo.length=0;army=valid;error.textContent='';refresh();return true;
  } catch(e) {error.textContent=e.message;return false;}
 }
 function select(id) {
  closeMenu();selected=id;placing=null;drag=null;editGroup=null;error.textContent='';const s=current();
  if(s) { input('type').value=firstType(s);draftGroups=structuredClone(squadGroups(s)); for(const [k,value] of Object.entries({formation:s.formation??'block',density:s.density??'closed',order:SQUAD_ORDERS.includes(squadOrder(s,{ranged:squadHasShooters(s)?[{}]:[]}))?squadOrder(s,{ranged:squadHasShooters(s)?[{}]:[]}):'attack',targetPriority:s.targetPriority??'nearest',spellPriority:s.spellPriority??'standard'})) input(k).value=value; }
  controls(); refresh();
 }
 function controls() {
  const draft={groups:draftGroups},orders=dropdowns.get('order');
  for(const [i,option] of [...orders.element.querySelectorAll('[data-k-part="option"]')].entries()){option.hidden=!squadSupportsOrder(draft,SQUAD_ORDERS[i]);option.disabled=option.hidden;}
  if(!squadSupportsOrder(draft,input('order').value))input('order').value='attack';
  root.querySelector('.squad-spellPriority').hidden=!squadHasCasters(draft);
  for(const [name,{element,values}] of dropdowns)toolkit.get(element).setValue(values.indexOf(input(name).value));
 }
 function form() {
  return {id:entityId(),groups:structuredClone(draftGroups),formation:input('formation').value,density:input('density').value,order:input('order').value,targetPriority:input('targetPriority').value,...(squadHasCasters({groups:draftGroups})?{spellPriority:input('spellPriority').value}:{}),x:0,y:0};
 }
 function editComposition(fresh=false) {
  if(composition)return;
  const s=fresh?null:current();
  composition=openSquadComposition(root,{toolkit,groups:s?squadGroups(s):[],icons,onClose(){composition=null;},onApply(groups){
   const previous=draftGroups;draftGroups=groups;
   const order=!squadSupportsOrder({groups},input('order').value)?'attack':input('order').value;
   if(s){const next={...s,groups,order};if(!squadHasCasters(next))delete next.spellPriority;delete next.type;delete next.count;delete next.front;if(!commit(nextWith(next,s.id))){draftGroups=previous;return error.textContent;}select(s.id);}
   else {selected=null;input('formation').value='block';input('density').value='closed';controls();const entity={...form(),order};bounds(entity);placing={entity};hover=null;error.textContent='';refresh();field.focus();}
   return null;
  }});
 }
 function hit(point) {return point&&entries().findLast(s=>{const b=bounds(s);return point.x>=s.x&&point.x<s.x+b.depth&&point.y>=s.y&&point.y<s.y+b.front;});}
 function candidate() {
  if(!hover)return null;
  if(drag?.active) {
   const b=bounds(drag.entity);
   return {...drag.entity,x:Math.max(Math.min(0,100-b.depth),Math.min(100-b.depth,hover.x-drag.offset.x)),y:Math.max(Math.min(0,100-b.front),Math.min(100-b.front,hover.y-drag.offset.y))};
  }
  if(selected||!placing)return null;
  try {return {...placing.entity,x:hover.x,y:hover.y};}catch{return null;}
 }

 function nextWith(s,removeId) {
  const next=armyToJson(army), index=next.squads.findIndex(x=>x.id===removeId);
  next.squads=next.squads.filter(x=>x.id!==removeId);
  if(s) next.squads.splice(index<0?next.squads.length:index,0,s);
  return next;
 }
 function draw() {
  field.style.cursor=drag?.active?'grabbing':hit(hover)&&!placing?'grab':placing?'crosshair':'default';
  root.querySelector('.zoom-value').textContent=`${Math.round(zoom/7*100)}%`;
  const w=stage.clientWidth,h=stage.clientHeight,dpr=devicePixelRatio||1;
  if(w<=0||h<=0)return;
  // Start centered; preserve the viewed point when the workspace changes size.
  if(!viewSize) {panX=(w-100*zoom)/2;panY=(h-100*zoom)/2;}
  else {panX+=(w-viewSize.w)/2;panY+=(h-viewSize.h)/2;}
  viewSize={w,h};
  if(field.width!==Math.round(w*dpr)||field.height!==Math.round(h*dpr)) {field.width=Math.round(w*dpr);field.height=Math.round(h*dpr);}
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
  // Reserve an outside margin for the ruler, even when zooming or panning.
  ctx.save();ctx.beginPath();ctx.rect(0,40,w,h-40);ctx.clip();ctx.translate(panX,panY);
  for(const zone of BATTLE_ZONES) {
   ctx.fillStyle=zone.color;ctx.fillRect(zone.start*100*zoom,0,(zone.end-zone.start)*100*zoom,100*zoom);
  }
  ctx.strokeStyle='#abbfce33';ctx.lineWidth=1;ctx.beginPath();
  for(const zone of BATTLE_ZONES.slice(1)){const x=zone.start*100*zoom;ctx.moveTo(x,0);ctx.lineTo(x,100*zoom);}ctx.stroke();
  ctx.strokeStyle='#ffffff12';ctx.lineWidth=1;
  // Merge four cells into one visual tile at each coarser zoom level.
  const gridStep=2**Math.max(0,Math.ceil(Math.log2(6/zoom)));
  ctx.beginPath();for(let i=0;i<=100;i+=gridStep){ctx.moveTo(i*zoom,0);ctx.lineTo(i*zoom,100*zoom);ctx.moveTo(0,i*zoom);ctx.lineTo(100*zoom,i*zoom);}ctx.stroke();
  function soldiers(entity,alpha=1) {
   const def=UNIT_TYPE_LIST.find(d=>d.id===firstType(entity)),layout=bounds(entity);
   const positions=layout.slots;
   ctx.globalAlpha=alpha;
   for(const p of positions) {
    const unitDef=p.type?UNIT_TYPE_LIST.find(d=>d.id===p.type):def,index=UNIT_TYPE_LIST.indexOf(unitDef);
    const size=footprintOf(unitDef.rider?UNIT_TYPE_LIST.find(d=>d.id==='horse'):unitDef),offset=(p.packing??layout.packing)>1?(p.slot-1)*.23:0;
    const x=(entity.x+p.x+size/2)*zoom,y=(entity.y+p.y+size/2+offset)*zoom;
    if(x+panX< -zoom*3||y+panY< -zoom*3||x+panX>w+zoom*3||y+panY>h+zoom*3) continue;
    if(zoom>=12) {const icon=icons.get(index,zoom*size,false,dpr,true);ctx.drawImage(icon.canvas,x-icon.width/2,y-icon.height/2,icon.width,icon.height);}
    else {ctx.fillStyle=def.officer?'#ffdb88':'#a6f578';ctx.fillRect(x-1,y-1,Math.max(1,zoom*.18),Math.max(1,zoom*.18));}
   }
   ctx.globalAlpha=1;
  }
  const c=candidate();
  const shown=entries().map(s=>drag?.active&&drag.entity.id===s.id&&c?c:s);
  const intersects=(a,b)=>{const x=bounds(a),y=bounds(b);return a.x<b.x+y.depth&&a.x+x.depth>b.x&&a.y<b.y+y.front&&a.y+x.front>b.y;};
  const overlaps=s=>shown.some(other=>other.id!==s.id&&intersects(s,other)) || (c&&!drag?.active&&c.id!==s.id&&intersects(s,c));
  for(const source of entries()) {
   const s=drag?.active&&drag.entity.id===source.id&&c?c:source;
   soldiers(s);const b=bounds(s);if(overlaps(s)){ctx.fillStyle='#ffcf3338';ctx.fillRect(s.x*zoom,s.y*zoom,b.depth*zoom,b.front*zoom);}ctx.strokeStyle=overlaps(s)?'#ffcf33':s.id===selected?'#ffffff':'#c4d9e099';ctx.lineWidth=s.id===selected?2:1;ctx.strokeRect(s.x*zoom,s.y*zoom,b.depth*zoom,b.front*zoom);
  }
  if(c&&!drag?.active) {try {const b=bounds(c);let valid=true;try{armyDeployment(nextWith(c,drag?.active?c.id:null));}catch{valid=false;}soldiers(c,.55);ctx.fillStyle=valid?(overlaps(c)?'#ffcf3338':'#68dc892e'):'#ff53534a';ctx.fillRect(c.x*zoom,c.y*zoom,b.depth*zoom,b.front*zoom);ctx.strokeStyle=valid?(overlaps(c)?'#ffcf33':'#86f0a5'):'#ff7373';ctx.strokeRect(c.x*zoom,c.y*zoom,b.depth*zoom,b.front*zoom);}catch{}}
  ctx.restore();ctx.save();ctx.translate(panX,0);
  ctx.font=`16px ${getComputedStyle(root).getPropertyValue('--k-font-ui').trim() || 'sans-serif'}`;ctx.textAlign='center';ctx.textBaseline='middle';
  const captionY=Math.max(20,panY-24);
  for(const zone of BATTLE_ZONES) {
   const left=zone.start*100*zoom,right=zone.end*100*zoom,x=(left+right)/2;
   const text=`${zoneNames[zone.id]} · ${Math.round((zone.end-zone.start)*100)}`,gap=ctx.measureText(text).width/2+14;
   ctx.strokeStyle='#abbfce55';ctx.lineWidth=1;ctx.beginPath();
   ctx.moveTo(left+1,captionY+6);ctx.lineTo(left+1,captionY);ctx.lineTo(x-gap,captionY);
   ctx.moveTo(x+gap,captionY);ctx.lineTo(right-1,captionY);ctx.lineTo(right-1,captionY+6);ctx.stroke();
   ctx.fillStyle='#b6c6cf';ctx.fillText(text,x,captionY);
  }
  ctx.restore();
 }
 function locate(point) {
  const rect=field.getBoundingClientRect(),scale=stageScale(),y=(point.y-rect.top)/scale;
  if(y<40)return null;
  return {x:Math.floor(((point.x-rect.left)/scale-panX)/zoom),y:Math.floor((y-panY)/zoom)};
 }
 function transformView(x,y,dx,dy,factor) {
  const old=zoom;
  zoom=Math.max(3,Math.min(48,zoom*factor));
  panX=x-(x-dx-panX)*zoom/old;
  panY=y-(y-dy-panY)*zoom/old;
 }
 root.addEventListener('click',e=>{
  const id=e.target.closest('[data-select]')?.dataset.select;if(id){select(id);return;}
  const button=e.target.closest('[data-action]'), action=button?.dataset.action,s=current();
  try {
   if(action==='new')editComposition(true);
   if(action==='composition'){const id=e.target.closest('[data-edit-squad]')?.dataset.editSquad;if(id)select(id);editComposition();}
   if(action==='cancel') {placing=null;hover=null;refresh();}
   if(action==='fit') {zoom=Math.max(3,Math.min((stage.clientWidth-64)/100,(stage.clientHeight-88)/100));panX=(stage.clientWidth-100*zoom)/2;panY=40+(stage.clientHeight-40-100*zoom)/2;draw();}
   if(action==='zoom-in'||action==='zoom-out') {transformView(stage.clientWidth/2,stage.clientHeight/2,0,0,action==='zoom-in'?1.18:.85);draw();}
   if(action==='squad-menu'&&s) {const rect=button.getBoundingClientRect();openMenu(s.id,{x:rect.left,y:rect.bottom});}
   if(action==='back') onBack();
   if(action==='save') {const next=normalizeArmy({...army,name:input('name').value});onSave(next);}
   if(action==='copy'&&s) {closeMenu();const entity={...structuredClone(s),id:entityId()};select(s.id);selected=null;placing={entity};hover=null;refresh();field.focus();}
   if(action==='delete'&&s) {closeMenu();if(commit(nextWith(null,s.id)))select(null);field.focus();}
   if(action==='undo'||action==='redo') history(action);
  } catch(err) {error.textContent=err.message;}
 });
 function history(action) {fieldInput.cancel();closeMenu();editGroup=null;const from=action==='undo'?undo:redo,to=action==='undo'?redo:undo;if(!from.length)return;to.push(armyToJson(army));army=normalizeArmy(from.pop());input('name').value=army.name;selected=null;placing=null;hover=null;refresh();}
 const parameterNames=['formation','density','order','targetPriority','spellPriority'];
 function updateParameters(event) {
  if(!parameterNames.includes(event.target.name))return;
  const s=current();
  if(!s){error.textContent='';controls();draw();return;}
  // Empty/invalid numeric drafts never replace the last valid formation.
  if(parameterNames.some(name=>input(name).type==='number'&&input(name).value===''))return;
  try {
   const next={...form(),id:s.id,x:s.x,y:s.y};
   if(next.formation!==s.formation||next.density!==s.density) {
    const before=bounds(s),after=bounds(next);
    // Keep the center on the cell grid; symmetric rounding avoids drift on toggles.
    next.x+=Math.trunc((before.depth-after.depth)/2);
    next.y+=Math.trunc((before.front-after.front)/2);
   }
   commit(nextWith(next,s.id),editGroup?.id===s.id?editGroup:null);
  }catch(err){error.textContent=err.message;}
 }
 root.addEventListener('focusin',e=>{if(parameterNames.includes(e.target.name))editGroup={target:e.target,id:selected,recorded:false};});
 root.addEventListener('focusout',e=>{if(editGroup?.target===e.target)editGroup=null;});
 root.addEventListener('k-change',event=>{
  const name=event.target.dataset.parameter,dropdown=dropdowns.get(name);if(!dropdown)return;
  const value=dropdown.values[event.detail.value];if(value===undefined||value===input(name).value)return;
  input(name).value=value;updateParameters({target:input(name)});
 });
 root.addEventListener('input',updateParameters);
 root.addEventListener('change',e=>{updateParameters(e);if(e.target===input('name'))commit({...army,name:input('name').value});});
 const menu=root.querySelector('.squad-context-menu');
 function closeMenu(restore=false) {if(menu.hidden)return;menu.hidden=true;if(restore)field.focus();}
 function openMenu(id,point) {
  fieldInput.cancel();
  select(id);hover=null;draw();menu.hidden=false;
  const rect=root.getBoundingClientRect(),scale=stageScale();
  menu.style.left=`${Math.max(8,Math.min((point.x-rect.left)/scale,root.clientWidth-menu.offsetWidth-8))}px`;
  menu.style.top=`${Math.max(8,Math.min((point.y-rect.top)/scale,root.clientHeight-menu.offsetHeight-8))}px`;
  menu.querySelector('button').focus();
 }
 const menuAbort=new AbortController();
 document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target))closeMenu();},{signal:menuAbort.signal});
 root.addEventListener('contextmenu',e=>{
  const id=e.target.closest('[data-select]')?.dataset.select;
  if(id&&e.pointerType!=='touch'){e.preventDefault();openMenu(id,pointerPoint(e));}
 });
 menu.addEventListener('keydown',e=>{
  const buttons=[...menu.querySelectorAll('button')];
  if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();const index=buttons.indexOf(document.activeElement);buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:(index+(e.key==='ArrowUp'?-1:1)+buttons.length)%buttons.length].focus();}
  if(e.key==='Tab')closeMenu();
 });
 field.addEventListener('contextmenu',e=>{
  e.preventDefault();if(e.pointerType==='touch'||fieldInput.active)return;
  const point=pointerPoint(e),entity=hit(locate(point));
  if(entity)openMenu(entity.id,point);else closeMenu();
 });
 const fieldInput=bindDeploymentField(field,{
  startDrag(point){
   hover=locate(point);
   const entity=hit(hover);
   if(!entity||placing)return false;
   select(entity.id);
   drag={entity:structuredClone(entity),offset:{x:hover.x-entity.x,y:hover.y-entity.y},active:true};
   stage.classList.add('dragging');draw();
   return true;
  },
  previewDrag(point){hover=locate(point);draw();},
  drop(point){
   hover=locate(point);const moved=drag?.active?candidate():null;
   drag=null;stage.classList.remove('dragging');
   if(moved)commit(nextWith(moved,moved.id));
  },
  cancelDrag(){drag=null;stage.classList.remove('dragging');},
  activate(point){
   hover=locate(point);
   if(selected){select(null);return;}
   const c=candidate();if(c&&commit(nextWith(c,null))){placing=null;select(c.id);}else draw();
  },
  hover(point){hover=point?locate(point):null;draw();},
  transform(point,dx,dy,factor){
   const rect=field.getBoundingClientRect(),scale=stageScale();
   transformView((point.x-rect.left)/scale,(point.y-rect.top)/scale,dx/scale,dy/scale,factor);
   hover=null;draw();
  },
 });
 const key=e=>{if(composition)return;if(e.code==='Escape'){e.preventDefault();if(!menu.hidden){closeMenu(true);return;}fieldInput.cancel();placing=null;hover=null;select(null);return;}if(e.target.closest('input,select,textarea,[contenteditable]:not([contenteditable="false"])'))return;if(e.code==='Delete'&&current()){e.preventDefault();fieldInput.cancel();root.querySelector('[data-action="delete"]').click();return;}if(e.ctrlKey&&e.code==='KeyZ'){e.preventDefault();history(e.shiftKey?'redo':'undo');}if(e.ctrlKey&&e.code==='KeyY'){e.preventDefault();history('redo');}};
 root.addEventListener('keydown',key);const resize=new ResizeObserver(draw);resize.observe(stage);controls();refresh();
 return {dispose(){fieldInput.dispose();composition?.dispose();menuAbort.abort();resize.disconnect();rosterResize.disconnect();icons.clear();toolkit.dispose();root.remove();}};
}
