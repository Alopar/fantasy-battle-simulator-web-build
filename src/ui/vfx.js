/**
 * Рендер визуальных эффектов: капли крови, осколки костей, комки земли, пыль, а также следы и выбросы
 * летящих снарядов.
 *
 * Частицы выводятся через InstancedMesh, по одному мешу на геометрию: капли (шар),
 * кубики и осколки (куб, масштабируется по форме) и пыльные круги (диск). Цвет каждой
 * частицы задаётся через instanceColor. Кадр собирается заново из записи (core/vfx.js),
 * поэтому перемотка не требует состояния.
 */

import * as THREE from '../vendor/three.module.js';
import { emitFlightParticles, emitParticles } from '../core/vfx.js';
import { SHAPE_CHIP, SHAPE_DISC } from '../data/vfx.js';

/** Сколько частиц каждого меша можно нарисовать за кадр. Лишние удары не рисуются. */
const CAPACITY = 20000;

/** Индекс меша для каждой формы: 0 — капли, 1 — кубики и осколки, 2 — диски. */
const MESH_OF_SHAPE = [0, 1, 1, 2];

/**
 * @param {THREE.BufferGeometry} geometry
 * @param {THREE.Material} material
 * @returns {THREE.InstancedMesh}
 */
function createMesh(geometry, material) {
	const mesh = new THREE.InstancedMesh(geometry, material, CAPACITY);
	mesh.count = 0;
	mesh.frustumCulled = false;
	mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
	return mesh;
}

/**
 * @param {import('../core/vfx.js').Impacts} impacts
 * @param {import('../core/vfx.js').Flights} flights Следы и выбросы летящих снарядов.
 * @returns {{group: THREE.Group, update: (time: number) => void, dispose: () => void}}
 */
export function createVfx(impacts, flights) {
	const dropGeo = new THREE.SphereGeometry(1, 6, 4);
	const boxGeo = new THREE.BoxGeometry(1, 1, 1);
	const discGeo = new THREE.CylinderGeometry(1, 1, 0.02, 12);
	const material = new THREE.MeshStandardMaterial({ roughness: 0.8 });

	const meshes = [
		createMesh(dropGeo, material),
		createMesh(boxGeo, material),
		createMesh(discGeo, material),
	];
	const group = new THREE.Group();
	group.add(...meshes);

	/** Сколько частиц уже записано в каждый меш за текущий кадр. */
	const counts = [0, 0, 0];
	const position = new THREE.Vector3();
	const scale = new THREE.Vector3();
	const quaternion = new THREE.Quaternion();
	const euler = new THREE.Euler();
	const matrix = new THREE.Matrix4();
	const color = new THREE.Color();

	/** @type {import('../core/vfx.js').ParticleSink} */
	const sink = {
		add(shape, x, y, z, size, colorValue, spin) {
			const m = MESH_OF_SHAPE[shape];
			const i = counts[m];
			if (i >= CAPACITY) return false;
			counts[m] = i + 1;

			if (shape === SHAPE_DISC) {
				// Диск лежит на земле и поворачивается только вокруг вертикали.
				euler.set(0, spin, 0);
			} else {
				euler.set(spin, spin * 0.7, spin * 1.3);
			}
			quaternion.setFromEuler(euler);

			// Осколок плоский, комок и капля кубические по размеру, диск тонкий (высота задаётся геометрией).
			let sy = size;
			if (shape === SHAPE_CHIP) sy = size * 0.4;
			else if (shape === SHAPE_DISC) sy = 1;
			scale.set(size, sy, size);
			position.set(x, y, z);
			matrix.compose(position, quaternion, scale);

			const mesh = meshes[m];
			mesh.setMatrixAt(i, matrix);
			mesh.setColorAt(i, color.setHex(colorValue));
			return true;
		},
	};

	/**
	 * Пересобирает кадр для текущего времени (в тиках).
	 * @param {number} time
	 */
	const update = (time) => {
		counts.fill(0);
		emitParticles(impacts, time, sink);
		emitFlightParticles(flights, time, sink);
		for (let m = 0; m < meshes.length; m++) {
			const mesh = meshes[m];
			const n = counts[m];
			mesh.count = n;
			// Пустой кадр ничего не рисует, поэтому буфер не отправляем. Непустой отправляем только
			// заполненную часть: пустой список диапазонов в three.js означает загрузку всего буфера.
			if (n === 0) continue;
			mesh.instanceMatrix.clearUpdateRanges();
			mesh.instanceMatrix.addUpdateRange(0, n * 16);
			mesh.instanceMatrix.needsUpdate = true;
			if (mesh.instanceColor) {
				mesh.instanceColor.clearUpdateRanges();
				mesh.instanceColor.addUpdateRange(0, n * 3);
				mesh.instanceColor.needsUpdate = true;
			}
		}
	};

	const dispose = () => {
		dropGeo.dispose();
		boxGeo.dispose();
		discGeo.dispose();
		material.dispose();
		for (const mesh of meshes) mesh.dispose();
	};

	return { group, update, dispose };
}
