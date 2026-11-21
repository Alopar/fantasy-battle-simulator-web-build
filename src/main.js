import {createNavigationPool} from './core/navigation-pool.js';
import {createSquadOverlay} from './ui/squadOverlay.js';
/**
 * Точка входа. Экраны лежат стопкой: стартовый, библиотека армий,
 * редактор одной армии или подготовка боя из двух армий, затем проигрыватель. «Назад» снимает только верхний экран.
 * Расчёт идёт порциями под окном прогресса, после расчёта открывается проигрыватель в 3D-диораме.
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
import { initAudio, setMusicScene } from './audio/index.js';
import { createBattleAudio } from './audio/battle.js';
import { createDirtTimeline } from './core/dirt.js';
import { buildFlights, buildImpacts } from './core/vfx.js';
import { ARROW_EFFECTS, FIRE_ARROW_EFFECTS, FIREBALL_EFFECTS } from './data/projectiles.js';
import {
	createBenchPreset,
	presetSideCounts,
	presetToBattleSetup,
} from './core/preset.js';
import { addMessages, sideRole, t } from './i18n/index.js';
import { loadPresetConfig } from './data/presets.js';
import { loadObjectConfig, objectLocaleTables } from './data/objects.js';
import { loadUnitConfig, unitLocaleTables } from './data/units.js';
import { createScene, loadSky } from './ui/scene.js';
import { loadTerrainTextures } from './ui/terrainMaterial.js';
import { createCorpseSprites, createUnitSprites, loadUnitSprites } from './ui/sprites.js';
import { loadDecorAssets } from './ui/decorAssets.js';
import { createLoadingView } from './ui/loading.js';
import { createUnitShadows } from './ui/shadows.js';
import { createDirt } from './ui/dirt.js';
import { createProjectiles, loadProjectileSprites } from './ui/projectiles.js';
import { createVfx } from './ui/vfx.js';
import { createBuffParticles } from './ui/buffs.js';
import { createBurningParticles } from './ui/burning.js';
import { createBattleGlow } from './ui/glow.js';
import { createGlobalEffects } from './ui/globalEffects.js';
import { createTrails } from './ui/trails.js';
import { createHud } from './ui/hud.js';
import { createUnitDetails } from './ui/unitDetails.js';
import { lockBrowserGestures } from './ui/inputLock.js';
import { createMenu } from './ui/menu.js';
import { createArmy } from './core/army.js';
import { createStartScreen } from './ui/start.js';
import { fitStage } from './ui/stage.js';
import { createEditor } from './ui/editor.js';
import { createProgressWindow } from './ui/progress.js';
import { formatDuration } from './ui/format.js';
import { loadArmies, loadBattleArmyIds, newArmyId, saveArmies, saveBattleArmyIds } from './ui/storage.js';

const APP_VERSION = '0.2.0';

/** Сколько миллисекунд за кадр отдаём расчёту боя. Остальное время остаётся на отрисовку и ввод. */
const CALC_FRAME_BUDGET_MS = 12;
const MAX_BATCH_TICKS = 1 << 20;
const DEFAULT_SEED = 1337;

/** @type {HTMLElement | null} */
let screen = null;

/**
 * @typedef {object} ScreenEntry
 * @property {string} id
 * @property {HTMLElement} el
 * @property {{dispose: () => void}} view
 */

/** Стопка экранов. Нижние не уничтожаются, пока верхний их закрывает. */
/** @type {ScreenEntry[]} */
const stack = [];

/** @type {import('./core/preset.js').Preset[]} */
let presets = [];
/** Выбранная армия в библиотеке. */
let selectedId = null;
let selectedArmyIds = [null, null];

