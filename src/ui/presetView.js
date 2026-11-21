import {formationLayout} from '../core/army.js';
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
 * @param {{maxWidth: number, maxHeight: number, sprites?: boolean, side?: number}} limit
 */
export function drawPresetThumbnail(canvas, preset, limit) {
	const { width: stride, height, cells } = preset;
	const army = preset.kind === 'army';
	const width = army ? stride / 2 : stride;
	const top = limit.sprites ? 2 : 0;
	const px = Math.max(1, Math.floor(Math.min(limit.maxWidth / width, limit.maxHeight / (height + top))));
	canvas.width = width * px;
	canvas.height = (height + top) * px;
	const ctx = canvas.getContext('2d');
	const icons = limit.sprites ? createDeploymentIcons() : null;
	ctx.translate(0, top * px);

	for (let x = 0; x < width; x++) {
		const side = sideOfColumn(x, width);
		ctx.fillStyle = army ? SIDE_FILL[limit.side ?? 0] : side < 0 ? NEUTRAL_FILL : SIDE_FILL[side];
		ctx.fillRect(x * px, 0, px, height * px);
	}
	if(preset.units) {
		const occupied=new Map();
		for(const u of preset.units) {
			if(u.mountedOn!==undefined)continue;
			const index=UNIT_TYPE_LIST.findIndex(d=>d.id===u.type),size=footprintOf(UNIT_TYPE_LIST[index]);
			const n=occupied.get(u.cell)??0;occupied.set(u.cell,n+1);
			const x=u.cell%stride,y=Math.floor(u.cell/stride),offset=n*.22;
			if(x>=width)continue;
			if(icons&&px>=12){const icon=icons.get(index,px*size,u.side===1);ctx.drawImage(icon.canvas,(x+size/2)*px-icon.width/2,(y+size/2+offset)*px-icon.height/2,icon.width,icon.height);}
			else{ctx.fillStyle=presetColor(index);ctx.fillRect((x+.2)*px,(y+.35+offset)*px,Math.max(1,px*(size-.4)),Math.max(1,px*.2));}
		}
		for(const squad of preset.squads??[]) {
			ctx.strokeStyle=(army ? limit.side : squad.side)===1?'#e5a092':'#a8c8e5';
			const bounds=squad.depth?{depth:squad.depth,front:squad.front}:formationLayout(squad);
			ctx.strokeRect(squad.x*px,squad.y*px,bounds.depth*px,bounds.front*px);
		}
		icons?.clear();return;
	}
	for (let i = 0; i < cells.length; i++) {
		if (cells[i] === CELL_EMPTY) continue;
		const x = i % stride;
		if (x >= width) continue;
		const y = (i - x) / stride;
		if (icons && px >= 12) {
			if (isPartValue(cells[i])) continue;
			const index = typeIndexOfValue(cells[i]);
			const span = px * footprintOf(UNIT_TYPE_LIST[index]);
			const icon = icons.get(index, span, !army && sideOfColumn(x, width) === 1);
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
