/**
 * Главный экран: список пресетов расстановки. Здесь можно выбрать пресет,
 * создать, изменить или удалить его, а также запустить бой.
 * Проверку пресета делает core/preset.js, здесь только список и вывод ошибок.
 */

import { presetBattleError, presetSideCounts } from '../core/preset.js';
import { getBattleSeed } from './battleSettings.js';
import { bindLocale, sideRole, t } from '../i18n/index.js';
import { escapeHtml } from './format.js';
import { drawPresetThumbnail } from './presetView.js';
import { mountToolkit } from './toolkit/index.js';

/**
 * @typedef {import('../core/preset.js').Preset} Preset
 */

/**
 * @param {Preset} preset
 * @returns {string} Строка для карточки: размер, количество на каждой стороне и плотность деревьев.
 */
function presetSummary(preset) {
	const [left, right] = presetSideCounts(preset);
	return t('menu.summary', {
		width: preset.width,
		height: preset.height,
		leftName: sideRole(0),
		left,
		rightName: sideRole(1),
		right,
		density: preset.treeDensity,
	});
}

/**
 * @param {HTMLElement} container
 * @param {{
 *   presets: Preset[],
 *   selectedId: string | null,
 *   onBack?: () => void,
 *   onPlay: (preset: Preset, seed: number) => void,
 *   onCreate: () => void,
 *   onEdit: (preset: Preset) => void,
 *   onDelete: (preset: Preset) => void,
 * }} options
 * @returns {{dispose: () => void}}
 */
