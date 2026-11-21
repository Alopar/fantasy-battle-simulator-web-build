import {battlefieldEffectById} from '../data/battlefield-effects.js';
import { statById } from '../data/stats.js';
import { bindLocale, getLocale, t } from '../i18n/index.js';
import { UNIT_TYPE_LIST, footprintOf } from '../data/units.js';
import { traitById } from '../data/traits.js';
import { EFFECT_LIST, PERMANENT_EFFECT, SYSTEM_DAMAGE_MODIFIER } from '../data/effects.js';
import { weaponTypeById } from '../data/weaponTypes.js';
import { spellById, magicSchoolById, magicDirectionById } from '../data/spells.js';
import { weaponById } from '../data/weapons.js';
import { damageTypeById, DAMAGE_TYPE_LIST, DAMAGE_GROUP_LIST } from '../data/damageTypes.js';
import { combineDamageModifiers, damageDefenses } from '../core/damage.js';
import { escapeHtml } from './format.js';
import { mountToolkit } from './toolkit/index.js';
import { unitsInCell, createEffectHistory } from './unitDetailsModel.js';

let sequence = 0;
const SECTION_SETTINGS_KEY = 'fantasy-battle-simulator.unit-details.sections.v1';
const SECTION_KEYS = ['damageDefenses', 'traits', 'effects', 'weapons', 'spells', 'description'];
const sectionSettings = {};
try {
	const saved = JSON.parse(localStorage.getItem(SECTION_SETTINGS_KEY) ?? '{}');
	for (const key of SECTION_KEYS) if (typeof saved?.[key] === 'boolean') sectionSettings[key] = saved[key];
} catch { /* Corrupt or unavailable storage falls back to expanded sections. */ }
const symbols = ['◇', '○', '△', '□', '⬡'];
const esc = (value) => escapeHtml(String(value));
const localized = (text) => text?.[getLocale()] ?? text?.ru ?? '';
const spriteUrl = (type) => new URL(`../../assets/units/${encodeURIComponent(type.spriteSet ?? type.id)}/idle.png`, import.meta.url).href;
const damageIcon = (type, className = '', category = 'types') => `<span class="unit-damage-icon ${className}" style="--damage-icon:url('${esc(new URL(`../../assets/ui/damage-pictograms/${category}/${encodeURIComponent(type.id)}.png`, import.meta.url).href)}')" aria-hidden="true"></span>`;
const weaponIcon = (weapon, className = '') => `<span class="unit-weapon-type-icon ${className}" aria-hidden="true" style="--weapon-icon:url('${esc(new URL(`../../${weaponTypeById(weapon.type).icon}`, import.meta.url).href)}')"></span>`;
const spellIcon = (spell, detail = false) => pictograms.has(`spell:${spell.id}`)
 ? pictogram(`spell:${spell.id}`, detail ? 'unit-info-icon' : 'unit-badge-icon')
 : spell.summonUnit
 ? `<img class="${detail ? 'unit-info-icon' : 'unit-badge-icon'}" src="${esc(spriteUrl(UNIT_TYPE_LIST.find(type => type.id === spell.summonUnit)))}" alt="" aria-hidden="true" />`
 : spell.effect && pictograms.has(`effect:${spell.effect}`) ? pictogram(`effect:${spell.effect}`, detail ? 'unit-info-icon' : 'unit-badge-icon')
 : damageIcon(damageTypeById(spell.damageType ?? spell.protectionType ?? battlefieldEffectById(spell.battlefieldEffects[0]).damageType), detail ? 'unit-damage-info-icon' : '');
