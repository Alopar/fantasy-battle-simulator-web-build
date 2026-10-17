/**
 * Стрелы: древко и наконечник, инстансинг по направлению полёта.
 *
 * Два слоя. Летящие стрелы обновляются каждый кадр. Воткнутые стрелы не двигаются, их матрицы
 * заполняются один раз при создании, а в кадре меняется только количество видимых.
 *
 * Из Frame и StuckArrows приходят координаты наконечника и направление от хвоста к наконечнику
 * (см. core/playback.js). Локальная ось Y стрелы смотрит на наконечник.
 */

import * as THREE from '../vendor/three.module.js';

const SHAFT_LENGTH = 0.3;
const SHAFT_RADIUS = 0.009;
const HEAD_LENGTH = 0.07;
const HEAD_RADIUS = 0.025;
/** Центр наконечника относительно центра стрелы (центр модели в начале координат). */
const HEAD_CENTER = SHAFT_LENGTH / 2 + HEAD_LENGTH / 2;
/** Расстояние от центра стрелы до острия. */
const TIP_OFFSET = SHAFT_LENGTH / 2 + HEAD_LENGTH;

const up = new THREE.Vector3(0, 1, 0);
const dir = new THREE.Vector3();
const pos = new THREE.Vector3();
const quat = new THREE.Quaternion();
const scale = new THREE.Vector3(1, 1, 1);
const matrix = new THREE.Matrix4();

/**
 * Один слой стрел: два InstancedMesh (древко и наконечник) с общей геометрией.
 * @param {number} capacity
 * @param {THREE.BufferGeometry} shaftGeo
 * @param {THREE.BufferGeometry} headGeo
 * @param {THREE.Material} shaftMat
 * @param {THREE.Material} headMat
 */
function createLayer(capacity, shaftGeo, headGeo, shaftMat, headMat) {
	const shafts = new THREE.InstancedMesh(shaftGeo, shaftMat, capacity);
	const heads = new THREE.InstancedMesh(headGeo, headMat, capacity);
	for (const mesh of [shafts, heads]) {
		mesh.count = 0;
		mesh.frustumCulled = false;
		mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
	}

	return {
		shafts,
		heads,
		/**
		 * Записывает матрицу стрелы i. Координаты — наконечник, direction — от хвоста к наконечнику.
		 * @param {number} i
		 * @param {number} x
		 * @param {number} y
		 * @param {number} z
		 * @param {number} dx
		 * @param {number} dy
		 * @param {number} dz
		 */
		set(i, x, y, z, dx, dy, dz) {
			dir.set(dx, dy, dz).normalize();
			quat.setFromUnitVectors(up, dir);
			pos.set(x, y, z).addScaledVector(dir, -TIP_OFFSET);
			matrix.compose(pos, quat, scale);
			shafts.setMatrixAt(i, matrix);
			heads.setMatrixAt(i, matrix);
		},
		/** Передаёт изменённые матрицы в видеопамять. */
		flush() {
			shafts.instanceMatrix.needsUpdate = true;
			heads.instanceMatrix.needsUpdate = true;
		},
		/** @param {number} count Сколько стрел рисовать (первые count). */
		setCount(count) {
			shafts.count = count;
			heads.count = count;
		},
	};
}

/**
 * @param {number} flyingCapacity Максимум одновременно летящих стрел.
 * @param {import('../core/playback.js').StuckArrows} stuck Воткнутые стрелы.
 * @returns {{group: THREE.Group, update: (frame: import('../core/playback.js').Frame) => void, dispose: () => void}}
 */
export function createProjectiles(flyingCapacity, stuck) {
	const shaftGeo = new THREE.CylinderGeometry(SHAFT_RADIUS, SHAFT_RADIUS, SHAFT_LENGTH, 4);
	const headGeo = new THREE.ConeGeometry(HEAD_RADIUS, HEAD_LENGTH, 5);
	// Центр стрелы в начале координат, наконечник сверху по оси Y.
	headGeo.translate(0, HEAD_CENTER, 0);

	const shaftMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 0.8 });
	const headMat = new THREE.MeshStandardMaterial({ color: 0xb8c0cc, roughness: 0.4, metalness: 0.3 });

	const flying = createLayer(Math.max(1, flyingCapacity), shaftGeo, headGeo, shaftMat, headMat);
	const stuckLayer = createLayer(Math.max(1, stuck.count), shaftGeo, headGeo, shaftMat, headMat);
	for (let i = 0; i < stuck.count; i++) {
		stuckLayer.set(i, stuck.x[i], stuck.y[i], stuck.z[i], stuck.dirX[i], stuck.dirY[i], stuck.dirZ[i]);
	}
	stuckLayer.flush();

	const group = new THREE.Group();
	group.add(flying.shafts, flying.heads, stuckLayer.shafts, stuckLayer.heads);

	/**
	 * @param {import('../core/playback.js').Frame} frame
	 */
	const update = (frame) => {
		const n = frame.projectileCount;
		for (let i = 0; i < n; i++) {
			flying.set(i, frame.projX[i], frame.projY[i], frame.projZ[i], frame.projDirX[i], frame.projDirY[i], frame.projDirZ[i]);
		}
		flying.setCount(n);
		flying.flush();
		stuckLayer.setCount(frame.stuckCount);
	};

	const dispose = () => {
		shaftGeo.dispose();
		headGeo.dispose();
		shaftMat.dispose();
		headMat.dispose();
	};

	return { group, update, dispose };
}
