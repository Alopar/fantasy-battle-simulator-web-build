/**
 * Фейковые тени юнитов: мягкие тёмные пятна на земле под спрайтами.
 *
 * Размер пятна пропорционален масштабу типа: чем больше масштаб, тем больше тень.
 * Пятно — овал, вытянутый по горизонтали поля (ось x), а не круг.
 * Непрозрачность у всех живых юнитов одна и та же и не зависит от того, сколько их стоит в клетке.
 *
 * Все пятна одним мешем, один draw call. Мёртвые юниты скрываются нулевым диаметром.
 */

import * as THREE from '../vendor/three.module.js';
import { addAtmosphere } from './atmosphere.js';
import { UNIT_TYPE_LIST } from '../data/units.js';

/** Радиус пятна обычного юнита поперёк поля, в клетках. Дальше радиус умножается на масштаб типа. */
const BASE_RADIUS = 0.225;
/** Во сколько раз пятно шире по горизонтали поля (ось x), чем поперёк. */
const HORIZONTAL_STRETCH = 2;
/** Высота пятна над полем. Поле на y = 0, небольшой подъём убирает мерцание. */
const LIFT = 0.01;
/** Непрозрачность пятна в центре: 80% от полной плотности текстуры. Одинакова у каждого живого юнита. */
const SHADOW_OPACITY = 0.8;
const SHADOW_COLOR = [12 / 255, 22 / 255, 8 / 255];

const VERTEX_SHADER = /* glsl */ `
attribute vec2 aCenter;
attribute float aDiam;
attribute float aPeak;
varying vec2 vUv;
varying float vPeak;

void main() {
	vUv = uv;
	vPeak = aPeak;
	// Плоскость лежит на земле: position.x — горизонталь поля, position.y — глубина.
	vec3 world = vec3(aCenter.x + position.x * aDiam * ${HORIZONTAL_STRETCH.toFixed(1)}, ${LIFT.toFixed(3)}, aCenter.y + position.y * aDiam);
	gl_Position = projectionMatrix * modelViewMatrix * vec4(world, 1.0);
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uColor;
varying vec2 vUv;
varying float vPeak;

void main() {
	float a = texture2D(uMap, vUv).a * vPeak;
	if (a < 0.004) discard;
	gl_FragColor = vec4(uColor, a);
}
`;

/**
 * Текстура пятна: в центре полная непрозрачность (ее масштабирует vPeak), к краю плавно уходит в ноль.
 * Цвет в текстуре не используется, важна только альфа.
 * @returns {THREE.CanvasTexture}
 */
function createShadowTexture() {
	const size = 128;
	const canvas = document.createElement('canvas');
	canvas.width = size;
	canvas.height = size;
	const ctx = canvas.getContext('2d');

	const half = size / 2;
	const gradient = ctx.createRadialGradient(half, half, 0, half, half, half);
	gradient.addColorStop(0, 'rgba(0, 0, 0, 1)');
	gradient.addColorStop(0.35, 'rgba(0, 0, 0, 0.76)');
	gradient.addColorStop(0.7, 'rgba(0, 0, 0, 0.24)');
	gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
	ctx.fillStyle = gradient;
	ctx.fillRect(0, 0, size, size);

	return new THREE.CanvasTexture(canvas);
}

/**
 * @param {Uint8Array} unitTypes Индекс типа каждого юнита.
 * @returns {{mesh: THREE.Mesh, update: (frame: import('../core/playback.js').Frame) => void, dispose: () => void}}
 */
export function createUnitShadows(unitTypes) {
	const n = unitTypes.length;

	/** Диаметр пятна каждого юнита в клетках. */
	const diameters = new Float32Array(n);
	for (let i = 0; i < n; i++) {
		diameters[i] = 2 * BASE_RADIUS * UNIT_TYPE_LIST[unitTypes[i]].scale;
	}

	const plane = new THREE.PlaneGeometry(1, 1);
	const geometry = new THREE.InstancedBufferGeometry();
	geometry.index = plane.index;
	geometry.setAttribute('position', plane.attributes.position);
	geometry.setAttribute('uv', plane.attributes.uv);
	geometry.instanceCount = n;

	const aCenter = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
	const aDiam = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
	const aPeak = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
	aPeak.array.fill(SHADOW_OPACITY);
	for (const attr of [aCenter, aDiam]) attr.setUsage(THREE.DynamicDrawUsage);
	geometry.setAttribute('aCenter', aCenter);
	geometry.setAttribute('aDiam', aDiam);
	geometry.setAttribute('aPeak', aPeak);

	const texture = createShadowTexture();
	const material = new THREE.ShaderMaterial({
		uniforms: {
			uMap: { value: texture },
			uColor: { value: SHADOW_COLOR },
		},
		vertexShader: VERTEX_SHADER,
		fragmentShader: FRAGMENT_SHADER,
		transparent: true,
		// Пятна не пишут в глубину: перекрывающиеся тени должны складываться, а не отсекать друг друга.
		depthWrite: false,
		side: THREE.DoubleSide,
	});
	addAtmosphere(material, 'modelViewMatrix * vec4(world, 1.0)', true);

	const mesh = new THREE.Mesh(geometry, material);
	mesh.frustumCulled = false;

	/**
	 * @param {import('../core/playback.js').Frame} frame
	 */
	const update = (frame) => {
		for (let i = 0; i < n; i++) {
			// Всадник в седле не рисуется отдельно, его тень лежит под лошадью.
			const deathFade = frame.dying?.[i] ? 1 - frame.deathProgress[i] : 1;
			aDiam.array[i] = (frame.alive[i] || frame.dying?.[i]) && !frame.mounted[i] ? diameters[i] * deathFade : 0;
			aCenter.array[i * 2] = frame.x[i];
			aCenter.array[i * 2 + 1] = frame.z[i];
		}
		aCenter.needsUpdate = true;
		aDiam.needsUpdate = true;
	};

	const dispose = () => {
		geometry.dispose();
		material.dispose();
		texture.dispose();
		plane.dispose();
	};

	return { mesh, update, dispose };
}
