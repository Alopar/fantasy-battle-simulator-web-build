/** Игровой экран расстановки: точка, прямоугольник, отдельный слой курсора. */

import { presetColor } from '../data/presets.js';
import { footprintOf, PLAYER_UNIT_INDEXES, UNIT_TYPE_LIST } from '../data/units.js';
import { TREE_DENSITY_MAX } from '../data/trees.js';
import { bindLocale, sideRole, t, unitName } from '../i18n/index.js';
import { drawUnitIcon } from './sprites.js';
import { createDeploymentIcons } from './deploymentIcons.js';
import { deployUnits } from '../core/deployment.js';
import { mountToolkit } from './toolkit/index.js';
import { escapeHtml } from './format.js';
import { stageScale } from './stage.js';
import { SIDE_FILL, NEUTRAL_FILL } from './presetView.js';
import {
	CELL_EMPTY,
	isPartValue,
	MAX_HEIGHT,
	MAX_NAME_LENGTH,
	MAX_WIDTH,
	MIN_HEIGHT,
	MIN_WIDTH,
	settleGiants,
	sideOfColumn,
	sizeError,
	treeDensityError,
	typeIndexOfValue,
} from '../core/preset.js';
import { resizeCells, sameCells } from '../core/paint.js';

/**
 * @typedef {import('../core/preset.js').Preset} Preset
 * @typedef {{width: number, height: number, cells: Uint8Array}} Snapshot
 */

const TOOLS = [{ id: 'brush', key: 'KeyB', icon: '◇' }, { id: 'rect', key: 'KeyR', icon: '▧' }];
/** Размеры клетки в пикселях для масштабирования. Ниже 12 юниты рисуются точками. */
const ZOOM_STEPS = [4, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48];
/** Сколько пикселей прокрутки колеса дают один шаг масштаба. Трекпад шлёт много мелких дельт, они копятся. */
const WHEEL_STEP_PX = 100;
/** Минимальный видимый кусок поля при перетаскивании, чтобы поле нельзя было потерять за краем. */
const VIEW_MARGIN = 48;
const ICON_MIN_CELL = 12;
const MAX_HISTORY = 100;


/**
 * @param {string} value
 * @returns {number}
 */
function toNumber(value) {
	return value.trim() === '' ? NaN : Number(value);
}

/**
 * @param {HTMLElement} container
 * @param {{
 *   preset: Preset,
 *   onSave: (preset: Preset) => void,
 *   onBack: () => void,
 * }} options
 * @returns {{dispose: () => void}}
 */
