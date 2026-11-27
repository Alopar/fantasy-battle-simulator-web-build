/** Continuous visual terrain. The simulation rectangle is exactly flat at y=0. */
import * as THREE from '../vendor/three.module.js';
import { createRng } from '../core/rng.js';
import { hashUnit } from '../core/hash.js';
import { addAtmosphere } from './atmosphere.js';
import { createTerrainMaterial } from './terrainMaterial.js';
import { terrainSunVisibility } from './daylight.js';

const smooth = (x) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

/** Seeded, nonperiodic value noise with smooth derivatives at lattice boundaries. */
function terrainNoise(x, z, seed) {
	const ix = Math.floor(x), iz = Math.floor(z);
	const fx = x - ix, fz = z - iz;
	const fade = (v) => v * v * v * (v * (v * 6 - 15) + 10);
	const u = fade(fx), v = fade(fz);
	const a = hashUnit(ix ^ seed, iz), b = hashUnit((ix + 1) ^ seed, iz);
	const c = hashUnit(ix ^ seed, iz + 1), d = hashUnit((ix + 1) ^ seed, iz + 1);
	return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}

/** Keep hill-sized detail through the woodland; reserve only the final eight samples for the fog skirt. */
function axis(length, reach, scale, detail) {
	const outside = [];
	const detailedReach = Math.min(reach, scale * 12);
	const samples = Math.round(40 * detail);
	const skirtSamples = Math.round(8 * detail);
	for (let i = 0; i < samples; i++) {
		const start = Math.min(3, detailedReach);
		const d = start + (detailedReach - start) * i / (samples - 1);
		if (d > 0 && d <= reach && outside[outside.length - 1] !== d) outside.push(d);
	}
	if (reach > detailedReach) for (let i = 1; i <= skirtSamples; i++) {
		outside.push(detailedReach * Math.pow(reach / detailedReach, i / skirtSamples));
	}
	const cells = Math.min(Math.round(60 * detail), Math.ceil(length));
	return [...outside.slice().reverse().map((v) => -v),
		...Array.from({ length: cells + 1 }, (_, i) => length * i / cells),
		...outside.map((v) => length + v)];
}

/** Pure deterministic height/mesh plan; never consumes simulation RNG.
 * @param {{width:number,height:number}} field
 * @param {number} seed
 * @param {number} reach Distance beyond each field edge.
 * @param {number} [detail] Mesh resolution as a fraction of the full detail.
 */
export function planTerrain(field, seed, reach, detail = 1) {
	const rng = createRng((seed ^ 0x6c616e64) >>> 0);
	const phase = Array.from({ length: 4 }, () => rng.float() * Math.PI * 2);
	const scale = Math.max(12, Math.min(65, Math.hypot(field.width, field.height) * 0.16));
	const amplitude = Math.max(5, Math.min(24, scale * 0.48));
	const xs = axis(field.width, reach, scale, detail);
	const zs = axis(field.height, reach, scale, detail);
	const height = (x, z) => {
		const dx = Math.max(-x, x - field.width, 0);
		const dz = Math.max(-z, z - field.height, 0);
		const distance = Math.hypot(dx, dz);
		const blend = smooth((distance - 3) / (scale * 1.45));
		if (blend === 0) return 0;
		const px = x / scale + phase[0] * 113, pz = z / scale + phase[1] * 127;
		const noise = (x, z, salt) => terrainNoise(x, z, (seed ^ salt) >>> 0);
		// Warp coordinates at a broad scale so contours do not follow lattice rows.
		const wx = px + (noise(px * 0.22, pz * 0.22, 0x77617270) - 0.5) * 2.4;
		const wz = pz + (noise(px * 0.22 + 37, pz * 0.22 - 19, 0x62656e64) - 0.5) * 2.4;
		const local = noise(wx * 0.72, wz * 0.72, 0x68696c6c) * 0.72
			+ noise(wx * 1.37 + wz * 0.53, wz * 1.37 - wx * 0.53, 0x64657461) * 0.28;
		// Larger, taller formations rise beyond the clearing. Remapping leaves broad low valleys.
		const regional = noise(wx * 0.23, wz * 0.23, 0x72656769) * 0.55
			+ noise(wx * 0.41 - wz * 0.17, wz * 0.41 + wx * 0.17, 0x76616c65) * 0.30
			+ noise(wx * 0.79 + wz * 0.31, wz * 0.79 - wx * 0.31, 0x72696467) * 0.15;
		const massif = Math.pow(Math.max(0, (regional - 0.22) / 0.60), 1.7);
		const farMix = smooth((distance - scale * 1.35) / (scale * 5.0));
		const nearbyHills = 0.14 + local * local * 1.05;
		const distantHills = 0.05 + local * 0.45 + massif * 2.6;
		return blend * amplitude * (nearbyHills * (1 - farMix) + distantHills * farMix);
	};
	const heights = new Float32Array(xs.length * zs.length);
	for (let j = 0; j < zs.length; j++) for (let i = 0; i < xs.length; i++) {
		heights[j * xs.length + i] = height(xs[i], zs[j]);
	}
	// Sample the triangles actually rendered, rather than the underlying analytic hills.
	const interval = (values, x) => {
		let lo = 0, hi = values.length - 1;
		while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (values[mid] > x) hi = mid; else lo = mid; }
		return Math.min(lo, values.length - 2);
	};
	const heightAt = (x, z) => {
		const i = interval(xs, x), j = interval(zs, z);
		const u = THREE.MathUtils.clamp((x - xs[i]) / (xs[i + 1] - xs[i]), 0, 1);
		const v = THREE.MathUtils.clamp((z - zs[j]) / (zs[j + 1] - zs[j]), 0, 1);
		const a = heights[j * xs.length + i], b = heights[j * xs.length + i + 1];
		const c = heights[(j + 1) * xs.length + i], d = heights[(j + 1) * xs.length + i + 1];
		return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
	};
	return { xs, zs, heights, heightAt, phase };
}

