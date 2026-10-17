/**
 * Точка входа. Главный экран выбирает пресет расстановки и seed, редактор рисует пресеты,
 * расчёт идёт порциями под окном прогресса, после расчёта открывается проигрыватель в 3D-диораме.
 *
 * Логика симуляции живёт в core/, отрисовка — в ui/, данные — в data/.
 * Модули подключаются нативно (ES modules), сборщика нет.
 * Типы описываются через JSDoc, см. README.md.
 *
 * Режим замера: открыть страницу с параметром ?bench=5000 (5000 юнитов на сторону).
 * Замер пропускает главный экран и сразу считает и проигрывает бой.
 */

import { createBattleSolver, simulateBattle, battleHash, TICKS_PER_TURN } from './core/battle.js';
import { BattlePlayer } from './core/playback.js';
import { createDirtTimeline } from './core/dirt.js';
import { buildFlights, buildImpacts } from './core/vfx.js';
import { ARROW_EFFECTS } from './data/projectiles.js';
import {
	SIDE_ROLES,
	createBenchPreset,
	createPreset,
	presetSideCounts,
	presetToBattleSetup,
} from './core/preset.js';
import { createScene, loadSky } from './ui/scene.js';
import { createCorpseSprites, createUnitSprites, loadUnitSprites } from './ui/sprites.js';
import { loadDecorAssets } from './ui/decorAssets.js';
import { createLoadingView } from './ui/loading.js';
import { createUnitShadows } from './ui/shadows.js';
import { createDirt } from './ui/dirt.js';
import { createProjectiles } from './ui/projectiles.js';
import { createVfx } from './ui/vfx.js';
import { createTrails } from './ui/trails.js';
import { createHud } from './ui/hud.js';
import { lockBrowserGestures } from './ui/inputLock.js';
import { createMenu } from './ui/menu.js';
import { createEditor } from './ui/editor.js';
import { createProgressWindow } from './ui/progress.js';
import { escapeHtml, formatDuration } from './ui/format.js';
import { loadPresets, newPresetId, savePresets } from './ui/storage.js';

const APP_VERSION = '0.2.0';

/** Сколько миллисекунд за кадр отдаём расчёту боя. Остальное время остаётся на отрисовку и ввод. */
const CALC_FRAME_BUDGET_MS = 12;
const MAX_BATCH_TICKS = 1 << 20;
const DEFAULT_SEED = 1337;
const NEW_PRESET_WIDTH = 20;
const NEW_PRESET_HEIGHT = 12;

/** @type {HTMLElement | null} */
let screen = null;
/** @type {{dispose: () => void} | null} */
let current = null;
/** @type {import('./core/preset.js').Preset[]} */
let presets = [];
/** Выбранный на главном экране пресет и последний seed: восстанавливаются после возврата в меню. */
let selectedId = null;
let lastSeed = DEFAULT_SEED;

/** @param {unknown} error */
function showError(error) {
	const status = document.getElementById('loading-status');
	const message = error instanceof Error ? error.message : String(error);
	if (status) {
		status.textContent = `Ошибка запуска: ${message}`;
		status.closest('.loading')?.classList.add('is-error');
	}
	console.error(error);
}

window.addEventListener('error', (event) => showError(event.error ?? event.message));
window.addEventListener('unhandledrejection', (event) => showError(event.reason));

/**
 * Замер: время симуляции и время перебора всех тиков через getFrame.
 * @param {import('./core/battle.js').BattleSetup} setup
 * @param {number} seed
 * @param {number} perSide Сколько юнитов на сторону, для подписи.
 * @returns {{record: import('./core/battle.js').BattleRecord, note: string, simMs: number}}
 */
function runBench(setup, seed, perSide) {
	const t0 = performance.now();
	const record = simulateBattle(setup, seed);
	const simMs = performance.now() - t0;

	const player = new BattlePlayer(record);
	const t1 = performance.now();
	for (let tick = 0; tick <= record.tickCount; tick++) {
		player.seek(tick);
		player.getFrame();
	}
	const playMs = performance.now() - t1;

	const note = `bench ${perSide}x${perSide}: sim ${simMs.toFixed(0)} ms, ticks ${record.tickCount}, playback sweep ${playMs.toFixed(0)} ms`;
	console.info(note, `hash ${battleHash(record)}`);
	return { record, note, simMs };
}

/**
 * Монтирует проигрыватель боя в контейнер.
 * @param {HTMLElement} container
 * @param {import('./core/battle.js').BattleRecord} record
 * @param {{sideNames: [string, string], note?: string, calcMs?: number, onExit?: () => void}} options
 * @returns {{dispose: () => void}}
 */
