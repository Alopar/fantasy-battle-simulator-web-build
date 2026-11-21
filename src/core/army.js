import {TARGET_PRIORITIES, SPELL_PRIORITIES, isShooter, isCaster, supportsOrder} from './orders.js';
/** Saved armies contain formations; cells are a derived preview. */
import { BATTLE_WIDTH, BATTLE_HEIGHT, createPreset, partValueOfType } from './preset.js';
import { footprintOf, UNIT_TYPE_LIST } from '../data/units.js';
import { createRng } from './rng.js';
import { t } from '../i18n/index.js';
import { normalizeBattlePlan } from './battle-plan.js';
export const ARMY_WIDTH = BATTLE_WIDTH / 2;
export const ARMY_LIMIT = 10000;
export const ARMY_FORMATIONS = ['block', 'block-front', 'block-flank', 'line', 'double-line', 'triple-line'];
export const entityId = () => globalThis.crypto?.randomUUID?.() ?? `s${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
const definition = type => {
 const def = UNIT_TYPE_LIST.find(d => d.id === type && !d.neutral);
 if (!def) throw new Error(`Unknown unit: ${type}`);
 return def;
};
const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
export const squadGroups = squad => squad.groups ?? [{type:squad.type,count:squad.count}];
export const squadSize = squad => squadGroups(squad).reduce((n,g)=>n+g.count,0);
export const squadHasShooters = squad => squadGroups(squad).some(g=>isShooter(definition(g.type)));
export const squadHasCasters = squad => squadGroups(squad).some(g=>isCaster(definition(g.type)));
export const squadSupportsOrder = (squad, order) => supportsOrder(order,{ranged:squadHasShooters(squad)?[{}]:[],spells:squadHasCasters(squad)?[{}]:[]});
export function formationLayout(squad) {
 if (!squad.groups) return singleFormationLayout(squad);
 if (!Array.isArray(squad.groups)||!squad.groups.length||squad.groups.some(g=>!integer(g.count,1,ARMY_LIMIT))) throw new Error(t('squad.error.formation'));
 const groups=squad.groups, count=squadSize(squad);
 if(count>ARMY_LIMIT)throw new Error(t('squad.error.limit',{count:ARMY_LIMIT}));
 if(groups.length===1) {const layout=singleFormationLayout({...squad,type:groups[0].type,count});return {...layout,slots:layout.slots.map(p=>({...p,type:groups[0].type}))};}

 const size=Math.max(...groups.map(g=>{const d=definition(g.type);return footprintOf(d.rider?definition('horse'):d);}));
 if(!ARMY_FORMATIONS.includes(squad.formation)||!['closed','open','scattered'].includes(squad.density)|| (squad.order!==undefined&&!squadSupportsOrder(squad,squad.order)) || (squad.targetPriority!==undefined&&!TARGET_PRIORITIES.includes(squad.targetPriority)) || (squad.spellPriority!==undefined&&!SPELL_PRIORITIES.includes(squad.spellPriority)))throw new Error(t('squad.error.formation'));
 // One shared silhouette, with per-type packing and spacing inside it.
 const metrics=groups.map(g=>{
  const def=definition(g.type),body=footprintOf(def.rider?definition('horse'):def),capacity=body>1||def.rider?1:Math.max(1,Math.floor(3/def.volume));
  const packing=squad.density==='closed'?capacity:1;
  const density=body===1&&capacity===1?(squad.density==='open'?'scattered':squad.density==='scattered'?'open':squad.density):squad.density;
  const gap=density==='open'&&capacity===1?1:0;
  return {size:body,packing,spacing:body+(density==='scattered'?body:gap),rowSpacing:body+gap,scattered:density==='scattered',cells:Math.ceil(g.count/packing)};
 });
 const area=metrics.reduce((n,m)=>n+m.cells*m.spacing*m.rowSpacing,0),rows={'line':1,'double-line':2,'triple-line':3}[squad.formation];
 const target=rows?Math.ceil(metrics.reduce((n,m)=>n+m.cells*m.spacing,0)/rows):Math.ceil(Math.sqrt(area*(squad.formation==='block-front'?2:squad.formation==='block-flank'?.5:1)));
 const width=Math.max(size,target),occupied=new Set(),slots=[];
 let front=0,depth=0;
 for(let i=0;i<groups.length;i++){
  const g=groups[i],m=metrics[i];let cursor=0;
  const columns=Math.max(1,Math.floor((width-m.size)/m.spacing)+1);
  const centralColumns=rows?[0,1].map(parity=>Array.from({length:columns},(_,column)=>column*m.spacing+(m.scattered?parity*m.size:0)).filter(y=>y+m.size<=width||columns===1).sort((a,b)=>Math.abs(a+m.size/2-width/2)-Math.abs(b+m.size/2-width/2)||a-b)):null;
  for(let n=0;n<g.count;){
   let d,y;
   for(;;cursor++){
    const row=rows?Math.floor(cursor/(columns*rows))*rows+cursor%rows:Math.floor(cursor/columns);
    d=row*m.rowSpacing;
    if(rows){const rank=centralColumns[row%2],column=Math.floor(cursor/rows)%columns;if(column>=rank.length)continue;y=rank[column];}
    else y=(cursor%columns)*m.spacing+(m.scattered?(row%2)*m.size:0);
    if(y+m.size>width&&columns>1)continue;
    let free=true;
    for(let x=0;x<m.rowSpacing&&free;x++)for(let yy=0;yy<m.spacing;yy++)if(occupied.has(`${d+x},${y+yy}`)){free=false;break;}
    if(free)break;
   }
   for(let x=0;x<m.rowSpacing;x++)for(let yy=0;yy<m.spacing;yy++)occupied.add(`${d+x},${y+yy}`);
   for(let packed=0;packed<m.packing&&n<g.count;packed++,n++)slots.push({type:g.type,d,y,slot:packed,size:m.size,packing:m.packing});
   front=Math.max(front,y+m.size);depth=Math.max(depth,d+m.size);cursor++;
  }
 }
 for(const p of slots){p.x=depth-p.d-p.size;delete p.d;}

 return {slots,front,depth,size,packing:1};
}
function singleFormationLayout(squad) {
 const def = definition(squad.type);
 if ((squad.order !== undefined && !supportsOrder(squad.order,def)) || (squad.targetPriority !== undefined && !TARGET_PRIORITIES.includes(squad.targetPriority)) || (squad.spellPriority !== undefined && !SPELL_PRIORITIES.includes(squad.spellPriority))) throw new Error('Invalid squad order or target priority');
 const size = def.rider ? footprintOf(definition('horse')) : footprintOf(def);
 const capacity = size > 1 || def.rider ? 1 : Math.max(1, Math.floor(3 / def.volume));
 const packing = squad.density === 'closed' ? capacity : 1;
 if (!integer(squad.count, 1, ARMY_LIMIT) || !ARMY_FORMATIONS.includes(squad.formation) || !['closed', 'open', 'scattered'].includes(squad.density)) throw new Error(t('squad.error.formation'));
 const occupied = Math.ceil(squad.count / packing);
 const rows = {'line':1, 'double-line':2, 'triple-line':3}[squad.formation];
 const defaultFront = rows ? Math.ceil(occupied / rows)
  : squad.formation === 'block-front' ? Math.ceil(Math.sqrt(occupied * 2))
  : squad.formation === 'block-flank' ? Math.max(1, Math.round(Math.sqrt(occupied / 2)))
  : Math.ceil(Math.sqrt(occupied));
 // Full-cell fighters use the checkerboard before the more spacious grid.
 const swapDensity=size===1&&capacity===1;
 const density=swapDensity?(squad.density==='open'?'scattered':squad.density==='scattered'?'open':squad.density):squad.density;
 const scattered=density==='scattered';
 const openGap=density==='open'&&capacity===1?1:0;
 const gap=scattered?size:openGap;
 const spacing=size+gap, rowSpacing=size+openGap;
 const front = squad.front ?? (Math.min(occupied, defaultFront)-1)*spacing+size;
 if (!integer(front, size, ARMY_LIMIT * spacing) || !integer(squad.wait ?? 0, 0, 10000)) throw new Error(t('squad.error.front'));
 const columns = Math.max(1,Math.floor((front-size) / spacing)+1);
 const depth = (Math.ceil(occupied / columns)-1)*rowSpacing+size;
 const slots = Array.from({length:squad.count}, (_, i) => {
  const group = Math.floor(i / packing);
  const row=Math.floor(group / columns);
  return {x:depth - size - row * rowSpacing, y:(group % columns) * spacing+(scattered?(row%2)*size:0), slot:i % packing};
 });
 const actualFront=scattered?slots.reduce((max,p)=>Math.max(max,p.y+size),0):(columns-1)*spacing+size;
 return {slots, front:actualFront, depth, size, packing};
}
export function createArmy({id, name, squads = [], officers = [], battlePlan = []}) {
 return normalizeArmy({id, name, squads, officers, battlePlan});
}
/** Resolve intended slots in priority order, preserving every soldier. */
export function armyDeployment(army, side = 0) {
 if (!Array.isArray(army.squads) || !Array.isArray(army.officers)) throw new Error('Army requires squads and officers');
 const units=[], squads=[], ids=new Set(), jobs=[];
 const occupied=new Float64Array(ARMY_WIDTH*BATTLE_HEIGHT), rng=createRng(0x4445504c);
 const check = source => {
  if(typeof source.id!=='string'||!source.id||ids.has(source.id))throw new Error('Invalid or duplicate formation ID');
  ids.add(source.id);
  if(!Number.isSafeInteger(source.x)||!Number.isSafeInteger(source.y))throw new Error(t('squad.error.bounds'));
 };
 for(const source of [...army.squads,...army.officers]) {
  check(source);
  const officer=army.officers.includes(source), def=definition(officer?source.type:squadGroups(source)[0]?.type);
  if(officer&&!def.officer)throw new Error(t(officer?'squad.error.officer':'squad.error.type'));
  const layout=officer?{size:footprintOf(def),depth:footprintOf(def),front:footprintOf(def),packing:1,slots:[{x:0,y:0}]}:formationLayout(source);
  const id=`${side}:${source.id}`;
  if(!officer)squads.push({...source,type:squadGroups(source)[0].type,count:squadSize(source),id,side,front:layout.front,depth:layout.depth,x:side?BATTLE_WIDTH-source.x-layout.depth:source.x});
  jobs.push({source,def,officer,layout,id,priority:layout.size>=3?0:layout.size>=2?1:officer?2:3});
 }
 const count=jobs.reduce((n,j)=>n+(j.officer?1:squadGroups(j.source).reduce((sum,g)=>sum+g.count*(definition(g.type).rider?2:1),0)),0);
 if(count>ARMY_LIMIT)throw new Error(t('squad.error.limit',{count:ARMY_LIMIT}));
 jobs.sort((a,b)=>a.priority-b.priority || (b.source.x+b.layout.depth)-(a.source.x+a.layout.depth) || a.source.y-b.source.y);
 for(const {source,def,officer,layout,id} of jobs) {
  // Packing is allowed only between soldiers assigned to the same original slot.
  const slots=new Map();
  let placementSize=layout.size;
  const free=(x,y)=>{
   if(x<0||y<0||x+placementSize>ARMY_WIDTH||y+placementSize>BATTLE_HEIGHT)return false;
   for(let dy=0;dy<placementSize;dy++)for(let dx=0;dx<placementSize;dx++)if(occupied[(y+dy)*ARMY_WIDTH+x+dx])return false;
   return true;
  };
  for(const p of layout.slots) {
   placementSize=p.size??layout.size;
   const type=p.type??source.type, unitDef=definition(type);
   const key=`${p.x},${p.y}`;
   let position=slots.get(key);
   if(!position) {
    let x=source.x+p.x,y=source.y+p.y;
    if(!free(x,y)) {
     const cx=Math.max(0,Math.min(ARMY_WIDTH-placementSize,x)),cy=Math.max(0,Math.min(BATTLE_HEIGHT-placementSize,y));
     let found=false;
     for(let radius=0;radius<Math.max(ARMY_WIDTH,BATTLE_HEIGHT)&&!found;radius++) {
      let choices=0;
      for(let yy=Math.max(0,cy-radius);yy<=Math.min(BATTLE_HEIGHT-placementSize,cy+radius);yy++)
       for(let xx=Math.max(0,cx-radius);xx<=Math.min(ARMY_WIDTH-placementSize,cx+radius);xx++) {
        if(Math.max(Math.abs(xx-cx),Math.abs(yy-cy))!==radius||!free(xx,yy))continue;
        if(rng.int(++choices)===0){x=xx;y=yy;}
       }
      found=choices>0;
     }
     if(!found)throw new Error(t('squad.error.bounds'));
    }
    position={x,y};slots.set(key,position);
    for(let dy=0;dy<placementSize;dy++)for(let dx=0;dx<placementSize;dx++)occupied[(y+dy)*ARMY_WIDTH+x+dx]=1;
   }
   const {x,y}=position,cell=y*BATTLE_WIDTH+(side?BATTLE_WIDTH-x-footprintOf(unitDef.rider?definition('horse'):unitDef):x);
   if(officer)units.push({type,side,cell,officerId:id});
   else if(unitDef.rider){const horse=units.length;units.push({type:'horse',side,cell,squadId:id,member:false});units.push({type,side,cell,squadId:id,mountedOn:horse,member:true});}
   else units.push({type,side,cell,squadId:id,member:true});
  }
 }
 return {units,squads};
}
function previewCells(units) {
 const cells=new Uint8Array(BATTLE_WIDTH*BATTLE_HEIGHT);
 for(const u of units) {
  if(u.mountedOn !== undefined) continue;
  const index=UNIT_TYPE_LIST.findIndex(d=>d.id===u.type), size=footprintOf(UNIT_TYPE_LIST[index]);
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) cells[u.cell+y*BATTLE_WIDTH+x]=x||y?partValueOfType(index):index+1;
 }
 return cells;
}
export function normalizeArmy(value) {
 if(typeof value.id!=='string' || !value.id || typeof value.name!=='string') throw new Error('Invalid army');
 const army={...createPreset({id:value.id,name:value.name}),kind:'army',squads:structuredClone(value.squads??[]),officers:structuredClone(value.officers??[]),battlePlan:normalizeBattlePlan(value.battlePlan)};
 const deployment=armyDeployment(army);
 army.cells=previewCells(deployment.units); army.units=deployment.units;
 return army;
}
export function armyCount(army) { return armyDeployment(army).units.length; }
export function armyBattleError(left,right) {
 if(!left||!right) return t('army.chooseBoth');
 try { if(!armyCount(left)||!armyCount(right)) return t('army.emptyError'); } catch(error) { return error.message; }
 return null;
}
export function composeArmies(left,right) {
 const error=armyBattleError(left,right); if(error) throw new Error(error);
 const a=armyDeployment(left,0), b=armyDeployment(right,1);
 for(const u of b.units) if(u.mountedOn!==undefined) u.mountedOn+=a.units.length;
 const units=[...a.units,...b.units];
 const battlePlans=[normalizeBattlePlan(left.battlePlan),normalizeBattlePlan(right.battlePlan)];
 return {...createPreset({id:'battle',name:`${left.name} × ${right.name}`}),units,squads:[...a.squads,...b.squads],cells:previewCells(units),battlePlans};
}
export function armyToJson(army) {
 armyDeployment(army);
 const battlePlan=normalizeBattlePlan(army.battlePlan);
 return {kind:'army',version:2,id:army.id,name:army.name,squads:structuredClone(army.squads),officers:structuredClone(army.officers),...(battlePlan.length?{battlePlan}:{})};
}
export function armyFromJson(value) {
 if(value?.kind!=='army'||value.version!==2||!Array.isArray(value.squads)||!Array.isArray(value.officers)) return null;
 try { return normalizeArmy(value); } catch { return null; }
}
export function createStarterArmies() {
 return [0,1].map(i=>createArmy({id:entityId(),name:`${t('preset.starter')} · ${t(`side.${i}`)}`,squads:[
  {id:entityId(),type:'warrior',count:90,formation:'block',density:'closed',front:6,wait:0,x:75,y:40},
  {id:entityId(),type:'archer',count:60,formation:'line',density:'open',front:20,wait:0,x:65,y:33},
 ],officers:[]}));
}
