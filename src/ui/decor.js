import { createPlantMap, planShrubPositions } from '../core/plants.js';
/**
 * Декор поля: кусты стоят билбордами.
 * Картинки берутся из assets/decor/ (см. decorAssets.js), здесь только расстановка.
 *
 * Расстановка считается из seed и размера поля, поэтому одно и то же поле всегда выглядит одинаково.
 * Кусты — билборды, как юниты: кадр всегда смотрит на камеру, низ кадра на земле.
 */

import * as THREE from '../vendor/three.module.js';
import { addAtmosphere } from './atmosphere.js';
import { addSpriteLighting } from './spriteLighting.js';
import { createDecorShadows, createDecorShadowTexture } from './decorShadows.js';
import { MAX_HEIGHT, MAX_WIDTH } from '../core/preset.js';
import { createRng } from '../core/rng.js';
import { hashUnit } from '../core/hash.js';
import { SPRITE_WORLD_HEIGHT, FRAME_WIDTH, FRAME_HEIGHT, drawUnitIcon } from './sprites.js';
import { UNIT_TYPE_LIST } from '../data/units.js';
import { TREE_SMALL_TYPES, TREE_OLD_SHARE, LANDSCAPE_TREE_TYPES } from '../data/trees.js';
import { getShrubAtlas, PROP_FRAME_WIDTH, PROP_FRAME_HEIGHT } from './decorAssets.js';

const DECOR_SEED = 21;
/** Среднее число кустов на клетку. Куст крупный, поэтому редкий. */
const SHRUB_PER_CELL = 0.1;
const SHRUB_SCALE = 2.5;

const BILLBOARD_VERTEX_SHADER = /* glsl */ `
attribute vec3 aPos;
attribute float aSize;
attribute float aFrame;
uniform float uFrameCount;
uniform float uAspect;
varying vec2 vUv;

void main() {
	vec4 mv = modelViewMatrix * vec4(aPos, 1.0);
	float w = aSize * uAspect;
	// Billboard в пространстве вида: низ кадра стоит на земле.
	mv.xy += vec2(position.x * w, (position.y + 0.5) * aSize);
	vUv = vec2((aFrame + uv.x) / uFrameCount, uv.y);
	gl_Position = projectionMatrix * mv;
}
`;

const DECOR_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;