export function createEditor(container, options) {
	const { preset, onSave, onBack } = options;

	let name = preset.name;
	let width = preset.width;
	let height = preset.height;
	let treeDensity = preset.treeDensity;
	let cells = preset.cells.slice();
	/** Состояние на момент последнего сохранения, по нему считаем несохранённые правки. */
	const saved = { name, width, height, treeDensity, cells: cells.slice() };

	let tool = 'brush';
	let unitIndex = PLAYER_UNIT_INDEXES[0] ?? -1;
	let zoomIndex = 0;
	/** @type {{x: number, y: number} | null} */
	let hover = null;
	/** @type {{pointerId: number, before: Snapshot, remove: boolean, start: {x: number, y: number}, last: {x: number, y: number}, end: {x: number, y: number}} | null} */
	let drag = null;
	/** @type {Snapshot[]} */
	let undoStack = [];
	/** @type {Snapshot[]} */
	let redoStack = [];
	let cellPx = ZOOM_STEPS[0];
	/** Положение левого верхнего угла холста относительно области рисования, в пикселях экрана. */
	let viewX = 0;
	let viewY = 0;
	let wheelAccum = 0;
	/** @type {{pointerId: number, lastX: number, lastY: number} | null} */
	let pan = null;
	let drawFrame = 0;
	let lastCounts = '';
	let fieldDirty = true;
	let counts = [0, 0];
	const icons = createDeploymentIcons();

	const root = document.createElement('section');
	root.className = 'editor deployment-ui k-toolkit';
	root.innerHTML = `
		<header class="deployment-header">
			<button type="button" class="k-btn" data-k-variant="none" data-action="back" data-i18n="editor.back"></button>
			<div class="deployment-heading"><span class="deployment-eyebrow" data-i18n="editor.title"></span>
				<label class="editor-field editor-name"><span class="sr-only" data-i18n="editor.name"></span><span class="k-field-box"><input class="k-field-input" name="name" type="text" maxlength="${MAX_NAME_LENGTH}" value="${escapeHtml(name)}" /></span></label>
			</div>
			<button type="button" class="k-btn deployment-primary" data-k-variant="border-016" data-action="save" data-i18n="editor.save"></button>
		</header>
		<div class="editor-body">
			<aside class="editor-side">
				<div class="deployment-section-title"><span data-i18n="editor.units"></span><span class="deployment-sigil" aria-hidden="true">◇</span></div>
				<label class="k-field-box unit-search"><input class="k-field-input" type="search" data-i18n-placeholder="editor.search" data-i18n-aria-label="editor.search" /></label>
				<ul class="palette">
					${PLAYER_UNIT_INDEXES.map((index) => `<li><button type="button" class="palette-item" data-unit="${index}" data-i18n-title="unit.${UNIT_TYPE_LIST[index].id}.description"><canvas class="palette-icon" width="64" height="64"></canvas><span class="palette-caption"><span data-i18n="unit.${UNIT_TYPE_LIST[index].id}"></span><small>${footprintOf(UNIT_TYPE_LIST[index])} × ${footprintOf(UNIT_TYPE_LIST[index])}</small></span><span class="palette-marker" aria-hidden="true">◇</span></button></li>`).join('')}
				</ul>
				<p class="palette-empty" data-i18n="editor.noUnits" hidden></p>
				<div class="selected-unit"><canvas width="90" height="90"></canvas><span class="selected-unit-name"></span></div>
			</aside>
			<main class="deployment-workspace">
				<div class="deployment-toolbar">
					<div class="tool-grid">${TOOLS.map((item) => `<button type="button" class="k-btn tool" data-k-variant="none" data-tool="${item.id}" data-i18n-title="editor.tool.${item.id}Hint"><span aria-hidden="true">${item.icon}</span><span data-i18n="editor.tool.${item.id}"></span><kbd>${item.key.slice(3)}</kbd></button>`).join('')}</div>
					<div class="edit-actions"><button type="button" class="k-btn" data-k-variant="none" data-action="undo" data-i18n-title="editor.undoTitle" data-i18n-aria-label="editor.undo">↶</button><button type="button" class="k-btn" data-k-variant="none" data-action="redo" data-i18n-title="editor.redoTitle" data-i18n-aria-label="editor.redo">↷</button></div>
					<div class="zoom-group"><button type="button" class="k-btn" data-k-variant="none" data-action="zoom-out" data-i18n-title="editor.zoomOut">−</button><span class="zoom-value"></span><button type="button" class="k-btn" data-k-variant="none" data-action="zoom-in" data-i18n-title="editor.zoomIn">+</button><button type="button" class="k-btn" data-k-variant="none" data-action="zoom-fit" data-i18n="editor.zoomFit"></button></div>
				</div>
				<div class="deployment-armies"><span class="army-left"><span data-i18n="side.0"></span><b class="count-left"></b></span><span class="deployment-versus">◆</span><span class="army-right"><b class="count-right"></b><span data-i18n="side.1"></span></span></div>
				<div class="editor-stage"><canvas class="editor-field-canvas" aria-hidden="true"></canvas><canvas class="editor-canvas" data-i18n-aria-label="editor.title"></canvas></div>
				<div class="deployment-controls-hint" data-i18n="editor.controls"></div>
			</main>
			<aside class="deployment-inspector">
				<div class="deployment-section-title" data-i18n="editor.battlefield"></div>
				<div class="deployment-dimensions"><label class="editor-field"><span data-i18n="editor.width"></span><span class="k-field-box"><input class="k-field-input" name="width" type="number" min="${MIN_WIDTH}" max="${MAX_WIDTH}" step="1" value="${width}" /></span></label><span aria-hidden="true">×</span><label class="editor-field"><span data-i18n="editor.height"></span><span class="k-field-box"><input class="k-field-input" name="height" type="number" min="${MIN_HEIGHT}" max="${MAX_HEIGHT}" step="1" value="${height}" /></span></label></div>
				<label class="editor-field" data-i18n-title="editor.treesTitle"><span data-i18n="editor.trees"></span><span class="k-field-box"><input class="k-field-input" name="trees" type="number" min="0" max="${TREE_DENSITY_MAX}" step="1" value="${treeDensity}" /></span></label>
				<div class="deployment-inspector-note"><span class="deployment-sigil" aria-hidden="true">◇</span><p data-i18n="editor.sidesHint"></p></div>
				<div class="deployment-section-title" data-i18n="editor.placement"></div><p class="tool-hint"></p>
				<button type="button" class="k-btn deployment-clear" data-k-variant="none" data-action="clear" data-i18n="editor.clear"></button>
			</aside>
		</div>
		<footer class="editor-status"><span class="cursor-info"></span><span class="status-message" role="status"></span></footer>`;
	container.appendChild(root);
	const toolkit = mountToolkit(root);

	const canvas = root.querySelector('.editor-canvas');
	const stage = root.querySelector('.editor-stage');
	const ctx = canvas.getContext('2d');
	const fieldCanvas = root.querySelector('.editor-field-canvas');
	const fieldCtx = fieldCanvas.getContext('2d');
	const searchInput = root.querySelector('.unit-search input');
	const nameInput = root.querySelector('input[name="name"]');
	const widthInput = root.querySelector('input[name="width"]');
	const heightInput = root.querySelector('input[name="height"]');
	const treesInput = root.querySelector('input[name="trees"]');
	const zoomValue = root.querySelector('.zoom-value');
	const toolHint = root.querySelector('.tool-hint');
	const cursorInfo = root.querySelector('.cursor-info');
	const statusMessage = root.querySelector('.status-message');
	const countLeft = root.querySelector('.count-left');
	const countRight = root.querySelector('.count-right');

	root.querySelectorAll('.palette-item').forEach((item) => {
		const iconCanvas = item.querySelector('.palette-icon');
		drawUnitIcon(iconCanvas.getContext('2d'), Number(item.dataset.unit), 0, 0, 64, 64);
	});

	// --- История правок -------------------------------------------------------------

	/** @returns {Snapshot} */
	const snapshot = () => ({ width, height, cells: cells.slice() });
	const cancelDrag = () => {
		if (!drag) return;
		const { pointerId } = drag;
		drag = null;
		if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
		scheduleDraw();
	};

	/** @param {Snapshot} before */
	const sameAsLive = (before) => before.width === width && before.height === height && sameCells(before.cells, cells);

	/** @param {Snapshot} before */
	const pushUndo = (before) => {
		undoStack.push(before);
		if (undoStack.length > MAX_HISTORY) undoStack.shift();
		redoStack = [];
	};

	/**
	 * Записывает правку в историю, если поле после неё отличается от before.
	 * @param {Snapshot} before
	 */
	const commit = (before) => {
		if (!sameAsLive(before)) { pushUndo(before); fieldDirty = true; }
	};

	/** @param {Snapshot} state */
	const restore = (state) => {
		width = state.width;
		height = state.height;
		cells = state.cells;
		fieldDirty = true;
		syncSizeInputs();
		scheduleDraw();
	};

	const undo = () => {
		cancelDrag();
		const state = undoStack.pop();
		if (!state) return;
		redoStack.push(snapshot());
		restore(state);
	};

	const redo = () => {
		cancelDrag();
		const state = redoStack.pop();
		if (!state) return;
		undoStack.push(snapshot());
		restore(state);
	};

	// --- Состояние формы ------------------------------------------------------------

	const isDirty = () =>
		name !== saved.name ||
		width !== saved.width ||
		height !== saved.height ||
		treeDensity !== saved.treeDensity ||
		!sameCells(cells, saved.cells);

	/** @type {null | { render: () => string, error: boolean }} */
	let notice = null;

	/**
	 * @param {string | (() => string)} text Пустая строка снимает сообщение. Функция переводится заново при смене языка.
	 * @param {boolean} [isError]
	 */
	const setMessage = (text, isError = false) => {
		if (text === '') {
			notice = null;
			statusMessage.textContent = '';
			statusMessage.classList.remove('error');
			return;
		}
		const render = typeof text === 'function' ? text : () => text;
		notice = { render, error: isError };
		statusMessage.textContent = render();
		statusMessage.classList.toggle('error', isError);
	};

	const syncSizeInputs = () => {
		widthInput.value = String(width);
		heightInput.value = String(height);
	};

	const setTool = (id) => {
		cancelDrag();
		tool = id;
		root.querySelectorAll('[data-tool]').forEach((button) => {
			button.classList.toggle('active', button.dataset.tool === id);
			button.setAttribute('aria-pressed', String(button.dataset.tool === id));
		});
		toolHint.dataset.i18n = `editor.tool.${id}Hint`;
		toolHint.textContent = t(`editor.tool.${id}Hint`);
		scheduleDraw();
	};

	const paintSelectedUnit = () => {
		const type = UNIT_TYPE_LIST[unitIndex];
		root.querySelector('.selected-unit-name').textContent = type ? unitName(type.id) : '';
		const icon = root.querySelector('.selected-unit canvas');
		const iconCtx = icon.getContext('2d');
		iconCtx.clearRect(0, 0, 90, 90);
		if (type) drawUnitIcon(iconCtx, unitIndex, 0, 0, 90, 90);
	};
	const setUnit = (index) => {
		if (!PLAYER_UNIT_INDEXES.includes(index)) return;
		cancelDrag();
		unitIndex = index;
		root.querySelectorAll('[data-unit]').forEach((button) => {
			button.classList.toggle('active', Number(button.dataset.unit) === index);
			button.setAttribute('aria-pressed', String(Number(button.dataset.unit) === index));
		});
		paintSelectedUnit();
		scheduleDraw();
	};
	const filterUnits = () => {
		const query = searchInput.value.trim().toLocaleLowerCase();
		let visible = 0;
		root.querySelectorAll('[data-unit]').forEach(button => {
			const matches = unitName(UNIT_TYPE_LIST[Number(button.dataset.unit)].id).toLocaleLowerCase().includes(query);
			button.parentElement.hidden = !matches;
			if (matches) visible++;
		});
		root.querySelector('.palette-empty').hidden = visible > 0;
	};
	// --- Размер ----------------------------------------------------------------------

	/**
	 * Меняет размер поля. Левые юниты держатся левого края, правые правого. Что не помещается, пропадает, это видно в сообщении.
	 * @param {number} newWidth
	 * @param {number} newHeight
	 */
	const applySize = (newWidth, newHeight) => {
		cancelDrag();
		const error = sizeError(newWidth, newHeight);
		if (error) {
			const widthAttempt = newWidth;
			const heightAttempt = newHeight;
			setMessage(() => sizeError(widthAttempt, heightAttempt) ?? '', true);
			syncSizeInputs();
			return;
		}
		setMessage('');
		if (newWidth === width && newHeight === height) return;
		const before = snapshot();
		const resized = resizeCells(cells, width, height, newWidth, newHeight);
		cells = resized.cells;
		fieldDirty = true;
		width = newWidth;
		height = newHeight;
		// Гигант, у которого обрезан квадрат, пропадает целиком.
		settleGiants(cells, width, height);
		pushUndo(before);
		if (resized.lost > 0) {
			const lost = resized.lost;
			setMessage(() => t('editor.lost', { count: lost }));
		}
		syncSizeInputs();
		scheduleDraw();
	};

	// --- Масштаб ---------------------------------------------------------------------

	/** Самый крупный масштаб, при котором всё поле помещается в область рисования. */
	const fitZoomIndex = () => {
		const availableWidth = stage.clientWidth - 48;
		const availableHeight = stage.clientHeight - 48;
		let best = 0;
		ZOOM_STEPS.forEach((step, index) => {
			if (width * step <= availableWidth && height * step <= availableHeight) best = index;
		});
		return best;
	};

	/** Удерживает поле в видимой части области рисования. */
	const clampView = () => {
		const px = ZOOM_STEPS[zoomIndex];
		const cssWidth = width * px;
		const cssHeight = height * px;
		viewX = Math.min(stage.clientWidth - VIEW_MARGIN, Math.max(VIEW_MARGIN - cssWidth, viewX));
		viewY = Math.min(stage.clientHeight - VIEW_MARGIN, Math.max(VIEW_MARGIN - cssHeight, viewY));
	};

	const applyView = () => {
		fieldDirty = true;
		scheduleDraw();
	};

	/** Ставит поле по центру области рисования. */
	const centerView = () => {
		const px = ZOOM_STEPS[zoomIndex];
		viewX = (stage.clientWidth - width * px) / 2;
		viewY = (stage.clientHeight - height * px) / 2;
		clampView();
	};

	/**
	 * Меняет масштаб, сохраняя под точкой (ax, ay) ту же клетку поля. Координаты в пикселях области рисования.
	 * @param {number} index Индекс в ZOOM_STEPS.
	 * @param {number} ax
	 * @param {number} ay
	 */
	const zoomTo = (index, ax = stage.clientWidth / 2, ay = stage.clientHeight / 2) => {
		const next = Math.min(ZOOM_STEPS.length - 1, Math.max(0, index));
		if (next === zoomIndex) return;
		const oldPx = ZOOM_STEPS[zoomIndex];
		const newPx = ZOOM_STEPS[next];
		// Дробная позиция курсора в координатах поля, она не должна уехать при смене масштаба.
		const fieldX = (ax - viewX) / oldPx;
		const fieldY = (ay - viewY) / oldPx;
		zoomIndex = next;
		fieldDirty = true;
		viewX = ax - fieldX * newPx;
		viewY = ay - fieldY * newPx;
		// Перерисовываем сразу, чтобы холст и его положение менялись в одном кадре.
		if (drawFrame) {
			cancelAnimationFrame(drawFrame);
			drawFrame = 0;
		}
		draw();
	};

	const changeZoom = (delta) => {
		zoomTo(zoomIndex + delta);
	};

	/** Масштаб по размеру области и центрирование поля. */
	const fitView = () => {
		zoomIndex = fitZoomIndex();
		fieldDirty = true;
		centerView();
		scheduleDraw();
	};

	// --- Отрисовка -------------------------------------------------------------------

	const scheduleDraw = () => {
		if (drawFrame) return;
		drawFrame = requestAnimationFrame(draw);
	};

	/**
	 * Контур клеток прямоугольником (включительно), в клетках.
	 * @param {number} x0
	 * @param {number} y0
	 * @param {number} x1
	 * @param {number} y1
	 */
	const strokeCells = (x0, y0, x1, y1) => {
		const px = cellPx;
		ctx.strokeRect(x0 * px + 1, y0 * px + 1, (x1 - x0 + 1) * px - 2, (y1 - y0 + 1) * px - 2);
	};

	/** Only visible cells are submitted, and atlas frames are resampled once per type/size/side. */
	const drawField = (dpr) => {
		const px = cellPx;
		const w = stage.clientWidth, h = stage.clientHeight;
		fieldCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
		fieldCtx.clearRect(0, 0, w, h);
		fieldCtx.save();
		fieldCtx.translate(viewX, viewY);
		for (let x = 0; x < width; x++) {
			const side = sideOfColumn(x, width);
			fieldCtx.fillStyle = side < 0 ? NEUTRAL_FILL : SIDE_FILL[side];
			fieldCtx.fillRect(x * px, 0, px, height * px);
		}
		const x0 = Math.max(0, Math.floor(-viewX / px) - 4);
		const x1 = Math.min(width, Math.ceil((w - viewX) / px) + 4);
		const y0 = Math.max(0, Math.floor(-viewY / px) - 4);
		const y1 = Math.min(height, Math.ceil((h - viewY) / px) + 6);
		for (let y = y0; y < y1; y++) {
			for (let x = x0; x < x1; x++) {
				const value = cells[y * width + x];
				if (value === CELL_EMPTY || isPartValue(value)) continue;
				const index = typeIndexOfValue(value);
				const span = px * footprintOf(UNIT_TYPE_LIST[index]);
				if (px >= ICON_MIN_CELL) {
					const icon = icons.get(index, span, sideOfColumn(x, width) === 1, dpr);
					fieldCtx.drawImage(icon.canvas, x * px + (span - icon.width) / 2, y * px + span - icon.height, icon.width, icon.height);
				} else {
					fieldCtx.fillStyle = presetColor(index);
					fieldCtx.fillRect(x * px + span * .2, y * px + span * .2, span * .6, span * .6);
				}
			}
		}
		if (px >= 6) {
			fieldCtx.strokeStyle = 'rgba(210,225,235,.09)';
			fieldCtx.lineWidth = 1;
			fieldCtx.beginPath();
			for (let x = Math.max(0, x0); x <= x1; x++) { fieldCtx.moveTo(x * px + .5, 0); fieldCtx.lineTo(x * px + .5, height * px); }
			for (let y = Math.max(0, y0); y <= y1; y++) { fieldCtx.moveTo(0, y * px + .5); fieldCtx.lineTo(width * px, y * px + .5); }
			fieldCtx.stroke();
		}
		fieldCtx.strokeStyle = '#b9c9d255';
		fieldCtx.strokeRect(.5, .5, width * px - 1, height * px - 1);
		fieldCtx.restore();
		counts = [0, 0];
		for (let i = 0; i < cells.length; i++) {
			if (!cells[i] || isPartValue(cells[i])) continue;
			const side = sideOfColumn(i % width, width);
			if (side >= 0) counts[side]++;
		}
	};

	const draw = () => {
		drawFrame = 0;
		cellPx = ZOOM_STEPS[zoomIndex];
		// The buffer follows the viewport, never the potentially 9600 × 4800 world.
		const dpr = Math.min(2, (window.devicePixelRatio || 1) * stageScale());
		const bufferWidth = Math.max(1, Math.round(stage.clientWidth * dpr));
		const bufferHeight = Math.max(1, Math.round(stage.clientHeight * dpr));
		for (const layer of [canvas, fieldCanvas]) {
			if (layer.width !== bufferWidth || layer.height !== bufferHeight) {
				layer.width = bufferWidth;
				layer.height = bufferHeight;
				fieldDirty = true;
			}
		}
		clampView();
		if (fieldDirty) { drawField(dpr); fieldDirty = false; }
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, stage.clientWidth, stage.clientHeight);
		ctx.save();
		ctx.translate(viewX, viewY);
		drawOverlay();
		ctx.restore();
		updateInfo(counts);
		root.querySelector('[data-action="undo"]').disabled = undoStack.length === 0;
		root.querySelector('[data-action="redo"]').disabled = redoStack.length === 0;
	};

	const drawOverlay = () => {
		const px = cellPx;
		ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
		ctx.lineWidth = 2;

		if (drag) {
			ctx.strokeStyle = drag.remove ? '#d99b94' : '#c6e1f0';
			ctx.fillStyle = drag.remove ? '#cb756522' : '#a4c8e51a';
			ctx.fillRect(Math.min(drag.start.x, drag.end.x) * px, Math.min(drag.start.y, drag.end.y) * px, (Math.abs(drag.start.x - drag.end.x) + 1) * px, (Math.abs(drag.start.y - drag.end.y) + 1) * px);
			strokeCells(
				Math.min(drag.start.x, drag.end.x),
				Math.min(drag.start.y, drag.end.y),
				Math.max(drag.start.x, drag.end.x),
				Math.max(drag.start.y, drag.end.y),
			);
			return;
		}
		if (!hover) return;
		const size = footprintOf(UNIT_TYPE_LIST[unitIndex] ?? {});
		ctx.fillStyle = 'rgba(225,235,245,.1)';
		ctx.fillRect(hover.x * px, hover.y * px, size * px, size * px);
		strokeCells(hover.x, hover.y, hover.x + size - 1, hover.y + size - 1);
	};

	/**
	 * @param {number[]} counts
	 */
	const updateInfo = (counts) => {
		const countText = `${counts[0]}`;
		const rightText = `${counts[1]}`;
		const key = `${countText}|${rightText}`;
		if (key !== lastCounts) {
			lastCounts = key;
			countLeft.textContent = countText;
			countRight.textContent = rightText;
		}
		zoomValue.textContent = t('editor.zoom', { px: cellPx });

		if (!hover) {
			cursorInfo.textContent = '';
			return;
		}
		const side = sideOfColumn(hover.x, width);
		const index = hover.y * width + hover.x;
		let content = t('editor.empty');
		if (cells[index] !== CELL_EMPTY) {
			const type = UNIT_TYPE_LIST[typeIndexOfValue(cells[index])];
			const nameText = unitName(type.id);
			const part = footprintOf(type) >= 3 ? t('editor.titanPart') : t('editor.giantPart');
			content = isPartValue(cells[index]) ? t('editor.part', { name: nameText, part }) : nameText;
		}
		const sideText = side < 0 ? t('editor.neutral') : sideRole(side);
		cursorInfo.textContent = t('editor.cursor', {
			col: hover.x + 1,
			row: hover.y + 1,
			side: sideText,
			content,
		});
	};

	// --- Ввод на холсте --------------------------------------------------------------

	/**
	 * Клетка под указателем. При clamp возвращает ближайшую клетку поля, даже вне холста (для протяжки).
	 * @param {PointerEvent} event
	 * @param {boolean} clamp
	 * @returns {{x: number, y: number} | null}
	 */
	const cellFromEvent = (event, clamp) => {
		const rect = canvas.getBoundingClientRect();
		const scale = stageScale();
		let x = Math.floor(((event.clientX - rect.left) / scale - viewX) / cellPx);
		let y = Math.floor(((event.clientY - rect.top) / scale - viewY) / cellPx);
		if (clamp) {
			x = Math.min(width - 1, Math.max(0, x));
			y = Math.min(height - 1, Math.max(0, y));
		} else if (x < 0 || y < 0 || x >= width || y >= height) {
			return null;
		}
		return { x, y };
	};

	/** Point placement is one click. Right button removes with the currently selected shape. */
	const onPointerDown = (event) => {
		if (event.button !== 0 && event.button !== 2) return;
		const cell = cellFromEvent(event, false);
		if (!cell || (unitIndex < 0 && event.button !== 2)) return;
		hover = cell;
		event.preventDefault();
		const remove = event.button === 2;
		if (tool === 'brush') {
			const before = snapshot();
			const size = remove ? 1 : footprintOf(UNIT_TYPE_LIST[unitIndex]);
			if (!remove && (cell.x + size > width || cell.y + size > height || sideOfColumn(cell.x, width) < 0 || sideOfColumn(cell.x, width) !== sideOfColumn(cell.x + size - 1, width))) {
				setMessage(() => t('editor.giantFit'), true);
				return;
			}
			deployUnits(cells, width, height, cell.x, cell.y, cell.x + size - 1, cell.y + size - 1, unitIndex, remove);
			setMessage('');
			commit(before);
		} else {
			canvas.setPointerCapture(event.pointerId);
			drag = { pointerId: event.pointerId, before: snapshot(), start: cell, last: cell, end: cell, remove };
		}
		scheduleDraw();
	};
	const onPointerMove = (event) => {
		const next = cellFromEvent(event, false);
		const target = drag ? cellFromEvent(event, true) : next;
		if (hover?.x === next?.x && hover?.y === next?.y && (!drag || (drag.end.x === target?.x && drag.end.y === target?.y))) return;
		hover = next;
		if (drag && event.pointerId === drag.pointerId && target) drag.end = target;
		scheduleDraw();
	};
	const finishDrag = (event, cancel = false) => {
		if (!drag || event.pointerId !== drag.pointerId) return;
		const { start, end, before, remove } = drag;
		if (!cancel) {
			deployUnits(cells, width, height, start.x, start.y, end.x, end.y, unitIndex, remove);
			commit(before);
		}
		drag = null;
		if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
		scheduleDraw();
	};
	const onPointerUp = (event) => finishDrag(event);
	const onPointerCancel = (event) => finishDrag(event, true);
	const onContextMenu = (event) => event.preventDefault();

	const onPointerLeave = () => {
		if (drag) return;
		hover = null;
		scheduleDraw();
	};

	canvas.addEventListener('pointerdown', onPointerDown);
	canvas.addEventListener('pointermove', onPointerMove);
	canvas.addEventListener('pointerup', onPointerUp);
	canvas.addEventListener('pointercancel', onPointerCancel);
	canvas.addEventListener('contextmenu', onContextMenu);
	canvas.addEventListener('pointerleave', onPointerLeave);

	// --- Колесо и средняя кнопка ------------------------------------------------------

	/** @param {WheelEvent} event */
	const onWheel = (event) => {
		event.preventDefault();
		const delta = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY;
		wheelAccum += delta;
		const steps = Math.trunc(wheelAccum / WHEEL_STEP_PX);
		if (steps === 0) return;
		wheelAccum -= steps * WHEEL_STEP_PX;
		const rect = stage.getBoundingClientRect();
		const scale = stageScale();
		zoomTo(zoomIndex - steps, (event.clientX - rect.left) / scale, (event.clientY - rect.top) / scale);
	};

	/**
	 * Средняя кнопка на mousedown: блокируем режим автопрокрутки браузера, он мешает перетаскиванию.
	 * @param {MouseEvent} event
	 */
	const onStageMouseDown = (event) => {
		if (event.button === 1) event.preventDefault();
	};

	/** @param {PointerEvent} event */
	const onPanDown = (event) => {
		if (event.button !== 1 || pan) return;
		pan = { pointerId: event.pointerId, lastX: event.clientX, lastY: event.clientY };
		stage.setPointerCapture(event.pointerId);
		stage.classList.add('panning');
	};

	/** @param {PointerEvent} event */
	const onPanMove = (event) => {
		if (!pan || event.pointerId !== pan.pointerId) return;
		const scale = stageScale();
		viewX += (event.clientX - pan.lastX) / scale;
		viewY += (event.clientY - pan.lastY) / scale;
		pan.lastX = event.clientX;
		pan.lastY = event.clientY;
		clampView();
		applyView();
	};

	/** @param {PointerEvent} event */
	const onPanUp = (event) => {
		if (!pan || event.pointerId !== pan.pointerId) return;
		pan = null;
		if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
		stage.classList.remove('panning');
	};

	// Изменение окна меняет размер области рисования: переприменяем ограничения положения.
	const stageObserver = new ResizeObserver(() => {
		clampView();
		applyView();
	});
	stageObserver.observe(stage);

	stage.addEventListener('wheel', onWheel, { passive: false });
	stage.addEventListener('mousedown', onStageMouseDown);
	stage.addEventListener('pointerdown', onPanDown);
	stage.addEventListener('pointermove', onPanMove);
	stage.addEventListener('pointerup', onPanUp);
	stage.addEventListener('pointercancel', onPanUp);

	// --- Кнопки и поля ----------------------------------------------------------------

	const save = () => {
		cancelDrag();
		const trimmed = name.trim();
		if (trimmed === '') {
			setMessage(() => t('editor.nameRequired'), true);
			nameInput.focus();
			return;
		}
		try {
			onSave({ id: preset.id, name: trimmed, width, height, treeDensity, cells: cells.slice() });
		} catch (error) {
			setMessage(error instanceof Error ? error.message : String(error), true);
		}
	};

	const back = () => {
		if (isDirty() && !window.confirm(t('editor.discard'))) return;
		onBack();
	};

	const clearAll = () => {
		cancelDrag();
		const before = snapshot();
		cells.fill(CELL_EMPTY);
		commit(before);
		scheduleDraw();
	};

	/** @param {MouseEvent} event */
	const onClick = (event) => {
		const button = /** @type {HTMLElement | null} */ (event.target)?.closest('button');
		if (!button || button.disabled) return;
		const { action, tool: toolId, unit } = button.dataset;
		if (action === 'back') back();
		else if (action === 'save') save();
		else if (action === 'undo') undo();
		else if (action === 'redo') redo();
		else if (action === 'clear') clearAll();
		else if (action === 'zoom-in') changeZoom(1);
		else if (action === 'zoom-out') changeZoom(-1);
		else if (action === 'zoom-fit') fitView();
		else if (toolId) setTool(toolId);
		else if (unit !== undefined) setUnit(Number(unit));
	};

	/** Плотность деревьев: не меняет клетки, поэтому в историю правок не попадает. */
	const applyTreeDensity = () => {
		const density = toNumber(treesInput.value);
		const error = treeDensityError(density);
		if (error) {
			const densityAttempt = density;
			setMessage(() => treeDensityError(densityAttempt) ?? '', true);
			treesInput.value = String(treeDensity);
			return;
		}
		setMessage('');
		treeDensity = density;
	};

	const onChange = (event) => {
		const target = /** @type {HTMLInputElement} */ (event.target);
		if (target === widthInput || target === heightInput) {
			applySize(toNumber(widthInput.value), toNumber(heightInput.value));
		} else if (target === treesInput) {
			applyTreeDensity();
		}
	};

	const onNameInput = () => {
		name = nameInput.value;
	};

	/** @param {KeyboardEvent} event */
	const onKey = (event) => {
		if (event.code === 'Escape' && drag) {
			event.preventDefault();
			cancelDrag();
			return;
		}
		const target = /** @type {HTMLElement | null} */ (event.target);
		if (target && (target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName))) {
			return;
		}
		const mod = event.ctrlKey || event.metaKey;
		if (mod && event.code === 'KeyZ' && !event.shiftKey) {
			event.preventDefault();
			undo();
			return;
		}
		if (mod && (event.code === 'KeyY' || (event.code === 'KeyZ' && event.shiftKey))) {
			event.preventDefault();
			redo();
			return;
		}
		if (mod) return;
		const item = TOOLS.find((entry) => entry.key === event.code);
		if (item) {
			setTool(item.id);
			return;
		}
		if (event.code === 'Equal' || event.code === 'NumpadAdd') changeZoom(1);
		else if (event.code === 'Minus' || event.code === 'NumpadSubtract') changeZoom(-1);
	};

	searchInput.addEventListener('input', filterUnits);
	root.addEventListener('click', onClick);
	root.addEventListener('change', onChange);
	nameInput.addEventListener('input', onNameInput);
	window.addEventListener('keydown', onKey);

	setTool(tool);
	setUnit(unitIndex);
	fitView();

	const unsubscribe = bindLocale(root, () => {
		paintSelectedUnit();
		filterUnits();
		searchInput.placeholder = t('editor.search');
		searchInput.setAttribute('aria-label', t('editor.search'));
		canvas.setAttribute('aria-label', t('editor.title'));
		for (const button of root.querySelectorAll('[data-i18n-aria-label]')) button.setAttribute('aria-label', t(button.dataset.i18nAriaLabel));
		if (notice) {
			statusMessage.textContent = notice.render();
			statusMessage.classList.toggle('error', notice.error);
		}
		scheduleDraw();
	});

	const dispose = () => {
		unsubscribe();
		toolkit.dispose();
		icons.clear();
		searchInput.removeEventListener('input', filterUnits);
		if (drawFrame) cancelAnimationFrame(drawFrame);
		drawFrame = 0;
		stageObserver.disconnect();
		stage.removeEventListener('wheel', onWheel);
		stage.removeEventListener('mousedown', onStageMouseDown);
		stage.removeEventListener('pointerdown', onPanDown);
		stage.removeEventListener('pointermove', onPanMove);
		stage.removeEventListener('pointerup', onPanUp);
		stage.removeEventListener('pointercancel', onPanUp);
		root.removeEventListener('click', onClick);
		root.removeEventListener('change', onChange);
		nameInput.removeEventListener('input', onNameInput);
		window.removeEventListener('keydown', onKey);
		root.remove();
	};

	return { dispose };
}
