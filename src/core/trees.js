import { createPlantMap, woodlandAt, TREE_VOLUME_MAX } from './plants.js';
/**
 * Расстановка деревьев перед боем. Чистая логика, без DOM и без three.js.
 *
 * Деревья ставятся после бойцов: им достаётся только свободный объём клеток, бойцы не сдвигаются.
 * Сначала выбираются 1..3 больших дерева в свободных квадратах 2×2.
 * Общий бюджет деревьев — 1–2% объёма поля. Основная масса растёт в 2–3 рощицах.
 *
 * Расстановка идёт своим seeded-генератором (от seed боя), поэтому один и тот же seed даёт одни и те же деревья.
 * Если плотность 0, генератор не трогается и бой совпадает с боем без деревьев.
 */

import { createRng } from './rng.js';
import { FULL_SLOT } from './grid.js';
import { TREE_LARGE_MAX, TREE_LARGE_FOOTPRINT, TREE_LARGE_TYPE, TREE_SMALL_TYPES, TREE_OLD_TYPES, TREE_OLD_SHARE } from '../data/trees.js';

/** Смещение seed, чтобы расстановка деревьев шла отдельным потоком, а не из генератора боя. */
const TREE_SEED_OFFSET = 0x7ee5;

/**
 * @typedef {object} PlannedTree
 * @property {number} cell Клетка дерева.
 * @property {string} type Id типа: малое или большое дерево.
 * @property {number} slot Слот 0..2 для малого дерева, FULL_SLOT для большого.
 */

/**
 * Генератор деревьев для боя. Отдельный поток от генератора боя: плотность не влияет на исход,
 * кроме самих деревьев.
 * @param {number} seed Seed боя.
 * @returns {import('./rng.js').Rng}
 */
export function createTreeRng(seed) {
	return Object.assign(createRng((seed + TREE_SEED_OFFSET) >>> 0), { plantSeed: seed });
}

/**
 * Выбирает клетки под деревья. Сетка только читается: бойцы уже стоят на своих местах.
 * @param {import('./grid.js').Grid} grid Поле с уже поставленными бойцами.
 * @param {number} density Процент клеток с деревом, 0..TREE_DENSITY_MAX.
 * @param {import('./rng.js').Rng} rng Генератор деревьев, см. createTreeRng.
 * @returns {PlannedTree[]} Деревья в порядке клеток.
 */
