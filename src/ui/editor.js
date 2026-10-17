/**
 * Редактор расстановки в стиле простого Paint: инструменты рисуют юнитов по клеткам.
 * Цвет заменён выбором типа юнита (палитра с иконками). Сторона клетки определяется
 * её положением: левая половина — атакующие, правая — защищающиеся.
 *
 * Правки откатываются (Ctrl+Z / Ctrl+Y). Логика рисования в core/paint.js, здесь только ввод и отрисовка.
 */

import { footprintOf, PLAYER_UNIT_INDEXES, UNIT_TYPE_LIST } from '../data/units.js';
import { TREE_DENSITY_MAX } from '../data/trees.js';
import { drawUnitIcon, FRAME_HEIGHT, FRAME_WIDTH } from './sprites.js';
import { escapeHtml } from './format.js';
import { SIDE_FILL, NEUTRAL_FILL } from './presetView.js';
import {
	CELL_EMPTY,
	isPartValue,
	MAX_HEIGHT,
	MAX_NAME_LENGTH,
	MAX_WIDTH,
	MIN_HEIGHT,
	MIN_WIDTH,
	SIDE_ROLES,
	settleGiants,
	sideOfColumn,
	sizeError,
	stampGiant,
	treeDensityError,
	typeIndexOfValue,
} from '../core/preset.js';
import {
	brushBounds,
	fillRect,
	floodFill,
	paintBrush,
	paintLine,
	resizeCells,
	sameCells,
} from '../core/paint.js';

/**
 * @typedef {import('../core/preset.js').Preset} Preset
 * @typedef {{width: number, height: number, cells: Uint8Array}} Snapshot
 */

