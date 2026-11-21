import * as THREE from '../vendor/three.module.js';
import { hashUnit } from '../core/hash.js';
import { addAtmosphere } from './atmosphere.js';

/** Reusable GPU precipitation. Fixed instance budget; no per-particle frame updates.
 * Velocity is in world units per playback tick. Snow adds slow lateral flutter.
 * The camera selects a window in a periodic particle field whose yaw follows
 * the camera, keeping wind consistently slanted on screen. Translation still
 * moves through the field rather than carrying particles with the camera.
 * Moving that window never translates particles inside it. Fixed dimensions are
 * essential: resizing the box with camera height would also move every particle.
 */
export function createPrecipitation({ count = 1600, seed = 0, snow = false,
	color = 0xabbccc, additive = false, velocity = [3, -14, 1], size = [0.035, 0.65] } = {}) {
	const plane = new THREE.PlaneGeometry(1, 1);
	const geometry = new THREE.InstancedBufferGeometry();
	geometry.index = plane.index;
	geometry.setAttribute('position', plane.attributes.position);
	geometry.setAttribute('uv', plane.attributes.uv);
	const seeds = new Float32Array(count * 3);
	for (let i = 0; i < seeds.length; i++) seeds[i] = hashUnit(seed, i);
	geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 3));
	geometry.instanceCount = count;
	const uniforms = {
		uTime: { value: 0 }, uStrength: { value: 0 }, uExtent: { value: 60 },
		uCenter: { value: new THREE.Vector3() }, uVelocity: { value: new THREE.Vector3(...velocity) },
		uYaw: { value: new THREE.Vector2(1, 0) },
		uSize: { value: new THREE.Vector2(...size) }, uColor: { value: new THREE.Color(color) },
	};
	const material = new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
		blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
		vertexShader: `attribute vec3 aSeed;
		uniform float uTime, uExtent; uniform vec3 uCenter, uVelocity; uniform vec2 uSize, uYaw;
		varying vec2 vUv; varying float vFade;
		void main() {
			vec3 box = vec3(uExtent * 2.0, uExtent, uExtent * 2.0);
			mat2 yaw = mat2(uYaw.x, uYaw.y, -uYaw.y, uYaw.x);
			vec3 center = uCenter;
			center.xz = vec2(dot(uCenter.xz, uYaw), dot(uCenter.xz, vec2(-uYaw.y, uYaw.x)));
			vec3 origin = center - vec3(uExtent, 0.0, uExtent);
			vec3 trajectory = aSeed * box + uVelocity * uTime;
			${snow ? 'trajectory.x += sin(uTime * 0.7 + aSeed.z * 30.0) * 0.7; trajectory.z += cos(uTime * 0.5 + aSeed.x * 30.0) * 0.5;' : ''}
			vec3 local = mod(trajectory - origin, box);
			vec3 world = local + origin;
			world.xz = yaw * world.xz;
			float edge = length(local.xz - vec2(uExtent)) / uExtent;
			vFade = smoothstep(0.0, 0.8, world.y) * (1.0-smoothstep(0.65, 1.0, edge));
			vFade *= 1.0 - smoothstep(box.y * 0.85, box.y, local.y);
			vec4 mv = modelViewMatrix * vec4(world, 1.0);
			vFade *= smoothstep(0.5, 2.0, -mv.z);
			vec3 velocity = uVelocity;
			velocity.xz = yaw * velocity.xz;
			vec2 direction = (viewMatrix * vec4(velocity, 0.0)).xy;
			direction = length(direction) > 0.001 ? normalize(direction) : vec2(0.0, -1.0);
			${snow ? 'direction = vec2(cos(aSeed.z * 6.28 + uTime), sin(aSeed.z * 6.28 + uTime));' : ''}
			vec2 across = vec2(-direction.y, direction.x);
			mv.xy += (across * position.x * uSize.x + direction * position.y * uSize.y) * (0.65 + aSeed.y * 0.7);
			vUv = uv;
			gl_Position = projectionMatrix * mv;
		}`,
		fragmentShader: `uniform vec3 uColor; uniform float uStrength;
		varying vec2 vUv; varying float vFade;
		void main() {
			vec2 q = vUv * 2.0 - 1.0;
			float shape = ${snow ? '1.0 - smoothstep(0.35, 1.0, dot(q,q))' : '(1.0 - smoothstep(0.15, 1.0, abs(q.x))) * (1.0 - q.y*q.y)'};
			gl_FragColor = vec4(uColor, shape * vFade * uStrength);
		}`,
	});
	addAtmosphere(material, 'mv', true);
	const mesh = new THREE.Mesh(geometry, material);
	mesh.frustumCulled = false;
	mesh.visible = false;
	return {
		mesh,
		update(time, camera, strength) {
			mesh.visible = strength > 0.001;
			uniforms.uTime.value = time;
			uniforms.uStrength.value = strength;
			camera.updateWorldMatrix(true, false);
			const right = camera.matrixWorld.elements;
			uniforms.uYaw.value.set(right[0], right[2]);
			if (uniforms.uYaw.value.lengthSq() > 0.000001) uniforms.uYaw.value.normalize();
			else uniforms.uYaw.value.set(1, 0);
			uniforms.uCenter.value.copy(camera.position);
			uniforms.uCenter.value.y = Math.max(0, camera.position.y - 25);
		},
		dispose() { geometry.dispose(); plane.dispose(); material.dispose(); },
	};
}