export function planTrees(grid, density, rng) {
	/** @type {PlannedTree[]} */
	const trees = [];
	if (density <= 0) return trees;
	const plantMap = createPlantMap({width:grid.width,height:grid.height}, rng.plantSeed ?? 0, grid);
	trees.plantMap = plantMap;
	const budget = Math.floor(grid.cellCount * 3 * TREE_VOLUME_MAX);
	const reserved = new Uint8Array(grid.cellCount);
	const target = Math.min(1 + rng.int(TREE_LARGE_MAX), Math.floor(budget / 12));
	const candidates = [];
	const footprint = TREE_LARGE_FOOTPRINT;
	if (target > 0) for (let y = 0; y <= grid.height - footprint; y++) {
		for (let x = 0; x <= grid.width - footprint; x++) {
			const cell = y * grid.width + x;
			let empty = true;
			for (let dy = 0; dy < footprint; dy++) for (let dx = 0; dx < footprint; dx++) {
				if (grid.used[cell + dy * grid.width + dx]) empty = false;
			}
			if (empty && plantMap.clearance[cell] >= 5 && woodlandAt(plantMap, grid, x+1, y+1) < .1) candidates.push(cell);
		}
	}
	while (trees.length < target && candidates.length) {
		const index = rng.int(candidates.length), cell = candidates[index];
		candidates[index] = candidates[candidates.length - 1]; candidates.pop();
		const cells = [];
		for (let dy = 0; dy < footprint; dy++) for (let dx = 0; dx < footprint; dx++) cells.push(cell + dy * grid.width + dx);
		if (cells.some(cell => reserved[cell])) continue;
		for (const cell of cells) reserved[cell] = 1;
		trees.push({ cell, type: TREE_LARGE_TYPE, slot: FULL_SLOT });
	}


 let volume=trees.length*12;
 const occupied=new Set(trees.flatMap(t=>[t.cell,t.cell+1,t.cell+grid.width,t.cell+grid.width+1]));
 const place=(cell,old)=>{
  if(volume+(old?3:1)>budget||occupied.has(cell)||plantMap.clearance[cell]<3)return false;
  const species=rng.int(TREE_SMALL_TYPES.length);
  trees.push({cell,type:old?TREE_OLD_TYPES[species]:TREE_SMALL_TYPES[species],slot:old?FULL_SLOT:rng.int(3)});
  occupied.add(cell);volume+=old?3:1;return true;
 };
 for(const grove of plantMap.groves){
  let placed=0;
  for(let attempt=0;attempt<500&&placed<grove.treeCount;attempt++){
   const angle=rng.float()*Math.PI*2,r=Math.sqrt(rng.float());
   const x=Math.floor(grove.x+Math.cos(angle)*grove.rx*r),z=Math.floor(grove.z+Math.sin(angle)*grove.rz*r);
   if(x<0||z<0||x>=grid.width||z>=grid.height)continue;
   if(place(z*grid.width+x,placed<2||rng.float()<.2))placed++;
  }
  grove.treeCount=placed;
 }
 // Occasional isolated young trees or compact mixed-age groups, away from armies.
 plantMap.treeAccents=[];
 for(let group=0,count=2+rng.int(4);group<count;group++){
  for(let attempt=0;attempt<200;attempt++){
   const cell=rng.int(grid.cellCount),x=cell%grid.width,z=Math.floor(cell/grid.width);
   if(plantMap.clearance[cell]<8||woodlandAt(plantMap,grid,x,z)||occupied.has(cell))continue;
   const count=rng.float()<.5?1:3+rng.int(3);
   const cells=[cell];
   if(count>1){
    const nearby=[];
    for(let dz=-2;dz<=2;dz++)for(let dx=-2;dx<=2;dx++){
     const nx=x+dx,nz=z+dz,c=nz*grid.width+nx;
     if((dx||dz)&&nx>=0&&nz>=0&&nx<grid.width&&nz<grid.height&&!occupied.has(c)&&plantMap.clearance[c]>=3&&!woodlandAt(plantMap,grid,nx+.5,nz+.5))nearby.push(c);
    }
    while(cells.length<count&&nearby.length){const i=rng.int(nearby.length);cells.push(nearby[i]);nearby.splice(i,1);}
   }
   if(cells.length<count||volume+count+(count>1?2:0)>budget)continue;
   for(let i=0;i<cells.length;i++)place(cells[i],count>1&&i===0);
   plantMap.treeAccents.push({cells,oldCount:count>1?1:0});
   break;
  }
 }

 // Reach the 0.5% volume target without enlarging the 10–25-tree groves.
 // Additional accents retain one old tree plus young trees, or a single young tree.
 for(let attempt=0;volume<budget&&attempt<grid.cellCount*4;attempt++){
  const cell=rng.int(grid.cellCount),x=cell%grid.width,z=Math.floor(cell/grid.width);
  if(plantMap.clearance[cell]<6||occupied.has(cell)||woodlandAt(plantMap,grid,x+.5,z+.5))continue;
  const remaining=budget-volume;
  const count=remaining>=5?Math.min(3+rng.int(3),remaining-2):1;
  const cells=[cell];
  if(count>1){
   const nearby=[];
   for(let dz=-2;dz<=2;dz++)for(let dx=-2;dx<=2;dx++){
    const nx=x+dx,nz=z+dz,c=nz*grid.width+nx;
    if((dx||dz)&&nx>=0&&nz>=0&&nx<grid.width&&nz<grid.height&&!occupied.has(c)&&plantMap.clearance[c]>=3&&!woodlandAt(plantMap,grid,nx+.5,nz+.5))nearby.push(c);
   }
   while(cells.length<count&&nearby.length){const i=rng.int(nearby.length);cells.push(nearby[i]);nearby.splice(i,1);}
  }
  if(cells.length<count)continue;
  for(let i=0;i<cells.length;i++)place(cells[i],count>1&&i===0);
  plantMap.treeAccents.push({cells,oldCount:count>1?1:0});
 }
	return trees.sort((a, b) => a.cell - b.cell);
}
