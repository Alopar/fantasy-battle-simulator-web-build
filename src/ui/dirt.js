/**
 * Грязь и кровь на поле: один полупрозрачный плоский меш над землёй, который читает счётчики
 * клеток из DataTexture. Цвет и прозрачность считает шейдер, поэтому на CPU нет попиксельной работы.
 *
 * Текстура маленькая (четыре байта на клетку). Шаги и стрелы сглаживаются линейной фильтрацией;
 * кровь и земля от ударов рисуются маской Kenney с устойчивыми поворотами и перекрытием соседних клеток.
 * В GPU она загружается только когда core/dirt.js сообщил об изменении, то есть на тиках с событиями.
 */

import * as THREE from '../vendor/three.module.js';
import { addAtmosphere } from './atmosphere.js';
import {
	ARROW_CAP,
	ARROW_K,
	BLOOD_CAP,
	BLOOD_COLOR,
	BONE_CAP,
	DIRT_DENSITY,
	GRAIN_PER_CELL,
	IMPACT_K,
	MUD_COLOR,
	STEP_CAP,
	STEP_K,
} from '../data/dirt.js';

/** Высота слоя над полем. Вместе с polygonOffset убирает мерцание на земле. */
const LIFT = 0.004;

const VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;

void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uDirt;
uniform sampler2D uSplatter;
uniform vec2 uField;
uniform vec3 uMud;
uniform vec3 uBlood;
uniform vec4 uCap;
uniform vec4 uK;
uniform float uDensity;
uniform float uGrain;
varying vec2 vUv;

float hash(vec2 p) {
	return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	float a = hash(i);
	float b = hash(i + vec2(1.0, 0.0));
	float c = hash(i + vec2(0.0, 1.0));
	float d = hash(i + vec2(1.0, 1.0));
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// One stable stamp per cell. Neighbours overlap without repeating square borders.
vec4 splatter(vec2 cell, vec2 p) {
	if (cell.x < 0.0 || cell.y < 0.0 || cell.x >= uField.x || cell.y >= uField.y) return vec4(0.0);
	vec2 impacts = texture2D(uDirt, (cell + 0.5) / uField).ba * 255.0;
	float total = impacts.x + impacts.y;
	if (total < 0.5) return vec4(0.0);
	float seed = hash(cell + vec2(17.0, 43.0));
	float angle = seed * 6.2831853;
	vec2 offset = vec2(hash(cell + 7.3), hash(cell + 31.7)) - 0.5;
	vec2 local = p - cell - 0.5 - offset * 0.24;
	local = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * local;
	// Repeated hits enlarge the stain while retaining its original silhouette.
	float buildup = 1.0 - exp(-total * uK.z);
	vec2 uv = local / mix(1.15, 1.85, buildup) + 0.5;
	if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) return vec4(0.0);
	vec4 stamp = texture2D(uSplatter, uv);
	float bloodShare = impacts.x / total;
	float alpha = stamp.a * mix(uCap.w, uCap.z, bloodShare) * buildup;
	// The source's grey detail gives the pooled blood a mottled surface.
	vec3 tint = mix(uMud, uBlood, bloodShare) * mix(0.72, 1.12, stamp.r);
	return vec4(tint * alpha, alpha);
}

void main() {
	// Строка 0 текстуры — дальний край поля, поэтому v переворачиваем.
	vec4 counts = texture2D(uDirt, vec2(vUv.x, 1.0 - vUv.y)) * 255.0;
	float grain = 0.75 + 0.5 * noise(vUv * uField * uGrain);

	// Каждый источник выходит на свой максимум: uCap — потолок, uK — скорость роста.
	// Шаги и стрелы — грязь одного цвета. Кровь и земля от скелетов имеют свои потолки.
	float aSteps = uCap.x * (1.0 - exp(-counts.r * uK.x)) * grain;
	float aArrows = uCap.y * (1.0 - exp(-counts.g * uK.y)) * grain;
	vec2 p = vec2(vUv.x, 1.0 - vUv.y) * uField;
	vec4 impact = vec4(0.0);
	for (int y = -1; y <= 1; y++) {
		for (int x = -1; x <= 1; x++) {
			vec4 stamp = splatter(floor(p) + vec2(float(x), float(y)), p);
			impact = stamp + impact * (1.0 - stamp.a);
		}
	}

	float aDirt = clamp(aSteps + aArrows * (1.0 - aSteps), 0.0, 1.0);
	// Удары поверх грязи, обычное альфа-смешивание.
	float pre = impact.a + aDirt * (1.0 - impact.a);
	if (pre < 0.001) discard;
	vec3 color = (impact.rgb + uMud * aDirt * (1.0 - impact.a)) / pre;
	gl_FragColor = vec4(color, pre * uDensity);
}
`;

/**
 * @param {import('../core/dirt.js').DirtTimeline} timeline
 * @returns {{mesh: THREE.Mesh, texture: THREE.DataTexture, update: (time: number) => void, dispose: () => void}}
 */
export function createDirt(timeline) {
	const { width, height, counts } = timeline;

	const texture = new THREE.DataTexture(counts, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
	texture.magFilter = THREE.LinearFilter;
	texture.minFilter = THREE.LinearFilter;
	texture.generateMipmaps = false;
	texture.needsUpdate = true;
	// A linear data mask: use alpha for coverage, RGB only for surface variation.
	const splatterTexture = new THREE.TextureLoader().load(new URL('../../assets/terrain/splatter.png', import.meta.url).href);

	const material = new THREE.ShaderMaterial({
		uniforms: {
			uDirt: { value: texture },
			uSplatter: { value: splatterTexture },
			uField: { value: new THREE.Vector2(width, height) },
			uMud: { value: new THREE.Color(MUD_COLOR) },
			uBlood: { value: new THREE.Color(BLOOD_COLOR) },
			uCap: { value: new THREE.Vector4(STEP_CAP, ARROW_CAP, BLOOD_CAP, BONE_CAP) },
			uK: { value: new THREE.Vector4(STEP_K, ARROW_K, IMPACT_K, 0) },
			uDensity: { value: DIRT_DENSITY },
			uGrain: { value: GRAIN_PER_CELL },
		},
		vertexShader: VERTEX_SHADER,
		fragmentShader: FRAGMENT_SHADER,
		transparent: true,
		depthWrite: false,
		polygonOffset: true,
		polygonOffsetFactor: -2,
		polygonOffsetUnits: -2,
	});
	addAtmosphere(material, 'modelViewMatrix * vec4(position, 1.0)', true);

	const geometry = new THREE.PlaneGeometry(width, height);
	const mesh = new THREE.Mesh(geometry, material);
	// Та же ориентация, что у земли в scene.js: плоскость лежит на поле.
	mesh.rotation.x = -Math.PI / 2;
	mesh.position.set(width / 2, LIFT, height / 2);

	/**
	 * @param {number} time Время в тиках (дробное).
	 */
	const update = (time) => {
		// Событие тика k видно, когда время дошло до k, поэтому состояние включает тики до floor(time).
		const tick = time < 0 ? 0 : Math.floor(time) + 1;
		if (timeline.seek(tick)) texture.needsUpdate = true;
	};

	const dispose = () => {
		geometry.dispose();
		material.dispose();
		texture.dispose();
		splatterTexture.dispose();
	};

	return { mesh, texture, update, dispose };
}