const spellFacts = spell => {
 const row = (key, value) => `<div><dt>${esc(t(`unitDetails.${key}`))}</dt><dd>${esc(value)}</dd></div>`;
 if (spell.battlefieldEffects) return `<dl class="unit-weapon-facts">${row('tier', spell.tier)}${row('school', localized(magicSchoolById(spell.school).name))}${row('direction', localized(magicDirectionById(spell.direction).name))}${row('targeting', t('unitDetails.targeting.battlefield'))}${row('castTime', t('unitDetails.castTicks', {ticks:[0,2,4,8][spell.tier]}))}</dl>${spell.battlefieldEffects.map(id => {
  const effect = battlefieldEffectById(id);
  return `<h4>${esc(localized(effect.name))}</h4><p>${esc(localized(effect.description))}</p><dl class="unit-weapon-facts">${row('damage', `${effect.damageMin}–${effect.damageMax}`)}${row('damageType', localized(damageTypeById(effect.damageType).name))}${row('duration', effect.duration ?? t(effect.lifetime === 'source' ? 'unitDetails.untilCasterDeath' : 'unitDetails.untilBattleEnd'))}</dl>`;
 }).join('')}`;

 return `<dl class="unit-weapon-facts">${row('tier', `${spell.tier} · ${t(`unitDetails.tier${spell.tier}`)}`)}${row('school', localized(magicSchoolById(spell.school).name))}${row('direction', localized(magicDirectionById(spell.direction).name))}${row('targeting', t(`unitDetails.targeting.${spell.targetSide === 'ally' ? 'ally' : spell.targeting}`))}${spell.summonUnit ? row('summonedUnit', localized(UNIT_TYPE_LIST.find(type => type.id === spell.summonUnit).name)) : spell.targetSide === 'ally' ? row('protection', t('unitDetails.immunity')) + row('duration', spell.duration === undefined ? t('unitDetails.indefinite') : t('unitDetails.effectTurns', {turns:spell.duration})) : row('damage', spell.targeting === 'battlefield' && spell.duration === undefined ? t('unitDetails.periodicDamage', {damage:spell.damageMin}) : spell.duration !== undefined ? t('unitDetails.burningDamage', {damage:spell.damageMin, turns:spell.duration}) : `${spell.damageMin}–${spell.damageMax} × ${spell.projectileCount}`)}${spell.targeting === 'battlefield' ? row('duration', spell.duration === undefined ? t('unitDetails.untilCasterDeath') : t('unitDetails.effectTurns', {turns:spell.duration})) : ''}${spell.summonUnit ? '' : row('damageType', localized(damageTypeById(spell.damageType ?? spell.protectionType).name))}${row('range', spell.targeting === 'battlefield' ? t('unitDetails.targeting.battlefield') : spell.range)}${['projectile_cell', 'enchant_area'].includes(spell.handler) ? row('areaCells', spell.areaCells ?? 1) : ''}${row('castTime', t('unitDetails.castTicks', {ticks:[0,2,4,8][spell.tier]}))}</dl>`;
};
const statIcon = (spec, extra = '') => `<span class="unit-symbol unit-stat-icon ${extra}" style="--unit-stat-icon:url('${esc(new URL(`../../${spec.icon}`, import.meta.url).href)}')" aria-hidden="true"></span>`;
const pictograms = new Map([
	...['fire_arrows', 'fireball', 'summon_fire_elemental', 'mass_fire_protection'].map(id => [`spell:${id}`, new URL(`../../assets/ui/spells/${id}.webp`, import.meta.url).href]),
	...['fast', 'slow', 'pushing', 'juggernaut', 'pyromancy_adept', 'pyromancy_master', 'pyromancy_magister'].map(id => [`trait:${id}`, new URL(`../../assets/ui/traits/${id}.webp`, import.meta.url).href]),
	['effect:fire_protection', new URL('../../assets/ui/effects/fire_protection.webp', import.meta.url).href],
	['effect:burning', new URL('../../assets/ui/effects/burning.webp', import.meta.url).href],
	['effect:poison', new URL('../../assets/ui/effects/poison.webp', import.meta.url).href],
]);
const placeholderUrl = new URL('../../assets/ui/pictogram-placeholder.svg', import.meta.url).href;
const pictogram = (info, className = 'unit-badge-icon') => {
	const url = pictograms.get(info) ?? placeholderUrl;
	return `<img class="${className}" data-pictogram src="${esc(url)}" alt="" aria-hidden="true" width="48" height="48" draggable="false" />`;
};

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
	// Image errors do not bubble; capture covers badges and the nested description dialog.
	const onPictogramError = (event) => {
		const image = event.target;
		if (image instanceof HTMLImageElement && image.hasAttribute('data-pictogram') && image.src !== placeholderUrl) {
			image.src = placeholderUrl;
		}
	};
	root.addEventListener('error', onPictogramError, true);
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
	infoOverlay.innerHTML = `<section class="unit-info-dialog" role="dialog" aria-modal="true" aria-labelledby="${panelId}-info-title" aria-describedby="${panelId}-info-text"><button type="button" class="k-stepper-button" data-info-close tabindex="-1" aria-label="${t('settings.close')}">×</button><header class="unit-info-header"><p class="unit-info-kind"></p></header><div class="unit-info-content"><div class="unit-info-art" hidden></div><div class="unit-info-copy"><h3 id="${panelId}-info-title" class="unit-info-title"></h3><p id="${panelId}-info-text" class="unit-info-text"></p><div class="unit-info-details" hidden></div></div></div></section>`;
	root.appendChild(infoOverlay);
	let infoKey = null;
	const parentControls = [tabs, body.parentElement, root.querySelector('[data-close]')];
	function paintInfo() {
		if (!infoKey) return;
		const [kind, id] = infoKey.split(':');
		const spell = kind === 'spell' ? spellById(id) : null;
		const weapon = kind === 'weapon' ? weaponById(id) : null;
		const damageType = kind === 'damage' ? damageTypeById(id) : null;
		const statSpec = kind === 'stat' ? statById(id) : null;
		const art = infoOverlay.querySelector('.unit-info-art');
		art.innerHTML = spell ? spellIcon(spell, true) : statSpec ? statIcon(statSpec, 'unit-stat-info-icon') : weapon ? weaponIcon(weapon, 'unit-weapon-info-icon') : damageType ? damageIcon(damageType, 'unit-damage-info-icon') : pictogram(infoKey, 'unit-info-icon');
		art.style.color = spell && !spell.summonUnit ? damageTypeById(spell.damageType ?? spell.protectionType ?? battlefieldEffectById(spell.battlefieldEffects[0]).damageType).color : damageType?.color ?? '';
		art.hidden = false;
		const spec = spell ?? statSpec ?? weapon ?? damageType ?? (kind === 'trait' ? traitById(id) : kind === 'effect' ? EFFECT_LIST.find((effect) => effect.id === id) : null);
		infoOverlay.querySelector('.unit-info-kind').textContent = t(spell ? 'unitDetails.spell' : statSpec ? 'unitDetails.stat' : weapon ? 'unitDetails.weaponColumn' : damageType ? 'unitDetails.damageType' : kind === 'effect' ? 'unitDetails.effect' : 'unitDetails.trait');
		infoOverlay.querySelector('.unit-info-title').textContent = spec ? localized(spec.name) : t(`unitDetails.${id}`);
		infoOverlay.querySelector('.unit-info-text').textContent = spec ? localized(spec.description) : t(`unitDetails.${id}Description`);
		const details = infoOverlay.querySelector('.unit-info-details');
		details.hidden = !weapon && !spell;
		details.innerHTML = '';
		if (weapon) {
			const damage = damageTypeById(weapon.damageType);
			const row = (key, value) => `<div><dt>${esc(t(`unitDetails.${key}`))}</dt><dd>${value}</dd></div>`;
			const grants = (weapon.effects ?? []).map(grant => {
				const effect = EFFECT_LIST[grant.index];
				return `<li><strong>${esc(localized(effect.name))}${grant.amount === undefined ? '' : `: ${grant.amount}`}</strong><p>${esc(localized(effect.description))}</p></li>`;
			}).join('');
			details.innerHTML = `<dl class="unit-weapon-facts">${row('weaponType', esc(localized(weaponTypeById(weapon.type).name)))}${row('kind', esc(t(`unitDetails.${weapon.kind}`)))}${row('damage', `${weapon.damageMin === weapon.damageMax ? weapon.damageMin : `${weapon.damageMin}–${weapon.damageMax}`}`)}${row('damageType', `<span class="unit-weapon-damage" style="color:${esc(damage.color)}">${damageIcon(damage)}${esc(localized(damage.name))}</span>`)}${row('interval', esc(t('unitDetails.cooldown', { turns:weapon.attackTurns })))}${weapon.kind === 'ranged' ? row('range', esc(weapon.range)) + row('ammoColumn', esc(weapon.ammo)) : weapon.kind === 'breath' ? row('range', esc(weapon.range)) + row('angle', `${weapon.angle}°`) : ''}</dl><h4>${esc(t('unitDetails.effects'))}</h4>${grants ? `<ul class="unit-weapon-grants">${grants}</ul>` : `<p class="unit-empty">${esc(t('unitDetails.none'))}</p>`}`;
		}
		if (spell) details.innerHTML = spellFacts(spell);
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
	const badge = (name, description, index, extra = '', info = '') => `<button type="button" class="unit-badge unit-badge-illustrated" data-info="${esc(info)}" data-tooltip="${esc(description || name)}" aria-haspopup="dialog" tabindex="-1">${pictogram(info)}<span class="unit-badge-name">${esc(name)}</span>${extra !== '' ? `<strong>${esc(extra)}</strong>` : ''}</button>`;
	const stat = (key, value) => {
		const spec = statById(key);
		return `<button type="button" class="unit-stat" data-info="stat:${key}" aria-haspopup="dialog" tabindex="-1" data-tooltip="${esc(localized(spec.description))}">${statIcon(spec)}<span>${esc(localized(spec.name))}</span><strong>${esc(value)}</strong></button>`;
	};
	const section = (key, content) => `<details class="unit-section" data-section="${key}"${sectionSettings[key] === false ? '' : ' open'}><summary><h3>${esc(t(`unitDetails.${key}`))}</h3></summary><div class="unit-section-content">${content}</div></details>`;
	const onSectionToggle = (event) => {
		const element = event.target;
		if (!(element instanceof HTMLDetailsElement) || !body.contains(element) || !SECTION_KEYS.includes(element.dataset.section)) return;
		sectionSettings[element.dataset.section] = element.open;
		try { localStorage.setItem(SECTION_SETTINGS_KEY, JSON.stringify(sectionSettings)); } catch { /* Keep session preferences when storage is unavailable. */ }
		syncScroll();
	};
	body.addEventListener('toggle', onSectionToggle, true);
	const empty = () => `<p class="unit-empty">${esc(t('unitDetails.none'))}</p>`;

	function healthBar(unit) {
		return `<span class="unit-health" data-health-unit="${unit}" role="meter" aria-label="${esc(localized(statById('hp').name))}" aria-valuemin="0" aria-valuemax="${UNIT_TYPE_LIST[record.unitTypes[unit]].hp}"><span class="unit-health-fill"></span></span>`;
	}
	function paintHealth(frame) {
		for (const bar of root.querySelectorAll('[data-health-unit]')) {
			const unit = Number(bar.dataset.healthUnit), max = UNIT_TYPE_LIST[record.unitTypes[unit]].hp;
			const hp = frame.alive[unit] ? Math.max(0, Math.min(max, frame.hp[unit])) : 0;
			bar.setAttribute('aria-valuenow', String(hp));
			bar.firstElementChild.style.width = `${hp / max * 100}%`;
		}
	}
	function paintTabs() {
		tabs.hidden = units.length <= 1;
		tabs.setAttribute('aria-label', t('unitDetails.units'));
		tabs.innerHTML = units.map((u) => {
			const type = UNIT_TYPE_LIST[record.unitTypes[u]];
			const name = localized(type.name);
			return `<button type="button" role="tab" tabindex="-1" id="${panelId}-tab-${u}" aria-controls="${panelId}-body" aria-selected="${u === selected}" data-unit="${u}" data-tooltip="${esc(name)}" aria-label="${esc(name)}"><img src="${esc(spriteUrl(type))}" alt="" draggable="false" />${healthBar(u)}</button>`;
		}).join('');
		if (units.length > 1) body.setAttribute('aria-labelledby', `${panelId}-tab-${selected}`);
		else body.removeAttribute('aria-labelledby');
	}

	function paint(frame, force = false) {
		if (selected < 0 || root.hidden) return;
		paintHealth(frame);
		const type = UNIT_TYPE_LIST[record.unitTypes[selected]];
		const alive = Boolean(frame.alive[selected]);
		const effects = alive ? effectsAt(selected, frame.tick + frame.fraction) : [];
		const hp = alive ? Math.max(0, frame.hp[selected]) : 0;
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
			return badge(localized(spec.name), localized(spec.description), i + 1, value === PERMANENT_EFFECT ? '∞' : spec.value || spec.system === SYSTEM_DAMAGE_MODIFIER ? value : '', `effect:${spec.id}`);
		});
		const weapons = type.weapons.map((weapon, i) => {
			const weaponType = weaponTypeById(weapon.type);
			const damage = weapon.damageMin === weapon.damageMax ? weapon.damageMin : `${weapon.damageMin}–${weapon.damageMax}`;
			const damageType = damageTypeById(weapon.damageType);
			const damageMarkup = `<span class="unit-weapon-damage" style="color:${esc(damageType.color)}"><button type="button" class="unit-damage-button" data-info="damage:${esc(damageType.id)}" aria-label="${esc(t('unitDetails.damageType'))}: ${esc(localized(damageType.name))}" data-tooltip="${esc(localized(damageType.name))}" aria-haspopup="dialog" tabindex="-1">${damageIcon(damageType)}</button><b>${esc(damage)}</b></span>`;
			const grants = (weapon.effects ?? []).map((grant, j) => {
				const effect = EFFECT_LIST[grant.index];
				return badge(localized(effect.name), localized(effect.description), j, grant.amount ?? '', `effect:${effect.id}`);
			}).join('');
			return `<tr class="unit-weapon"><th scope="row" data-tooltip="${esc(localized(weaponType.name))}: ${esc(localized(weapon.description))}"><button type="button" class="unit-weapon-button" data-info="weapon:${esc(weapon.id)}" aria-label="${esc(t('unitDetails.weaponDetails', { name:localized(weapon.name) }))}" data-tooltip="${esc(t('unitDetails.weaponDetails', { name:localized(weapon.name) }))}" aria-haspopup="dialog" tabindex="-1">${weaponIcon(weapon)}</button> ${esc(localized(weapon.name))}</th><td>${damageMarkup}</td><td data-tooltip="${esc(t('unitDetails.cooldown', { turns: weapon.attackTurns }))}">${weapon.attackTurns}</td><td>${weapon.range ?? '—'}</td><td data-tooltip="${esc(t('unitDetails.ammo'))}">${weapon.ammo ?? '—'}</td><td>${esc(t(`unitDetails.${weapon.kind}`))}</td><td>${grants ? `<div class="unit-badges">${grants}</div>` : '—'}</td></tr>`;
		}).join('');
		const weaponTable = weapons ? `<table class="unit-weapons-table"><colgroup><col class="weapon-col-name"><col class="weapon-col-damage"><col class="weapon-col-interval"><col class="weapon-col-range"><col class="weapon-col-ammo"><col class="weapon-col-kind"><col class="weapon-col-effects"></colgroup><thead><tr>${['weaponColumn','damage','interval','range','ammoColumn','kind','effects'].map((key) => `<th scope="col">${esc(t(`unitDetails.${key}`))}</th>`).join('')}</tr></thead><tbody>${weapons}</tbody></table>` : empty();
		const spellRows = [1, 2, 3].map(tier => {
			const spells = (type.spells ?? []).filter(spell => spell.tier === tier);
			if (!spells.length) return '';
			const rows = spells.map(spell => {
				const target = t(`unitDetails.targeting.${spell.targetSide === 'ally' ? 'ally' : spell.targeting}`);
				const damage = spell.damageMin === spell.damageMax ? spell.damageMin : `${spell.damageMin}–${spell.damageMax}`;
				const damageType = spell.damageType ? damageTypeById(spell.damageType) : null;
				const action = spell.battlefieldEffects ? spell.battlefieldEffects.map(id => { const effect = battlefieldEffectById(id); return `<span class="unit-weapon-damage" style="color:${esc(damageTypeById(effect.damageType).color)}">${damageIcon(damageTypeById(effect.damageType))}<b>${effect.damageMin === effect.damageMax ? effect.damageMin : `${effect.damageMin}–${effect.damageMax}`}</b></span><small>${esc(localized(effect.name))} · ${esc(t('unitDetails.eachTurn'))}</small>`; }).join('')
					: spell.summonUnit ? esc(localized(UNIT_TYPE_LIST.find(unit => unit.id === spell.summonUnit).name))
					: spell.targetSide === 'ally' ? esc(t('unitDetails.fireImmunity'))
					: `<span class="unit-weapon-damage" style="color:${esc(damageType.color)}">${damageIcon(damageType)}<b>${esc(damage)}${spell.projectileCount > 1 ? ` × ${spell.projectileCount}` : ''}</b></span>${spell.duration !== undefined ? `<small>${esc(t('unitDetails.damageOverTurns', {turns:spell.duration}))}</small>` : spell.targeting === 'battlefield' ? `<small>${esc(t('unitDetails.eachTurn'))}</small>` : ''}`;
				return `<tr class="unit-spell"><td class="unit-spell-tier" data-tooltip="${esc(t(`unitDetails.tier${tier}`))}">${['I', 'II', 'III'][tier - 1]}</td><th scope="row"><button type="button" class="unit-weapon-button unit-spell-button" data-info="spell:${esc(spell.id)}" data-tooltip="${esc(localized(spell.description))}" aria-label="${esc(t('unitDetails.spellDetails', {name:localized(spell.name)}))}" aria-haspopup="dialog" tabindex="-1">${spellIcon(spell)}<span>${esc(localized(spell.name))}</span></button></th><td>${action}</td><td data-tooltip="${esc(t('unitDetails.castTicks', {ticks:[0,2,4,8][spell.tier]}))}">${[0,2,4,8][spell.tier]}</td><td>${spell.targeting === 'battlefield' ? '∞' : spell.range}</td><td>${esc(target)}</td></tr>`;
			}).join('');
			return rows;
		}).join('');
		const spellTables = spellRows ? `<table class="unit-weapons-table unit-spells-table"><colgroup><col class="spell-col-tier"><col class="spell-col-name"><col class="spell-col-action"><col class="spell-col-interval"><col class="spell-col-range"><col class="spell-col-target"></colgroup><thead><tr>${['tier','spell','spellAction','castTime','range','targeting'].map(key => `<th scope="col">${esc(t(`unitDetails.${key}`))}</th>`).join('')}</tr></thead><tbody>${spellRows}</tbody></table>` : empty();
		const scroll = body.scrollTop;
		const defenses = combineDamageModifiers([type.damageModifiers,
			...(type.traits ?? []).map(id => traitById(id).damageModifiers),
			...effects.map(({ effect }) => EFFECT_LIST[effect].damageModifiers),
		]);
		const defenseGroups = DAMAGE_GROUP_LIST.map(group => {
			const rows = DAMAGE_TYPE_LIST.filter(type => type.group === group.id).map(damageType => {
				const { resistance, avoidance, immune } = damageDefenses(damageType.id, defenses);
				const label = immune ? t('unitDetails.immunity') : resistance < 0 ? t('unitDetails.vulnerability') : t('unitDetails.resistance');
				return `<div class="unit-defense-row"><button type="button" class="unit-defense-type" data-info="damage:${esc(damageType.id)}" data-tooltip="${esc(localized(damageType.name))}" aria-haspopup="dialog" tabindex="-1" style="--type-color:${esc(damageType.color)}">${damageIcon(damageType)}<span>${esc(localized(damageType.name))}</span></button><strong class="unit-defense-value ${immune ? 'is-immune' : resistance < 0 ? 'is-vulnerable' : resistance > 0 ? 'is-resistant' : 'is-neutral'}" data-tooltip="${esc(label)}" aria-label="${immune ? esc(label) : `${esc(label)}: ${Math.abs(resistance)}%`}">${immune ? '—' : `${resistance < 0 ? '−' : ''}${Math.abs(resistance)}%`}</strong><span class="unit-defense-value ${immune ? 'is-immune' : avoidance ? 'is-avoidant' : 'is-neutral'}" data-tooltip="${esc(t(immune ? 'unitDetails.immunity' : 'unitDetails.avoidance'))}" aria-label="${esc(t(immune ? 'unitDetails.immunity' : 'unitDetails.avoidance'))}">${immune ? '—' : `${avoidance}%`}</span></div>`;
			}).join('');
			return `<div class="unit-defense-group"><h4 style="--group-color:${esc(group.color)}">${damageIcon(group, 'unit-defense-group-icon', 'groups')}<span>${esc(localized(group.name))}</span></h4><div class="unit-defense-head"><span>${esc(t('unitDetails.damageType'))}</span><span data-tooltip="${esc(t('unitDetails.resistance'))}">${esc(t('unitDetails.resistanceShort'))}</span><span data-tooltip="${esc(t('unitDetails.avoidance'))}">${esc(t('unitDetails.avoidanceShort'))}</span></div>${rows}</div>`;
		}).join('');
		const defensePanel = section('damageDefenses', `<p class="unit-defense-help">${esc(t('unitDetails.defenseHelp'))}</p><div class="unit-defense-grid">${defenseGroups}</div>`);

		body.innerHTML = `<div class="unit-overview"><div class="unit-portrait"><img src="${esc(spriteUrl(type))}" alt="${esc(localized(type.name))}" draggable="false" />${healthBar(selected)}</div><div class="unit-overview-data"><h3 class="unit-name" id="${panelId}-name">${esc(localized(type.name))}</h3><div class="unit-core-stats">${stat('hp', `${hp} / ${type.hp}`)}${stat('armor', type.armor)}${stat('volume', type.volume)}${stat('footprint', `${footprintOf(type)} × ${footprintOf(type)}`)}</div></div></div>${defensePanel}${section('traits', traits.length ? `<div class="unit-badges">${traits.join('')}</div>` : empty())}${section('effects', effectBadges.length ? `<div class="unit-badges unit-active-effects">${effectBadges.join('')}</div>` : empty())}${section('weapons', weaponTable)}${section('spells', spellTables)}${section('description', `<p class="unit-description">${esc(localized(type.description))}</p>`)}`;
		paintHealth(frame);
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
		if (event.code === 'Tab') {
			event.preventDefault(); event.stopImmediatePropagation();
			const controls = infoKey ? [infoOverlay.querySelector('[data-info-close]')]
				: [scrollEl, ...body.querySelectorAll('summary')].filter(element => !element.hidden && element.getClientRects().length > 0);
			const current = controls.indexOf(document.activeElement);
			const next = (current + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
			controls[next]?.focus({ preventScroll:true });
			return;
		}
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
			const stateKey = `${frame.tick}/${frame.eventCount}`;
			if (root.hidden || lastTick === stateKey) return;
			lastTick = stateKey;
			paint(frame);
		},
		dispose() {
			close();
			unsubscribe(); resize.disconnect();
			body.removeEventListener('scroll', syncScroll);
			body.removeEventListener('toggle', onSectionToggle, true);
			scrollEl.removeEventListener('k-change', onScrollChange);
			toolkit.dispose();
			root.removeEventListener('keydown', containKeys);
			backdrop.removeEventListener('click', close);
			root.removeEventListener('mousedown', keepCameraFocus);
			root.removeEventListener('click', onClick);
			root.removeEventListener('error', onPictogramError, true);
			container.removeEventListener('battle-cell-select', onCell);
			window.removeEventListener('keydown', onKey, true);
			root.remove();
			backdrop.remove();
		},
	};
}
