/**
 * Главный экран: список пресетов расстановки и seed. Здесь можно выбрать пресет,
 * создать, изменить или удалить его, а также запустить бой.
 * Проверку пресета и seed делают core/preset.js и core/rng.js, здесь только список и вывод ошибок.
 */

import { escapeHtml } from './format.js';
import { drawPresetThumbnail } from './presetView.js';
import { presetBattleError, presetSideCounts, SIDE_ROLES } from '../core/preset.js';
import { MAX_SEED, seedError } from '../core/rng.js';

/**
 * @typedef {import('../core/preset.js').Preset} Preset
 */

/**
 * Пустое поле даёт NaN, а не 0, чтобы не подставить незаметно нулевой seed.
 * @param {string} value
 * @returns {number}
 */
function toNumber(value) {
	return value.trim() === '' ? NaN : Number(value);
}

/**
 * Случайный seed из диапазона uint32 для кнопки «Случайный».
 * @returns {string}
 */
function randomSeed() {
	return String(crypto.getRandomValues(new Uint32Array(1))[0]);
}

/**
 * @param {Preset} preset
 * @returns {string} Строка для карточки: размер, количество на каждой стороне и плотность деревьев.
 */
function presetSummary(preset) {
	const [left, right] = presetSideCounts(preset);
	return `${preset.width}×${preset.height} · ${SIDE_ROLES[0]} ${left} · ${SIDE_ROLES[1]} ${right} · деревья ${preset.treeDensity}%`;
}

/**
 * @param {HTMLElement} container
 * @param {{
 *   presets: Preset[],
 *   selectedId: string | null,
 *   seed: number,
 *   onPlay: (preset: Preset, seed: number) => void,
 *   onCreate: () => void,
 *   onEdit: (preset: Preset) => void,
 *   onDelete: (preset: Preset) => void,
 * }} options
 * @returns {{dispose: () => void}}
 */
export function createMenu(container, options) {
	const { presets, selectedId, seed, onPlay, onCreate, onEdit, onDelete } = options;

	const root = document.createElement('section');
	root.className = 'menu';

	const hasPresets = presets.length > 0;
	// Если выбранного пресета уже нет (удалили), выбираем первый в списке.
	const initialId = presets.some((preset) => preset.id === selectedId) ? selectedId : (presets[0]?.id ?? null);
	const listItems = presets
		.map(
			(preset) => `
			<li class="preset-item${preset.id === initialId ? ' selected' : ''}" data-id="${preset.id}">
				<canvas class="preset-thumb"></canvas>
				<div class="preset-info">
					<span class="preset-name">${escapeHtml(preset.name)}</span>
					<span class="preset-meta">${presetSummary(preset)}</span>
				</div>
				<div class="preset-actions">
					<button type="button" class="btn small" data-action="edit">Изменить</button>
					<button type="button" class="btn small danger" data-action="delete">Удалить</button>
				</div>
			</li>`,
		)
		.join('');

	root.innerHTML = `
		<h2 class="menu-title">Бой</h2>
		<div class="menu-layout">
			<div class="menu-card presets-card">
				<div class="presets-head">
					<h3>Пресеты расстановки</h3>
					<button type="button" class="btn" data-action="create">Новый пресет</button>
				</div>
				<p class="menu-hint">Пресет хранит размер поля и расстановку. Левая половина поля — ${SIDE_ROLES[0].toLowerCase()}, правая — ${SIDE_ROLES[1].toLowerCase()}.</p>
				${hasPresets ? `<ul class="preset-list">${listItems}</ul>` : '<p class="menu-empty">Пресетов пока нет. Создайте расстановку, и её можно будет разыграть.</p>'}
			</div>
			<div class="menu-card">
				<h3>Генерация</h3>
				<label>Seed
					<div class="menu-row">
						<input name="seed" type="number" min="0" max="${MAX_SEED}" step="1" value="${seed}" />
						<button type="button" class="btn" data-action="random-seed">Случайный</button>
					</div>
				</label>
				<p class="menu-hint">Один и тот же пресет и seed дают один и тот же бой.</p>
			</div>
		</div>
		<div class="menu-footer">
			<p class="menu-error" role="alert"></p>
			<button type="button" class="btn primary" data-action="play" ${hasPresets ? '' : 'disabled'}>Разыграть бой</button>
		</div>`;
	container.appendChild(root);

	for (const canvas of root.querySelectorAll('.preset-thumb')) {
		const id = canvas.closest('.preset-item').dataset.id;
		const preset = presets.find((item) => item.id === id);
		drawPresetThumbnail(canvas, preset, { maxWidth: 160, maxHeight: 72 });
	}

	const errorEl = root.querySelector('.menu-error');
	const seedInput = root.querySelector('input[name="seed"]');
	let currentId = initialId;

	/** @param {string} id */
	const presetById = (id) => presets.find((preset) => preset.id === id) ?? null;

	const selectItem = (id) => {
		currentId = id;
		for (const item of root.querySelectorAll('.preset-item')) {
			item.classList.toggle('selected', item.dataset.id === id);
		}
		errorEl.textContent = '';
	};

	const onClick = (event) => {
		const button = event.target.closest('button');
		if (button) {
			const action = button.dataset.action;
			if (action === 'create') return onCreate();
			if (action === 'play') return play();
			if (action === 'random-seed') {
				seedInput.value = randomSeed();
				errorEl.textContent = '';
				return;
			}
			const item = button.closest('.preset-item');
			const preset = item ? presetById(item.dataset.id) : null;
			if (!preset) return;
			if (action === 'edit') return onEdit(preset);
			if (action === 'delete') {
				if (window.confirm(`Удалить пресет «${preset.name}»?`)) onDelete(preset);
			}
			return;
		}
		const item = event.target.closest('.preset-item');
		if (item) selectItem(item.dataset.id);
	};

	const play = () => {
		const preset = currentId ? presetById(currentId) : null;
		if (!preset) {
			errorEl.textContent = 'Выберите пресет';
			return;
		}
		const seed = toNumber(seedInput.value);
		const error = seedError(seed) ?? presetBattleError(preset);
		if (error) {
			errorEl.textContent = error;
			return;
		}
		errorEl.textContent = '';
		onPlay(preset, seed);
	};

	const onInput = () => {
		errorEl.textContent = '';
	};

	root.addEventListener('click', onClick);
	root.addEventListener('input', onInput);

	const dispose = () => {
		root.removeEventListener('click', onClick);
		root.removeEventListener('input', onInput);
		root.remove();
	};

	return { dispose };
}
