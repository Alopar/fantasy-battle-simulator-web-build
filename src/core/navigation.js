import {createFieldBuilder} from './navigation-field.js';
/** Shared obstacle-aware navigation. Dynamic occupancy is resolved by the battle grid. */
export function createNavigation({width,height,neighbors,neutral,canCrush,volume,footprint,squad}) {
 const count=width*height, profiles=new Map(), fields=new Map(), trails=new Map(), stalled=new Map(),groups=new Map();
 let tick=0, terrain=new Uint8Array(count);
 let capacity=256,historyCells=new Int32Array(capacity*8),historyTicks=new Int32Array(capacity*8),historyCount=new Uint8Array(capacity),historyCursor=new Uint8Array(capacity);
 function ensureHistory(u){
  if(u<capacity)return;
  while(u>=capacity)capacity*=2;
  const grow=(old,length)=>{const array=new old.constructor(length);array.set(old);return array;};
  historyCells=grow(historyCells,capacity*8);historyTicks=grow(historyTicks,capacity*8);
  historyCount=grow(historyCount,capacity);historyCursor=grow(historyCursor,capacity);
 }
 const buildField=createFieldBuilder(neighbors);
 let profileSerial=0,revision=0;
 const stats={prepared:0,reused:0};
 const diagonal=[1,0,1,0,0,1,0,1];
 function begin(now) {
  tick=now;
  let changed=false;for(let c=0;c<count;c++)if(terrain[c]!==neutral(c)){changed=true;terrain[c]=neutral(c);}
  if(changed){revision++;profiles.clear();fields.clear();}
  for(const [id,trace] of trails){for(const [c,t] of trace)if(tick-t>24)trace.delete(c);if(!trace.size)trails.delete(id);}
 }
 function profile(u) {
  const size=footprint(u),v=volume(u),crush=canCrush(u),key=`${size}:${v}:${+crush}`;
  if(profiles.has(key))return profiles.get(key);
  const blocked=new Uint8Array(count),penalty=new Uint8Array(count);
  for(let c=0;c<count;c++) {
   const x=c%width,y=Math.floor(c/width);
   if(x+size>width||y+size>height){blocked[c]=1;continue;}
   for(let dy=0;dy<size;dy++)for(let dx=0;dx<size;dx++) {
    const n=terrain[c+dy*width+dx];
    if(n+v>3&&!(crush&&n<3))blocked[c]=1;
   }
  }
  for(let c=0;c<count;c++)if(!blocked[c])for(let d=0;d<8;d++){const nb=neighbors[c*8+d];if(nb>=0&&blocked[nb])penalty[c]=1;}
  const transitions=new Uint8Array(count);
  for(let c=0;c<count;c++)if(!blocked[c])for(let d=0;d<8;d++){
   const nb=neighbors[c*8+d];if(nb<0||blocked[nb])continue;
   const dx=nb%width-c%width,dy=Math.floor(nb/width)-Math.floor(c/width);
   if(dx&&dy&&(blocked[c+dx]||blocked[c+dy*width]))continue;
   transitions[c]|=1<<d;
  }
  const p={key,blocked,penalty,transitions,revision,id:++profileSerial};profiles.set(key,p);return p;
 }
 // Async solvers warm known dynamic goals from the tick snapshot before actions.
 function field(u,key,seeds,persistent=false) {
  const p=profile(u),cacheKey=`${p.key}/${key}`;
  let entry=fields.get(cacheKey);
  if(entry&&(persistent||entry.tick===tick)){if(entry.prepared)stats.reused++;return entry.distance;}
  const factory=typeof seeds==='function'?seeds:null;
  const targets=Int32Array.from(factory?factory():seeds);
  const distance=buildField(p,targets,entry?.distance);
  fields.set(cacheKey,{distance,tick,p,factory,persistent});return distance;
 }
 async function prepare(pool){
  const jobs=[];
  for(const [key,entry] of fields)if(!entry.persistent&&entry.factory&&entry.tick!==tick){
   const seeds=Int32Array.from(entry.factory());jobs.push({key,entry,seeds});
  }
  if(jobs.length<2)return;
  const results=await pool.build(jobs.map(({entry,seeds})=>({profile:entry.p,seeds})),neighbors);
  if(!results)return;
  for(let i=0;i<jobs.length;i++){
   const {key,entry}=jobs[i];stats.prepared++;
   fields.set(key,{...entry,distance:results[i],tick,prepared:true});
  }
 }
 // Only a soft envelope, sized from deployment; no slots, regroup order or hard leash.
 function updateSquads(squads,cell){
  for(const s of squads){
   let group=groups.get(s.index);
   if(!s.live.length){if(group)group.count=0;continue;}
   if(!group){
    let minX=width,maxX=0,minY=height,maxY=0;
    for(const u of s.live){const c=cell(u),x=c%width,y=Math.floor(c/width);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);}
    group={radiusX:Math.max(3,(maxX-minX)/2+2),radiusY:Math.max(3,(maxY-minY)/2+2)};groups.set(s.index,group);
   }
   group.x=s.x;group.y=s.y;group.count=s.live.length;
   if(group.side!==s.side){group.headingX=s.side?-1:1;group.headingY=0;group.side=s.side;}
   const moved=Math.hypot(group.moveX??0,group.moveY??0);
   if(moved>(group.moves??0)*.2&&moved>0){group.headingX=group.moveX/moved;group.headingY=group.moveY/moved;}
   group.moveX=0;group.moveY=0;group.moves=0;
   let lead=0;
   for(const u of s.live){
    const c=cell(u),dx=c%width-group.x,dy=Math.floor(c/width)-group.y;
    if(Math.abs(dx)<=group.radiusX+24&&Math.abs(dy)<=group.radiusY+24)lead=Math.max(lead,dx*group.headingX+dy*group.headingY);
   }
   group.headX=group.x+group.headingX*lead;group.headY=group.y+group.headingY*lead;
   group.length=Math.abs(group.headingX)*group.radiusX+Math.abs(group.headingY)*group.radiusY;
   group.breadth=Math.abs(group.headingY)*group.radiusX+Math.abs(group.headingX)*group.radiusY;
  }
 }
 function cohesionPotential(group,c){
  const x=c%width,y=Math.floor(c/width);
  const behind=Math.max(0,(group.headX-x)*group.headingX+(group.headY-y)*group.headingY);
  const lateral=Math.abs((x-group.x)*group.headingY-(y-group.y)*group.headingX);
  // The head is never pulled back along its heading; only stragglers catch up.
  return .12*(behind+lateral)+Math.max(0,behind-group.length*2)+Math.max(0,lateral-group.breadth);
 }
 function choose(u,from,distance,allowed,occupancy,cohesive=false) {
  if(distance[from]<0)return -1;
  const p=profile(u),trace=trails.get(squad(u)),pastCount=historyCount[u]??0,historyBase=u*8;
  let group=cohesive?groups.get(squad(u)):null;
  if(group&&(group.count<2||Math.abs(from%width-group.x)>group.radiusX+24||Math.abs(Math.floor(from/width)-group.y)>group.radiusY+24))group=null;
  const currentCohesion=group?cohesionPotential(group,from):0;
  const leading=!!group&&((from%width-group.headX)*group.headingX+(Math.floor(from/width)-group.headY)*group.headingY>=0);
  let best=-1,bestScore=Infinity;
  const escape=(stalled.get(u)??0)>=2;
  for(let d=0;d<8;d++) {
   const nb=neighbors[from*8+d];if(nb<0||p.blocked[nb]||distance[nb]<0||!allowed(nb))continue;
   if(!(p.transitions[from]&(1<<d)))continue;
   const advance=group?(nb%width-from%width)*group.headingX+(Math.floor(nb/width)-Math.floor(from/width))*group.headingY:0;
   let cohesion=group?cohesionPotential(group,nb)-currentCohesion:0;
   if(leading&&advance<0)cohesion=Math.max(0,cohesion);
   // A modest lateral/backward correction is allowed only towards the squad.
   if(distance[nb]>=distance[from]+(escape?7:0)&&!(group&&cohesion<0&&distance[nb]<=distance[from]+2))continue;
   let personal=0;for(let h=0;h<pastCount;h++)if(historyCells[historyBase+h]===nb)personal=Math.max(personal,Math.max(0,6-(tick-historyTicks[historyBase+h])*.5));
   const age=tick-(trace?.get(nb)??-1000),attraction=group?advance>=0?Math.max(0,1-age/24):0:distance[nb]<distance[from]?Math.max(0,1-age/24):0;
   const score=distance[nb]+p.penalty[nb]*.1+occupancy(nb)*.1+personal-attraction*(group?1.2:.15)+(diagonal[d]?.2:0)+cohesion*2-advance*.65;
   if(score<bestScore){bestScore=score;best=nb;}
  }
  stalled.set(u,best<0?(stalled.get(u)??0)+1:0);return best;
 }
 function record(u,from,to) {
  ensureHistory(u);
  const cursor=historyCursor[u],index=u*8+cursor;
  historyCells[index]=from;historyTicks[index]=tick;
  historyCursor[u]=(cursor+1)&7;historyCount[u]=Math.min(8,historyCount[u]+1);
  const id=squad(u);if(id<0)return;
  const group=groups.get(id);if(group){group.moveX+=(to%width-from%width);group.moveY+=Math.floor(to/width)-Math.floor(from/width);group.moves++;}
  let trace=trails.get(id);if(!trace)trails.set(id,trace=new Map());trace.set(to,tick);
 }
 return {begin,field,choose,record,prepare,stats,updateSquads};
}

