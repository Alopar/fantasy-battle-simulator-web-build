/** Optional field Worker pool. No SharedArrayBuffer or isolation headers required. */
export function createNavigationPool({size=2,workerFactory=()=>new Worker(new URL('./navigation-worker.js',import.meta.url),{type:'module'})}={}){
 const workers=[];let disabled=false,serial=0;
 const stats={jobs:0,failures:0,workerCount:0};
 function dispose(){disabled=true;for(const slot of workers){slot.reject?.(new Error('Navigation pool stopped'));slot.worker.terminate();}workers.length=0;}
 function initialize(neighbors){
  if(workers.length||disabled)return;
  try {for(let i=0;i<Math.max(1,Math.min(4,size));i++){
   const worker=workerFactory(),slot={worker,profiles:new Set(),revision:-1,resolve:null,reject:null};workers.push(slot);
   worker.onmessage=({data})=>{if(data.error)slot.reject?.(new Error(data.error));else slot.resolve?.(data.distance);slot.resolve=null;slot.reject=null;};
   worker.onerror=error=>{slot.reject?.(error);dispose();};
   worker.postMessage({type:'init',neighbors});
  }stats.workerCount=workers.length;}catch{stats.failures++;dispose();}
 }
 async function build(jobs,neighbors){
  initialize(neighbors);if(disabled)return null;
  let cursor=0;const results=new Array(jobs.length);
  try {
   await Promise.all(workers.map(async slot=>{
    while(cursor<jobs.length&&!disabled){
     const index=cursor++,job=jobs[index],id=++serial;
     if(slot.revision!==job.profile.revision){slot.profiles.clear();slot.revision=job.profile.revision;}
     const profile=slot.profiles.has(job.profile.id)?undefined:job.profile;
     slot.profiles.add(job.profile.id);stats.jobs++;
     results[index]=await new Promise((resolve,reject)=>{
      slot.resolve=resolve;slot.reject=reject;
      // Transfer the tick snapshot seeds; each job owns its buffer.
      slot.worker.postMessage({id,profileId:job.profile.id,profile,seeds:job.seeds},[job.seeds.buffer]);
     });
    }
   }));
   return disabled?null:results;
  }catch{stats.failures++;dispose();return null;}
 }
 return {build,dispose,stats};
}
