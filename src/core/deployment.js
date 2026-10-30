/** Point / rectangular deployment. A multi-cell unit must fit entirely in the selection and on its side. */
import { footprintOf, UNIT_TYPE_LIST } from '../data/units.js';
import { canPlaceGiant, partValueOfType, settleGiants } from './preset.js';
import { fillRect } from './paint.js';

/**
 * @param {Uint8Array} cells
 * @param {number} width
 * @param {number} height
 * @param {number} ax
 * @param {number} ay
 * @param {number} bx
 * @param {number} by
 * @param {number} typeIndex
 * @param {boolean} [remove]
 */
export function deployUnits(cells, width, height, ax, ay, bx, by, typeIndex, remove = false) {
	const size = remove ? 1 : footprintOf(UNIT_TYPE_LIST[typeIndex]);
	if (remove || size === 1) {
		fillRect(cells, width, height, ax, ay, bx, by, remove ? 0 : typeIndex + 1);
	} else {
		const x0 = Math.min(ax, bx), x1 = Math.max(ax, bx);
		const y0 = Math.min(ay, by), y1 = Math.max(ay, by);
		for (let y = y0; y + size - 1 <= y1; y += size) {
			for (let x = x0; x + size - 1 <= x1;) {
				if (!canPlaceGiant(width, height, x, y, typeIndex)) { x++; continue; }
				for (let dy = 0; dy < size; dy++) {
					for (let dx = 0; dx < size; dx++) {
						cells[(y + dy) * width + x + dx] = dx || dy ? partValueOfType(typeIndex) : typeIndex + 1;
					}
				}
				x += size;
			}
		}
	}
	settleGiants(cells, width, height);
}
