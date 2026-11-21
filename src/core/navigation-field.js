/** Reusable integer-cost Dijkstra workspace; shared by the solver and Workers. */
export function createFieldBuilder(neighbors){
 const count=neighbors.length/8;
 // Reusable intrusive Dial queue: edge weights are integers in [2, 4].
 const heads=new Int32Array(5),next=new Int32Array(count),previous=new Int32Array(count),queued=new Uint8Array(count);
 const diagonal=[1,0,1,0,0,1,0,1];
 return (profile,seeds,distance=new Int32Array(count))=>{
  distance.fill(-1);
  heads.fill(-1);queued.fill(0);let pending=0;
  const put=(c,cost)=>{
   const bucket=cost%5,head=heads[bucket];
   previous[c]=-1;next[c]=head;if(head>=0)previous[head]=c;
   heads[bucket]=c;queued[c]=1;pending++;
  };
  const remove=(c,cost)=>{
   const before=previous[c],after=next[c];
   if(before>=0)next[before]=after;else heads[cost%5]=after;
   if(after>=0)previous[after]=before;
   queued[c]=0;pending--;
  };
  for(const c of seeds)if(c>=0&&c<count&&!profile.blocked[c]&&distance[c]!==0){distance[c]=0;put(c,0);}
  for(let cost=0;pending;cost++){
   const bucket=cost%5;
   while(heads[bucket]>=0){
    const c=heads[bucket];remove(c,cost);
    const mask=profile.transitions[c],penalty=profile.penalty[c],base=c*8;
    for(let d=0;d<8;d++)if(mask&(1<<d)){
     const nb=neighbors[base+d],value=cost+2+diagonal[d]+penalty,old=distance[nb];
     if(old<0||value<old){if(queued[nb])remove(nb,old);distance[nb]=value;put(nb,value);}
    }
   }
  }
  return distance;
 };
}
