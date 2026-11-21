import { woodlandAt } from '../core/plants.js';
/** Noise-shaped grass carpets across the landscape, sharing the field's blood texture. */
import * as THREE from '../vendor/three.module.js';
import { createRng } from '../core/rng.js';
import { hashUnit } from '../core/hash.js';
import { BLOOD_COLOR, BLOOD_CAP, DIRT_DENSITY, IMPACT_K } from '../data/dirt.js';
import { getGrassAtlas } from './decorAssets.js';
import { addAtmosphere } from './atmosphere.js';
import { DEFAULT_GRASS_DISTANCE, MAX_GRASS_DISTANCE, normalizeGrassDistance, normalizeGrassDensity } from './graphicsSettings.js';

// World-space density; a fixed camera neighborhood bounds work on arbitrarily large maps.
export const GRASS_DENSITY = 240;
const TILE_SIZE = 8;
export const MAX_GRASS = (Math.ceil(2 * MAX_GRASS_DISTANCE / TILE_SIZE) + 2) ** 2 * TILE_SIZE ** 2 * GRASS_DENSITY;

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function noise(x, z, seed) {
	const ix = Math.floor(x), iz = Math.floor(z);
	const u = smooth(0, 1, x - ix), v = smooth(0, 1, z - iz);
	const a = hashUnit(ix, iz ^ seed), b = hashUnit(ix + 1, iz ^ seed);
	const c = hashUnit(ix, (iz + 1) ^ seed), d = hashUnit(ix + 1, (iz + 1) ^ seed);
	return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}

/** Continuous world-space mask: broad meadows, irregular edges and bare clearings. */
export function grassCoverage(x, z, seed) {
	const broad = noise(x / 7, z / 7, seed);
	const detail = noise(x / 2.3, z / 2.3, seed ^ 0x63756d70);
	return smooth(0.43, 0.62, broad * 0.75 + detail * 0.25);
}

/** Continuous density outside the field, with no steps at old band boundaries. */
export function grassDensity(field, x, z) {
	const distance = Math.hypot(Math.max(-x, x - field.width, 0), Math.max(-z, z - field.height, 0));
	return GRASS_DENSITY / (1 + (distance / 18) ** 2) ** 2;
}

function grassTiles(field, reach, center, drawDistance = DEFAULT_GRASS_DISTANCE) {
	const tiles = [];
	const cx = Math.floor(center.x / TILE_SIZE), cz = Math.floor(center.z / TILE_SIZE);
	const centerX = (cx + 0.5) * TILE_SIZE, centerZ = (cz + 0.5) * TILE_SIZE;
	const radius = Math.ceil(drawDistance / TILE_SIZE);
	for (let iz = cz - radius; iz <= cz + radius; iz++) {
		for (let ix = cx - radius; ix <= cx + radius; ix++) {
			const x = ix * TILE_SIZE, z = iz * TILE_SIZE;
			const dx = Math.max(x - centerX, centerX - x - TILE_SIZE, 0);
			const dz = Math.max(z - centerZ, centerZ - z - TILE_SIZE, 0);
			if (Math.hypot(dx, dz) >= drawDistance + TILE_SIZE) continue;
			if (x + TILE_SIZE <= -reach || x >= field.width + reach
				|| z + TILE_SIZE <= -reach || z >= field.height + reach) continue;
			tiles.push({ ix, iz, x, z });
		}
	}
	return tiles;
}

