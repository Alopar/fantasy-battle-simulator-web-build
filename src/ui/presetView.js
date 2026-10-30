/**
 * Общая отрисовка пресета для превью на главном экране: подложка сторон и цветные метки юнитов.
 * Редактор рисует поверх этого свои иконки, см. ui/editor.js.
 */

import { presetColor } from '../data/presets.js';
import { CELL_EMPTY, isPartValue, sideOfColumn, typeIndexOfValue } from '../core/preset.js';
import { footprintOf, UNIT_TYPE_LIST } from '../data/units.js';
import { createDeploymentIcons } from './deploymentIcons.js';

/** Подложка стороны: синяя слева (атакующие), красная справа (защищающиеся). */
export const SIDE_FILL = ['rgba(70, 120, 170, 0.18)', 'rgba(160, 75, 70, 0.18)'];
/** Нейтральная колонка при нечётной ширине. */
export const NEUTRAL_FILL = 'rgba(160, 150, 130, 0.22)';

/**
 * Рисует превью пресета в canvas: размер подгоняется под заданный максимум, клетка — целое число пикселей.
 * @param {HTMLCanvasElement} canvas
 * @param {import('../core/preset.js').Preset} preset
 * @param {{maxWidth: number, maxHeight: number, sprites?: boolean}} limit
 */
export function drawPresetThumbnail(canvas, preset, limit) {
	const { width, height, cells } = preset;
	const top = limit.sprites ? 2 : 0;
	const px = Math.max(1, Math.floor(Math.min(limit.maxWidth / width, limit.maxHeight / (height + top))));
	canvas.width = width * px;
	canvas.height = (height + top) * px;
	const ctx = canvas.getContext('2d');
	const icons = limit.sprites ? createDeploymentIcons() : null;
	ctx.translate(0, top * px);

	for (let x = 0; x < width; x++) {
		const side = sideOfColumn(x, width);
		ctx.fillStyle = side < 0 ? NEUTRAL_FILL : SIDE_FILL[side];
		ctx.fillRect(x * px, 0, px, height * px);
	}
	for (let i = 0; i < cells.length; i++) {
		if (cells[i] === CELL_EMPTY) continue;
		const x = i % width;
		const y = (i - x) / width;
		if (icons && px >= 12) {
			if (isPartValue(cells[i])) continue;
			const index = typeIndexOfValue(cells[i]);
			const span = px * footprintOf(UNIT_TYPE_LIST[index]);
			const icon = icons.get(index, span, sideOfColumn(x, width) === 1);
			ctx.drawImage(icon.canvas, x * px + (span - icon.width) / 2, y * px + span - icon.height, icon.width, icon.height);
			continue;
		}
		ctx.fillStyle = presetColor(typeIndexOfValue(cells[i]));
		// Части квадрата рисуются во всю клетку, чтобы гигант (2×2) и титан (3×3) читались как одно целое.
		const inset = isPartValue(cells[i]) ? 0 : px * 0.15;
		const span = px - inset * 2;
		ctx.fillRect(x * px + inset, y * px + inset, span, span);
	}
	icons?.clear();
}
