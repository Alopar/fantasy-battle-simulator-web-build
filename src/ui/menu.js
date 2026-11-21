/** Saved army library, opponent selection and battle launch. */

import { armyBattleError, armyCount, armyDeployment, composeArmies } from '../core/army.js';
import { bindLocale, t } from '../i18n/index.js';
import { getBattleSeed } from './battleSettings.js';
import { escapeHtml } from './format.js';
import { drawPresetThumbnail } from './presetView.js';
import { createComponent, mountToolkit } from './toolkit/index.js';

/**
 * @typedef {import('../core/preset.js').Preset} Preset
 */

/**
 * @param {Preset} preset
 * @returns {string} Строка для карточки армии: число юнитов.
 */
function presetSummary(preset) {
	return t('army.unitCount', { count: armyCount(preset) });
}

/**
 * @param {HTMLElement} container
 * @param {{
 *   presets: Preset[],
 *   selectedId: string | null,
 *   onBack?: () => void,
 *   selectedIds: (string | null)[],
 *   onChange: (ids: (string | null)[]) => void,
 *   onPlay: (preset: Preset, seed: number) => void,
 *   onCreate: () => void,
 *   onEdit: (preset: Preset) => void,
 *   onDelete: (preset: Preset) => void,
 *   onReorder: (presets: Preset[]) => void,
 * }} options
 * @returns {{dispose: () => void}}
 */
