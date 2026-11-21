/** Battlefield-only vegetation. Surrounding landscape and terrain keep their own original layout. */
import { createRng } from './rng.js';
export const TREE_VOLUME_MAX = 0.005;
export const GROVE_TREE_MIN = 10;
export const GROVE_TREE_MAX = 25;
/** Double area at half density keeps the approximate shrub count per thicket unchanged. */
export const SHRUB_AREA_SCALE = Math.SQRT2;
export const SHRUB_PATCH_MULTIPLIER = 5;
export const SHRUB_ACCENT_GROUPS = 100;

/** Distance from deployed troops, including space between nearby ranks, not just occupied cells. */
export function createPlantMap(field, seed, grid = null) {
	const {width,height} = field, rng = createRng(seed ^ 0x706c616e);
	const clearance = new Uint16Array(width * height).fill(width + height);
	const blocked = grid ? Uint8Array.from(grid.used, v => v ? 1 : 0) : new Uint8Array(width * height);
	for (let c=0;c<clearance.length;c++) if(blocked[c]) clearance[c]=0;
	for(let z=0;z<height;z++)for(let x=0;x<width;x++){
		const c=z*width+x;
		if(x)clearance[c]=Math.min(clearance[c],clearance[c-1]+1);
		if(z)clearance[c]=Math.min(clearance[c],clearance[c-width]+1);
	}
	for(let z=height-1;z>=0;z--)for(let x=width-1;x>=0;x--){
		const c=z*width+x;
		if(x+1<width)clearance[c]=Math.min(clearance[c],clearance[c+1]+1);
		if(z+1<height)clearance[c]=Math.min(clearance[c],clearance[c+width]+1);
	}
	const groves=[], shrubPatches=[], wanted=2+rng.int(2);
	const findPatch = (radius, existing, gap = 8, avoidTroops = true) => {
		for(let attempt=0;attempt<600;attempt++){
			const x=radius+3+rng.float()*Math.max(0,width-2*radius-6);
			const z=radius+3+rng.float()*Math.max(0,height-2*radius-6);
			if(x>=width||z>=height)continue;
			// Entire patch plus a buffer must be clear: no islands with troop-shaped cutouts.
			let clear=true;
			for(let dz=-Math.ceil(radius)-2;dz<=radius+2&&clear;dz++)for(let dx=-Math.ceil(radius)-2;dx<=radius+2;dx++){
				const px=Math.floor(x+dx),pz=Math.floor(z+dz);
				if(px<0||pz<0||px>=width||pz>=height||(avoidTroops&&clearance[pz*width+px]<3)){clear=false;break;}
			}
			if(clear&&existing.every(g=>Math.hypot(x-g.x,z-g.z)>radius+g.rx+gap))return {x,z,rx:radius,rz:radius*(.8+rng.float()*.3)};
		}
		return null;
	};
	for(let i=0;i<wanted;i++){
		const g=findPatch(4.5+rng.float()*2,groves);
		if(g)groves.push({...g,treeCount:GROVE_TREE_MIN+rng.int(GROVE_TREE_MAX-GROVE_TREE_MIN+1)});
	}
	const shrubCount = (5 + rng.int(4)) * SHRUB_PATCH_MULTIPLIER;
	for(let i=0;i<shrubCount;i++){
		const p=findPatch((1.8+rng.float()*1.8)*SHRUB_AREA_SCALE,[...groves,...shrubPatches],3,false);
		if(p)shrubPatches.push(p);
	}
	return {seed,groves,shrubPatches,blocked,clearance};
}
export function woodlandAt(map,field,x,z){
	if(x<0||z<0||x>=field.width||z>=field.height)return 0;
	return map.groves.some(g=>Math.hypot((x-g.x)/g.rx,(z-g.z)/g.rz)<1)?1:0;
}

/** Dense sub-clumps, with empty space between thickets instead of independent scattered shrubs. */
export function planShrubPositions(map,field){
	const rng=createRng(map.seed^0x73687275),items=[];
	for(const patch of [...map.groves,...map.shrubPatches]){
		// Grove geometry stays unchanged; only its shrub understory spreads farther.
		const spread = map.groves.includes(patch) ? SHRUB_AREA_SCALE : 1;
		const subclumps=3+rng.int(4);
		for(let k=0;k<subclumps;k++){
			const angle=rng.float()*Math.PI*2,r=Math.sqrt(rng.float())*.75;
			const cx=patch.x+Math.cos(angle)*patch.rx*r*spread,cz=patch.z+Math.sin(angle)*patch.rz*r*spread;
			for(let n=0,count=7+rng.int(9);n<count;n++){
				const a=rng.float()*Math.PI*2,d=Math.sqrt(rng.float())*(.65+rng.float()*.8)*SHRUB_AREA_SCALE;
				const x=cx+Math.cos(a)*d,z=cz+Math.sin(a)*d;
				if(x>=0&&z>=0&&x<field.width&&z<field.height)items.push({x,z});
			}
		}
	}
	// Sparse accents in the open ground: one shrub or a tiny group of two or three.
	const accents = SHRUB_ACCENT_GROUPS;
	for(let group=0;group<accents;group++){
		let center=null;
		for(let attempt=0;attempt<40;attempt++){
			const x=.5+rng.float()*Math.max(0,field.width-1),z=.5+rng.float()*Math.max(0,field.height-1);
			if([...map.groves,...map.shrubPatches].every(p=>Math.hypot(x-p.x,z-p.z)>Math.max(p.rx,p.rz)+2)){
				center={x,z};break;
			}
		}
		if(!center)continue;
		for(let i=0,count=1+rng.int(3);i<count;i++){
			const a=rng.float()*Math.PI*2,d=rng.float()*.55;
			const x=center.x+Math.cos(a)*d,z=center.z+Math.sin(a)*d;
			if(x>=0&&z>=0&&x<field.width&&z<field.height)items.push({x,z,accentGroup:group});
		}
	}
	return items;
}
