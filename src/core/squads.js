import {squadOrder} from './orders.js';
import {createRng} from './rng.js';
import {breakthroughDepth} from './battle-zones.js';
/** Squads coordinate orders, never a physical formation or assigned soldier slots. */
export function createSquadController(definitions, spawns, context) {
 const {width,height}=context;
 const marchRng=createRng((context.seed??0)^0x4d415243), volleyRng=createRng((context.seed??0)^0x564f4c4c);
 const membership=new Map(), actors=new Map(), marchWaves=new Map(), shotTicks=new Map();
 // Breakthrough progress belongs to each soldier; contact never releases comrades.
 const breakthrough=new Map(), fighting=new Set(), centering=new Set(), arrived=new Set();
 const state=definitions.map((d,index)=>({...d,index,facing:d.side?2:0,members:[],live:[],status:'waiting',target:null,volley:-1,assault:false,ranged:false,collectUntil:null,nextVolley:0}));
 const byId=new Map(state.map(s=>[s.id,s]));
 // Initial ranks only determine when every archer rank has reached firing range.
 const ranks=new Map();
 for(let u=0;u<spawns.length;u++) {
  const s=byId.get(spawns[u].squadId);if(!s)continue;
  membership.set(u,s.index);ranks.set(u,(spawns[u].cell??context.cell(u))%width);
  if(spawns[u].member!==false)s.members.push(u);
 }
 const initialMembership=new Map(membership),changes=[],timelines=state.map(()=>[]),volleys=[],last=new Map();
 let tick=0,enemies=[[],[]];
 const dist=(a,b)=>Math.max(Math.abs(a%width-b%width),Math.abs(Math.floor(a/width)-Math.floor(b/width)));
 const distance=u=>context.enemyDistance?context.enemyDistance(u):enemies[1-context.side(u)].reduce((best,v)=>Math.min(best,dist(context.cell(u),context.cell(v))),Infinity);
 const ready=u=>{const d=distance(u);return d>=0&&d<=context.range(u);};
 function record(s) {
  // These coordinates are a derived marker position, never movement constraints.
  if(s.live.length){s.x=s.live.reduce((n,u)=>n+context.cell(u)%width,0)/s.live.length;s.y=s.live.reduce((n,u)=>n+Math.floor(context.cell(u)/width),0)/s.live.length;}
  const value={tick,index:s.index,x:s.x,y:s.y,front:0,depth:0,facing:s.facing,status:s.status,target:s.target,count:s.members.filter(u=>context.alive(u)).length,volley:s.volley};
  const key=JSON.stringify({...value,tick:0});if(last.get(s.index)!==key){changes.push(value);timelines[s.index].push(value);last.set(s.index,key);}
 }
 function update(now) {
  tick=now;if(!state.length)return;
  actors.clear();enemies=[[],[]];for(const s of state)s.live=[];
  for(let u=0;u<context.count();u++) {
   if(!context.alive(u)||context.side(u)>1||context.mounted(u))continue;
   enemies[context.side(u)].push(u);
   const s=state[membership.get(u)];if(!s)continue;
   // Disabled soldiers remain part of readiness/ammunition checks and the marker.
   s.live.push(u);actors.set(u,s);if(!ranks.has(u))ranks.set(u,context.cell(u)%width);
  }
  for(const s of state) {
   s.volley=-1;
   s.speed=s.live.reduce((speed,u)=>Math.min(speed,context.speed(u)),4);
   if(!s.live.length){s.status=s.members.some(u=>context.alive(u))?'waiting':'destroyed';record(s);continue;}
   if(tick%2===0)for(const u of s.live)marchWaves.set(u,marchRng.int(2));
   const shooters=s.live.filter(u=>context.ammo(u));
   if(shooters.length)s.ranged=true;
   const order=squadOrder(s,{ranged:s.ranged?[{}]:[]});
   if(order==='stand-cast'||order==='advance-cast') {
    s.status=order==='stand-cast'?'waiting':'marching';s.target=null;record(s);continue;
   }
   if(order.startsWith('breakthrough-')) {
    if(s.assault){s.status='assault';s.target=null;record(s);continue;}
    const depth=breakthroughDepth(width,s.side,order.slice(13));
    for(const u of s.live) {
     breakthrough.set(u,depth);
     if(arrived.has(u))continue;
     if(context.contact(u))fighting.add(u);
     else if(distance(u)>3||distance(u)<0)fighting.delete(u);
     if(fighting.has(u))continue;
     const x=context.cell(u)%width,y=Math.floor(context.cell(u)/width);
     if(s.side?x<=depth:x>=depth)centering.add(u);
     // A narrow central band accommodates even-sized and multicell fighters.
     if(centering.has(u)&&Math.abs(y-(height-1)/2)<=1.5)arrived.add(u);
    }
    s.assault=s.live.every(u=>arrived.has(u));
    s.status=s.assault?'assault':'marching';s.target=null;record(s);continue;
   }
   const hold=order.startsWith('hold-')?Number(order.slice(5)):0;
   const waiting=Math.floor(tick/4)<hold, stationary=order==='stand-shoot';
   const contact=s.live.some(u=>context.contact(u));
   const atFront=s.live.some(u=>s.side?context.cell(u)%width<=width/2:context.cell(u)%width>=width/2-1);
   // Assault is irreversible and releases the entire squad, including archers.
   if(contact||(s.ranged&&!shooters.length)||(!waiting&&!s.ranged&&atFront))s.assault=true;
   if(s.assault){s.status='assault';s.target=null;record(s);continue;}
   s.status=waiting||stationary?'waiting':'marching';
   if(s.ranged) {
    const eligible=shooters.filter(ready),allReady=eligible.length===shooters.length;
    // Losing every reachable target starts a fresh approach/readiness cycle.
    // Keep the volley cooldown: advancing must not grant extra attacks.
    if(!eligible.length) {
     s.firing=false;s.collectUntil=null;
     for(const u of s.live)shotTicks.delete(u);
    }
    const liveRanks=new Set(shooters.map(u=>ranks.get(u))),readyRanks=new Set(eligible.map(u=>ranks.get(u)));
    // Keep advancing until even the rear ranks can shoot. Then allow at most
    // one turn for stragglers, without ever reforming into assigned positions.
    if(s.status!=='waiting'&&s.firing)s.status='shooting';
    if(allReady||readyRanks.size===liveRanks.size) {
     if(s.collectUntil===null)s.collectUntil=tick+4;
    }
    if(allReady||(s.collectUntil!==null&&tick>=s.collectUntil))s.firing=true;
    if((s.firing||stationary)&&!waiting)s.status='shooting';
    if(eligible.length&&(s.firing||waiting||stationary)&&tick>=s.nextVolley) {
     s.volley=tick;
     for(const u of eligible)shotTicks.set(u,tick+volleyRng.int(2));
     s.nextVolley=tick+4*Math.max(1,context.cooldown(eligible[0]));
     volleys.push({tick,index:s.index,target:null});
    }
   }
   record(s);
  }
 }
 const coordinated=u=>{const s=actors.get(u);return !!s&&!s.assault&&(!breakthrough.has(u)||!fighting.has(u)&&!arrived.has(u));};
 return {
  state,changes,timelines,volleys,membership,update,
  orderAssault(side) {
   for (const squad of state) {
    if (squad.side !== side) continue;
    squad.order = 'attack';
    squad.assault = true;
   }
  },
  index:u=>membership.get(u)??-1,initialIndex:u=>initialMembership.get(u)??-1,
  spellPriority:u=>state[membership.get(u)]?.spellPriority??'standard',
  castingOrder:u=>['stand-cast','advance-cast'].includes(state[membership.get(u)]?.order),
  targetPriority:u=>state[membership.get(u)]?.targetPriority??'nearest',
  goal:u=>breakthrough.has(u)?(centering.has(u)?Math.floor((height-1)/2)*width+context.cell(u)%width:Math.floor(context.cell(u)/width)*width+breakthrough.get(u)):Math.floor(context.cell(u)/width)*width+(context.side(u)?0:width-1),
  breakthrough:u=>breakthrough.has(u),
  inCombat:u=>!!actors.get(u)?.assault||fighting.has(u)||arrived.has(u),coordinated,
  marching:u=>coordinated(u)&&actors.get(u).status==='marching',
  speed:u=>actors.get(u)?.speed??context.speed(u),
  marchStep:u=>{if(!actors.has(u))return false;const speed=actors.get(u).speed;return speed===4||(speed!==1||tick%4<2)&&tick%2>=(marchWaves.get(u)??0);},
  canMove:u=>coordinated(u)&&actors.get(u).status==='marching'&&shotTicks.get(u)!==tick&&(!['stand-cast','advance-cast'].includes(actors.get(u).order)||context.spellRange(u)>1&&(distance(u)<0||distance(u)>context.spellRange(u))),
  volley:u=>coordinated(u)&&actors.get(u).volley===tick,
  shootNow:u=>coordinated(u)&&shotTicks.get(u)===tick,
  aim(u,range){if(context.aim)return context.aim(u,range);const from=context.cell(u);for(const v of enemies[1-context.side(u)])if(dist(from,context.cell(v))<=range)return context.cell(v);return -1;},
  priority:u=>(context.side(u)?-1:1)*(context.cell(u)%width),
  snapshot:()=>state.map(s=>({index:s.index,x:s.x,y:s.y,front:0,depth:0,facing:s.facing,status:s.status,target:s.target,count:s.members.filter(u=>context.alive(u)).length,volley:s.volley})),
  definitions:definitions.map((s,index)=>({...s,index,members:state[index].members})),
 };
}

/** Binary search makes rewind independent of the previously displayed frame. */
export function squadStatesAt(record,time) {
 const result=(record.squads??[]).map((s,index)=>({...s,index,status:'waiting',target:null,count:s.members.length,volley:-1}));
 const timelines=record.squadTimelines??[];
 for(let i=0;i<timelines.length;i++){const list=timelines[i];let lo=0,hi=list.length;while(lo<hi){const mid=(lo+hi)>>1;if(list[mid].tick<=time)lo=mid+1;else hi=mid;}if(lo)Object.assign(result[i],list[lo-1]);}
 return result;
}
