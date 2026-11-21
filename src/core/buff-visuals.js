import {presentationTimeline} from './presentation-time.js';
import {EFFECT_LIST, isEffectActive} from '../data/effects.js';
import {EFFECT_VISUALS, BUFF_APPLY_TICKS} from '../data/effect-visuals.js';

/** Indexed histories: application bursts are transitions, never duration countdowns. */
export function createBuffVisualTimeline(record) {
 const times=presentationTimeline(record).effectTime, histories=new Map();
 const changes=record.effectChanges ?? [];
 for(let at=0;at<changes.length;at+=4) {
  const unit=changes[at+1], effect=changes[at+2];
  if(EFFECT_VISUALS[EFFECT_LIST[effect]?.id] !== 'protection')continue;
  const key=`${unit}:${effect}`;
  if(!histories.has(key))histories.set(key,{unit,changes:[]});
  histories.get(key).changes.push({time:times[at/4]??changes[at],value:changes[at+3]});
 }
 for(const h of histories.values()) {
  h.changes.sort((a,b)=>a.time-b.time);
  let applied=-Infinity,active=false;
  for(const c of h.changes) {
   if(isEffectActive(c.value)&&!active)applied=c.time;
   active=isEffectActive(c.value);c.applied=applied;
  }
 }
 return (time,frame,mounts)=>{
  frame.protection.fill(0);frame.buffApply.fill(0);
  for(const {unit,changes} of histories.values()) {
   let lo=0,hi=changes.length;
   while(lo<hi){const mid=(lo+hi)>>>1;if(changes[mid].time<=time)lo=mid+1;else hi=mid;}
   if(!lo||!frame.alive[unit]||!isEffectActive(changes[lo-1].value))continue;
   const shown=frame.mounted[unit]?mounts[unit]:unit;
   if(shown<0||!frame.alive[shown])continue;
   frame.protection[shown]=1;
   const age=time-changes[lo-1].applied;
   if(age>=0&&age<BUFF_APPLY_TICKS)frame.buffApply[shown]=Math.max(frame.buffApply[shown],1-age/BUFF_APPLY_TICKS);
  }
 };
}
