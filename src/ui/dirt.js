/**
 * Грязь и кровь на поле: один полупрозрачный плоский меш над землёй, который читает счётчики
 * клеток из DataTexture. Цвет и прозрачность считает шейдер, поэтому на CPU нет попиксельной работы.
 *
 * Текстура маленькая (четыре байта на клетку), линейная фильтрация даёт плавные переходы между клетками.
 * В GPU она загружается только когда core/dirt.js сообщил об изменении, то есть на тиках с событиями.
 */

import * as THREE from '../vendor/three.module.js';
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

void main() {
	// Строка 0 текстуры — дальний край поля, поэтому v переворачиваем.
	vec4 counts = texture2D(uDirt, vec2(vUv.x, 1.0 - vUv.y)) * 255.0;
	float grain = 0.75 + 0.5 * noise(vUv * uField * uGrain);

	// Каждый источник выходит на свой максимум: uCap — потолок, uK — скорость роста.
	// Шаги и стрелы — грязь одного цвета. Кровь и земля от скелетов имеют свои потолки.
	float aSteps = uCap.x * (1.0 - exp(-counts.r * uK.x)) * grain;
	float aArrows = uCap.y * (1.0 - exp(-counts.g * uK.y)) * grain;
	float bloodShare = counts.b / max(counts.b + counts.a, 1.0);
	float impactCap = mix(uCap.w, uCap.z, bloodShare);
	float aImpact = impactCap * (1.0 - exp(-(counts.b + counts.a) * uK.z)) * grain;
	vec3 impactColor = mix(uMud, uBlood, bloodShare);

	float aDirt = clamp(aSteps + aArrows * (1.0 - aSteps), 0.0, 1.0);
	aImpact = clamp(aImpact, 0.0, 1.0);
	// Удары поверх грязи, обычное альфа-смешивание.
	float pre = aImpact + aDirt * (1.0 - aImpact);
	if (pre < 0.001) discard;
	vec3 color = (impactColor * aImpact + uMud * aDirt * (1.0 - aImpact)) / pre;
	gl_FragColor = vec4(color, pre * uDensity);
}
`;

/**
 * @param {import('../core/dirt.js').DirtTimeline} timeline
 * @returns {{mesh: THREE.Mesh, update: (time: number) => void, dispose: () => void}}
 */
export function createDirt(timeline) {
	const { width, height, counts } = timeline;

	const texture = new THREE.DataTexture(counts, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
	texture.magFilter = THREE.LinearFilter;
	texture.minFilter = THREE.LinearFilter;
	texture.generateMipmaps = false;
	texture.needsUpdate = true;

	const material = new THREE.ShaderMaterial({
		uniforms: {
			uDirt: { value: texture },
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
	};

	return { mesh, update, dispose };
}
