import { bindLocale, getLocale, t } from '../i18n/index.js';
import { UNIT_TYPE_LIST, footprintOf } from '../data/units.js';
import { traitById } from '../data/traits.js';
import { EFFECT_LIST } from '../data/effects.js';
import { damageTypeById } from '../data/damageTypes.js';
import { escapeHtml } from './format.js';
import { mountToolkit } from './toolkit/index.js';
import { unitsInCell, createEffectHistory } from './unitDetailsModel.js';

let sequence = 0;
const symbols = ['◇', '○', '△', '□', '⬡'];
const esc = (value) => escapeHtml(String(value));
const localized = (text) => text?.[getLocale()] ?? text?.ru ?? '';
const spriteUrl = (type) => new URL(`../../assets/units/${encodeURIComponent(type.spriteSet ?? type.id)}/idle.png`, import.meta.url).href;

/** Pausing replay inspector with a glass backdrop. Keeps selected unit identities while playback advances or rewinds.
 * @param {HTMLElement} container
 * @param {{player:import('../core/playback.js').BattlePlayer,record:import('../core/battle.js').BattleRecord}} options
 */
export function createUnitDetails(container, { player, record }) {
	const panelId = `unit-details-${++sequence}`;
	const backdrop = document.createElement('div');
	backdrop.className = 'unit-backdrop';
	backdrop.setAttribute('aria-hidden', 'true');
	backdrop.hidden = true;
	container.appendChild(backdrop);
	const root = document.createElement('section');
	root.className = 'unit-window k-toolkit';
	root.hidden = true;
	root.setAttribute('role', 'dialog');
	root.setAttribute('aria-modal', 'true');
	root.setAttribute('aria-labelledby', `${panelId}-name`);
	root.innerHTML = `<button type="button" class="k-stepper-button unit-window-close" data-close tabindex="-1" data-i18n-title="settings.close" aria-label="${t('settings.close')}">×</button><div class="unit-tabs" role="tablist"></div><div class="unit-window-scrollarea"><div class="unit-window-body" id="${panelId}-body" role="tabpanel"></div><div class="unit-scrollbar k-scroll" data-k-id="scroll" role="scrollbar" tabindex="0" aria-label="${t('unitDetails.scroll')}" aria-controls="${panelId}-body" aria-orientation="vertical" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0" data-k-visible-ratio="1"><div class="k-scroll-track" data-k-part="track"><div class="k-scroll-thumb" data-k-part="thumb"></div></div></div></div>`;
	container.appendChild(root);
	const toolkit = mountToolkit(root);
	const tabs = root.querySelector('.unit-tabs');
	const body = root.querySelector('.unit-window-body');
	const scrollEl = root.querySelector('.unit-scrollbar');
	const scrollControl = toolkit.get(scrollEl);
	const syncScroll = () => {
		const max = Math.max(0, body.scrollHeight - body.clientHeight);
		scrollEl.hidden = max <= 1;
		body.parentElement.classList.toggle('is-scrollable', max > 1);
		scrollControl.setScrollOptions({ min:0, max, value:body.scrollTop, visibleRatio:body.scrollHeight ? Math.min(1, body.clientHeight / body.scrollHeight) : 1 });
		scrollControl.setState(max > 0 ? 'default' : 'disabled');
	};
	const onScrollChange = () => { body.scrollTop = Number(scrollControl.getValue()); };
	body.addEventListener('scroll', syncScroll);
	scrollEl.addEventListener('k-change', onScrollChange);
	const resize = new ResizeObserver(syncScroll);
	resize.observe(body);
	const effectsAt = createEffectHistory(record);
	let selected = -1;
	let units = [];
	let lastFrame = null;
	let lastTick = -1;
	let lastKey = '';

	const infoOverlay = document.createElement('div');
	infoOverlay.className = 'unit-info-overlay';
	infoOverlay.hidden = true;
	infoOverlay.innerHTML = `<section class="unit-info-dialog" role="dialog" aria-modal="true" aria-labelledby="${panelId}-info-title" aria-describedby="${panelId}-info-text"><button type="button" class="k-stepper-button" data-info-close tabindex="-1" aria-label="${t('settings.close')}">×</button><p class="unit-info-kind"></p><h3 id="${panelId}-info-title" class="unit-info-title"></h3><p id="${panelId}-info-text" class="unit-info-text"></p></section>`;
	root.appendChild(infoOverlay);
	let infoKey = null;
	const parentControls = [tabs, body.parentElement, root.querySelector('[data-close]')];
	function paintInfo() {
		if (!infoKey) return;
		const [kind, id] = infoKey.split(':');
		const spec = kind === 'trait' ? traitById(id) : kind === 'effect' ? EFFECT_LIST.find((effect) => effect.id === id) : null;
		infoOverlay.querySelector('.unit-info-kind').textContent = t(kind === 'effect' ? 'unitDetails.effect' : 'unitDetails.trait');
		infoOverlay.querySelector('.unit-info-title').textContent = spec ? localized(spec.name) : t(`unitDetails.${id}`);
		infoOverlay.querySelector('.unit-info-text').textContent = spec ? localized(spec.description) : t(`unitDetails.${id}Description`);
		infoOverlay.querySelector('[data-info-close]').setAttribute('aria-label', t('settings.close'));
	}
	function closeInfo() {
		infoKey = null;
		infoOverlay.hidden = true;
		for (const element of parentControls) element.inert = false;
		if (infoOverlay.contains(document.activeElement)) document.activeElement.blur();
	}
	function openInfo(key) {
		infoKey = key;
		paintInfo();
		infoOverlay.hidden = false;
		for (const element of parentControls) element.inert = true;
	}
	const badge = (name, description, index, extra = '', info = '') => `<button type="button" class="unit-badge" data-info="${esc(info)}" aria-haspopup="dialog" tabindex="-1"><span class="unit-symbol" aria-hidden="true">${symbols[index % symbols.length]}</span><span>${esc(name)}</span>${extra ? `<strong>${esc(extra)}</strong>` : ''}</button>`;
	const stat = (key, value, index) => `<div class="unit-stat"><span class="unit-symbol" aria-hidden="true">${symbols[index % symbols.length]}</span><span>${esc(t(`unitDetails.${key}`))}</span><strong>${esc(value)}</strong></div>`;
	const section = (key, content) => `<section class="unit-section" data-section="${key}"><h3>${esc(t(`unitDetails.${key}`))}</h3>${content}</section>`;
	const empty = () => `<p class="unit-empty">${esc(t('unitDetails.none'))}</p>`;

	function paintTabs() {
		tabs.hidden = units.length <= 1;
		tabs.setAttribute('aria-label', t('unitDetails.units'));
		tabs.innerHTML = units.map((u) => {
			const type = UNIT_TYPE_LIST[record.unitTypes[u]];
			const name = localized(type.name);
			return `<button type="button" role="tab" tabindex="-1" id="${panelId}-tab-${u}" aria-controls="${panelId}-body" aria-selected="${u === selected}" data-unit="${u}" title="${esc(name)}" aria-label="${esc(name)}"><img src="${esc(spriteUrl(type))}" alt="" draggable="false" /></button>`;
		}).join('');
		if (units.length > 1) body.setAttribute('aria-labelledby', `${panelId}-tab-${selected}`);
		else body.removeAttribute('aria-labelledby');
	}

	function paint(frame, force = false) {
		if (selected < 0 || root.hidden) return;
		const type = UNIT_TYPE_LIST[record.unitTypes[selected]];
		const alive = Boolean(frame.alive[selected]);
		const effects = alive ? effectsAt(selected, frame.tick) : [];
		const hp = alive ? Math.max(0, player.ws.hp[selected]) : 0;
		const key = `${selected}|${getLocale()}|${hp}|${alive}|${frame.mounted[selected]}|${JSON.stringify(effects)}`;
		if (!force && key === lastKey) return;
		lastKey = key;
		const traits = (type.traits ?? []).map((id, i) => {
			const trait = traitById(id);
			return badge(localized(trait.name), localized(trait.description), i, '', `trait:${id}`);
		});
		if (type.rider) traits.push(badge(t('unitDetails.rider'), '', traits.length, '', 'builtin:rider'));
		if (type.mount) traits.push(badge(t('unitDetails.mount'), '', traits.length, '', 'builtin:mount'));
		const effectBadges = effects.map(({ effect, value }, i) => {
			const spec = EFFECT_LIST[effect];
			return badge(localized(spec.name), localized(spec.description), i + 1, spec.value ? value : '', `effect:${spec.id}`);
		});
		const weapons = type.weapons.map((weapon, i) => {
			const damage = weapon.damageMin === weapon.damageMax ? weapon.damageMin : `${weapon.damageMin}–${weapon.damageMax}`;
			const grants = (weapon.effects ?? []).map((grant, j) => {
				const effect = EFFECT_LIST[grant.index];
				return badge(localized(effect.name), localized(effect.description), j, grant.amount ?? '', `effect:${effect.id}`);
			}).join('');
			return `<tr class="unit-weapon"><th scope="row" title="${esc(localized(weapon.description))}"><span class="unit-symbol" aria-hidden="true">${symbols[(i + 2) % symbols.length]}</span> ${esc(localized(weapon.name))}</th><td><b>${esc(damage)}</b> · ${esc(localized(damageTypeById(weapon.damageType).name))}</td><td title="${esc(t('unitDetails.cooldown', { turns: weapon.attackTurns }))}">${weapon.attackTurns}</td><td>${weapon.range ?? '—'}</td><td title="${esc(t('unitDetails.ammo'))}">${weapon.ammo ?? '—'}</td><td>${esc(t(`unitDetails.${weapon.kind}`))}</td><td>${grants ? `<div class="unit-badges">${grants}</div>` : '—'}</td></tr>`;
		}).join('');
		const weaponTable = weapons ? `<table class="unit-weapons-table"><colgroup><col class="weapon-col-name"><col class="weapon-col-damage"><col class="weapon-col-interval"><col class="weapon-col-range"><col class="weapon-col-ammo"><col class="weapon-col-kind"><col class="weapon-col-effects"></colgroup><thead><tr>${['weaponColumn','damage','interval','range','ammoColumn','kind','effects'].map((key) => `<th scope="col">${esc(t(`unitDetails.${key}`))}</th>`).join('')}</tr></thead><tbody>${weapons}</tbody></table>` : empty();
		const scroll = body.scrollTop;
		body.innerHTML = `<div class="unit-overview"><div class="unit-portrait"><img src="${esc(spriteUrl(type))}" alt="${esc(localized(type.name))}" draggable="false" /></div><div class="unit-overview-data"><h3 class="unit-name" id="${panelId}-name">${esc(localized(type.name))}</h3><div class="unit-core-stats">${stat('hp', `${hp} / ${type.hp}`, 0)}${stat('armor', type.armor, 1)}${stat('volume', type.volume, 2)}${stat('footprint', `${footprintOf(type)} × ${footprintOf(type)}`, 3)}</div></div></div>${section('traits', traits.length ? `<div class="unit-badges">${traits.join('')}</div>` : empty())}${section('effects', effectBadges.length ? `<div class="unit-badges unit-active-effects">${effectBadges.join('')}</div>` : empty())}${section('weapons', weaponTable)}${section('description', `<p class="unit-description">${esc(localized(type.description))}</p>`)}`;
		body.scrollTop = scroll;
		syncScroll();
	}

	let releasePause = null;
	function close() {
		closeInfo();
		root.hidden = true; backdrop.hidden = true; selected = -1; units = []; lastKey = '';
		if (root.contains(document.activeElement)) document.activeElement.blur();
		releasePause?.();
		releasePause = null;
	}
	function selectCell(cell) {
		closeInfo();
		const frame = player.getFrame();
		lastFrame = frame;
		units = unitsInCell(record, frame, player.mountNow, cell);
		if (!units.length) { close(); return; }
		selected = units[0];
		releasePause ??= player.acquirePause();
		root.hidden = false;
		backdrop.hidden = false;
		body.scrollTop = 0;
		paintTabs();
		paint(frame, true);
	}
	const onCell = (event) => selectCell(event.detail);
	const onClick = (event) => {
		if (event.target === infoOverlay) { closeInfo(); return; }
		const button = event.target.closest('button');
		if (!button) return;
		button.blur();
		if (button.hasAttribute('data-info-close')) { closeInfo(); return; }
		if (button.dataset.info) { openInfo(button.dataset.info); return; }
		if (button.hasAttribute('data-close')) { close(); return; }
		if (!button.hasAttribute('data-unit')) return;
		selected = Number(button.dataset.unit);
		body.scrollTop = 0;
		paintTabs();
		paint(player.getFrame(), true);
	};
	const keepCameraFocus = (event) => {
		if (event.target.closest('button')) event.preventDefault();
	};
	const onKey = (event) => {
		if (root.hidden || document.querySelector('.settings-modal')) return;
		if (event.code === 'Escape') { if (infoKey) closeInfo(); else close(); event.preventDefault(); event.stopImmediatePropagation(); return; }
		if (event.code === 'Tab') { event.preventDefault(); event.stopImmediatePropagation(); (infoKey ? infoOverlay.querySelector('[data-info-close]') : scrollEl).focus({ preventScroll:true }); return; }
		// Native/custom controls receive their keys; background camera and playback do not.
		if (!root.contains(event.target)) { event.preventDefault(); event.stopImmediatePropagation(); }
	};
	const unsubscribe = bindLocale(root, () => {
		root.querySelector('[data-close]').setAttribute('aria-label', t('settings.close'));
		scrollEl.setAttribute('aria-label', t('unitDetails.scroll'));
		paintInfo();
		if (selected >= 0) { paintTabs(); paint(lastFrame ?? player.getFrame(), true); }
	});
	const containKeys = (event) => event.stopPropagation();
	root.addEventListener('keydown', containKeys);
	backdrop.addEventListener('click', close);
	root.addEventListener('mousedown', keepCameraFocus);
	root.addEventListener('click', onClick);
	container.addEventListener('battle-cell-select', onCell);
	window.addEventListener('keydown', onKey, true);
	return {
		selectCell,
		update(frame) {
			lastFrame = frame;
			if (root.hidden || lastTick === frame.tick) return;
			lastTick = frame.tick;
			paint(frame);
		},
		dispose() {
			close();
			unsubscribe(); resize.disconnect();
			body.removeEventListener('scroll', syncScroll);
			scrollEl.removeEventListener('k-change', onScrollChange);
			toolkit.dispose();
			root.removeEventListener('keydown', containKeys);
			backdrop.removeEventListener('click', close);
			root.removeEventListener('mousedown', keepCameraFocus);
			root.removeEventListener('click', onClick);
			container.removeEventListener('battle-cell-select', onCell);
			window.removeEventListener('keydown', onKey, true);
			root.remove();
			backdrop.remove();
		},
	};
}
