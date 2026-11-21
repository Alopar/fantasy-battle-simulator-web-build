import { presentationTimeline } from '../core/presentation-time.js';
import * as THREE from '../vendor/three.module.js';
import { BATTLEFIELD_EFFECT_LIST } from '../data/battlefield-effects.js';
import { createPrecipitation } from './weather.js';

/** Compile effect history into intervals once, independent of spell and damage pulses. */
export function globalVisualIntervals(record, definitions = BATTLEFIELD_EFFECT_LIST) {
	const intervals = [], active = new Map();
	const changes = record.battlefieldEffectChanges ?? [];
	const times = presentationTimeline(record).battlefieldEffectTime;
	const order = Array.from({ length: changes.length / 4 }, (_, i) => i * 4).sort((a,b) => times[a / 4] - times[b / 4]);
	for (const at of order) {
		const tick = times[at / 4] ?? changes[at], id = changes[at + 1], remaining = changes[at + 2];
		if (remaining !== 0 && !active.has(id)) {
			const interval = { start: tick, end: record.tickCount, visual: definitions[id]?.visual };
			intervals.push(interval); active.set(id, interval);
		} else if (remaining === 0 && active.has(id)) {
			active.get(id).end = tick; active.delete(id);
		}
	}
	return intervals;
}

/** Capture the existing light rig once; all weather updates derive from these originals. */
function createWeatherLighting(scene) {
	const lights = [];
	scene.traverse((light) => {
		if (!light.isAmbientLight && !light.isHemisphereLight && !light.isDirectionalLight) return;
		const hemisphere = light.isHemisphereLight;
		lights.push({
			light, color: light.color.clone(), intensity: light.intensity,
			ground: hemisphere ? light.groundColor.clone() : null,
			fireColor: new THREE.Color(hemisphere ? 0xff8954 : light.isDirectionalLight ? 0xffb17d : 0xff895d),
			fireGround: hemisphere ? new THREE.Color(0x783520) : null,
			fireIntensity: hemisphere ? Math.max(light.intensity, 0.75)
				: light.isDirectionalLight ? light.intensity * 0.78 : Math.max(light.intensity, 0.10),
		});
	});
	const apply = (strength) => {
		for (const state of lights) {
			state.light.color.copy(state.color).lerp(state.fireColor, strength);
			state.light.intensity = THREE.MathUtils.lerp(state.intensity, state.fireIntensity, strength);
			if (state.ground) state.light.groundColor.copy(state.ground).lerp(state.fireGround, strength);
		}
	};
	return { update: apply, dispose() { apply(0); } };
}

/** Global atmosphere presentation. All motion and fades are functions of replay time. */
export function createGlobalEffects(record, scene) {
	const intervals = globalVisualIntervals(record);
	const lighting = createWeatherLighting(scene);
	const rain = createPrecipitation({ seed: record.seed, count: 2600, color: 0xff671b,
		additive: true, velocity: [8, -19, 3], size: [0.065, 1.1] });
	const ash = createPrecipitation({ seed: record.seed + 37, count: 2000, snow: true,
		color: 0x100b09, velocity: [1.4, -2.0, 0.5], size: [0.11, 0.13] });
	scene.add(rain.mesh, ash.mesh);
	const baseFog = scene.fog?.color.clone();
	const fireFog = new THREE.Color(0x984223);
	// A background-only dome tints the existing panorama; no fullscreen postprocess.
	const skyGeometry = new THREE.SphereGeometry(1, 32, 16);
	const skyMaterial = new THREE.ShaderMaterial({
		side: THREE.BackSide, depthWrite: false, depthTest: true, transparent: true,
		uniforms: { uStrength: { value: 0 } },
		vertexShader: `varying vec3 vDirection;
		void main() {
			vDirection = position;
			vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
			gl_Position = clip.xyww;
		}`,
		fragmentShader: `uniform float uStrength; varying vec3 vDirection;
		void main() {
			float height = smoothstep(-0.1, 0.8, normalize(vDirection).y);
			vec3 color = mix(vec3(0.60, 0.21, 0.07), vec3(0.13, 0.035, 0.02), height);
			gl_FragColor = vec4(color, uStrength * 0.87);
		}`,
	});
	const sky = new THREE.Mesh(skyGeometry, skyMaterial);
	sky.frustumCulled = false; sky.renderOrder = -1000; sky.visible = false;
	scene.add(sky);
	return {
		update(time, camera) {
			let strength = 0;
			for (const interval of intervals) if (interval.visual === 'fire_storm') {
				const fade = Math.min((time - interval.start) / 1.5, (interval.end + 1 - time));
				strength = Math.max(strength, THREE.MathUtils.smoothstep(fade, 0, 1));
			}
			lighting.update(strength);
			rain.update(time, camera, strength * 0.85);
			ash.update(time, camera, strength * 0.85);
			sky.visible = strength > 0.001;
			skyMaterial.uniforms.uStrength.value = strength;
			if (scene.fog && baseFog) scene.fog.color.copy(baseFog).lerp(fireFog, strength);
		},
		dispose() {
			lighting.dispose();
			scene.remove(rain.mesh, ash.mesh, sky);
			rain.dispose(); ash.dispose(); skyGeometry.dispose(); skyMaterial.dispose();
			if (scene.fog && baseFog) scene.fog.color.copy(baseFog);
		},
	};
}
