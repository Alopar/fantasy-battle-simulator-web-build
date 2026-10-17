/**
 * Инструменты рисования пресета: кисть, линия, прямоугольник, заливка, пипетка.
 * Работают с Uint8Array клеток пресета (см. core/preset.js). Чистая логика, без DOM.
 *
 * Клетки нейтральной колонки и клетки за краем поля игнорируются.
 */

import { CELL_EMPTY, sideOfColumn } from './preset.js';

/**
 * Прямоугольник клеток, который закрашивает кисть размера size с центром в (x, y).
 * При чётном size кисть смещается влево и вверх, чтобы оставаться в одной сетке.
 * @param {number} x
 * @param {number} y
 * @param {number} size Сторона квадрата кисти в клетках.
 * @returns {{x0: number, y0: number, x1: number, y1: number}} Границы включительно.
 */
export function brushBounds(x, y, size) {
	const offset = Math.floor((size - 1) / 2);
	return { x0: x - offset, y0: y - offset, x1: x - offset + size - 1, y1: y - offset + size - 1 };
}

/**
 * Ставит значение в клетку, если она доступна для рисования.
 * @param {Uint8Array} cells
 * @param {number} width
 * @param {number} height
 * @param {number} x
 * @param {number} y
 * @param {number} value
 */
function paintCell(cells, width, height, x, y, value) {
	if (x < 0 || y < 0 || x >= width || y >= height) return;
	if (sideOfColumn(x, width) < 0) return;
	cells[y * width + x] = value;
}

/**
 * Кисть квадратом size×size.
 * @param {Uint8Array} cells
 * @param {number} width
 * @param {number} height
 * @param {number} x
 * @param {number} y
 * @param {number} size
 * @param {number} value Значение клетки или CELL_EMPTY для ластика.
 */
export function paintBrush(cells, width, height, x, y, size, value) {
	const { x0, y0, x1, y1 } = brushBounds(x, y, size);
	for (let cy = y0; cy <= y1; cy++) {
		for (let cx = x0; cx <= x1; cx++) {
			paintCell(cells, width, height, cx, cy, value);
		}
	}
}

/**
 * Линия кистью от (x0, y0) до (x1, y1) по алгоритму Брезенхема. Без пропусков между клетками.
 * @param {Uint8Array} cells
 * @param {number} width
 * @param {number} height
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {number} size
 * @param {number} value
 */
export function paintLine(cells, width, height, x0, y0, x1, y1, size, value) {
	const dx = Math.abs(x1 - x0);
	const dy = -Math.abs(y1 - y0);
	const sx = x0 < x1 ? 1 : -1;
	const sy = y0 < y1 ? 1 : -1;
	let err = dx + dy;
	let x = x0;
	let y = y0;
	for (;;) {
		paintBrush(cells, width, height, x, y, size, value);
		if (x === x1 && y === y1) break;
		const e2 = 2 * err;
		if (e2 >= dy) {
			err += dy;
			x += sx;
		}
		if (e2 <= dx) {
			err += dx;
			y += sy;
		}
	}
}

/**
 * Прямоугольник по двум углам включительно, залитый значением.
 * @param {Uint8Array} cells
 * @param {number} width
 * @param {number} height
 * @param {number} ax
 * @param {number} ay
 * @param {number} bx
 * @param {number} by
 * @param {number} value
 */
export function fillRect(cells, width, height, ax, ay, bx, by, value) {
	const x0 = Math.min(ax, bx);
	const x1 = Math.max(ax, bx);
	const y0 = Math.min(ay, by);
	const y1 = Math.max(ay, by);
	for (let y = y0; y <= y1; y++) {
		for (let x = x0; x <= x1; x++) {
			paintCell(cells, width, height, x, y, value);
		}
	}
}

/**
 * Заливка: меняет все соседние клетки того же содержимого и той же стороны.
 * Соседи считаются по сторонам (4 направления), как в обычной заливке Paint.
 * @param {Uint8Array} cells
 * @param {number} width
 * @param {number} height
 * @param {number} x
 * @param {number} y
 * @param {number} value
 * @returns {boolean} false, если заливать нечего (клетка нейтральная или уже такого цвета).
 */
export function floodFill(cells, width, height, x, y, value) {
	if (x < 0 || y < 0 || x >= width || y >= height) return false;
	const side = sideOfColumn(x, width);
	if (side < 0) return false;
	const target = cells[y * width + x];
	if (target === value) return false;

	const stack = [y * width + x];
	cells[y * width + x] = value;
	while (stack.length > 0) {
		const cell = /** @type {number} */ (stack.pop());
		const cx = cell % width;
		const cy = (cell - cx) / width;
		const neighbors = [
			[cx - 1, cy],
			[cx + 1, cy],
			[cx, cy - 1],
			[cx, cy + 1],
		];
		for (const [nx, ny] of neighbors) {
			if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
			const next = ny * width + nx;
			if (cells[next] !== target || sideOfColumn(nx, width) !== side) continue;
			cells[next] = value;
			stack.push(next);
		}
	}
	return true;
}

/**
 * Новый массив клеток другого размера. Юниты остаются на своей стороне: левые привязаны
 * к левому краю, правые к правому, строки к верху. Юниты, которые не помещаются или
 * оказались бы на другой стороне или на нейтральной колонке, пропадают.
 * @param {Uint8Array} cells
 * @param {number} oldWidth
 * @param {number} oldHeight
 * @param {number} newWidth
 * @param {number} newHeight
 * @returns {{cells: Uint8Array, lost: number}} lost — сколько юнитов пропало.
 */
export function resizeCells(cells, oldWidth, oldHeight, newWidth, newHeight) {
	const result = new Uint8Array(newWidth * newHeight);
	let lost = 0;
	for (let y = 0; y < oldHeight; y++) {
		for (let x = 0; x < oldWidth; x++) {
			const value = cells[y * oldWidth + x];
			if (value === CELL_EMPTY) continue;
			const side = sideOfColumn(x, oldWidth);
			const newX = side === 0 ? x : newWidth - (oldWidth - x);
			if (y >= newHeight || newX < 0 || newX >= newWidth || sideOfColumn(newX, newWidth) !== side) {
				lost++;
				continue;
			}
			result[y * newWidth + newX] = value;
		}
	}
	return { cells: result, lost };
}

/**
 * @param {Uint8Array} a
 * @param {Uint8Array} b
 * @returns {boolean}
 */
export function sameCells(a, b) {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) {
		if (a[i] !== b[i]) return false;
	}
	return true;
}