/** @param {unknown} error */
function showError(error) {
	const status = document.getElementById('loading-status');
	const message = error instanceof Error ? error.message : String(error);
	if (status) {
		status.textContent = t('error.startup', { message });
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
 * @param {{note?: string | (() => string), calcMs?: number, onExit?: () => void}} options
 * @returns {{dispose: () => void}}
 */
function mountBattle(container, record, options) {
	const { note, calcMs, onExit } = options;
	const player = new BattlePlayer(record);
	const view = createScene(container, { width: record.width, height: record.height }, { seed: record.seed, plants: record.plants });
	const dirt = createDirt(createDirtTimeline(record));
	view.scene.add(dirt.mesh);
	view.setDirtTexture(dirt.texture);
	const shadows = createUnitShadows(record.unitTypes);
	view.scene.add(shadows.mesh);
	const corpses = createCorpseSprites(player.corpses);
	view.scene.add(corpses.mesh);
	const sprites = createUnitSprites(record.unitTypes);
	view.scene.add(sprites.mesh);
	const glow = createBattleGlow(record);
	view.scene.add(glow.group);
	const burning = createBurningParticles(record.unitTypes.length);
	view.scene.add(burning.mesh);
	const buffs = createBuffParticles(record.unitTypes.length);
	view.scene.add(buffs.mesh);
	const globalEffects = createGlobalEffects(record, view.scene);
	const projectiles = createProjectiles(player.frame.projX.length, player.stuck);
	view.scene.add(projectiles.group);
	const flights = buildFlights(record, ARROW_EFFECTS, 0);
	const fireFlights = buildFlights(record, FIRE_ARROW_EFFECTS, 1);
	const fireballFlights = buildFlights(record, FIREBALL_EFFECTS, 2);
	const vfx = createVfx(buildImpacts(record), [flights, fireFlights, fireballFlights]);
	view.scene.add(vfx.group);
	const trails = createTrails(flights);
	view.scene.add(trails.group);
	const fireTrails = createTrails(fireFlights);
	const fireballTrails = createTrails(fireballFlights);
	view.scene.add(fireballTrails.group);
	view.scene.add(fireTrails.group);
	const squadOverlay=createSquadOverlay(container,record,player,view);
	const audio = createBattleAudio(record);
	const unitDetails = createUnitDetails(container, { player, record });
	const hud = createHud(container, {
		player,
		record,
		hash: battleHash(record),
		note,
		calcMs,
		onExit,
		onResetView: () => view.resetView(),
		onToggleGrid: () => view.toggleGrid(),
		gridVisible: view.gridVisible,
		onToggleSquads: record.squads?.length ? () => squadOverlay.toggle() : undefined,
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
		glow.update(frame, player.time);
		burning.update(frame, player.time, sprites.mesh);
		buffs.update(frame, player.time, sprites.mesh);
		globalEffects.update(player.time, view.camera);
		projectiles.update(frame);
		vfx.update(player.time);
		trails.update(player.time, view.camera);
		fireTrails.update(player.time, view.camera);
		fireballTrails.update(player.time, view.camera);
		hud.update(frame);
		unitDetails.update(frame);
		view.update(dt);
		audio.update(player, view.camera, now / 1000);
		squadOverlay.update(frame);
		frameId = requestAnimationFrame(loop);
	};
	frameId = requestAnimationFrame(loop);

	player.play();

	return {
		dispose() {
			cancelAnimationFrame(frameId);
			audio.dispose();
			squadOverlay.dispose();
			unitDetails.dispose();
			hud.dispose();
			dirt.dispose();
			shadows.dispose();
			corpses.dispose();
			sprites.dispose();
			glow.dispose();
			burning.dispose();
			buffs.dispose();
			globalEffects.dispose();
			projectiles.dispose();
			vfx.dispose();
			trails.dispose();
			fireTrails.dispose();
			fireballTrails.dispose();
			view.dispose();
		},
	};
}

/** Прячет экраны под верхним: они остаются в дереве и держат прокрутку, поля и выбор. */
function syncStack() {
	setMusicScene(stack.at(-1)?.id === 'battle' ? 'battle' : 'menu');
	for (let i = 0; i < stack.length; i++) {
		const covered = i < stack.length - 1;
		stack[i].el.classList.toggle('is-covered', covered);
		if (covered) stack[i].el.setAttribute('inert', '');
		else stack[i].el.removeAttribute('inert');
	}
}

/**
 * Кладёт экран поверх стопки. Экран с тем же id второй раз не открывается.
 * @param {string} id
 * @param {string} className
 * @param {(el: HTMLElement) => {dispose: () => void}} mount
 */
function pushScreen(id, className, mount) {
	if (!screen || stack.some((entry) => entry.id === id)) return;
	const el = document.createElement('div');
	el.className = `screen-layer ${className}`;
	el.dataset.screen = id;
	screen.appendChild(el);
	stack.push({ id, el, view: mount(el) });
	syncStack();
}

/** Запоминает выбранный пресет с живого экрана подготовки. */
function rememberMenu() {
	const entry = stack.find((item) => item.id === 'menu');
	if (!entry) return;
	const selected = entry.el.querySelector('.preset-item.selected');
	const id = selected instanceof HTMLElement ? selected.dataset.id : undefined;
	if (id && presets.some((preset) => preset.id === id)) selectedId = id;
}

/** Снимает верхний экран. Стартовый остаётся корнем стопки. */
function popScreen() {
	const top = stack.at(-1);
	if (!top || top.id === 'start') return;
	if (top.id === 'menu') rememberMenu();
	stack.pop();
	top.view.dispose();
	top.el.remove();
	syncStack();
}

/** @returns {Parameters<typeof createMenu>[1]} */
function menuOptions() {
	return {
		presets,
		selectedId,
		onBack: popScreen,
		selectedIds: selectedArmyIds,
		onChange: (ids) => { selectedArmyIds = ids; saveBattleArmyIds(ids); },
		onPlay: startPlay,
		onCreate: () =>
			openEditor(
				createArmy({
					id: newArmyId(),
					name: t('preset.numbered', { n: presets.length + 1 }),
				}),
			),
		onEdit: (preset) => openEditor(preset),
		onDelete: deletePreset,
		onReorder: (updated) => { saveArmies(updated); presets = updated; },
	};
}

/**
 * Заново собирает подготовку боя на её месте в стопке.
 * Стартовый экран под ней не трогается.
 */
function remountMenu(preferredId = null) {
	const index = stack.findIndex((entry) => entry.id === 'menu');
	if (index < 0) return;
	rememberMenu();
	if (preferredId !== null) selectedId = preferredId;
	const entry = stack[index];
	entry.view.dispose();
	entry.el.replaceChildren();
	entry.view = createMenu(entry.el, menuOptions());
	syncStack();
}

/** Стартовый экран: плашка, «Начать» и «Настройки». Корень стопки, назад с него нет. */
function showStart() {
	pushScreen('start', 'start-screen', (el) => createStartScreen(el, { onStart: showMenu }));
}

/** Библиотека армий поверх стартового экрана. */
function showMenu() {
	pushScreen('menu', 'menu-screen', (el) => createMenu(el, menuOptions()));
}

/**
 * Редактор армии. Сохранение добавляет армию или заменяет прежнюю с тем же id.
 * @param {import('./core/preset.js').Preset} preset Копия для редактирования.
 */
function openEditor(preset) {
	pushScreen('editor', 'editor-screen', (el) =>
		createEditor(el, {
			preset,
			onSave: (next) => {
				const exists = presets.some((item) => item.id === next.id);
				const updated = exists
					? presets.map((item) => (item.id === next.id ? next : item))
					: [...presets, next];
				saveArmies(updated);
				presets = updated;
				selectedId = next.id;
				popScreen();
				remountMenu(next.id);
			},
			onBack: popScreen,
		}),
	);
}

/** @param {import('./core/preset.js').Preset} preset */
function deletePreset(preset) {
	const updated = presets.filter((item) => item.id !== preset.id);
	try {
		saveArmies(updated);
	} catch (error) {
		window.alert(error instanceof Error ? error.message : String(error));
		return;
	}
	presets = updated;
	if (selectedId === preset.id) selectedId = null;
	remountMenu();
}

/**
 * Запуск расчёта временной расстановки, собранной из двух армий.
 * @param {import('./core/preset.js').Preset} preset
 * @param {number} seed
 */
function startPlay(preset, seed) {
	const [left, right] = presetSideCounts(preset);
	const name = preset.name;
	startCalculation(presetToBattleSetup(preset), seed, {
		details: { name, width: preset.width, height: preset.height, seed, initial: [left, right] },
		summary: () =>
			t('battle.summary', {
				name,
				width: preset.width,
				height: preset.height,
				seed,
				leftName: sideRole(0),
				left,
				rightName: sideRole(1),
				right,
			}),
		note: () => t('preset.note', { name }),
	});
}

/**
 * Проигрыватель боя поверх экрана.
 * @param {import('./core/battle.js').BattleRecord} record
 * @param {{note?: string}} meta
 * @param {number} calcMs Время расчёта боя.
 */
function openBattle(record, meta, calcMs) {
	pushScreen('battle', 'battle-screen', (el) =>
		mountBattle(el, record, {
			note: meta.note,
			calcMs,
			onExit: popScreen,
		}),
	);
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
 * @param {{summary: () => string, details?: import('./ui/progress.js').ProgressWindowOptions['details'], note?: string | (() => string)}} meta Параметры окна и подпись для проигрывателя.
 */
function startCalculation(setup, seed, meta) {
	const navigationPool = typeof Worker === 'function' ? createNavigationPool({size: 2}) : null;
 const solver = createBattleSolver(setup, seed,{navigationPool});
	/** @type {import('./core/battle.js').BattleRecord | null} */
	let record = null;
	let stopped = false;
	let batch = 1;
	/** Время самих вычислений: пауза между кадрами сюда не входит. */
	let calcMs = 0;

	/** @type {import('./ui/progress.js').ProgressWindow} */
	const windowView = createProgressWindow({
		summary: meta.summary,
		details: meta.details,
		onCancel: () => {
			stopped = true;
   navigationPool?.dispose();
			windowView.dispose();
		},
		onContinue: () => {
			windowView.dispose();
			if (record) openBattle(record, meta, calcMs);
		},
	});

	const calcFrame = async () => {
		if (stopped) return;
		const t0 = performance.now();
		const finished = navigationPool?await solver.stepAsync(batch):solver.step(batch);
  if(stopped)return;
		const stepMs = performance.now() - t0;
		calcMs += stepMs;
		batch = nextBatch(batch, stepMs);
		windowView.setProgress({
			progress: solver.progress(),
			tick: solver.tick(),
			alive: solver.alive(),
		});
		if (finished) {
   navigationPool?.dispose();
			const t1 = performance.now();
			record = solver.result();
			calcMs += performance.now() - t1;
			const { winner, tickCount } = record;
			const turns = Math.ceil(tickCount / TICKS_PER_TURN);
			windowView.showResult(() => {
				const outcome = winner < 0 ? t('battle.draw') : t('battle.victory', { side: sideRole(winner) });
				return t('battle.result', { outcome, turns, time: formatDuration(calcMs) });
			});
		} else {
			requestAnimationFrame(calcFrame);
		}
	};
	requestAnimationFrame(calcFrame);
}

async function start() {
	screen = document.getElementById('screen');
	if (!screen) {
		throw new Error(t('error.noScreen'));
	}
	// Конфиг юнитов, спрайты, декор и небо грузятся на экране загрузки до первого экрана.
	const loading = createLoadingView(screen);
	/** Последний прогресс каждого набора: полоса считает их вместе. */
	const progress = {
		config: { done: 0, total: 3 },
		units: { done: 0, total: 0 },
		decor: { done: 0, total: 0 },
		sky: { done: 0, total: 0 },
	};
	let label = t('load.units');
	const paintProgress = () => {
		loading.setProgress(
			progress.config.done + progress.units.done + progress.decor.done + progress.sky.done,
			progress.config.total + progress.units.total + progress.decor.total + progress.sky.total,
			label,
		);
	};
	/** @param {'units' | 'decor' | 'sky'} set */
	const reportProgress = (set) => ({ done, total, label: next }) => {
		progress[set] = { done, total };
		label = next;
		paintProgress();
	};
	try {
		paintProgress();
		await loadUnitConfig();
		progress.config.done = 1;
		label = t('load.objects');
		paintProgress();
		await loadObjectConfig();
		const texts = unitLocaleTables();
		const objectTexts = objectLocaleTables();
		addMessages('ru', texts.ru);
		addMessages('en', texts.en);
		addMessages('ru', objectTexts.ru);
		addMessages('en', objectTexts.en);
		progress.config.done = 2;
		label = t('load.presets');
		paintProgress();
		await loadPresetConfig();
		progress.config.done = 3;
		paintProgress();
		await Promise.all([
			loadUnitSprites(reportProgress('units')),
			loadDecorAssets(reportProgress('decor')),
			loadProjectileSprites(),
			loadTerrainTextures(),
			loadSky(reportProgress('sky')),
		]);
	} catch (error) {
		loading.showError(t('error.startup', { message: error instanceof Error ? error.message : String(error) }));
		throw error;
	}
	loading.dispose();

	const bench = new URLSearchParams(window.location.search).get('bench');
	if (bench) {
		const perSide = Number(bench);
		const setup = presetToBattleSetup(createBenchPreset(perSide, 'bench'));
		const { record, note, simMs } = runBench(setup, DEFAULT_SEED, perSide);
		pushScreen('battle', 'battle-screen', (el) => mountBattle(el, record, { note, calcMs: simMs }));
		return;
	}

	console.info(`Fantasy Battle Simulator ${APP_VERSION}`);
	presets = loadArmies();
	selectedArmyIds = loadBattleArmyIds();
	showStart();
}

lockBrowserGestures();
initAudio();
fitStage();
window.addEventListener('resize', fitStage);
start().catch(showError);
