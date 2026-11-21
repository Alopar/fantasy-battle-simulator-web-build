import {createFieldBuilder} from './navigation-field.js';
let build,revision=-1,profiles=new Map();
globalThis.onmessage=({data})=>{
 try {
  if(data.type==='init'){build=createFieldBuilder(data.neighbors);profiles.clear();return;}
  if(data.profile){if(revision!==data.profile.revision){profiles.clear();revision=data.profile.revision;}profiles.set(data.profile.id,data.profile);}
  const distance=build(profiles.get(data.profileId),data.seeds);
  globalThis.postMessage({id:data.id,distance},[distance.buffer]);
 } catch(error){globalThis.postMessage({id:data.id,error:String(error)});}
};
