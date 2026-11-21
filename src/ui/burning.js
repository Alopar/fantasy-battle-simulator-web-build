import * as THREE from '../vendor/three.module.js';
import { spriteCrown } from './sprites.js';
import { addAtmosphere } from './atmosphere.js';

const PER_UNIT = 8;
const hash = n => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };

/** Small flame flecks and soot peel off the current sprite's upper contour. */
export function createBurningParticles(unitCount) {
	const plane = new THREE.PlaneGeometry(1, 1);
	const geometry = new THREE.InstancedBufferGeometry();
	geometry.index = plane.index;
	geometry.setAttribute('position', plane.attributes.position);
	geometry.setAttribute('uv', plane.attributes.uv);
	const centers = new THREE.InstancedBufferAttribute(new Float32Array(unitCount * PER_UNIT * 3), 3);
	const offsets = new THREE.InstancedBufferAttribute(new Float32Array(unitCount * PER_UNIT * 4), 4);
	const styles = new THREE.InstancedBufferAttribute(new Float32Array(unitCount * PER_UNIT * 2), 2);
	for (const attr of [centers, offsets, styles]) attr.setUsage(THREE.DynamicDrawUsage);
	geometry.setAttribute('aCenter', centers);
	geometry.setAttribute('aOffset', offsets);
	geometry.setAttribute('aStyle', styles);
	geometry.instanceCount = 0;
	const material = new THREE.ShaderMaterial({
		transparent: true, depthWrite: false, side: THREE.DoubleSide,
		vertexShader: `attribute vec3 aCenter; attribute vec4 aOffset; attribute vec2 aStyle;
			varying vec2 vUv; varying vec2 vStyle;
			void main() {
				vUv = uv; vStyle = aStyle;
				vec4 mv = modelViewMatrix * vec4(aCenter, 1.0);
				mv.xy += aOffset.xy + position.xy * aOffset.zw;
				gl_Position = projectionMatrix * mv;
			}`,
		fragmentShader: `varying vec2 vUv; varying vec2 vStyle;
			void main() {
				vec2 p = vUv * 2.0 - 1.0;
				float mask = pow(max(0.0, 1.0 - dot(p,p)), 1.5);
				vec3 fire = mix(vec3(1.0,0.24,0.015), vec3(1.0,0.83,0.28), vUv.y);
				vec3 color = mix(fire, vec3(0.075,0.06,0.05), vStyle.x);
				gl_FragColor = vec4(color, mask * vStyle.y);
			}`,
	});
	addAtmosphere(material, 'mv', true);
	const mesh = new THREE.Mesh(geometry, material);
	mesh.frustumCulled = false;
	return {
		mesh,
		update(frame, time, sprites) {
			const attrs = sprites.geometry.attributes;
			let count = 0;
			for (let u = 0; u < unitCount; u++) {
				if (!frame.burning[u] || !frame.alive[u] || frame.mounted[u]) continue;
				const size = attrs.aSize.array[u];
				const crown = spriteCrown(attrs.aFrame.array[u]);
				if (!crown.length) continue;
				for (let p = 0; p < PER_UNIT; p++) {
					const seed = u * 31 + p * 7;
					const cycle = time * (0.65 + hash(seed) * 0.4) + hash(seed + 1);
					const age = cycle - Math.floor(cycle);
					const point = crown[Math.floor(hash(seed + Math.floor(cycle) * 19) * crown.length)];
					const soot = p >= 5;
					const drift = (hash(seed + 5) - 0.5) * age * 0.25 + Math.sin(age * 5 + seed) * age * 0.035;
					const x = point[0] * (frame.flip[u] ? -1 : 1);
					const radius = size * (soot ? 0.025 : 0.022) * (1 - age * 0.55);
					centers.array.set([frame.x[u], 0, frame.z[u]], count * 3);
					offsets.array.set([(x + drift) * size, (point[1] + age * (soot ? 0.32 : 0.22)) * size, radius, radius * (soot ? 1 : 1.9)], count * 4);
					styles.array.set([soot ? 1 : 0, Math.sin(age * Math.PI) * (soot ? 0.65 : 0.9)], count * 2);
					count++;
				}
			}
			geometry.instanceCount = count;
			centers.needsUpdate = offsets.needsUpdate = styles.needsUpdate = true;
		},
		dispose() { geometry.dispose(); plane.dispose(); material.dispose(); },
	};
}