const TOOLS = [
	{ id: 'brush', label: 'Карандаш', key: 'KeyB', hint: 'Клик или протяжка. Ставит выбранный юнит.' },
	{ id: 'eraser', label: 'Ластик', key: 'KeyE', hint: 'Клик или протяжка. Стирает юнитов.' },
	{ id: 'line', label: 'Линия', key: 'KeyL', hint: 'Протяните мышью прямую линию выбранным юнитом.' },
	{ id: 'rect', label: 'Прямоугольник', key: 'KeyR', hint: 'Протяните мышью, чтобы залить прямоугольник выбранным юнитом.' },
	{ id: 'fill', label: 'Заливка', key: 'KeyG', hint: 'Заменяет соседние клетки той же стороны с таким же содержимым.' },
	{ id: 'picker', label: 'Пипетка', key: 'KeyI', hint: 'Клик по юниту выбирает его в палитре.' },
];
const SIZED_TOOLS = new Set(['brush', 'eraser', 'line']);
const BRUSH_SIZES = [1, 2, 3];
/** Размеры клетки в пикселях для масштабирования. Ниже 12 юниты рисуются точками. */
const ZOOM_STEPS = [4, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48];
/** Сколько пикселей прокрутки колеса дают один шаг масштаба. Трекпад шлёт много мелких дельт, они копятся. */
const WHEEL_STEP_PX = 100;
/** Минимальный видимый кусок поля при перетаскивании, чтобы поле нельзя было потерять за краем. */
const VIEW_MARGIN = 48;
const ICON_MIN_CELL = 12;
const MAX_HISTORY = 100;
const ICON_RATIO = FRAME_WIDTH / FRAME_HEIGHT;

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
	let brushSize = 1;
	let unitIndex = 0;
	let zoomIndex = 0;
	/** @type {{x: number, y: number} | null} */
	let hover = null;
	/** @type {{pointerId: number, before: Snapshot, start: {x: number, y: number}, last: {x: number, y: number}, end: {x: number, y: number}} | null} */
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

	const root = document.createElement('section');
	root.className = 'editor';
	root.innerHTML = `
		<header class="editor-top">
			<button type="button" class="btn" data-action="back">← Назад</button>
			<label class="editor-field editor-name">Название
				<input name="name" type="text" maxlength="${MAX_NAME_LENGTH}" value="${escapeHtml(name)}" />
			</label>
			<label class="editor-field">Ширина
				<input name="width" type="number" min="${MIN_WIDTH}" max="${MAX_WIDTH}" step="1" value="${width}" />
			</label>
			<label class="editor-field">Высота
				<input name="height" type="number" min="${MIN_HEIGHT}" max="${MAX_HEIGHT}" step="1" value="${height}" />
			</label>
			<label class="editor-field" title="Процент клеток, где перед боем появится дерево">Деревья, %
				<input name="trees" type="number" min="0" max="${TREE_DENSITY_MAX}" step="1" value="${treeDensity}" />
			</label>
			<div class="zoom-group">
				<button type="button" class="btn small" data-action="zoom-out" title="Уменьшить (-)">−</button>
				<span class="zoom-value"></span>
				<button type="button" class="btn small" data-action="zoom-in" title="Увеличить (+)">+</button>
				<button type="button" class="btn small" data-action="zoom-fit">По размеру</button>
			</div>
			<button type="button" class="btn primary" data-action="save">Сохранить</button>
		</header>
		<div class="editor-body">
			<aside class="editor-side">
				<div class="editor-group">
					<h4>Инструмент</h4>
					<div class="tool-grid">
						${TOOLS.map((item) => `<button type="button" class="btn tool" data-tool="${item.id}" title="${item.hint}">${item.label}<kbd>${item.key.slice(3)}</kbd></button>`).join('')}
					</div>
					<div class="brush-sizes">
						<span>Размер</span>
						${BRUSH_SIZES.map((size) => `<button type="button" class="btn small" data-size="${size}">${size}×${size}</button>`).join('')}
					</div>
					<p class="tool-hint"></p>
				</div>
				<div class="editor-group palette-group">
					<h4>Юниты</h4>
					<ul class="palette">
						${PLAYER_UNIT_INDEXES.map((index) => `
						<li><button type="button" class="palette-item" data-unit="${index}">
							<canvas class="palette-icon" width="48" height="48"></canvas>
							<span>${UNIT_TYPE_LIST[index].name}</span>
						</button></li>`).join('')}
					</ul>
				</div>
				<div class="editor-group">
					<h4>Правка</h4>
					<div class="edit-actions">
						<button type="button" class="btn small" data-action="undo" title="Отменить (Ctrl+Z)">Отменить</button>
						<button type="button" class="btn small" data-action="redo" title="Вернуть (Ctrl+Y)">Вернуть</button>
					</div>
					<button type="button" class="btn small danger" data-action="clear">Очистить поле</button>
				</div>
			</aside>
			<div class="editor-stage">
				<canvas class="editor-canvas"></canvas>
			</div>
		</div>
		<footer class="editor-status">
			<span class="legend legend-left"><i></i>${SIDE_ROLES[0]}, левая часть <b class="count-left"></b></span>
			<span class="legend legend-right"><i></i>${SIDE_ROLES[1]}, правая часть <b class="count-right"></b></span>
			<span class="cursor-info"></span>
			<span class="status-message" role="status"></span>
		</footer>`;
	container.appendChild(root);

	const canvas = root.querySelector('.editor-canvas');
	const stage = root.querySelector('.editor-stage');
	const ctx = canvas.getContext('2d');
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
		drawUnitIcon(iconCanvas.getContext('2d'), Number(item.dataset.unit), 0, 0, 48, 48);
	});

	// --- История правок -------------------------------------------------------------

	/** @returns {Snapshot} */
	const snapshot = () => ({ width, height, cells: cells.slice() });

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
		if (!sameAsLive(before)) pushUndo(before);
	};

	/** @param {Snapshot} state */
	const restore = (state) => {
		width = state.width;
		height = state.height;
		cells = state.cells;
		syncSizeInputs();
		scheduleDraw();
	};

	const undo = () => {
		const state = undoStack.pop();
		if (!state) return;
		redoStack.push(snapshot());
		restore(state);
	};

	const redo = () => {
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

	/**
	 * @param {string} text
	 * @param {boolean} [isError]
	 */
	const setMessage = (text, isError = false) => {
		statusMessage.textContent = text;
		statusMessage.classList.toggle('error', isError);
	};

	const syncSizeInputs = () => {
		widthInput.value = String(width);
		heightInput.value = String(height);
	};

	/** Гигант или титан (footprint больше 1) выбран в палитре. Ставится своим квадратом одним кликом кистью. */
	const isGiantSelected = () => footprintOf(UNIT_TYPE_LIST[unitIndex]) > 1;

	/** Размер кисти: у гиганта и титана не нужен (квадрат задаёт footprint), у ластика нужен. */
	const syncBrushSizes = () => {
		root.querySelectorAll('[data-size]').forEach((button) => {
			button.disabled = !SIZED_TOOLS.has(tool) || (isGiantSelected() && tool !== 'eraser');
		});
	};

	const setTool = (id) => {
		tool = id;
		root.querySelectorAll('[data-tool]').forEach((button) => {
			button.classList.toggle('active', button.dataset.tool === id);
		});
		syncBrushSizes();
		toolHint.textContent = TOOLS.find((item) => item.id === id)?.hint ?? '';
		scheduleDraw();
	};

	const setUnit = (index) => {
		unitIndex = index;
		root.querySelectorAll('[data-unit]').forEach((button) => {
			button.classList.toggle('active', Number(button.dataset.unit) === index);
		});
		syncBrushSizes();
		scheduleDraw();
	};

	const setBrushSize = (size) => {
		brushSize = size;
		root.querySelectorAll('[data-size]').forEach((button) => {
			button.classList.toggle('active', Number(button.dataset.size) === size);
		});
	};

	/** Значение клетки для выбранного юнита. */
	const unitValue = () => unitIndex + 1;

	// --- Размер ----------------------------------------------------------------------

	/**
	 * Меняет размер поля. Левые юниты держатся левого края, правые правого. Что не помещается, пропадает, это видно в сообщении.
	 * @param {number} newWidth
	 * @param {number} newHeight
	 */
	const applySize = (newWidth, newHeight) => {
		const error = sizeError(newWidth, newHeight);
		if (error) {
			setMessage(error, true);
			syncSizeInputs();
			return;
		}
		setMessage('');
		if (newWidth === width && newHeight === height) return;
		const before = snapshot();
		const resized = resizeCells(cells, width, height, newWidth, newHeight);
		cells = resized.cells;
		width = newWidth;
		height = newHeight;
		// Гигант, у которого обрезан квадрат, пропадает целиком.
		settleGiants(cells, width, height);
		pushUndo(before);
		if (resized.lost > 0) setMessage(`Не поместились на новом поле: ${resized.lost} юнитов`);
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
		canvas.style.transform = `translate(${viewX}px, ${viewY}px)`;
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

	/**
	 * Юнит на клетке (x, y). Гигант рисуется на весь свой квадрат от якоря (size клеток по стороне).
	 * @param {number} x
	 * @param {number} y
	 * @param {number} index Индекс типа в UNIT_TYPE_LIST.
	 * @param {number} [size] Сторона квадрата юнита в клетках.
	 */
	const drawUnit = (x, y, index, size = 1) => {
		const px = cellPx;
		const span = px * size;
		if (px >= ICON_MIN_CELL) {
			const iconHeight = span * 1.5;
			const iconWidth = iconHeight * ICON_RATIO;
			const flip = sideOfColumn(x, width) === 1;
			drawUnitIcon(ctx, index, x * px + (span - iconWidth) / 2, y * px + span - iconHeight, iconWidth, iconHeight, flip);
			return;
		}
		ctx.fillStyle = UNIT_TYPE_LIST[index].color;
		ctx.beginPath();
		ctx.arc(x * px + span / 2, y * px + span / 2, span * 0.35, 0, Math.PI * 2);
		ctx.fill();
	};

	const draw = () => {
		drawFrame = 0;
		const px = ZOOM_STEPS[zoomIndex];
		cellPx = px;
		const cssWidth = width * px;
		const cssHeight = height * px;
		const dpr = window.devicePixelRatio || 1;
		canvas.style.width = `${cssWidth}px`;
		canvas.style.height = `${cssHeight}px`;
		// Присваивание width очищает холст, поэтому меняем буфер только при реальном изменении размера.
		const bufferWidth = Math.round(cssWidth * dpr);
		const bufferHeight = Math.round(cssHeight * dpr);
		if (canvas.width !== bufferWidth) canvas.width = bufferWidth;
		if (canvas.height !== bufferHeight) canvas.height = bufferHeight;
		clampView();
		applyView();
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, cssWidth, cssHeight);

		const counts = [0, 0];
		for (let x = 0; x < width; x++) {
			const side = sideOfColumn(x, width);
			ctx.fillStyle = side < 0 ? NEUTRAL_FILL : SIDE_FILL[side];
			ctx.fillRect(x * px, 0, px, cssHeight);
		}
		for (let y = 0; y < height; y++) {
			for (let x = 0; x < width; x++) {
				const value = cells[y * width + x];
				// Части квадрата рисует якорь на весь квадрат, поэтому сами клетки-части пропускаются.
				if (value === CELL_EMPTY || isPartValue(value)) continue;
				const side = sideOfColumn(x, width);
				if (side >= 0) counts[side]++;
				const type = typeIndexOfValue(value);
				drawUnit(x, y, type, footprintOf(UNIT_TYPE_LIST[type]));
			}
		}

		if (px >= 6) {
			ctx.strokeStyle = 'rgba(0, 0, 0, 0.18)';
			ctx.lineWidth = 1;
			ctx.beginPath();
			for (let x = 0; x <= width; x++) {
				ctx.moveTo(x * px + 0.5, 0);
				ctx.lineTo(x * px + 0.5, cssHeight);
			}
			for (let y = 0; y <= height; y++) {
				ctx.moveTo(0, y * px + 0.5);
				ctx.lineTo(cssWidth, y * px + 0.5);
			}
			ctx.stroke();
		}

		drawOverlay();
		updateInfo(counts);
	};

	const drawOverlay = () => {
		const px = cellPx;
		ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
		ctx.lineWidth = 2;

		if (drag && tool === 'rect') {
			strokeCells(
				Math.min(drag.start.x, drag.end.x),
				Math.min(drag.start.y, drag.end.y),
				Math.max(drag.start.x, drag.end.x),
				Math.max(drag.start.y, drag.end.y),
			);
			return;
		}
		if (drag && tool === 'line') {
			ctx.beginPath();
			ctx.moveTo(drag.start.x * px + px / 2, drag.start.y * px + px / 2);
			ctx.lineTo(drag.end.x * px + px / 2, drag.end.y * px + px / 2);
			ctx.stroke();
			return;
		}
		if (!hover) return;
		if (tool === 'brush' && isGiantSelected()) {
			const size = footprintOf(UNIT_TYPE_LIST[unitIndex]);
			strokeCells(hover.x, hover.y, hover.x + size - 1, hover.y + size - 1);
		} else if (SIZED_TOOLS.has(tool)) {
			const { x0, y0, x1, y1 } = brushBounds(hover.x, hover.y, brushSize);
			strokeCells(x0, y0, x1, y1);
		} else {
			strokeCells(hover.x, hover.y, hover.x, hover.y);
		}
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
		zoomValue.textContent = `${cellPx} px на клетку`;

		if (!hover) {
			cursorInfo.textContent = '';
			return;
		}
		const side = sideOfColumn(hover.x, width);
		const index = hover.y * width + hover.x;
		let content = 'пусто';
		if (cells[index] !== CELL_EMPTY) {
			const type = UNIT_TYPE_LIST[typeIndexOfValue(cells[index])];
			const partName = footprintOf(type) >= 3 ? 'титана' : 'гиганта';
			content = isPartValue(cells[index]) ? `${type.name}, часть ${partName}` : type.name;
		}
		const sideText = side < 0 ? 'нейтральная колонка' : SIDE_ROLES[side];
		cursorInfo.textContent = `колонка ${hover.x + 1}, строка ${hover.y + 1} · ${sideText} · ${content}`;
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
		let x = Math.floor((event.clientX - rect.left) / cellPx);
		let y = Math.floor((event.clientY - rect.top) / cellPx);
		if (clamp) {
			x = Math.min(width - 1, Math.max(0, x));
			y = Math.min(height - 1, Math.max(0, y));
		} else if (x < 0 || y < 0 || x >= width || y >= height) {
			return null;
		}
		return { x, y };
	};

	/** @param {PointerEvent} event */
	const onPointerDown = (event) => {
		if (event.button !== 0) return;
		const cell = cellFromEvent(event, false);
		if (!cell) return;
		hover = cell;
		event.preventDefault();
		const index = cell.y * width + cell.x;

		if (tool === 'picker') {
			if (cells[index] !== CELL_EMPTY) setUnit(typeIndexOfValue(cells[index]));
			scheduleDraw();
			return;
		}

		if (isGiantSelected() && tool !== 'brush' && tool !== 'eraser') {
			setMessage('Гиганта можно поставить только карандашом, ластиком он стирается', true);
			return;
		}

		if (tool === 'brush' && isGiantSelected()) {
			// Гигант ставится одним кликом: квадрат 2×2 от клетки под курсором.
			const before = snapshot();
			if (!stampGiant(cells, width, height, cell.x, cell.y, unitIndex)) {
				setMessage('Гигант здесь не встанет: квадрат 2×2 должен поместиться на поле и не задевать нейтральную колонку', true);
				return;
			}
			setMessage('');
			commit(before);
			scheduleDraw();
			return;
		}

		canvas.setPointerCapture(event.pointerId);
		drag = { pointerId: event.pointerId, before: snapshot(), start: cell, last: cell, end: cell };
		if (tool === 'brush') {
			paintBrush(cells, width, height, cell.x, cell.y, brushSize, unitValue());
		} else if (tool === 'eraser') {
			paintBrush(cells, width, height, cell.x, cell.y, brushSize, CELL_EMPTY);
		} else if (tool === 'fill') {
			floodFill(cells, width, height, cell.x, cell.y, unitValue());
		}
		settleGiants(cells, width, height);
		scheduleDraw();
	};

	/** @param {PointerEvent} event */
	const onPointerMove = (event) => {
		hover = cellFromEvent(event, false);
		if (drag && event.pointerId === drag.pointerId) {
			const target = cellFromEvent(event, true);
			if (target) {
				if (tool === 'brush') {
					paintLine(cells, width, height, drag.last.x, drag.last.y, target.x, target.y, brushSize, unitValue());
				} else if (tool === 'eraser') {
					paintLine(cells, width, height, drag.last.x, drag.last.y, target.x, target.y, brushSize, CELL_EMPTY);
				}
				settleGiants(cells, width, height);
				drag.last = target;
				drag.end = target;
			}
		}
		scheduleDraw();
	};

	/** @param {PointerEvent} event */
	const onPointerUp = (event) => {
		if (!drag || event.pointerId !== drag.pointerId) return;
		const { start, end, before } = drag;
		if (tool === 'rect') {
			fillRect(cells, width, height, start.x, start.y, end.x, end.y, unitValue());
		} else if (tool === 'line') {
			paintLine(cells, width, height, start.x, start.y, end.x, end.y, brushSize, unitValue());
		}
		settleGiants(cells, width, height);
		commit(before);
		drag = null;
		if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
		scheduleDraw();
	};

	const onPointerLeave = () => {
		if (drag) return;
		hover = null;
		scheduleDraw();
	};

	canvas.addEventListener('pointerdown', onPointerDown);
	canvas.addEventListener('pointermove', onPointerMove);
	canvas.addEventListener('pointerup', onPointerUp);
	canvas.addEventListener('pointercancel', onPointerUp);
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
		zoomTo(zoomIndex - steps, event.clientX - rect.left, event.clientY - rect.top);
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
		viewX += event.clientX - pan.lastX;
		viewY += event.clientY - pan.lastY;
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
		const trimmed = name.trim();
		if (trimmed === '') {
			setMessage('Введите название пресета', true);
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
		if (isDirty() && !window.confirm('Несохранённые изменения пропадут. Выйти из редактора?')) return;
		onBack();
	};

	const clearAll = () => {
		const before = snapshot();
		cells.fill(CELL_EMPTY);
		commit(before);
		scheduleDraw();
	};

	/** @param {MouseEvent} event */
	const onClick = (event) => {
		const button = /** @type {HTMLElement | null} */ (event.target)?.closest('button');
		if (!button || button.disabled) return;
		const { action, tool: toolId, size, unit } = button.dataset;
		if (action === 'back') back();
		else if (action === 'save') save();
		else if (action === 'undo') undo();
		else if (action === 'redo') redo();
		else if (action === 'clear') clearAll();
		else if (action === 'zoom-in') changeZoom(1);
		else if (action === 'zoom-out') changeZoom(-1);
		else if (action === 'zoom-fit') fitView();
		else if (toolId) setTool(toolId);
		else if (size) setBrushSize(Number(size));
		else if (unit !== undefined) setUnit(Number(unit));
	};

	/** Плотность деревьев: не меняет клетки, поэтому в историю правок не попадает. */
	const applyTreeDensity = () => {
		const density = toNumber(treesInput.value);
		const error = treeDensityError(density);
		if (error) {
			setMessage(error, true);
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

	root.addEventListener('click', onClick);
	root.addEventListener('change', onChange);
	nameInput.addEventListener('input', onNameInput);
	window.addEventListener('keydown', onKey);

	setTool(tool);
	setUnit(unitIndex);
	setBrushSize(brushSize);
	fitView();

	const dispose = () => {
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
