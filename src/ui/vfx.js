/** Текстурные частицы, пакетами по форме. Кадр восстанавливается из времени записи. */
import * as THREE from '../vendor/three.module.js';
import { addAtmosphere } from './atmosphere.js';
import { emitFlightParticles, emitParticles } from '../core/vfx.js';
import { SHAPE_DROP, SHAPE_DISC, SHAPE_SPLAT } from '../data/vfx.js';

const CAPACITY = 20000;

/** Маски капель, брызг и костей не требуют внешних изображений. */
function makeMask(shape) {
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = 128;
	const c = canvas.getContext('2d');
	c.fillStyle = '#fff';
	if (shape === SHAPE_DROP) {
		c.beginPath(); c.moveTo(64, 8);
		c.bezierCurveTo(58, 38, 43, 65, 44, 89);
		c.bezierCurveTo(44, 119, 84, 119, 84, 89);
		c.bezierCurveTo(85, 65, 70, 38, 64, 8); c.fill();
	} else if (shape === 1) {
		c.beginPath(); c.moveTo(46, 12); c.lineTo(67, 18); c.lineTo(72, 44);
		c.lineTo(83, 72); c.lineTo(78, 112); c.lineTo(57, 105);
		c.lineTo(56, 76); c.lineTo(40, 48); c.closePath(); c.fill();
		c.fillStyle = '#b9b3a2'; c.beginPath(); c.moveTo(46,12); c.lineTo(57,48);
		c.lineTo(65,97); c.lineTo(57,105); c.lineTo(40,48); c.fill();
	} else {
		// Неровный центральный след и отдельные спутниковые капли.
		for (let i = 0; i < 23; i++) {
			const a = i * 2.39996, r = i ? 17 + (i * 13 % 37) : 0;
			c.beginPath(); c.ellipse(64 + Math.cos(a)*r, 64 + Math.sin(a)*r,
				i ? 2 + i % 6 : 25, i ? 2 + i % 4 : 19, a, 0, Math.PI*2); c.fill();
		}
	}
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	return texture;
}

export function createVfx(impacts, flights) {
	const loader = new THREE.TextureLoader();
	const textures = [makeMask(0), makeMask(1), makeMask(2), makeMask(3),
		loader.load(new URL('../../assets/vfx/smoke_03.png', import.meta.url).href),
		loader.load(new URL('../../assets/vfx/smoke_07.png', import.meta.url).href), makeMask(6),
		loader.load(new URL('../../assets/vfx/leaf.png', import.meta.url).href)];
	const group = new THREE.Group();
	const meshes = textures.map((texture, shape) => {
		texture.colorSpace = THREE.SRGBColorSpace;
		const geometry = new THREE.PlaneGeometry(2, 2);
		const alpha = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY), 1);
		alpha.setUsage(THREE.DynamicDrawUsage);
		geometry.setAttribute('particleOpacity', alpha);
		const grounded = shape === SHAPE_DISC || shape === SHAPE_SPLAT;
		const material = new THREE.ShaderMaterial({
			uniforms: { map: { value: texture } }, transparent: true, depthWrite: false,
			side: THREE.DoubleSide,
			vertexShader: `
				attribute float particleOpacity;
				varying vec2 vUv; varying vec3 vColor; varying float vOpacity;
				void main() {
					vUv = uv; vColor = instanceColor; vOpacity = particleOpacity;
					${grounded ? `vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);` : `
					vec4 mv = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
					mv.xy += (mat3(instanceMatrix) * position).xy;`}
					gl_Position = projectionMatrix * mv;
				}`,
			fragmentShader: `
				uniform sampler2D map;
				varying vec2 vUv; varying vec3 vColor; varying float vOpacity;
				void main() {
					vec4 texel = texture2D(map, vUv);
					float alpha = texel.a * vOpacity;
					if (alpha < 0.015) discard;
					gl_FragColor = vec4(texel.rgb * vColor, alpha);
					#include <tonemapping_fragment>
					#include <colorspace_fragment>
				}`,
		});
		addAtmosphere(material, 'mv', true);
		const mesh = new THREE.InstancedMesh(geometry, material, CAPACITY);
		mesh.count = 0; mesh.frustumCulled = false;
		mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
		// Create instanceColor before the first shader compilation, even for an empty frame.
		mesh.setColorAt(0, new THREE.Color());
		mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
		group.add(mesh);
		return mesh;
	});
	const counts = new Uint32Array(meshes.length);
	const position = new THREE.Vector3(), scale = new THREE.Vector3();
	const quaternion = new THREE.Quaternion(), euler = new THREE.Euler();
	const matrix = new THREE.Matrix4(), color = new THREE.Color();
	const sink = {
		add(shape, x, y, z, size, colorValue, spin, opacity = 1) {
			const mesh = meshes[shape], i = counts[shape];
			if (!mesh || i >= CAPACITY) return false;
			counts[shape]++;
			const ground = shape === SHAPE_DISC || shape === SHAPE_SPLAT;
			euler.set(ground ? -Math.PI/2 : 0, 0, spin);
			quaternion.setFromEuler(euler);
			scale.set(size * (shape === SHAPE_DROP ? 0.7 : 1), size, size);
			position.set(x, y, z); matrix.compose(position, quaternion, scale);
			mesh.setMatrixAt(i, matrix); mesh.setColorAt(i, color.setHex(colorValue));
			mesh.geometry.getAttribute('particleOpacity').array[i] = opacity;
			return true;
		},
	};
	const update = time => {
		counts.fill(0);
		emitParticles(impacts, time, sink);
		for (const flight of Array.isArray(flights) ? flights : [flights]) emitFlightParticles(flight, time, sink);
		for (let m = 0; m < meshes.length; m++) {
			const mesh = meshes[m], n = counts[m]; mesh.count = n;
			if (!n) continue;
			for (const [attribute, width] of [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3],
				[mesh.geometry.getAttribute('particleOpacity'), 1]]) {
				attribute.clearUpdateRanges(); attribute.addUpdateRange(0, n * width); attribute.needsUpdate = true;
			}
		}
	};
	const dispose = () => {
		for (const mesh of meshes) { mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose(); }
		for (const texture of textures) texture.dispose();
	};
	return { group, update, dispose };
}