function mountBattle(container, record, options) {
	const { sideNames, note, calcMs, onExit } = options;
	const player = new BattlePlayer(record);
	const view = createScene(container, { width: record.width, height: record.height });
	const dirt = createDirt(createDirtTimeline(record));
	view.scene.add(dirt.mesh);
	const shadows = createUnitShadows(record.unitTypes);
	view.scene.add(shadows.mesh);
	const corpses = createCorpseSprites(player.corpses);
	view.scene.add(corpses.mesh);
	const sprites = createUnitSprites(record.unitTypes, record.unitVariants);
	view.scene.add(sprites.mesh);
	const projectiles = createProjectiles(player.frame.projX.length, player.stuck);
	view.scene.add(projectiles.group);
	const flights = buildFlights(record, ARROW_EFFECTS);
	const vfx = createVfx(buildImpacts(record), flights);
	view.scene.add(vfx.group);
	const trails = createTrails(flights);
	view.scene.add(trails.group);
	const hud = createHud(container, {
		player,
		record,
		hash: battleHash(record),
		sideNames,
		note,
		calcMs,
		onExit,
		onResetView: () => view.resetView(),
	});

	let last = null;
	let frameId = 0;
	const loop = (now) => {
		// Временная метка кадра может быть раньше performance.now() на старте, поэтому clamp.
		const dt = last === null ? 0 : Math.max(0, Math.min((now - last) / 1000, 0.1));
		last = now;
		player.update(dt);
		const frame = player.getFrame();
		dirt.update(player.time);
		shadows.update(frame);
		corpses.update(frame);
		sprites.update(frame);
		projectiles.update(frame);
		vfx.update(player.time);
		trails.update(player.time, view.camera);
		hud.update(frame);
		view.update(dt);
		frameId = requestAnimationFrame(loop);
	};
	frameId = requestAnimationFrame(loop);

	player.play();

	return {
		dispose() {
			cancelAnimationFrame(frameId);
			hud.dispose();
			dirt.dispose();
			shadows.dispose();
			corpses.dispose();
			sprites.dispose();
			projectiles.dispose();
			vfx.dispose();
			trails.dispose();
			view.dispose();
		},
	};
}

/** Очищает экран и освобождает текущий экран (меню, редактор или бой). */
function disposeCurrent() {
	if (current) current.dispose();
	current = null;
	if (screen) screen.innerHTML = '';
}

/** Главный экран: список пресетов и seed. */
function showMenu() {
	disposeCurrent();
	if (!screen) return;
	screen.className = 'screen menu-screen';
	current = createMenu(screen, {
		presets,
		selectedId,
		seed: lastSeed,
		onPlay: startPlay,
		onCreate: () =>
			openEditor(
				createPreset({
					id: newPresetId(),
					name: `Пресет ${presets.length + 1}`,
					width: NEW_PRESET_WIDTH,
					height: NEW_PRESET_HEIGHT,
				}),
			),
		onEdit: (preset) => openEditor(preset),
		onDelete: deletePreset,
	});
}

/**
 * Редактор расстановки. Сохранение добавляет пресет или заменяет старый с тем же id.
 * @param {import('./core/preset.js').Preset} preset Копия для редактирования.
 */
function openEditor(preset) {
	disposeCurrent();
	if (!screen) return;
	screen.className = 'screen editor-screen';
	current = createEditor(screen, {
		preset,
		onSave: (next) => {
			const exists = presets.some((item) => item.id === next.id);
			const updated = exists
				? presets.map((item) => (item.id === next.id ? next : item))
				: [...presets, next];
			savePresets(updated);
			presets = updated;
			selectedId = next.id;
			showMenu();
		},
		onBack: showMenu,
	});
}

/** @param {import('./core/preset.js').Preset} preset */
function deletePreset(preset) {
	const updated = presets.filter((item) => item.id !== preset.id);
	try {
		savePresets(updated);
	} catch (error) {
		window.alert(error instanceof Error ? error.message : String(error));
		return;
	}
	presets = updated;
	if (selectedId === preset.id) selectedId = null;
	showMenu();
}

/**
 * Запуск боя с главного экрана: пресет становится настройками боя, дальше расчёт.
 * @param {import('./core/preset.js').Preset} preset
 * @param {number} seed
 */
function startPlay(preset, seed) {
	selectedId = preset.id;
	lastSeed = seed;
	const [left, right] = presetSideCounts(preset);
	const name = escapeHtml(preset.name);
	startCalculation(presetToBattleSetup(preset), seed, {
		summary: `Пресет «${name}» · поле ${preset.width}×${preset.height} · seed ${seed} · ${SIDE_ROLES[0]}: ${left} против ${SIDE_ROLES[1]}: ${right}`,
		note: `пресет «${name}»`,
	});
}

