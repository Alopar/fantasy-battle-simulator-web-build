/** Static sprite silhouettes draped over the landscape, batched by vegetation atlas. */
import * as THREE from '../vendor/three.module.js';
import { SUN_DIRECTION } from './daylight.js';
import { addAtmosphere } from './atmosphere.js';
import { markShadowMesh } from './shadowBlending.js';
import { SPRITE_WORLD_HEIGHT } from './sprites.js';

export function createDecorShadowTexture(atlas) {
	const cell = 96, inset = 4;
	const canvas = document.createElement('canvas');
	canvas.width = cell * atlas.frameCount; canvas.height = cell;
	const ctx = canvas.getContext('2d');
	ctx.filter = 'blur(1px)';
	for (let i = 0; i < atlas.frameCount; i++) {
		ctx.drawImage(atlas.canvas, i * atlas.canvas.width / atlas.frameCount, 0,
			atlas.canvas.width / atlas.frameCount, atlas.canvas.height,
			i * cell + inset, inset, cell - inset * 2, cell - inset * 2);
	}
	return new THREE.CanvasTexture(canvas);
}

export function createDecorShadows(items, atlas, texture, sizeScale, aspect, heightAt = () => 0) {
	// Subdivision follows slopes instead of floating a flat quad at the trunk height.
	const columns = 2, rows = 8, vertices = (columns + 1) * (rows + 1);
	const positions = new Float32Array(items.length * vertices * 3);
	const uvs = new Float32Array(items.length * vertices * 2);
	const indices = new Uint32Array(items.length * columns * rows * 6);
	const across = new THREE.Vector2(SUN_DIRECTION.z, -SUN_DIRECTION.x).normalize();
	let p = 0, u = 0, index = 0;
	items.forEach((item, i) => {
		const size = SPRITE_WORLD_HEIGHT * item.scale * sizeScale;
		for (let row = 0; row <= rows; row++) for (let col = 0; col <= columns; col++) {
			const s = col / columns, t = row / rows;
			const x = item.x + across.x * (s - 0.5) * size * aspect - SUN_DIRECTION.x / SUN_DIRECTION.y * t * size;
			const z = item.z + across.y * (s - 0.5) * size * aspect - SUN_DIRECTION.z / SUN_DIRECTION.y * t * size;
			positions[p++] = x; positions[p++] = heightAt(x, z) + 0.018; positions[p++] = z;
			uvs[u++] = (item.frame + (4 + s * 88) / 96) / atlas.frameCount;
			uvs[u++] = (4 + t * 88) / 96;
		}
		for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) {
			const a = i * vertices + row * (columns + 1) + col, b = a + columns + 1;
			for (const v of [a, b, a + 1, b, b + 1, a + 1]) indices[index++] = v;
		}
	});
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
	geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
	geometry.setIndex(new THREE.BufferAttribute(indices, 1));
	const material = new THREE.ShaderMaterial({
		uniforms: { uMap: { value: texture } },
		vertexShader: `varying vec2 vUv;
		void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
		fragmentShader: `uniform sampler2D uMap; varying vec2 vUv;
		void main() { float alpha = texture2D(uMap, vUv).a * 0.50;
		if (alpha < 0.004) discard; gl_FragColor = vec4(0.045, 0.055, 0.035, alpha); }`,
		transparent: true, depthWrite: false, side: THREE.DoubleSide,
		polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
	});
	addAtmosphere(material, 'modelViewMatrix * vec4(position, 1.0)', true);
	const mesh = new THREE.Mesh(geometry, material);
	markShadowMesh(mesh);
	return { mesh, dispose() { geometry.dispose(); material.dispose(); } };
}