function planTile(field, seed, terrain, tile, visit) {
	const { reach, heightAt } = terrain;
	const { ix, iz, x: left, z: top } = tile;
	const rng = createRng((hashUnit(ix, iz ^ seed) * 4294967296) >>> 0);
	// The closest point supplies an upper bound for rejection sampling in this tile.
	const density = grassDensity(field, Math.max(left, Math.min(field.width, left + TILE_SIZE)),
		Math.max(top, Math.min(field.height, top + TILE_SIZE)));
	const candidates = Math.ceil(TILE_SIZE ** 2 * density);
	const proposalDensity = candidates / TILE_SIZE ** 2;
	for (let i = 0; i < candidates; i++) {
		const x = left + rng.float() * TILE_SIZE, z = top + rng.float() * TILE_SIZE;
		const accept = rng.float(), size = 0.08 + rng.float() * 0.065, variant = rng.float();
		if (x < -reach || x > field.width + reach || z < -reach || z > field.height + reach) continue;
		if (terrain.plants && woodlandAt(terrain.plants,field,x,z)) continue;
		if (accept >= grassCoverage(x, z, seed) * grassDensity(field, x, z) / proposalDensity) continue;
		visit(x, z, heightAt(x, z), size, variant);
	}
}

/** Deterministic world tiles; center selects a bounded neighborhood without changing its density.
 * @param {{width:number,height:number}} field
 * @param {number} seed
 * @param {{reach?:number,heightAt?:(x:number,z:number)=>number,center?:{x:number,z:number}}} [terrain]
 * @param {(x:number,z:number,y:number,size:number,variant:number)=>void} [visit]
 */
export function planGrass(field, seed, { reach = 100, heightAt = () => 0,
	center = { x: field.width / 2, z: field.height / 2 }, plants } = {}, visit) {
	const items = [];
	const accept = visit ?? ((x, z, y, size, variant) => items.push({ x, z, y, size, variant }));
	for (const tile of grassTiles(field, reach, center)) planTile(field, seed, { reach, heightAt, plants }, tile, accept);
	return items;
}

/** @param {{width:number,height:number}} field
 * @param {number} seed
 * @param {{reach?:number,heightAt?:(x:number,z:number)=>number,drawDistance?:number,density?:number}} [terrain]
 */
