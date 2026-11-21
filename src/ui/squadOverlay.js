import * as THREE from '../vendor/three.module.js';
import {squadStatesAt} from '../core/squads.js';
import {unitName} from '../i18n/index.js';
import {EFFECT_LIST, SYSTEM_POISON, SYSTEM_BURNING, SYSTEM_DAMAGE_MODIFIER} from '../data/effects.js';
import {UNIT_TYPE_LIST} from '../data/units.js';
import {createEffectHistory, unitsInCell} from './unitDetailsModel.js';
export function createSquadOverlay(container,record,player,view) {
 const layer=document.createElement('div');layer.className='squad-overlay';
 const canvas=document.createElement('canvas');layer.append(canvas);const ctx=canvas.getContext('2d');
 container.append(layer);
 let visible=true,selected=-1,frame=null;const point=new THREE.Vector3();
 const definitions=record.squads??[];
 const effectsAt=createEffectHistory(record);
 const squadOf=u=>record.unitSquads?.[player.riderNow[u]>=0?player.riderNow[u]:u]??-1;
 const badges=definitions.map((s,i)=>{const b=document.createElement('button');b.className=`squad-badge side-${s.side}`;b.type='button';b.tabIndex=-1;b.addEventListener('mousedown',e=>e.preventDefault());b.addEventListener('click',()=>{selected=i;b.blur();});layer.append(b);return b;});
 // Match the inspector's footprint and mounted-rider hit testing on every occupied cell.
 const select=e=>{if(!frame)return;const unit=unitsInCell(record,frame,player.mountNow,e.detail)[0];selected=unit===undefined?-1:squadOf(unit);};
 container.addEventListener('battle-cell-select',select);
 function project(x,z,y=0){
  point.set(x,y,z).applyMatrix4(view.camera.matrixWorldInverse);
  const inFront=point.z < -view.camera.near;
  point.applyMatrix4(view.camera.projectionMatrix);
  return {x:(point.x+1)*container.clientWidth/2,y:(1-point.y)*container.clientHeight/2,visible:inFront&&Math.abs(point.z)<=1&&Math.abs(point.x)<=1&&Math.abs(point.y)<=1};
 }
 function update(next) {
  frame=next;if(!visible)return;
  const w=container.clientWidth,h=container.clientHeight,dpr=devicePixelRatio||1;
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
  const states=squadStatesAt(record,player.time);
  for(const [i,s] of states.entries()) {
   let count=0,x=0,z=0;
   for(const u of definitions[i].members)if(frame.alive[u]&&!frame.dying[u]){
    const shown=frame.mounted[u] ? player.mountNow[u] : u;
    if(shown<0)continue;
    count++;x+=frame.groundX[shown];z+=frame.groundZ[shown];
   }
   const p=count ? project(x/count,z/count,1) : {visible:false,x:0,y:0};const badge=badges[i];badge.hidden=!p.visible||!count;
   badge.textContent=String(count);badge.setAttribute('aria-label',`${unitName(s.type)}: ${count}`);badge.setAttribute('aria-pressed',String(i===selected));badge.style.transform=`translate(${p.x}px,${p.y}px)`;badge.classList.toggle('selected',i===selected);
  }
  if(!states[selected])return;
  for(let u=0;u<record.unitTypes.length;u++) {
   if(squadOf(u)!==selected||!frame.alive[u]||frame.mounted[u])continue;
   const p=project(frame.groundX[u],frame.groundZ[u],.1);if(!p.visible)continue;
   // The visible mount carries its rider's health and effects.
   const owner=player.riderNow[u]>=0 ? player.riderNow[u] : u;
   const effects=effectsAt(owner,player.time);
   const status=effects.find(({effect})=>[SYSTEM_POISON,SYSTEM_BURNING].includes(EFFECT_LIST[effect]?.system));
   const system=status ? EFFECT_LIST[status.effect].system : null;
   const color=system===SYSTEM_POISON ? [120,240,45] : system===SYSTEM_BURNING ? [255,145,30] : [225,35,48];
   const buff=effects.some(({effect})=>EFFECT_LIST[effect]?.system===SYSTEM_DAMAGE_MODIFIER);
   const health=Math.max(0,Math.min(1,frame.hp[owner]/UNIT_TYPE_LIST[record.unitTypes[owner]].hp));
   const radius=2.5*1.15;
   // Four discrete health states; status colors keep the same brightness steps.
   const shade=health<=.25 ? [0,0,0]
    : health>=1 ? color
    : system ? color.map(channel=>channel*(health<=.5 ? .5 : .75))
    : health<=.5 ? [55,8,19] : [100,16,35];
   ctx.beginPath();ctx.arc(p.x,p.y,radius,0,Math.PI*2);
   ctx.fillStyle=`rgb(${shade.map(channel=>Math.round(channel)).join(',')})`;ctx.fill();
   if(buff){ctx.beginPath();ctx.arc(p.x,p.y,radius+.4,0,Math.PI*2);ctx.strokeStyle='#2979ff';ctx.lineWidth=1.25;ctx.stroke();}
  }
 }
 return {update,toggle(){visible=!visible;layer.hidden=!visible;return visible;},dispose(){container.removeEventListener('battle-cell-select',select);layer.remove();}};
}
