/**
 * Следы летящих снарядов: непрерывная полупрозрачная лента за головой, как инверсионный след.
 *
 * Точки ленты приходят из core/vfx.js (fillTrails) и зависят только от времени. Геометрия строится
 * заново каждый кадр из этих точек. Ширина ленты идёт поперёк направления полёта и поперёк взгляда
 * камеры, поэтому лента видна с любого угла. Альфа и ширина падают от головы к хвосту до нуля.
 */

import * as THREE from '../vendor/three.module.js';
import { createTrailBuffer, fillTrails } from '../core/vfx.js';

/**
 * @param {import('../core/vfx.js').Flights} flights
 * @returns {{group: THREE.Group, update: (time: number, camera: THREE.Camera) => void, dispose: () => void}}
 */
export function createTrails(flights) {
	const { trail } = flights;
	const buffer = createTrailBuffer(flights);
	const perTrail = buffer.pointsPerTrail;
	const segments = perTrail - 1;

	// Шесть вершин на сегмент: два треугольника ленты. Треугольники не индексированы, так проще.
	const capacityVertices = Math.max(1, flights.maxTrails) * segments * 6;
	const positions = new Float32Array(capacityVertices * 3);
	const colors = new Float32Array(capacityVertices * 4);
	const positionAttr = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
	const colorAttr = new THREE.BufferAttribute(colors, 4).setUsage(THREE.DynamicDrawUsage);

	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', positionAttr);
	geometry.setAttribute('color', colorAttr);
	geometry.setDrawRange(0, 0);

	const material = new THREE.MeshBasicMaterial({
		vertexColors: true,
		transparent: true,
		depthWrite: false,
		side: THREE.DoubleSide,
	});
	const mesh = new THREE.Mesh(geometry, material);
	mesh.frustumCulled = false;
	const group = new THREE.Group();
	group.add(mesh);

	const palette = createTrailPalette(trail, perTrail);
	const halfWidth = trail.width / 2;
	const opacity = trail.opacity;

	// Кромки ленты для текущей ленты: по три числа на точку.
	const leftEdge = new Float32Array(perTrail * 3);
	const rightEdge = new Float32Array(perTrail * 3);

	const tangent = new THREE.Vector3();
	const toEye = new THREE.Vector3();
	const side = new THREE.Vector3();
	const up = new THREE.Vector3(0, 1, 0);

	let vertex = 0;
	/** Записывает вершину ленты: позиция и альфа, цвет общий для ленты. */
	const put = (x, y, z, alpha, point) => {
		const rgb = palette[point];
		const v3 = vertex * 3;
		const v4 = vertex * 4;
		positions[v3] = x;
		positions[v3 + 1] = y;
		positions[v3 + 2] = z;
		colors[v4] = rgb.r;
		colors[v4 + 1] = rgb.g;
		colors[v4 + 2] = rgb.b;
		colors[v4 + 3] = alpha;
		vertex++;
	};

	/**
	 * Считает левую и правую кромку каждой точки ленты. Сторона ленты перпендикулярна полёту и взгляду.
	 * @param {number} first Номер первой точки ленты в buffer.
	 * @param {THREE.Vector3} eye Положение камеры.
	 */
	const buildEdges = (first, eye) => {
		const pts = buffer.points;
		for (let j = 0; j < perTrail; j++) {
			const a = first + Math.max(0, j - 1);
			const b = first + Math.min(perTrail - 1, j + 1);
			const c = first + j;
			tangent.set(
				pts[b * 3] - pts[a * 3],
				pts[b * 3 + 1] - pts[a * 3 + 1],
				pts[b * 3 + 2] - pts[a * 3 + 2],
			);
			toEye.set(eye.x - pts[c * 3], eye.y - pts[c * 3 + 1], eye.z - pts[c * 3 + 2]);
			side.crossVectors(tangent, toEye);
			// Если полёт параллелен взгляду, сторону берём по вертикали, иначе ширина пропадёт.
			if (side.lengthSq() < 1e-12) side.crossVectors(tangent, up);
			if (side.lengthSq() < 1e-12) side.set(1, 0, 0);
			side.normalize().multiplyScalar(halfWidth * buffer.weights[c]);

			const k = j * 3;
			leftEdge[k] = pts[c * 3] + side.x;
			leftEdge[k + 1] = pts[c * 3 + 1] + side.y;
			leftEdge[k + 2] = pts[c * 3 + 2] + side.z;
			rightEdge[k] = pts[c * 3] - side.x;
			rightEdge[k + 1] = pts[c * 3 + 1] - side.y;
			rightEdge[k + 2] = pts[c * 3 + 2] - side.z;
		}
	};

	/**
	 * Строит ленту из кромок: два треугольника на сегмент. Альфа растёт от хвоста к голове.
	 * @param {number} first Номер первой точки ленты в buffer.
	 * @param {THREE.Vector3} eye
	 */
	const writeTrail = (first, eye) => {
		buildEdges(first, eye);
		for (let j = 0; j < segments; j++) {
			const k0 = j * 3;
			const k1 = (j + 1) * 3;
			const a0 = opacity * buffer.weights[first + j];
			const a1 = opacity * buffer.weights[first + j + 1];
			// Два треугольника: (L0, R0, L1) и (R0, R1, L1).
			put(leftEdge[k0], leftEdge[k0 + 1], leftEdge[k0 + 2], a0, j);
			put(rightEdge[k0], rightEdge[k0 + 1], rightEdge[k0 + 2], a0, j);
			put(leftEdge[k1], leftEdge[k1 + 1], leftEdge[k1 + 2], a1, j + 1);
			put(rightEdge[k0], rightEdge[k0 + 1], rightEdge[k0 + 2], a0, j);
			put(rightEdge[k1], rightEdge[k1 + 1], rightEdge[k1 + 2], a1, j + 1);
			put(leftEdge[k1], leftEdge[k1 + 1], leftEdge[k1 + 2], a1, j + 1);
		}
	};

	/**
	 * Пересобирает ленты для момента времени.
	 * @param {number} time Время в тиках.
	 * @param {THREE.Camera} camera
	 */
	const update = (time, camera) => {
		fillTrails(flights, time, buffer);
		vertex = 0;
		const eye = camera.position;
		for (let t = 0; t < buffer.count; t++) {
			writeTrail(t * perTrail, eye);
		}

		geometry.setDrawRange(0, vertex);
		if (vertex === 0) return;
		positionAttr.clearUpdateRanges();
		positionAttr.addUpdateRange(0, vertex * 3);
		positionAttr.needsUpdate = true;
		colorAttr.clearUpdateRanges();
		colorAttr.addUpdateRange(0, vertex * 4);
		colorAttr.needsUpdate = true;
	};

	const dispose = () => {
		geometry.dispose();
		material.dispose();
	};

	return { group, update, dispose };
}

/** Colors in linear render space; legacy single-color trails keep the same color. */
export function createTrailPalette(trail, count) {
	const stops = (trail.colorStops?.length ? trail.colorStops : [{at:0,color:trail.color}])
		.map(stop => ({at:stop.at,color:new THREE.Color(stop.color)})).sort((a,b)=>a.at-b.at);
	return Array.from({length:count},(_,i)=>{
		const weight = count > 1 ? i/(count-1) : 0;
		let right = stops.findIndex(stop=>stop.at>=weight);
		if(right<0)return stops[stops.length-1].color.clone();
		if(right===0)return stops[0].color.clone();
		const a=stops[right-1],b=stops[right];
		return a.color.clone().lerp(b.color,(weight-a.at)/(b.at-a.at));
	});
}
