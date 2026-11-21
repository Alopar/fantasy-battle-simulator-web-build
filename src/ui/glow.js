import * as THREE from '../vendor/three.module.js';
import { UNIT_TYPE_LIST } from '../data/units.js';
import { SPRITE_WORLD_HEIGHT } from '../data/sprite-spec.js';
import { PROJECTILE_STRIDE } from '../core/battle.js';
import { landingOffset, unitSizes } from '../core/playback.js';
import { presentationTimeline } from '../core/presentation-time.js';
import { addAtmosphere } from './atmosphere.js';

/** Additive fire halos and ground light, batched in two draw calls. No simulation state. */
export function createBattleGlow(record) {
	const units = Array.from(record.unitTypes, (type, index) => ({ index, def: UNIT_TYPE_LIST[type] }))
		.filter(({ def }) => def.id === 'fire_elemental');
	const flashes = [];
	const timeline = presentationTimeline(record);
	const sizes = unitSizes(record), offset = new Float32Array(2);
	for (let p = 0; p < record.projectiles.length / PROJECTILE_STRIDE; p++) {
		if (record.projectileKinds?.[p] !== 2) continue;
		const at = p * PROJECTILE_STRIDE, cell = record.projectiles[at + 2];
		landingOffset(record.projectiles, at, offset, sizes);
		flashes.push({ tick: timeline.land[p], x: cell % record.width + 0.5 + offset[0],
			z: Math.floor(cell / record.width) + 0.5 + offset[1] });
	}
	flashes.sort((a, b) => a.tick - b.tick);
	// Only flashes within their lifetime need GPU instances, even in long battles.
	let peak = 0, start = 0;
	for (let i = 0; i < flashes.length; i++) {
		while (flashes[i].tick - flashes[start].tick > 1.2) start++;
		peak = Math.max(peak, i - start + 1);
	}
	const capacity = Math.max(1, record.unitTypes.length + peak);
	const plane = new THREE.PlaneGeometry(1, 1);
	const geometry = new THREE.InstancedBufferGeometry();
	geometry.index = plane.index;
	geometry.setAttribute('position', plane.attributes.position);
	geometry.setAttribute('uv', plane.attributes.uv);
	const center = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
	const light = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
	for (const attr of [center, light]) attr.setUsage(THREE.DynamicDrawUsage);
	geometry.setAttribute('aCenter', center);
	geometry.setAttribute('aLight', light);
	geometry.instanceCount = 0;
	const materials = [true, false].map(ground => {
		const material = new THREE.ShaderMaterial({
			transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
			side: THREE.DoubleSide,
			vertexShader: `attribute vec3 aCenter;
				attribute vec2 aLight;
				varying vec2 vUv; varying float vPower;
				void main() {
					vUv = uv; vPower = aLight.y;
					vec4 mv = modelViewMatrix * vec4(aCenter, 1.0);
					${ground ? 'mv = modelViewMatrix * vec4(aCenter.x + position.x * aLight.x, 0.025, aCenter.z + position.y * aLight.x, 1.0);' : 'mv.xy += position.xy * aLight.x;'}
					gl_Position = projectionMatrix * mv;
				}`,
			fragmentShader: `varying vec2 vUv; varying float vPower;
				void main() {
					float r = length(vUv * 2.0 - 1.0);
					float halo = pow(max(0.0, 1.0 - r * r), 3.0);
					vec3 color = mix(vec3(1.0, 0.20, 0.025), vec3(1.0, 0.78, 0.30), pow(max(0.0, 1.0-r), 4.0));
					gl_FragColor = vec4(color, halo * vPower * ${ground ? '0.85' : '0.55'});
				}`,
		});
		addAtmosphere(material, 'mv', true);
		return material;
	});
	const group = new THREE.Group();
	for (const material of materials) {
		const mesh = new THREE.Mesh(geometry, material);
		mesh.frustumCulled = false;
		group.add(mesh);
	}
	return {
		group,
		update(frame, time) {
			let count = 0;
			const add = (x, y, z, diameter, power) => {
				center.array.set([x, y, z], count * 3);
				light.array.set([diameter, power], count * 2);
				count++;
			};
			for (const { index: u, def } of units) {
				if ((!frame.alive[u] && !frame.dying?.[u]) || frame.mounted[u]) continue;
				const pulse = 0.88 + 0.12 * Math.sin(time * 3.8 + u * 2.4);
				const fade = frame.dying?.[u] ? 1 - frame.deathProgress[u] : 1;
				add(frame.x[u], SPRITE_WORLD_HEIGHT * def.scale * 0.38, frame.z[u],
					2.8 * def.scale * pulse, 0.30 * pulse * fade);
			}
			for (let u = 0; u < record.unitTypes.length; u++) {
				if (!frame.burning?.[u] || !frame.alive[u] || frame.mounted[u] || UNIT_TYPE_LIST[record.unitTypes[u]].id === 'fire_elemental') continue;
				const scale = UNIT_TYPE_LIST[record.unitTypes[u]].scale;
				const pulse = 0.88 + 0.12 * Math.sin(time * 8.1 + u * 2.4);
				add(frame.x[u], SPRITE_WORLD_HEIGHT * scale * 0.40, frame.z[u], 1.65 * scale, 0.16 * pulse);
			}
			// Binary search also handles arbitrary backward seeks.
			let lo = 0, hi = flashes.length;
			while (lo < hi) {
				const mid = (lo + hi) >>> 1;
				if (flashes[mid].tick < time - 1.2) lo = mid + 1; else hi = mid;
			}
			for (let i = lo; i < flashes.length && flashes[i].tick <= time; i++) {
				const f = flashes[i], age = time - f.tick;
				add(f.x, 0.45, f.z, 3.2 + age * 2.0, 2.8 * Math.exp(-age * 5) * (1 - age / 1.2));
			}
			geometry.instanceCount = count;
			center.needsUpdate = light.needsUpdate = true;
		},
		dispose() {
			geometry.dispose(); plane.dispose();
			for (const material of materials) material.dispose();
		},
	};
}