export function createGrass(field, seed, terrain) {
	let drawDistance = normalizeGrassDistance(terrain?.drawDistance);
	let density = normalizeGrassDensity(terrain?.density);
	const atlas = getGrassAtlas();
	const texture = new THREE.CanvasTexture(atlas.canvas);
	texture.minFilter = THREE.LinearMipmapLinearFilter;
	const emptyDirt = new THREE.DataTexture(new Uint8Array(4), 1, 1);
	emptyDirt.needsUpdate = true;
	const plane = new THREE.PlaneGeometry(1, 1);
	const landscape = { plants: terrain?.plants, reach: terrain?.reach ?? 100, heightAt: terrain?.heightAt ?? (() => 0) };
	const material = new THREE.ShaderMaterial({
		uniforms: {
			uMap: { value: texture }, uDirt: { value: emptyDirt },
			uField: { value: new THREE.Vector2(field.width, field.height) },
			uGrassDistance: { value: drawDistance },
			uTime: { value: 0 }, uFrames: { value: atlas.frameCount },
			uBlood: { value: new THREE.Color(BLOOD_COLOR) },
			uBloodStrength: { value: BLOOD_CAP * DIRT_DENSITY }, uImpactK: { value: IMPACT_K },
		},
		vertexShader: /* glsl */ `
		attribute vec4 aGrass;
		attribute float aHeight;
		uniform vec2 uField;
		uniform float uTime;
		uniform float uGrassDistance;
		varying vec2 vUv;
		varying vec2 vCell;
		varying float vVariant;
		void main() {
			vUv = uv;
			vCell = aGrass.xy / uField;
			vVariant = aGrass.w;
			vec4 mv = modelViewMatrix * vec4(aGrass.x, aHeight + 0.006, aGrass.y, 1.0);
			float fade = 1.0 - smoothstep(uGrassDistance * (30.0 / 85.0), uGrassDistance, distance(cameraPosition, vec3(aGrass.x, aHeight, aGrass.y)));
			float tip = position.y + 0.5;
			float sway = sin(uTime * 1.6 + aGrass.x * 0.65 + aGrass.y * 0.43) * 0.09;
			mv.xy += vec2(position.x * 1.75 + sway * tip * tip, tip) * aGrass.z * fade;
			gl_Position = projectionMatrix * mv;
		}`,
		fragmentShader: /* glsl */ `
		uniform sampler2D uMap;
		uniform sampler2D uDirt;
		uniform float uFrames;
		uniform vec3 uBlood;
		uniform float uBloodStrength;
		uniform float uImpactK;
		varying vec2 vUv;
		varying vec2 vCell;
		varying float vVariant;
		void main() {
			// Inset UVs keep neighboring atlas frames out of the filtered silhouette.
			vec2 atlasUv = vec2((floor(vVariant * uFrames) + mix(0.002, 0.998, vUv.x)) / uFrames, vUv.y);
			if (texture2D(uMap, atlasUv).a < 0.5) discard;
			vec3 base = mix(vec3(0.24, 0.32, 0.10), vec3(0.49, 0.57, 0.26), vUv.y);
			base *= 0.88 + vVariant * 0.24;
			// Row zero is world z=0, matching the ground overlay and timeline.
			// Clamp-to-edge sampling must never spread border-cell blood onto the landscape.
			float inside = step(0.0, vCell.x) * step(vCell.x, 1.0) * step(0.0, vCell.y) * step(vCell.y, 1.0);
			float blood = texture2D(uDirt, vCell).b * 255.0 * inside;
			float stain = uBloodStrength * (1.0 - exp(-blood * uImpactK));
			gl_FragColor = vec4(mix(base, uBlood, stain * mix(1.0, 0.65, vUv.y)), 1.0);
		}`,
	});
	addAtmosphere(material, 'mv');
	const mesh = new THREE.Group();
	mesh.name = 'battlefield-grass';
	const cache = new Map();
	const frustum = new THREE.Frustum();
	const projection = new THREE.Matrix4();
	const nearPoint = new THREE.Vector3();
	const centerPoint = new THREE.Vector3();
	const bounds = new THREE.Box3();
	const needed = [];
	const stats = { generated: 0, pending: 0, visible: 0, instances: 0 };
	const buildTile = (tile) => {
		// One allocation per tile; buffers survive camera movement and rotation.
		const capacity = Math.ceil(TILE_SIZE ** 2 * grassDensity(field,
			Math.max(tile.x, Math.min(field.width, tile.x + TILE_SIZE)),
			Math.max(tile.z, Math.min(field.height, tile.z + TILE_SIZE))));
		const cards = new Float32Array(capacity * 4), heights = new Float32Array(capacity);
		const tileBounds = new THREE.Box3();
		let count = 0;
		planTile(field, seed, landscape, tile, (x, z, y, size, variant) => {
			const offset = count * 4;
			cards[offset] = x; cards[offset + 1] = z;
			cards[offset + 2] = size; cards[offset + 3] = variant;
			heights[count++] = y;
			tileBounds.expandByPoint(nearPoint.set(x, y, z));
		});
		const geometry = new THREE.InstancedBufferGeometry();
		geometry.index = plane.index.clone();
		geometry.setAttribute('position', plane.attributes.position.clone());
		geometry.setAttribute('uv', plane.attributes.uv.clone());
		// Copy only accepted cards; rejection-sampling scratch buffers can be collected.
		geometry.setAttribute('aGrass', new THREE.InstancedBufferAttribute(cards.slice(0, count * 4), 4));
		geometry.setAttribute('aHeight', new THREE.InstancedBufferAttribute(heights.slice(0, count), 1));
		// Accepted positions are already in deterministic random order within a tile.
		// Drawing a prefix gives an even subset without reallocating or regenerating cards.
		geometry.userData.fullInstanceCount = count;
		geometry.instanceCount = Math.floor(count * density / 100);
		geometry.boundingBox = count ? tileBounds.expandByScalar(0.3) : new THREE.Box3(
			new THREE.Vector3(tile.x, 0, tile.z), new THREE.Vector3(tile.x + TILE_SIZE, 0.3, tile.z + TILE_SIZE));
		geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new THREE.Sphere());
		const chunk = new THREE.Mesh(geometry, material);
		mesh.add(chunk);
		stats.generated++;
		return chunk;
	};
	const populate = (camera) => {
		camera.updateMatrixWorld();
		frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
		const retained = new Set();
		needed.length = 0;
		stats.visible = 0; stats.instances = 0;
		for (const chunk of cache.values()) chunk.visible = false;
		for (const tile of grassTiles(field, landscape.reach, camera.position, drawDistance)) {
			const id = `${tile.ix},${tile.iz}`;
			retained.add(id);
			const existing = cache.get(id);
			if (existing) bounds.copy(existing.geometry.boundingBox);
			else {
				// Gameplay is flat; landscape hills are at most ten units high.
				// Extra height padding also covers cards and the sampled triangle surface.
				const y = landscape.heightAt(tile.x + TILE_SIZE / 2, tile.z + TILE_SIZE / 2);
				const inside = tile.x >= 0 && tile.z >= 0 && tile.x + TILE_SIZE <= field.width && tile.z + TILE_SIZE <= field.height;
				bounds.min.set(tile.x - 0.3, inside ? -0.3 : y - 12, tile.z - 0.3);
				bounds.max.set(tile.x + TILE_SIZE + 0.3, inside ? 0.3 : y + 12, tile.z + TILE_SIZE + 0.3);
			}
			// Shader fade alone does not save vertex work. Reject whole tiles first.
			if (bounds.distanceToPoint(camera.position) >= drawDistance || !frustum.intersectsBox(bounds)) continue;
			if (existing) {
				existing.visible = existing.geometry.instanceCount > 0;
				if (existing.visible) { stats.visible++; stats.instances += existing.geometry.instanceCount; }
			} else {
				bounds.getCenter(centerPoint);
				needed.push({ tile, id, distance: centerPoint.distanceToSquared(camera.position) });
			}
		}
		for (const [id, chunk] of cache) if (!retained.has(id)) {
			mesh.remove(chunk); chunk.geometry.dispose(); cache.delete(id);
		}
		// Load nearby visible tiles first, with a small CPU budget and a hard per-frame cap.
		// No synchronous full-field population, including on initial scene creation.
		needed.sort((a, b) => a.distance - b.distance);
		const start = performance.now();
		let loaded = 0;
		while (loaded < needed.length && loaded < 2 && performance.now() - start < 2) {
			const { tile, id } = needed[loaded++];
			const chunk = buildTile(tile);
			cache.set(id, chunk);
			chunk.visible = chunk.geometry.instanceCount > 0;
			if (chunk.visible) { stats.visible++; stats.instances += chunk.geometry.instanceCount; }
		}
		stats.pending = needed.length - loaded;
	};
	let elapsed = 0;
	return {
		mesh,
		stats,
		setDensity(percent) {
			const value = normalizeGrassDensity(percent);
			if (value === density) return;
			density = value;
			for (const chunk of cache.values()) {
				chunk.geometry.instanceCount = Math.floor(chunk.geometry.userData.fullInstanceCount * density / 100);
				if (!chunk.geometry.instanceCount) chunk.visible = false;
			}
		},
		setDrawDistance(distance) {
			drawDistance = normalizeGrassDistance(distance);
			material.uniforms.uGrassDistance.value = drawDistance;
		},
		setDirtTexture(dirt) { material.uniforms.uDirt.value = dirt ?? emptyDirt; },
		update(dt, camera) {
			if (camera) populate(camera);
			elapsed = (elapsed + dt) % (Math.PI * 2 / 1.6);
			material.uniforms.uTime.value = elapsed;
		},
		dispose() {
			for (const chunk of cache.values()) chunk.geometry.dispose();
			cache.clear(); mesh.clear(); plane.dispose(); material.dispose(); texture.dispose(); emptyDirt.dispose();
		},
	};
}
