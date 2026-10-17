/**
 * Общая отрисовка пресета для превью на главном экране: подложка сторон и цветные метки юнитов.
 * Редактор рисует поверх этого свои иконки, см. ui/editor.js.
 */

import { UNIT_TYPE_LIST } from '../data/units.js';
import { CELL_EMPTY, isPartValue, sideOfColumn, typeIndexOfValue } from '../core/preset.js';

/** Подложка стороны: синяя слева (атакующие), красная справа (защищающиеся). */
export const SIDE_FILL = ['rgba(70, 120, 210, 0.38)', 'rgba(210, 70, 70, 0.38)'];
/** Нейтральная колонка при нечётной ширине. */
export const NEUTRAL_FILL = 'rgba(160, 150, 130, 0.22)';

/**
 * Рисует превью пресета в canvas: размер подгоняется под заданный максимум, клетка — целое число пикселей.
 * @param {HTMLCanvasElement} canvas
 * @param {import('../core/preset.js').Preset} preset
 * @param {{maxWidth: number, maxHeight: number}} limit
 */
export function drawPresetThumbnail(canvas, preset, limit) {
	const { width, height, cells } = preset;
	const px = Math.max(1, Math.floor(Math.min(limit.maxWidth / width, limit.maxHeight / height)));
	canvas.width = width * px;
	canvas.height = height * px;
	const ctx = canvas.getContext('2d');

	for (let x = 0; x < width; x++) {
		const side = sideOfColumn(x, width);
		ctx.fillStyle = side < 0 ? NEUTRAL_FILL : SIDE_FILL[side];
		ctx.fillRect(x * px, 0, px, canvas.height);
	}
	for (let i = 0; i < cells.length; i++) {
		if (cells[i] === CELL_EMPTY) continue;
		const x = i % width;
		const y = (i - x) / width;
		ctx.fillStyle = UNIT_TYPE_LIST[typeIndexOfValue(cells[i])].color;
		// Части квадрата рисуются во всю клетку, чтобы гигант (2×2) и титан (3×3) читались как одно целое.
		const inset = isPartValue(cells[i]) ? 0 : px * 0.15;
		const span = px - inset * 2;
		ctx.fillRect(x * px + inset, y * px + inset, span, span);
	}
}