void main() {
	vec4 color = texture2D(uMap, vUv);
	if (color.a < 0.5) discard;
	gl_FragColor = color;
}
`;

/**
 * @typedef {object} DecorInstance
 * @property {number} x Координата по X в клетках.
 * @property {number} [y] Высота поверхности; по умолчанию 0.
 * @property {number} z Координата по Z в клетках.
 * @property {number} frame Индекс варианта.
 * @property {number} scale Множитель размера относительно кадра юнита.
 */

/**
 * Выбирает, сколько объектов ставить в клетку, так чтобы в среднем выходило expected.
 * Например, 0.3 даёт в каждой четвёртой клетке примерно один объект.
 * @param {import('../core/rng.js').Rng} rng
 * @param {number} expected
 * @returns {number}
 */
function countPerCell(rng, expected) {
	const whole = Math.floor(expected);
	return whole + (rng.float() < expected - whole ? 1 : 0);
}

/**
 * Случайная точка внутри клетки, с отступом от краёв.
 * @param {import('../core/rng.js').Rng} rng
 * @returns {number} Смещение от 0.15 до 0.85 клетки.
 */
function inCellOffset(rng) {
	return 0.15 + rng.float() * 0.7;
}

/**
 * @param {import('../core/rng.js').Rng} rng
 * @param {number} minScale Нижняя граница множителя размера.
 * @returns {number} От minScale до 1.
 */
function sizeJitter(rng, minScale) {
	return minScale + rng.float() * (1 - minScale);
}

/**
 * @param {import('../core/rng.js').Rng} rng
 * @param {number} frameCount
 * @param {number} col
 * @param {number} row
 * @param {number} minScale
 * @returns {DecorInstance}
 */
function placeOne(rng, frameCount, col, row, minScale) {
	return {
		x: col + inCellOffset(rng),
		z: row + inCellOffset(rng),
		frame: rng.int(frameCount),
		scale: sizeJitter(rng, minScale),
	};
}

/**
 * Расставляет кусты по клеткам поля. Нужно вызывать после загрузки декора.
 * @param {{width: number, height: number}} field Размер поля в клетках.
 * @returns {DecorInstance[]} Координаты в клетках.
 */
export function planDecor(field, seed=0, plants=createPlantMap(field,seed)) {
 const rng=createRng(seed^0x73687275),frames=getShrubAtlas().frameCount;
 const shrubs=planShrubPositions(plants,field).map(p=>({...p,frame:rng.int(frames),scale:.65+rng.float()*.45}));
 return shrubs;
}

/**
 * @param {HTMLCanvasElement} canvas
 * @returns {THREE.CanvasTexture}
 */
function decorTexture(canvas) {
	const texture = new THREE.CanvasTexture(canvas);
	texture.minFilter = THREE.LinearFilter;
	texture.magFilter = THREE.LinearFilter;
	texture.generateMipmaps = false;
	return texture;
}

/**
 * Билборды одним InstancedBufferGeometry. Статичны: позиции не меняются за бой.
 * @param {DecorInstance[]} items
 * @param {{canvas: HTMLCanvasElement, frameCount: number}} atlas
 * @param {THREE.Texture | null} [sharedTexture]
 * @param {number} [sizeScale] Множитель ширины и высоты билборда.
 * @returns {{mesh: THREE.Object3D, dispose: () => void}}
 */
function createBillboards(items, atlas, sharedTexture = null, sizeScale = 1) {
	const n = items.length;
	if (n === 0) {
		return { mesh: new THREE.Group(), dispose() {} };
	}

	const texture = sharedTexture ?? decorTexture(atlas.canvas);
	const plane = new THREE.PlaneGeometry(1, 1);
	const geometry = new THREE.InstancedBufferGeometry();
	geometry.index = plane.index;
	geometry.setAttribute('position', plane.attributes.position);
	geometry.setAttribute('uv', plane.attributes.uv);
	geometry.instanceCount = n;

	const aPos = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
	const aSize = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
	const aFrame = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
	for (let i = 0; i < n; i++) {
		aPos.array[i * 3] = items[i].x;
		aPos.array[i * 3 + 1] = items[i].y ?? 0;
		aPos.array[i * 3 + 2] = items[i].z;
		aSize.array[i] = SPRITE_WORLD_HEIGHT * items[i].scale * sizeScale;
		aFrame.array[i] = items[i].frame;
	}
	geometry.setAttribute('aPos', aPos);
	geometry.setAttribute('aSize', aSize);
	geometry.setAttribute('aFrame', aFrame);

	const material = new THREE.ShaderMaterial({
		uniforms: {
			uMap: { value: texture },
			uFrameCount: { value: atlas.frameCount },
			uAspect: { value: PROP_FRAME_WIDTH / PROP_FRAME_HEIGHT },
		},
		vertexShader: BILLBOARD_VERTEX_SHADER,
		fragmentShader: DECOR_FRAGMENT_SHADER,
		side: THREE.DoubleSide,
	});
	addSpriteLighting(material, '1.0');
	addAtmosphere(material, 'mv', false);

	const mesh = new THREE.Mesh(geometry, material);
	// Shader positions live in aPos, so Three cannot derive their bounds from the unit quad.
	const bounds = new THREE.Box3();
	for (let i = 0; i < n; i++) {
		const size = aSize.array[i];
		bounds.expandByPoint(new THREE.Vector3(items[i].x - size, items[i].y ?? 0, items[i].z - size));
		bounds.expandByPoint(new THREE.Vector3(items[i].x + size, (items[i].y ?? 0) + size, items[i].z + size));
	}
	geometry.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere());

	const dispose = () => {
		geometry.dispose();
		material.dispose();
		if (!sharedTexture) texture.dispose();
		plane.dispose();
	};

	return { mesh, dispose };
}

/**
 * Кусты с масштабом кадра в 2.5 раза больше исходного.
 * @param {DecorInstance[]} shrubs
 * @returns {{mesh: THREE.Object3D, dispose: () => void}}
 */
export function createShrubs(shrubs) {
	const atlas = getShrubAtlas();
	const billboards = createBillboards(shrubs, atlas, null, SHRUB_SCALE);
	const texture = createDecorShadowTexture(atlas);
	const shadows = createDecorShadows(shrubs, atlas, texture, SHRUB_SCALE, PROP_FRAME_WIDTH / PROP_FRAME_HEIGHT);
	const mesh = new THREE.Group();
	mesh.add(shadows.mesh, billboards.mesh);
	return { mesh, dispose() { billboards.dispose(); shadows.dispose(); texture.dispose(); } };
}

/** Area-based budgets for nearby groves, the middle landscape and sparse distant woodland. */
export function landscapeDecorSettings(field) {
	const clearance = 6;
	const span = Math.hypot(field.width, field.height);
	const band = Math.max(24, Math.min(96, span * 0.3));
	const density = 0.1 + 0.12 * THREE.MathUtils.clamp((span - 28) / 196, 0, 1);
	const perCluster = 24;
	const outerLimits = [clearance + band, clearance + band * 3, Math.max(clearance + band * 7, span * 3)];
	// Keep the middle distance populated: perspective already makes far trees look sparse.
	const weights = [0.8, 0.3, 0.06];
	const zones = outerLimits.map((outer, i) => {
		const inner = i === 0 ? clearance : outerLimits[i - 1];
		const thickness = outer - inner;
		const sideArea = thickness * (field.height + 2 * outer);
		const endArea = thickness * (field.width + 2 * inner);
		const area = 2 * (sideArea + endArea);
		return { inner, outer, thickness, sideArea, endArea, area, desired: area * density * weights[i] / perCluster };
	});
	const desired = zones.reduce((sum, zone) => sum + zone.desired, 0);
	const budgetScale = Math.min(1, Math.floor(65536 / perCluster) / desired);
	for (const zone of zones) zone.clusters = Math.floor(zone.desired * budgetScale);
	const clusters = zones.reduce((sum, zone) => sum + zone.clusters, 0);
	const area = zones.reduce((sum, zone) => sum + zone.area, 0);
	return { clearance, band, area, density, perCluster, clusters, zones, outer: outerLimits[2] };
}

/** Smooth world-space vegetation map. Groves and clearings cross the artificial zone boundaries. */
function woodlandNoise(x, z, seed) {
	const ix = Math.floor(x), iz = Math.floor(z);
	const fx = x - ix, fz = z - iz;
	const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
	const a = hashUnit(ix, iz ^ seed), b = hashUnit(ix + 1, iz ^ seed);
	const c = hashUnit(ix, (iz + 1) ^ seed), d = hashUnit(ix + 1, (iz + 1) ^ seed);
	return THREE.MathUtils.lerp(THREE.MathUtils.lerp(a, b, u), THREE.MathUtils.lerp(c, d, u), v);
}

/** Woodland extends into the landscape; only the playable clearing is excluded.
 * @param {{width:number,height:number}} field
 * @param {{heightAt:(x:number,z:number)=>number}} terrain
 * @param {number} seed
 */
export function planLandscapeDecor(field, terrain, seed) {
	const rng = createRng((seed ^ 0x776f6f64) >>> 0);
	const treeScales = LANDSCAPE_TREE_TYPES.map(id => UNIT_TYPE_LIST.find(type => type.id === id).scale);
	const oakFrame = TREE_SMALL_TYPES.length;
	const { clearance, band, perCluster, zones } = landscapeDecorSettings(field);
	const groveScale = Math.max(16, Math.min(90, Math.hypot(field.width, field.height) * 0.25));
	const noise = (x, z) => woodlandNoise(x / groveScale, z / groveScale, seed);
	const outsideClearing = (x, z) => Math.max(-x, x - field.width, -z, z - field.height)
		>= clearance + noise(x, z) * Math.min(8, band * 0.2);
	const trees = [], shrubs = [];
	const sampleZone = (zone, strip) => {
		// The home camera looks toward -Z. Compose its background as the main panorama,
		// while keeping the woodland fixed in world space when the camera rotates.
		const panoramaArea = zone.endArea * 6;
		if (strip < 2 * zone.sideArea) {
			return {
				x: strip < zone.sideArea ? -zone.outer + rng.float() * zone.thickness : field.width + zone.inner + rng.float() * zone.thickness,
				z: -zone.outer + rng.float() ** 1.7 * (field.height + 2 * zone.outer),
			};
		}
		return {
			x: -zone.inner + rng.float() * (field.width + 2 * zone.inner),
			z: strip < 2 * zone.sideArea + panoramaArea ? -zone.outer + rng.float() * zone.thickness : field.height + zone.inner + rng.float() * zone.thickness,
		};
	};
	zones.forEach((zone, layer) => {
		for (let cluster = 0; cluster < zone.clusters; cluster++) {
			// Prefer broad woodland patches, leaving open meadows between them.
			// Choose the sector once, so searching for a grove cannot erase its composition budget.
			const strip = rng.float() * (2 * zone.sideArea + zone.endArea * 6.5);
			let center, best = -Infinity;
			for (let attempt = 0; attempt < 5; attempt++) {
				const candidate = sampleZone(zone, strip);
				const score = outsideClearing(candidate.x, candidate.z) ? noise(candidate.x, candidate.z) : -2;
				if (score > best) { center = candidate; best = score; }
			}
			const radius = (4 + rng.float() * 8) * (1 + layer * 0.55);
			const angle = rng.float() * Math.PI * 2;
			const cos = Math.cos(angle), sin = Math.sin(angle);
			for (let k = 0; k < perCluster; k++) {
				let x, z;
				for (let attempt = 0; attempt < 4; attempt++) {
					const u = (rng.float() + rng.float() - 1) * radius;
					const v = (rng.float() + rng.float() - 1) * radius * 0.55;
					x = center.x + u * cos - v * sin;
					z = center.z + u * sin + v * cos;
					if (outsideClearing(x, z)) break;
				}
				if (!outsideClearing(x, z)) continue;
				const tree = rng.float() < 0.46;
				// Mixed deciduous woodland; giant oaks remain rare landmarks.
				const frame = tree ? (rng.float() < 0.001 ? oakFrame : rng.int(TREE_SMALL_TYPES.length)) : rng.int(getShrubAtlas().frameCount);
				const old = tree && frame !== oakFrame && rng.float() < TREE_OLD_SHARE;
				const scale = tree ? (frame === oakFrame ? treeScales[frame] * (0.8 + rng.float() * 0.35) : treeScales[frame] * 1.2 * (old ? 2 : 1) * (0.75 + rng.float() * 0.5))
					: 0.6 + rng.float() * 0.45;
				(tree ? trees : shrubs).push({ x, z, y: terrain.heightAt(x, z), frame, scale });
			}
		}
	});
	return { trees, shrubs };
}

/** Spatial batches share two atlas textures and cull with bounds that include billboard extents. */
export function createLandscapeDecor(field, terrain, seed, { compact = false, showShadows = true, treeDensity = 100 } = {}) {
	const items = planLandscapeDecor(field, terrain, seed);
	// A fixed random order keeps smaller populations evenly spread across the groves.
	// Raising density restores trees without moving the ones that are already visible.
	const treeOrder = items.trees.slice();
	const treeRng = createRng((seed ^ 0x74726565) >>> 0);
	for (let i = treeOrder.length - 1; i > 0; i--) {
		const j = treeRng.int(i + 1);
		[treeOrder[i], treeOrder[j]] = [treeOrder[j], treeOrder[i]];
	}
	const canvas = document.createElement('canvas');
	canvas.width = FRAME_WIDTH * LANDSCAPE_TREE_TYPES.length;
	canvas.height = FRAME_HEIGHT;
	const ctx = canvas.getContext('2d');
	LANDSCAPE_TREE_TYPES.forEach((id, i) => {
		const type = UNIT_TYPE_LIST.findIndex((type) => type.id === id);
		if (type >= 0) drawUnitIcon(ctx, type, i * FRAME_WIDTH, 0, FRAME_WIDTH, FRAME_HEIGHT);
	});
	const treeAtlas = { canvas, frameCount: LANDSCAPE_TREE_TYPES.length };
	const shrubAtlas = getShrubAtlas();
	const textures = [decorTexture(treeAtlas.canvas), decorTexture(shrubAtlas.canvas)];
	// Keep the number of batches bounded even on large maps. Short views can
	// cull smaller batches without adding hundreds of draw calls per pass.
	const { outer } = landscapeDecorSettings(field);
	const origin = -outer - 32;
	const tile = (Math.max(field.width, field.height) + 2 * outer + 64) / (compact ? 4 : 2);
	const group = new THREE.Group();
	group.name = 'battlefield-landscape-decor';
	const batches = [[], []];
	let shadowTextures = null;
	const addShadow = (kind, entry) => {
		const shadow = createDecorShadows(entry.list, entry.atlas, shadowTextures[kind], entry.scale,
			PROP_FRAME_WIDTH / PROP_FRAME_HEIGHT, terrain.heightAt);
		shadow.mesh.name = kind === 0 ? 'landscape-tree-shadows' : 'landscape-shrub-shadows';
		entry.shadow = shadow;
		group.add(shadow.mesh);
	};
	const removeLayer = (layer) => {
		group.remove(layer.mesh);
		layer.dispose();
	};
	const clearBatches = (kind) => {
		for (const { batch, shadow } of batches[kind]) {
			if (shadow) removeLayer(shadow);
			removeLayer(batch);
		}
		batches[kind].length = 0;
	};
	const addBatches = (kind, list) => {
		const tiles = new Map();
		for (const item of list) {
			const key = `${Math.floor((item.x - origin) / tile)},${Math.floor((item.z - origin) / tile)}`;
			if (!tiles.has(key)) tiles.set(key, []);
			tiles.get(key).push(item);
		}
		for (const list of tiles.values()) {
			const atlas = kind === 0 ? treeAtlas : shrubAtlas;
			const scale = kind === 0 ? 1 : SHRUB_SCALE;
			const batch = createBillboards(list, atlas, textures[kind], scale);
			batch.mesh.name = kind === 0 ? 'landscape-trees' : 'landscape-shrubs';
			const entry = { batch, list, atlas, scale, shadow: null };
			batches[kind].push(entry);
			group.add(batch.mesh);
			if (shadowTextures) addShadow(kind, entry);
		}
	};
	let currentTreeDensity = null;
	const setTreeDensity = (density) => {
		if (density === currentTreeDensity) return;
		currentTreeDensity = density;
		clearBatches(0);
		const trees = density === 100 ? items.trees : treeOrder.slice(0, Math.floor(treeOrder.length * density / 100));
		addBatches(0, trees);
	};
	const setShadowsVisible = (visible) => {
		if (visible === Boolean(shadowTextures)) return;
		if (visible) {
			shadowTextures = [createDecorShadowTexture(treeAtlas), createDecorShadowTexture(shrubAtlas)];
			batches.forEach((entries, kind) => { for (const entry of entries) addShadow(kind, entry); });
		} else {
			for (const entries of batches) for (const entry of entries) {
				removeLayer(entry.shadow);
				entry.shadow = null;
			}
			for (const texture of shadowTextures) texture.dispose();
			shadowTextures = null;
		}
	};
	setTreeDensity(treeDensity);
	addBatches(1, items.shrubs);
	setShadowsVisible(showShadows);
	return { group, setTreeDensity, setShadowsVisible, dispose() {
		setShadowsVisible(false);
		clearBatches(0);
		clearBatches(1);
		for (const texture of textures) texture.dispose();
	} };
}