/**
 * Проигрыватель боя поверх экрана.
 * @param {import('./core/battle.js').BattleRecord} record
 * @param {{note?: string}} meta
 * @param {number} calcMs Время расчёта боя.
 */
function openBattle(record, meta, calcMs) {
	disposeCurrent();
	if (!screen) return;
	screen.className = 'screen battle-screen';
	current = mountBattle(screen, record, {
		sideNames: SIDE_ROLES,
		note: meta.note,
		calcMs,
		onExit: showMenu,
	});
}

/**
 * Следующий размер порции тиков, чтобы один кадр тратился примерно на CALC_FRAME_BUDGET_MS.
 * @param {number} batch
 * @param {number} elapsedMs
 * @returns {number}
 */
function nextBatch(batch, elapsedMs) {
	if (elapsedMs < CALC_FRAME_BUDGET_MS / 2) return Math.min(batch * 2, MAX_BATCH_TICKS);
	if (elapsedMs > CALC_FRAME_BUDGET_MS) return Math.max(1, Math.floor(batch / 2));
	return batch;
}

/**
 * Считает бой по кадрам и показывает прогресс в окне.
 * @param {import('./core/battle.js').BattleSetup} setup
 * @param {number} seed
 * @param {{summary: string, note?: string}} meta Строка для окна и подпись для проигрывателя.
 */
function startCalculation(setup, seed, meta) {
	const solver = createBattleSolver(setup, seed);
	/** @type {import('./core/battle.js').BattleRecord | null} */
	let record = null;
	let stopped = false;
	let batch = 1;
	/** Время самих вычислений: пауза между кадрами сюда не входит. */
	let calcMs = 0;

	/** @type {import('./ui/progress.js').ProgressWindow} */
	const windowView = createProgressWindow({
		summary: meta.summary,
		sideNames: SIDE_ROLES,
		onCancel: () => {
			stopped = true;
			windowView.dispose();
		},
		onContinue: () => {
			windowView.dispose();
			if (record) openBattle(record, meta, calcMs);
		},
	});

	const calcFrame = () => {
		if (stopped) return;
		const t0 = performance.now();
		const finished = solver.step(batch);
		const stepMs = performance.now() - t0;
		calcMs += stepMs;
		batch = nextBatch(batch, stepMs);
		windowView.setProgress({
			progress: solver.progress(),
			tick: solver.tick(),
			alive: solver.alive(),
		});
		if (finished) {
			const t1 = performance.now();
			record = solver.result();
			calcMs += performance.now() - t1;
			const { winner, tickCount } = record;
			const outcome = winner < 0 ? 'Ничья' : `Победа: ${SIDE_ROLES[winner]}`;
			const turns = Math.ceil(tickCount / TICKS_PER_TURN);
			windowView.showResult(`${outcome} · ходов: ${turns} · рассчитан за ${formatDuration(calcMs)}`);
		} else {
			requestAnimationFrame(calcFrame);
		}
	};
	requestAnimationFrame(calcFrame);
}

async function start() {
	screen = document.getElementById('screen');
	if (!screen) {
		throw new Error('Не найден элемент #screen в index.html');
	}
	// Спрайты юнитов, декор и небо нужны бою: все файлы грузятся на экране загрузки до первого экрана.
	const loading = createLoadingView(screen);
	/** Последний прогресс каждого набора: полоса считает их вместе. */
	const progress = { units: { done: 0, total: 0 }, decor: { done: 0, total: 0 }, sky: { done: 0, total: 0 } };
	/** @param {'units' | 'decor' | 'sky'} set */
	const reportProgress = (set) => ({ done, total, label }) => {
		progress[set] = { done, total };
		loading.setProgress(
			progress.units.done + progress.decor.done + progress.sky.done,
			progress.units.total + progress.decor.total + progress.sky.total,
			label,
		);
	};
	try {
		await Promise.all([
			loadUnitSprites(reportProgress('units')),
			loadDecorAssets(reportProgress('decor')),
			loadSky(reportProgress('sky')),
		]);
	} catch (error) {
		loading.showError(`Ошибка запуска: ${error instanceof Error ? error.message : String(error)}`);
		throw error;
	}
	loading.dispose();

	const bench = new URLSearchParams(window.location.search).get('bench');
	if (bench) {
		const perSide = Number(bench);
		const setup = presetToBattleSetup(createBenchPreset(perSide, 'bench'));
		const { record, note, simMs } = runBench(setup, DEFAULT_SEED, perSide);
		screen.classList.add('battle-screen');
		current = mountBattle(screen, record, { sideNames: SIDE_ROLES, note, calcMs: simMs });
		return;
	}

	console.info(`Fantasy Battle Simulator ${APP_VERSION}`);
	presets = loadPresets();
	showMenu();
}

lockBrowserGestures();
start().catch(showError);