/** @param {{width:number,height:number}} field
 * @param {{seed:number,reach:number,detail?:number}} options
 */
export function createTerrain(field, { seed, reach, detail = 1 }) {
	const plan = planTerrain(field, seed, reach, detail);
	const { xs, zs, heights } = plan;
	const positions = [], indices = [], sunlight = [];
	for (let j = 0; j < zs.length; j++) for (let i = 0; i < xs.length; i++) {
		const x = xs[i], z = zs[j];
		positions.push(x, heights[j * xs.length + i], z);
		sunlight.push(terrainSunVisibility(plan.heightAt, x, z));
		if (i < xs.length - 1 && j < zs.length - 1) {
			const a = j * xs.length + i, b = a + 1, c = a + xs.length, d = c + 1;
			indices.push(a, c, b, b, c, d);
		}
	}
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
	geometry.setAttribute('aTerrainSun', new THREE.Float32BufferAttribute(sunlight, 1));
	geometry.setIndex(indices);
	geometry.computeVertexNormals();
	const surface = createTerrainMaterial(seed, field, detail > 0.5);
	const material = surface.material;
	const mesh = new THREE.Mesh(geometry, material);
	const grid = createGrid(field);
	const group = new THREE.Group();
	group.name = 'battlefield-terrain';
	group.add(mesh, grid);
	return {
		group, heightAt: plan.heightAt, ready: surface.ready,
		setBakedSurface: surface.setBakedSurface,
		update(time) { surface.update(time); },
		setGridVisible(visible) { grid.visible = visible; },
		dispose() { geometry.dispose(); surface.dispose(); grid.geometry.dispose(); grid.material.dispose(); },
	};
}

/** Derivative-filtered cell lines in world units; no per-cell textures or geometry. */
function createGrid(field) {
	const geometry = new THREE.PlaneGeometry(field.width, field.height);
	const material = new THREE.ShaderMaterial({
		uniforms: {
			uField: { value: new THREE.Vector2(field.width, field.height) },
		},
		vertexShader: `varying vec2 vCell;
		uniform vec2 uField;
		void main() { vCell = uv * uField; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
		fragmentShader: `varying vec2 vCell;
		uniform vec2 uField;
		void main() {
			vec2 footprint = max(fwidth(vCell), vec2(0.0001));
			vec2 edge = min(fract(vCell), 1.0 - fract(vCell));
			float line = 1.0 - min(smoothstep(0.0, footprint.x * 1.2, edge.x), smoothstep(0.0, footprint.y * 1.2, edge.y));
			vec2 border = min(vCell, uField - vCell) / footprint;
			float outline = 1.0 - smoothstep(0.0, 1.8, min(border.x, border.y));
			// The battlefield lies at y=0: one uniform fade for the entire grid.
			float fade = 1.0 - smoothstep(18.0, 80.0, cameraPosition.y);
			gl_FragColor = vec4(0.12, 0.18, 0.08, max(line * 0.32, outline * 0.45) * fade);
		}`,
		transparent: true, depthWrite: false,
		polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
		extensions: { derivatives: true },
	});
	addAtmosphere(material, 'modelViewMatrix * vec4(position, 1.0)', true);
	const grid = new THREE.Mesh(geometry, material);
	grid.rotation.x = -Math.PI / 2;
	grid.position.set(field.width / 2, 0.002, field.height / 2);
	grid.visible = false;
	return grid;
}