export function createMenu(container, options) {
	const { presets, selectedId, onBack, onPlay, onCreate, onEdit, onDelete } = options;

	const root = document.createElement('section');
	root.className = 'menu deployment-ui k-toolkit';

	const hasPresets = presets.length > 0;
	// Если выбранного пресета уже нет (удалили), выбираем первый в списке.
	const initialId = presets.some((preset) => preset.id === selectedId) ? selectedId : (presets[0]?.id ?? null);
	const listItems = presets
		.map(
			(preset) => `
			<li tabindex="0" role="option" aria-selected="${preset.id === initialId}" class="preset-item${preset.id === initialId ? ' selected' : ''}" data-id="${preset.id}">
				<canvas class="preset-thumb"></canvas>
				<div class="preset-info">
					<span class="preset-name">${escapeHtml(preset.name)}</span>
					<span class="preset-meta">${presetSummary(preset)}</span>
				</div>
			</li>`,
		)
		.join('');

	root.innerHTML = `
		<header class="deployment-header"><button type="button" class="k-btn" data-k-variant="none" data-action="back" data-i18n="menu.back" ${onBack ? '' : 'hidden'}></button><div class="deployment-heading"><span class="deployment-eyebrow" data-i18n="menu.warroom"></span><h2 class="menu-title" data-i18n="menu.title"></h2></div><button type="button" class="k-btn" data-k-variant="none" data-action="create" data-i18n="menu.create"></button></header>
		<div class="menu-layout">
			<aside class="presets-card"><div class="deployment-section-title"><span data-i18n="menu.presets"></span><span>${presets.length}</span></div>${hasPresets ? `<ul class="preset-list" role="listbox" data-i18n-aria-label="menu.presets">${listItems}</ul>` : '<p class="menu-empty" data-i18n="menu.empty"></p>'}</aside>
			<main class="preset-briefing" ${hasPresets ? '' : 'hidden'}>
				<div class="preset-briefing-header"><div><span class="deployment-eyebrow" data-i18n="menu.selectedBattle"></span><h3 class="selected-preset-name"></h3></div><span class="preset-map-size"></span></div>
				<div class="preset-preview-stage"><canvas class="preset-preview"></canvas><span class="preview-side preview-left" data-i18n="side.0"></span><span class="preview-side preview-right" data-i18n="side.1"></span></div>
				<div class="preset-army-stats"><div class="army-left"><span data-i18n="side.0"></span><strong class="preview-count-left"></strong></div><span class="deployment-versus">◆</span><div class="army-right"><span data-i18n="side.1"></span><strong class="preview-count-right"></strong></div><div class="preset-terrain"><span data-i18n="editor.trees"></span><strong class="preview-trees"></strong></div></div>
				<div class="preset-briefing-actions"><button type="button" class="k-btn" data-k-variant="none" data-action="edit" data-i18n="menu.edit"></button><button type="button" class="k-btn deployment-danger" data-k-variant="none" data-action="delete" data-i18n="menu.delete"></button><p class="menu-hint" data-i18n="menu.hint"></p></div>
			</main>
			<div class="preset-empty-scene" ${hasPresets ? 'hidden' : ''}><span class="deployment-sigil" aria-hidden="true">◇</span><p data-i18n="menu.empty"></p><button type="button" class="k-btn" data-k-variant="border-016" data-action="create" data-i18n="menu.create"></button></div>
		</div>
		<footer class="menu-footer"><p class="menu-error" role="alert"></p><button type="button" class="k-btn deployment-primary" data-k-variant="border-016" data-action="play" data-i18n="menu.play" ${hasPresets ? '' : 'disabled'}></button></footer>`;
	container.appendChild(root);
	const toolkit = mountToolkit(root);

	for (const canvas of root.querySelectorAll('.preset-thumb')) {
		const id = canvas.closest('.preset-item').dataset.id;
		const preset = presets.find((item) => item.id === id);
		drawPresetThumbnail(canvas, preset, { maxWidth: 160, maxHeight: 72 });
	}

	const errorEl = root.querySelector('.menu-error');
	let currentId = initialId;
	/** @type {null | 'choose' | 'validate'} */
	let errorMode = null;

	/** @param {string} id */
	const presetById = (id) => presets.find((preset) => preset.id === id) ?? null;

	const selectItem = (id) => {
		currentId = id;
		for (const item of root.querySelectorAll('.preset-item')) {
			item.classList.toggle('selected', item.dataset.id === id);
			item.setAttribute('aria-selected', String(item.dataset.id === id));
		}
		errorMode = null;
		errorEl.textContent = '';
		paintPreview();
	};

	const paintError = () => {
		if (errorMode === 'choose') {
			errorEl.textContent = t('menu.choose');
			return;
		}
		if (errorMode === 'validate') {
			const preset = currentId ? presetById(currentId) : null;
			errorEl.textContent = (preset ? presetBattleError(preset) : '') ?? '';
			return;
		}
		errorEl.textContent = '';
	};

	const paintPreview = () => {
		const preset = presetById(currentId);
		if (!preset) return;
		const [left, right] = presetSideCounts(preset);
		root.querySelector('.selected-preset-name').textContent = preset.name;
		root.querySelector('.preset-map-size').textContent = `${preset.width} × ${preset.height}`;
		root.querySelector('.preview-count-left').textContent = left;
		root.querySelector('.preview-count-right').textContent = right;
		root.querySelector('.preview-trees').textContent = `${preset.treeDensity}%`;
		drawPresetThumbnail(root.querySelector('.preset-preview'), preset, { maxWidth: 1120, maxHeight: 520, sprites: true });
	};

	const paintSummaries = () => {
		for (const item of root.querySelectorAll('.preset-item')) {
			const preset = presetById(item.dataset.id);
			const meta = item.querySelector('.preset-meta');
			if (preset && meta) meta.textContent = presetSummary(preset);
		}
	};

	const unsubscribe = bindLocale(root, () => {
		root.querySelector('.preset-list')?.setAttribute('aria-label', t('menu.presets'));
		paintSummaries();
		paintPreview();
		paintError();
	});

	const onClick = (event) => {
		const button = event.target.closest('button');
		if (button) {
			const action = button.dataset.action;
			if (action === 'back') return onBack?.();
			if (action === 'create') return onCreate();
			if (action === 'play') return play();
			const preset = presetById(currentId);
			if (!preset) return;
			if (action === 'edit') return onEdit(preset);
			if (action === 'delete') {
				if (window.confirm(t('menu.deleteConfirm', { name: preset.name }))) onDelete(preset);
			}
			return;
		}
		const item = event.target.closest('.preset-item');
		if (item) selectItem(item.dataset.id);
	};

	const play = () => {
		const preset = currentId ? presetById(currentId) : null;
		if (!preset) {
			errorMode = 'choose';
			paintError();
			return;
		}
		const seedValue = getBattleSeed();
		const error = presetBattleError(preset);
		if (error) {
			errorMode = 'validate';
			paintError();
			return;
		}
		errorMode = null;
		errorEl.textContent = '';
		onPlay(preset, seedValue);
	};

	const onKey = (event) => {
		const item = event.target.closest('.preset-item');
		if (!item) return;
		if (event.code === 'Enter' || event.code === 'Space') {
			event.preventDefault(); selectItem(item.dataset.id);
		} else if (event.code === 'ArrowDown' || event.code === 'ArrowUp') {
			event.preventDefault();
			const next = event.code === 'ArrowDown' ? item.nextElementSibling : item.previousElementSibling;
			if (next) { selectItem(next.dataset.id); next.focus(); }
		}
	};
	root.addEventListener('keydown', onKey);
	root.addEventListener('click', onClick);

	const dispose = () => {
		unsubscribe();
		toolkit.dispose();
		root.removeEventListener('keydown', onKey);
		root.removeEventListener('click', onClick);
		root.remove();
	};

	return { dispose };
}
