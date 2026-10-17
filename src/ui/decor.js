/**
 * Декор поля: кусты стоят билбордами.
 * Картинки берутся из assets/decor/ (см. decorAssets.js), здесь только расстановка.
 *
 * Расстановка считается из seed и размера поля, поэтому одно и то же поле всегда выглядит одинаково.
 * Кусты — билборды, как юниты: кадр всегда смотрит на камеру, низ кадра на земле.
 */

import * as THREE from '../vendor/three.module.js';
import { MAX_HEIGHT, MAX_WIDTH } from '../core/preset.js';
import { createRng } from '../core/rng.js';
import { SPRITE_WORLD_HEIGHT } from './sprites.js';
import { getShrubAtlas, PROP_FRAME_WIDTH, PROP_FRAME_HEIGHT } from './decorAssets.js';

const DECOR_SEED = 21;
/** Среднее число кустов на клетку. Куст крупный, поэтому редкий. */
const SHRUB_PER_CELL = 0.1;

const BILLBOARD_VERTEX_SHADER = /* glsl */ `
attribute vec3 aPos;
attribute float aSize;
attribute float aFrame;
uniform float uFrameCount;
uniform float uAspect;
varying vec2 vUv;

void main() {
	vec4 mv = modelViewMatrix * vec4(aPos, 1.0);
	float w = aSize * uAspect;
	// Billboard в пространстве вида: низ кадра стоит на земле.
	mv.xy += vec2(position.x * w, (position.y + 0.5) * aSize);
	vUv = vec2((aFrame + uv.x) / uFrameCount, uv.y);
	gl_Position = projectionMatrix * mv;
}
`;

const DECOR_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;

void main() {
	vec4 color = texture2D(uMap, vUv);
	if (color.a < 0.5) discard;
	gl_FragColor = color;
}
`;

/**
 * @typedef {object} DecorInstance
 * @property {number} x Координата по X в клетках.
 * @property {number} z Координата по Z в клетках.
 * @property {number} frame Индекс варианта.
 * @property {number} scale Множитель размера, не больше 1: спрайт уже максимального размера.
 */

/**
 * Выбирает, сколько объектов ставить в клетку, так чтобы в среднем выходило expected.
 * Например, 0.3 даёт в каждой четвёртой клетке примерно один объект.
 * @param {import('../core/rng.js').Rng} rng
 * @param {number} expected
 * @returns {number}
 */
function countPerCell(rng, expected) {
	const whole = Math.floor(expected);
	return whole + (rng.float() < expected - whole ? 1 : 0);
}

/**
 * Случайная точка внутри клетки, с отступом от краёв.
 * @param {import('../core/rng.js').Rng} rng
 * @returns {number} Смещение от 0.15 до 0.85 клетки.
 */
function inCellOffset(rng) {
	return 0.15 + rng.float() * 0.7;
}

/**
 * @param {import('../core/rng.js').Rng} rng
 * @param {number} minScale Нижняя граница множителя размера.
 * @returns {number} От minScale до 1.
 */
function sizeJitter(rng, minScale) {
	return minScale + rng.float() * (1 - minScale);
}

/**
 * @param {import('../core/rng.js').Rng} rng
 * @param {number} frameCount
 * @param {number} col
 * @param {number} row
 * @param {number} minScale
 * @returns {DecorInstance}
 */
function placeOne(rng, frameCount, col, row, minScale) {
	return {
		x: col + inCellOffset(rng),
		z: row + inCellOffset(rng),
		frame: rng.int(frameCount),
		scale: sizeJitter(rng, minScale),
	};
}

/**
 * Расставляет кусты по клеткам поля. Нужно вызывать после загрузки декора.
 * @param {{width: number, height: number}} field Размер поля в клетках.
 * @returns {DecorInstance[]} Координаты в клетках.
 */
export function planDecor(field) {
	const rng = createRng(DECOR_SEED);
	const shrubFrames = getShrubAtlas().frameCount;
	/** @type {DecorInstance[]} */
	const shrubs = [];

	// На поле больше обычного предела кусты ставятся сеткой, иначе их слишком много для одного меша.
	const area = field.width * field.height;
	const stride =
		area <= MAX_WIDTH * MAX_HEIGHT ? 1 : Math.ceil(Math.sqrt(area / (MAX_WIDTH * MAX_HEIGHT)));

	for (let row = 0; row < field.height; row++) {
		if (stride > 1 && row % stride !== 0) continue;
		for (let col = 0; col < field.width; col++) {
			if (stride > 1 && col % stride !== 0) continue;
			const shrubCount = countPerCell(rng, SHRUB_PER_CELL);
			for (let i = 0; i < shrubCount; i++) shrubs.push(placeOne(rng, shrubFrames, col, row, 0.8));
		}
	}
	return shrubs;
}

/**
 * @param {HTMLCanvasElement} canvas
 * @returns {THREE.CanvasTexture}
 */
function decorTexture(canvas) {
	const texture = new THREE.CanvasTexture(canvas);
	texture.minFilter = THREE.LinearFilter;
	texture.magFilter = THREE.LinearFilter;
	texture.generateMipmaps = false;
	return texture;
}

/**
 * Билборды одним InstancedBufferGeometry. Статичны: позиции не меняются за бой.
 * @param {DecorInstance[]} items
 * @param {{canvas: HTMLCanvasElement, frameCount: number}} atlas
 * @returns {{mesh: THREE.Object3D, dispose: () => void}}
 */
function createBillboards(items, atlas) {
	const n = items.length;
	if (n === 0) {
		return { mesh: new THREE.Group(), dispose() {} };
	}

	const texture = decorTexture(atlas.canvas);
	const plane = new THREE.PlaneGeometry(1, 1);
	const geometry = new THREE.InstancedBufferGeometry();
	geometry.index = plane.index;
	geometry.setAttribute('position', plane.attributes.position);
	geometry.setAttribute('uv', plane.attributes.uv);
	geometry.instanceCount = n;

	const aPos = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
	const aSize = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
	const aFrame = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
	for (let i = 0; i < n; i++) {
		aPos.array[i * 3] = items[i].x;
		aPos.array[i * 3 + 1] = 0;
		aPos.array[i * 3 + 2] = items[i].z;
		aSize.array[i] = SPRITE_WORLD_HEIGHT * items[i].scale;
		aFrame.array[i] = items[i].frame;
	}
	geometry.setAttribute('aPos', aPos);
	geometry.setAttribute('aSize', aSize);
	geometry.setAttribute('aFrame', aFrame);

	const material = new THREE.ShaderMaterial({
		uniforms: {
			uMap: { value: texture },
			uFrameCount: { value: atlas.frameCount },
			uAspect: { value: PROP_FRAME_WIDTH / PROP_FRAME_HEIGHT },
		},
		vertexShader: BILLBOARD_VERTEX_SHADER,
		fragmentShader: DECOR_FRAGMENT_SHADER,
		side: THREE.DoubleSide,
	});

	const mesh = new THREE.Mesh(geometry, material);
	mesh.frustumCulled = false;

	const dispose = () => {
		geometry.dispose();
		material.dispose();
		texture.dispose();
		plane.dispose();
	};

	return { mesh, dispose };
}

/**
 * Низкие кусты. Тот же масштаб кадра, что у юнитов.
 * @param {DecorInstance[]} shrubs
 * @returns {{mesh: THREE.Object3D, dispose: () => void}}
 */
export function createShrubs(shrubs) {
	return createBillboards(shrubs, getShrubAtlas());
}
