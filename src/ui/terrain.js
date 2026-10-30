/** Continuous visual terrain. The simulation rectangle is exactly flat at y=0. */
import * as THREE from '../vendor/three.module.js';
import { createRng } from '../core/rng.js';
import { addAtmosphere } from './atmosphere.js';

const smooth = (x) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

/** Nonuniform axis: bounded subdivision inside the field, progressively coarser outside. */
function axis(length, reach) {
	const outside = [3];
	let d = 3;
	while (d < reach) { d = Math.min(reach, d * 1.38 + 2); outside.push(d); }
	const cells = Math.min(80, Math.ceil(length));
	return [...outside.slice().reverse().map((v) => -v),
		...Array.from({ length: cells + 1 }, (_, i) => length * i / cells),
		...outside.map((v) => length + v)];
}

/** Pure deterministic height/mesh plan; never consumes simulation RNG.
 * @param {{width:number,height:number}} field
 * @param {number} seed
 * @param {number} reach Distance beyond each field edge.
 */
export function planTerrain(field, seed, reach) {
	const rng = createRng((seed ^ 0x6c616e64) >>> 0);
	const phase = Array.from({ length: 4 }, () => rng.float() * Math.PI * 2);
	const scale = Math.max(12, Math.min(65, Math.hypot(field.width, field.height) * 0.16));
	const amplitude = Math.max(3, Math.min(10, scale * 0.22));
	const xs = axis(field.width, reach);
	const zs = axis(field.height, reach);
	const height = (x, z) => {
		const dx = Math.max(-x, x - field.width, 0);
		const dz = Math.max(-z, z - field.height, 0);
		const blend = smooth((Math.hypot(dx, dz) - 3) / (scale * 0.8));
		const hills = 0.52 + 0.23 * Math.sin(x / scale + phase[0]) * Math.cos(z / (scale * 1.3) + phase[1])
			+ 0.16 * Math.sin((x + z) / (scale * 0.65) + phase[2])
			+ 0.09 * Math.cos((x - z) / (scale * 0.43) + phase[3]);
		return blend * amplitude * hills;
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

/** Small repeating detail texture; its memory use does not depend on field dimensions. */
function groundTexture(seed) {
	const rng = createRng((seed ^ 0x67726173) >>> 0);
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = 256;
	const ctx = canvas.getContext('2d');
	const pixels = ctx.createImageData(256, 256);
	for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
		const i = (y * 256 + x) * 4;
		const grain = rng.float() * 16;
		const patch = Math.sin(x * Math.PI / 128) * Math.cos(y * Math.PI / 64) * 7;
		pixels.data.set([216 + grain + patch, 224 + grain + patch, 202 + grain + patch, 255], i);
	}
	ctx.putImageData(pixels, 0, 0);
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
	texture.anisotropy = 4;
	return texture;
}

/** @param {{width:number,height:number}} field
 * @param {{seed:number,reach:number}} options
 */
export function createTerrain(field, { seed, reach }) {
	const plan = planTerrain(field, seed, reach);
	const { xs, zs, heights, phase } = plan;
	const positions = [], colors = [], uvs = [], indices = [];
	const grass = new THREE.Color(0x99b573), soil = new THREE.Color(0xb2a47c), color = new THREE.Color();
	for (let j = 0; j < zs.length; j++) for (let i = 0; i < xs.length; i++) {
		const x = xs[i], z = zs[j];
		positions.push(x, heights[j * xs.length + i], z);
		uvs.push(x / 7, z / 7);
		const patch = smooth(0.4 + 0.32 * Math.sin(x * 0.12 + phase[0]) * Math.cos(z * 0.1 + phase[1])
			+ 0.25 * Math.sin((x + z) * 0.037 + phase[2]));
		color.copy(grass).lerp(soil, patch * 0.75);
		colors.push(color.r, color.g, color.b);
		if (i < xs.length - 1 && j < zs.length - 1) {
			const a = j * xs.length + i, b = a + 1, c = a + xs.length, d = c + 1;
			indices.push(a, c, b, b, c, d);
		}
	}
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
	geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
	geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
	geometry.setIndex(indices);
	geometry.computeVertexNormals();
	const texture = groundTexture(seed);
	const material = new THREE.MeshStandardMaterial({ map: texture, vertexColors: true, roughness: 1 });
	const mesh = new THREE.Mesh(geometry, material);
	const grid = createGrid(field);
	const group = new THREE.Group();
	group.add(mesh, grid);
	return {
		group, heightAt: plan.heightAt,
		setGridVisible(visible) { grid.visible = visible; },
		dispose() { geometry.dispose(); material.dispose(); texture.dispose(); grid.geometry.dispose(); grid.material.dispose(); },
	};
}

/** Derivative-filtered cell lines in world units; no per-cell textures or geometry. */
function createGrid(field) {
	const geometry = new THREE.PlaneGeometry(field.width, field.height);
	const material = new THREE.ShaderMaterial({
		uniforms: { uField: { value: new THREE.Vector2(field.width, field.height) } },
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
			float fade = 1.0 - smoothstep(0.12, 0.65, max(footprint.x, footprint.y));
			gl_FragColor = vec4(0.12, 0.18, 0.08, max(line * 0.32 * fade, outline * 0.65));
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