export function createMenu(container, options) {
	const { presets, selectedId, selectedIds = [], onChange, onPlay, onBack, onCreate, onEdit, onDelete, onReorder } = options;

	const root = document.createElement('section');
	root.className = 'menu deployment-ui k-toolkit';

	const hasPresets = presets.length > 0;
	// Если выбранного пресета уже нет (удалили), выбираем первый в списке.
	const initialId = presets.some((preset) => preset.id === selectedId) ? selectedId : (presets[0]?.id ?? null);
	const ids = [0, 1].map(side => presets.some(army => army.id === selectedIds[side]) ? selectedIds[side] : null);
	let activeSide = ids[0] && !ids[1] ? 1 : 0;
	const listItems = presets
		.map(
			(preset) => `
			<li draggable="false" tabindex="0" role="option" aria-selected="${preset.id === initialId}" class="preset-item${preset.id === initialId ? ' selected' : ''}" data-id="${escapeHtml(preset.id)}">
				<canvas class="preset-thumb"></canvas>
				<div class="preset-info">
					<span class="preset-name">${escapeHtml(preset.name)}</span>
					<span class="preset-meta">${presetSummary(preset)}</span>
				</div>
				<div class="preset-card-actions"><button type="button" data-action="edit" data-i18n-title="menu.edit" data-i18n-aria-label="menu.edit">✎</button><button type="button" class="deployment-danger" data-action="delete" data-i18n-title="menu.delete" data-i18n-aria-label="menu.delete"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 10v8m4-8v8"/></svg></button></div>
			</li>`,
		)
		.join('');

	root.innerHTML = `
		<header class="deployment-header"><button type="button" class="k-btn" data-k-variant="none" data-action="back" data-i18n="menu.back" ${onBack ? '' : 'hidden'}></button><div class="deployment-heading"><span class="deployment-eyebrow" data-i18n="menu.warroom"></span><h2 class="menu-title" data-i18n="menu.title"></h2></div></header>
		<div class="menu-layout">
			<aside class="presets-card"><div class="deployment-section-title"><span data-i18n="menu.presets"></span><span>${presets.length}</span></div><ul class="preset-list" data-i18n-aria-label="menu.presets">${listItems}<li class="preset-create-slot"><button type="button" data-action="create" data-i18n-aria-label="menu.create" data-i18n-title="menu.create">+</button></li></ul></aside>
			<main class="preset-briefing" ${hasPresets ? '' : 'hidden'}>
				<div class="battle-slots">${[0, 1].map(side => `<div class="battle-slot army-${side === 0 ? 'left' : 'right'}" data-side="${side}"><button type="button" class="battle-slot-select" data-action="side" data-side="${side}"><span class="deployment-eyebrow" data-i18n="side.${side}"></span><span class="battle-slot-card"><canvas class="battle-slot-thumb"></canvas><span class="preset-info"><span class="preset-name"></span><span class="preset-meta"></span></span></span></button><button type="button" class="battle-slot-remove" data-action="remove-side" data-side="${side}" data-i18n-title="army.removeSide" data-i18n-aria-label="army.removeSide">×</button></div>`).join('')}</div>
				<div class="preset-preview-stage"><span class="battle-preview-empty" data-i18n="army.chooseBoth"></span><canvas class="preset-preview"></canvas><span class="preview-side preview-left" data-i18n="side.0"></span><span class="preview-side preview-right" data-i18n="side.1"></span></div>
			</main>
			<div class="preset-empty-scene" ${hasPresets ? 'hidden' : ''}><span class="deployment-sigil" aria-hidden="true">◇</span><p data-i18n="menu.empty"></p></div>
		</div>
		<footer class="menu-footer"><p class="menu-error" role="alert"></p><button type="button" class="k-btn deployment-primary" data-k-id="button" data-k-variant="border-016" data-action="play" data-i18n="battle.calculate" ${hasPresets ? '' : 'disabled'}></button></footer>`;
	container.appendChild(root);
	const toolkit = mountToolkit(root);
 const armyList=root.querySelector('.preset-list'),scrollArea=document.createElement('div');scrollArea.className='army-library-scrollarea';armyList.replaceWith(scrollArea);scrollArea.append(armyList);
 const scrollFragment=createComponent('scroll'),scrollbar=scrollFragment.querySelector('.k-scroll');scrollbar.classList.add('army-library-scrollbar');scrollbar.setAttribute('aria-orientation','vertical');scrollbar.setAttribute('aria-label',t('menu.presets'));scrollbar.removeAttribute('data-k-i18n-label');scrollArea.append(scrollFragment);
 const scrollControl=toolkit.get(scrollbar);
 const syncArmyScroll=()=>{const max=Math.max(0,armyList.scrollHeight-armyList.clientHeight);scrollbar.hidden=max<=1;scrollControl.setScrollOptions({min:0,max,value:armyList.scrollTop,visibleRatio:armyList.scrollHeight?Math.min(1,armyList.clientHeight/armyList.scrollHeight):1});scrollControl.setState(max>1?'default':'disabled');};
 armyList.addEventListener('scroll',syncArmyScroll);scrollbar.addEventListener('k-change',()=>{armyList.scrollTop=Number(scrollControl.getValue());});
 const scrollResize=new ResizeObserver(syncArmyScroll);scrollResize.observe(armyList);syncArmyScroll();


	for (const canvas of root.querySelectorAll('.preset-thumb')) {
		const id = canvas.closest('.preset-item').dataset.id;
		const preset = presets.find((item) => item.id === id);
		drawPresetThumbnail(canvas, preset, { maxWidth: 160, maxHeight: 72 });
	}

	const errorEl = root.querySelector('.menu-error');

	/** @param {string} id */
	const presetById = (id) => presets.find((preset) => preset.id === id) ?? null;

	const selectItem = (id) => {
		for (const item of root.querySelectorAll('.preset-item')) {
			item.classList.toggle('selected', item.dataset.id === id);
			item.setAttribute('aria-selected', String(item.dataset.id === id));
		}
		errorEl.textContent = '';
		ids[activeSide] = id;
		onChange?.([...ids]);
		if (!ids[1 - activeSide]) activeSide = 1 - activeSide;
		paintPreview();
	};

	const paintError = () => {
		const chosen = ids.map(presetById);
		errorEl.textContent = chosen.every(Boolean) ? armyBattleError(...chosen) ?? '' : '';
	};

	const paintPreview = () => {
		const chosen = ids.map(presetById);
		for (const [side, slot] of [...root.querySelectorAll('.battle-slot')].entries()) {
			const army = chosen[side];
			slot.classList.toggle('active', activeSide === side);
			slot.querySelector('.battle-slot-select').setAttribute('aria-pressed', String(activeSide === side));
			slot.querySelector('.preset-name').textContent = army?.name ?? t('army.chooseSlot');
			slot.querySelector('.preset-meta').textContent = army ? presetSummary(army) : '';
			slot.querySelector('.preset-meta').hidden = !army;
			slot.querySelector('.battle-slot-remove').hidden = !army;
			const thumb = slot.querySelector('canvas');
			thumb.hidden = !army;
			if (army) drawPresetThumbnail(thumb, army, { maxWidth: 80, maxHeight: 64, side });
		}
		const error = armyBattleError(...chosen);
		toolkit.get(root.querySelector('[data-action="play"]')).setState(error ? 'disabled' : 'default');
		paintError();
		const canvas = root.querySelector('.preset-preview');
		const hasBoth = chosen.every(Boolean);
		const single = chosen.find(Boolean);
		canvas.hidden = !single;
		// Composition validates nonempty forces; empty armies still have a useful preview.
		const deployments = hasBoth ? chosen.map((army, side) => armyDeployment(army, side)) : [];
		const preview = hasBoth ? { ...chosen[0], kind: 'battle',
			units: deployments.flatMap(deployment => deployment.units),
			squads: deployments.flatMap(deployment => deployment.squads) } : single;
		canvas.classList.toggle('preview-mirrored', !hasBoth && !!chosen[1]);
		root.querySelector('.preview-left').hidden = !chosen[0];
		root.querySelector('.preview-right').hidden = !chosen[1];
		root.querySelector('.battle-preview-empty').hidden = !!single;
		if (preview) drawPresetThumbnail(canvas, preview, { maxWidth: 1400, maxHeight: 760, sprites: true, side: chosen[0] ? 0 : 1 });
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
		for (const button of root.querySelectorAll('[data-i18n-aria-label]')) button.setAttribute('aria-label', t(button.dataset.i18nAriaLabel));
		paintSummaries();
		paintPreview();
		paintError();
	});

	let closeDeleteDialog = null;
	const confirmDelete = (preset) => {
		if (closeDeleteDialog) return;
		const previousFocus = document.activeElement;
		const overlay = document.createElement('div');
		overlay.className = 'modal settings-modal army-delete-modal k-toolkit';
		overlay.innerHTML = `<section class="modal-window settings-window" role="dialog" aria-modal="true" aria-labelledby="army-delete-title" aria-describedby="army-delete-message"><h2 id="army-delete-title" data-i18n="menu.deleteTitle"></h2><p id="army-delete-message"></p><div class="modal-actions"><button type="button" class="k-btn" data-k-variant="border-016" data-dialog-action="cancel" data-i18n="progress.cancel"></button><button type="button" class="k-btn army-delete-confirm" data-k-variant="border-016" data-dialog-action="confirm" data-i18n="menu.delete"></button></div></section>`;
		(document.getElementById('app') ?? document.body).appendChild(overlay);
		const dialogToolkit = mountToolkit(overlay);
		const unsubscribeDialog = bindLocale(overlay, () => {
			overlay.querySelector('#army-delete-message').textContent = t('menu.deleteConfirm', { name: preset.name });
		});
		root.inert = true;
		const close = () => {
			unsubscribeDialog();
			dialogToolkit.dispose();
			overlay.remove();
			root.inert = false;
			closeDeleteDialog = null;
			if (previousFocus?.isConnected) previousFocus.focus();
		};
		closeDeleteDialog = close;
		overlay.addEventListener('click', event => {
			const action = event.target.closest('[data-dialog-action]')?.dataset.dialogAction;
			if (action === 'confirm') { close(); onDelete(preset); }
			else if (action === 'cancel' || event.target === overlay) close();
		});
		overlay.addEventListener('keydown', event => {
			event.stopImmediatePropagation();
			if (event.key === 'Escape') { event.preventDefault(); close(); }
			if (event.key === 'Tab') {
				const buttons = [...overlay.querySelectorAll('button')];
				const next = (buttons.indexOf(document.activeElement) + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
				event.preventDefault();
				buttons[next].focus();
			}
		});
		overlay.querySelector('[data-dialog-action="cancel"]').focus();
	};

	const onClick = (event) => {
		const button = event.target.closest('button');
		if (button) {
			const action = button.dataset.action;
			if (action === 'back') return onBack?.();
			if (action === 'create') return onCreate();
			if (action === 'play') return play();
			if (action === 'side') {
				activeSide = Number(button.dataset.side);
				paintPreview();
				return;
			}
			if (action === 'remove-side') {
				activeSide = Number(button.dataset.side);
				ids[activeSide] = null;
				onChange?.([...ids]);
				paintPreview();
				return;
			}
			const preset = presetById(button.closest('.preset-item')?.dataset.id);
			if (!preset) return;
			if (action === 'edit') return onEdit(preset);
			if (action === 'delete') {
				confirmDelete(preset);
			}
			return;
		}
		const item = event.target.closest('.preset-item');
		if (item) selectItem(item.dataset.id);
	};

	const play = () => {
		const chosen = ids.map(presetById);
		if (armyBattleError(...chosen)) { paintError(); return; }
		onPlay(composeArmies(...chosen), getBattleSeed());
	};

	const onKey = (event) => {
		if (event.target.closest('button')) return;
		const item = event.target.closest('.preset-item');
		if (!item) return;
		if (event.code === 'Enter' || event.code === 'Space') {
			event.preventDefault(); selectItem(item.dataset.id);
		} else if (event.code === 'ArrowDown' || event.code === 'ArrowUp') {
			event.preventDefault();
			const next = event.code === 'ArrowDown' ? item.nextElementSibling : item.previousElementSibling;
			if (next?.matches('.preset-item')) { selectItem(next.dataset.id); next.focus(); }
		}
	};
	const movePreset = (id, index) => {
		const from = presets.findIndex(preset => preset.id === id);
		if (from < 0 || index < 0 || index >= presets.length || from === index) return;
		const updated = [...presets];
		updated.splice(index, 0, updated.splice(from, 1)[0]);
		try { onReorder(updated); } catch (error) { errorEl.textContent = error.message; return; }
		presets.splice(0, presets.length, ...updated);
		const list = root.querySelector('.preset-list');
		for (const preset of presets) list.insertBefore([...list.querySelectorAll('.preset-item')].find(item => item.dataset.id === preset.id), list.lastElementChild);

	};
	let drag = null;
	let suppressClick = false;
	const clearDrag = () => {
		if (!drag) return;
		const previous = drag;
		drag = null;
		cancelAnimationFrame(previous.frame);
		previous.ghost?.remove();
		previous.item.classList.remove('dragging');
		root.classList.remove('army-reordering');
		// Do not reinsert a clicked card before the browser dispatches click.
		// Only an actual drag changes the temporary DOM order.
		if (previous.active) {
			const list = root.querySelector('.preset-list');
			for (const preset of presets) list.insertBefore([...list.querySelectorAll('.preset-item')].find(item => item.dataset.id === preset.id), list.lastElementChild);
		}
		if (root.hasPointerCapture(previous.pointerId)) root.releasePointerCapture(previous.pointerId);
	};
	const onPointerDown = event => {
		const item = event.target.closest('.preset-item');
		if (!item || event.target.closest('button') || event.button !== 0) return;
		drag = { item, pointerId:event.pointerId, x:event.clientX, y:event.clientY, active:false, index:presets.findIndex(preset => preset.id === item.dataset.id) };
	};
	const updateDrag = () => {
		if (!drag?.active) return;
		const list = root.querySelector('.preset-list');
		const bounds = list.getBoundingClientRect();
		const rootBounds = root.getBoundingClientRect();
		const scale = rootBounds.width / root.offsetWidth;
		drag.ghost.style.transform = `translate(${(drag.x - rootBounds.left - drag.offsetX) / scale}px, ${(drag.y - rootBounds.top - drag.offsetY) / scale}px) rotate(1deg)`;
		const edge = 48;
		if (drag.y < bounds.top + edge) list.scrollTop -= Math.min(14, (bounds.top + edge - drag.y) / scale / 4);
		else if (drag.y > bounds.bottom - edge) list.scrollTop += Math.min(14, (drag.y - bounds.bottom + edge) / scale / 4);
		const others = [...list.querySelectorAll('.preset-item')].filter(item => item !== drag.item);
		// Use layout positions, so an in-flight animation cannot move the threshold.
		const listY = bounds.top + list.clientTop * scale;
		const before = others.find(item => drag.y < listY + (item.offsetTop - list.scrollTop + item.offsetHeight / 2) * scale);
		const index = before ? others.indexOf(before) : others.length;
		if (index !== drag.index) {
			const positions = new Map(others.map(item => [item, item.getBoundingClientRect().top]));
			list.insertBefore(drag.item, before ?? list.lastElementChild);
			drag.index = index;
			if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
				for (const item of others) {
					const delta = (positions.get(item) - item.getBoundingClientRect().top) / scale;
					item.getAnimations().forEach(animation => animation.cancel());
					if (Math.abs(delta) > 1) item.animate([{ transform:`translateY(${delta}px)` }, { transform:'translateY(0)' }], { duration:180, easing:'cubic-bezier(.2,.8,.2,1)' });
				}
			}
		}
		drag.frame = requestAnimationFrame(updateDrag);
	};
	const onPointerMove = event => {
		if (!drag || event.pointerId !== drag.pointerId) return;
		if (!drag.active && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
		event.preventDefault();
		if (!drag.active) {
			root.setPointerCapture(event.pointerId);
			const rect = drag.item.getBoundingClientRect();
			const scale = root.getBoundingClientRect().width / root.offsetWidth;
			drag.offsetX = drag.x - rect.left;
			drag.offsetY = drag.y - rect.top;
			drag.ghost = drag.item.cloneNode(true);
			drag.ghost.classList.add('preset-drag-ghost');
			drag.ghost.removeAttribute('role');
			drag.ghost.removeAttribute('data-id');
			drag.ghost.setAttribute('aria-hidden', 'true');
			drag.ghost.inert = true;
			drag.ghost.style.width = `${rect.width / scale}px`;
			drag.ghost.style.height = `${rect.height / scale}px`;
			const originalCanvases = drag.item.querySelectorAll('canvas');
			drag.ghost.querySelectorAll('canvas').forEach((canvas, index) => {
				canvas.width = originalCanvases[index].width;
				canvas.height = originalCanvases[index].height;
				canvas.getContext('2d').drawImage(originalCanvases[index], 0, 0);
			});
			root.appendChild(drag.ghost);
			drag.item.classList.add('dragging');
			root.classList.add('army-reordering');
			drag.active = true;
			drag.frame = requestAnimationFrame(updateDrag);
		}
		drag.x = event.clientX;
		drag.y = event.clientY;
	};
	const onPointerUp = event => {
		if (!drag || event.pointerId !== drag.pointerId) return;
		const { item, index, active } = drag;
		const targetSlot = document.elementFromPoint(event.clientX, event.clientY)?.closest('.battle-slot');
		clearDrag();
		if (active) {
			suppressClick = true;
			if (targetSlot) { activeSide = Number(targetSlot.dataset.side); selectItem(item.dataset.id); }
			else movePreset(item.dataset.id, index);
			setTimeout(() => { suppressClick = false; }, 0);
		}
	};
	const blockDragClick = event => {
		if (suppressClick) { event.preventDefault(); event.stopImmediatePropagation(); }
	};
	const cancelDrag = event => { if (event.type !== 'keydown' || event.key === 'Escape') clearDrag(); };
	root.addEventListener('pointerdown', onPointerDown);
	root.addEventListener('pointermove', onPointerMove);
	root.addEventListener('pointerup', onPointerUp);
	root.addEventListener('pointercancel', cancelDrag);
	root.addEventListener('lostpointercapture', cancelDrag);
	root.addEventListener('keydown', cancelDrag);
	root.addEventListener('click', blockDragClick, true);

	root.addEventListener('keydown', onKey);
	root.addEventListener('click', onClick);

	const dispose = () => {
		clearDrag();
		root.removeEventListener('pointerdown', onPointerDown);
		root.removeEventListener('pointermove', onPointerMove);
		root.removeEventListener('pointerup', onPointerUp);
		root.removeEventListener('pointercancel', cancelDrag);
		root.removeEventListener('lostpointercapture', cancelDrag);
		root.removeEventListener('keydown', cancelDrag);
		root.removeEventListener('click', blockDragClick, true);
		closeDeleteDialog?.();
		unsubscribe();
		scrollResize.disconnect();
		toolkit.dispose();
		root.removeEventListener('keydown', onKey);
		root.removeEventListener('click', onClick);
		root.remove();
	};

	onChange?.([...ids]);
	return { dispose };
}
