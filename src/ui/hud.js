/**
 * HUD поверх диорамы: статистика (FPS, время расчёта), управление, счёт живых и таймлайн.
 * Читает состояние из BattlePlayer, сам бой не считает.
 */

import { TICKS_PER_TURN } from '../core/battle.js';
import { SPEEDS } from '../core/playback.js';
import { formatDuration } from './format.js';

/** Как часто обновляется FPS, мс. Частое обновление дёргает цифру. */
const FPS_INTERVAL_MS = 500;

/**
 * @typedef {object} HudOptions
 * @property {import('../core/playback.js').BattlePlayer} player
 * @property {import('../core/battle.js').BattleRecord} record
 * @property {string} hash Хеш записи боя.
 * @property {[string, string]} sideNames Названия сторон.
 * @property {string} [note] Дополнительная строка (например, результат замера).
 * @property {number} [calcMs] Время расчёта боя в миллисекундах.
 * @property {() => void} [onExit] Вернуться на главный экран. Без него кнопки нет.
 * @property {() => void} [onResetView] Вернуть камеру к исходному виду. Без него кнопки нет.
 */

/**
 * @param {HTMLElement} container
 * @param {HudOptions} options
 * @returns {{update: (frame: import('../core/playback.js').Frame) => void, dispose: () => void}}
 */
export function createHud(container, options) {
	const { player, record, hash, sideNames, note, calcMs, onExit, onResetView } = options;

	const root = document.createElement('div');
	root.className = 'hud';
	root.innerHTML = `
		<div class="hud-stats">
			<div class="hud-row"><span>FPS</span><span class="hud-num hud-fps">--</span></div>
			${calcMs === undefined ? '' : `<div class="hud-row"><span>Расчёт</span><span class="hud-num">${formatDuration(calcMs)}</span></div>`}
		</div>
		<div class="hud-controls">
			<button type="button" data-action="pause" title="Пауза (Space)">❚❚</button>
			<button type="button" data-action="play" title="Играть (Space)">▶</button>
			${SPEEDS.map((s, i) => `<button type="button" data-speed="${i}">${s}x</button>`).join('')}
			<button type="button" data-action="restart" title="Проиграть заново">↺</button>
			${onResetView ? '<button type="button" data-action="reset-view" title="Вернуть исходный вид камеры">Вид</button>' : ''}
			${onExit ? '<button type="button" data-action="menu" title="Вернуться к настройкам боя">Меню</button>' : ''}
		</div>
		<div class="hud-status">
			<div class="hud-row"><span>${sideNames[0]}</span><span class="hud-num">0</span></div>
			<div class="hud-row"><span>${sideNames[1]}</span><span class="hud-num">0</span></div>
		</div>
		<div class="hud-timeline">
			<span class="hud-tick"></span>
			<input type="range" min="0" max="${record.tickCount / TICKS_PER_TURN}" step="0.001" value="0" />
		</div>
		<div class="hud-meta">
			<span>seed ${record.seed}</span>
			<span>hash ${hash}</span>
			${note ? `<span>${note}</span>` : ''}
		</div>
	`;
	container.appendChild(root);

	const fpsEl = root.querySelector('.hud-fps');
	const aliveEls = [...root.querySelectorAll('.hud-status .hud-num')];
	const slider = root.querySelector('input[type="range"]');
	const tickEl = root.querySelector('.hud-tick');
	const speedButtons = [...root.querySelectorAll('[data-speed]')];

	let sliderDragging = false;
	let lastStatusKey = '';
	let frames = 0;
	let fpsSince = performance.now();

	const onClick = (event) => {
		const button = event.target.closest('button');
		if (!button) return;
		if (button.dataset.action === 'pause') player.pause();
		else if (button.dataset.action === 'play') player.play();
		else if (button.dataset.action === 'restart') player.restart();
		else if (button.dataset.action === 'reset-view') onResetView?.();
		else if (button.dataset.action === 'menu') onExit?.();
		else if (button.dataset.speed !== undefined) player.setSpeed(Number(button.dataset.speed));
	};

	const onSliderInput = () => {
		player.seek(Number(slider.value) * TICKS_PER_TURN);
	};
	const onSliderDown = () => {
		sliderDragging = true;
	};
	const onSliderUp = () => {
		sliderDragging = false;
	};
	const onKey = (event) => {
		if (event.code === 'Space') {
			event.preventDefault();
			player.togglePlay();
		}
	};

	root.addEventListener('click', onClick);
	slider.addEventListener('input', onSliderInput);
	slider.addEventListener('pointerdown', onSliderDown);
	window.addEventListener('pointerup', onSliderUp);
	window.addEventListener('keydown', onKey);

	/**
	 * @param {import('../core/playback.js').Frame} frame
	 */
	const update = (frame) => {
		frames++;
		const now = performance.now();
		if (now - fpsSince >= FPS_INTERVAL_MS) {
			fpsEl.textContent = String(Math.round((frames * 1000) / (now - fpsSince)));
			frames = 0;
			fpsSince = now;
		}

		let alive0 = 0;
		let alive1 = 0;
		for (let u = 0; u < frame.alive.length; u++) {
			if (!frame.alive[u]) continue;
			// Деревья (нейтральная сторона) в счёт бойцов не входят.
			if (record.unitSides[u] === 0) alive0++;
			else if (record.unitSides[u] === 1) alive1++;
		}
		const statusKey = `${alive0}|${alive1}`;
		if (statusKey !== lastStatusKey) {
			lastStatusKey = statusKey;
			aliveEls[0].textContent = String(alive0);
			aliveEls[1].textContent = String(alive1);
		}

		if (!sliderDragging) {
			slider.value = String(player.time / TICKS_PER_TURN);
		}
		const turns = Math.ceil(record.tickCount / TICKS_PER_TURN);
		const turn =
			record.tickCount === 0
				? 0
				: frame.tick >= record.tickCount
					? turns
					: Math.floor(frame.tick / TICKS_PER_TURN) + 1;
		tickEl.textContent = `Ход ${turn} / ${turns}`;

		speedButtons.forEach((button, i) => {
			button.classList.toggle('active', i === player.speedIndex);
		});
		root.querySelector('[data-action="play"]').classList.toggle('active', player.playing);
		root.querySelector('[data-action="pause"]').classList.toggle('active', !player.playing);
	};

	const dispose = () => {
		root.removeEventListener('click', onClick);
		slider.removeEventListener('input', onSliderInput);
		slider.removeEventListener('pointerdown', onSliderDown);
		window.removeEventListener('pointerup', onSliderUp);
		window.removeEventListener('keydown', onKey);
		root.remove();
	};

	return { update, dispose };
}
