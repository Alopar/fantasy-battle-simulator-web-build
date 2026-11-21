/** Depth is measured from the rear edge towards the enemy in deployment. */
export const BATTLE_ZONES = [
 {id:'rear',start:0,end:.3,color:'#0c141e'},
 {id:'center',start:.3,end:.7,color:'#101b27'},
 {id:'front',start:.7,end:1,color:'#142130'},
];

/** Cell at the middle of the requested zone in the opposing half. */
export function breakthroughDepth(width,side,zone) {
 const half=width/2,sector=BATTLE_ZONES.find(s=>s.id===zone);
 const x=Math.floor(half+(1-(sector.start+sector.end)/2)*half);
 return side?width-1-x:x;
}
