/** Persistent graphics preferences shared by settings dialogs and live scenes. */
export const MIN_GRASS_DISTANCE = 20;
export const MAX_GRASS_DISTANCE = 200;
export const DEFAULT_GRASS_DISTANCE = 200;

export const MIN_GRASS_DENSITY = 25;
export const MAX_GRASS_DENSITY = 100;
export const DEFAULT_GRASS_DENSITY = 100;

export const GRAPHICS_RANGES = Object.freeze({
	renderScale: [50, 100],
	landscapeDistance: [10, 100],
	terrainDetail: [25, 100],
	treeDensity: [10, 100],
	grassDistance: [MIN_GRASS_DISTANCE, MAX_GRASS_DISTANCE],
	grassDensity: [MIN_GRASS_DENSITY, MAX_GRASS_DENSITY],
});
export const GRAPHICS_STEP = 5;
export const GRAPHICS_TOGGLES = Object.freeze(['bakedTerrain', 'showShadows', 'showLandscapeShadows', 'showGrass']);

function normalizeRange(value, [min, max], fallback) {
	return Number.isFinite(value)
		? Math.max(min, Math.min(max, Math.round(value / GRAPHICS_STEP) * GRAPHICS_STEP)) : fallback;
}

export function normalizeGrassDensity(value) { return normalizeRange(value, GRAPHICS_RANGES.grassDensity, DEFAULT_GRASS_DENSITY); }
export function normalizeGrassDistance(value) { return normalizeRange(value, GRAPHICS_RANGES.grassDistance, DEFAULT_GRASS_DISTANCE); }

const quality = Object.freeze({
	renderScale: 100, landscapeDistance: 100, terrainDetail: 100, treeDensity: 100,
	bakedTerrain: false,
	showShadows: true, showLandscapeShadows: true,
	showGrass: true, grassDistance: DEFAULT_GRASS_DISTANCE, grassDensity: DEFAULT_GRASS_DENSITY,
});
const performance = Object.freeze({
	renderScale: 50, landscapeDistance: 10, terrainDetail: 25, treeDensity: 10,
	bakedTerrain: true,
	showShadows: false, showLandscapeShadows: false,
	showGrass: false, grassDistance: MIN_GRASS_DISTANCE, grassDensity: MIN_GRASS_DENSITY,
});
const presets = new Map([['performance', performance], ['quality', quality]]);
export const GRAPHICS_PRESET_IDS = Object.freeze([...presets.keys()]);

function isMobileDevice() {
	return navigator.userAgentData?.mobile === true || /Android|iPad|iPhone|iPod/i.test(navigator.userAgent)
		|| navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
		|| globalThis.matchMedia?.('(pointer: coarse) and (hover: none)').matches === true;
}

const STORAGE_KEY = 'fantasy-battle-simulator.graphics.v1';
let settings = { ...(typeof navigator !== 'undefined' && isMobileDevice() ? performance : quality) };
try {
	const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
	for (const key of GRAPHICS_TOGGLES) if (typeof saved?.[key] === 'boolean') settings[key] = saved[key];
	for (const [key, range] of Object.entries(GRAPHICS_RANGES)) settings[key] = normalizeRange(saved?.[key], range, settings[key]);
	if (saved) {
		const missing = [];
		if (!Number.isFinite(saved.treeDensity)) missing.push('treeDensity');
		if (typeof saved.bakedTerrain !== 'boolean') missing.push('bakedTerrain');
		const previousPreset = missing.length && [...presets.values()].find(preset => matchesPreset(preset, missing));
		if (previousPreset) for (const key of missing) settings[key] = previousPreset[key];
	}
} catch { /* Storage is optional; keep the default. */ }

/** @type {Set<() => void>} */
const listeners = new Set();

export function getGraphicsSettings() { return { ...settings }; }

function matchesPreset(preset, ignoredKeys = []) {
	return Object.keys(preset).every(key => ignoredKeys.includes(key) || settings[key] === preset[key]);
}

export function getGraphicsPreset() {
	for (const [id, preset] of presets) {
		if (matchesPreset(preset)) return id;
	}
	return null;
}

export function setGraphicsPreset(id) {
	const preset = presets.get(id);
	if (!preset) return;
	settings = { ...preset };
	publish();
}

export function setGraphicsSetting(key, value) {
	if (GRAPHICS_TOGGLES.includes(key)) {
		if (typeof value !== 'boolean') return;
	} else if (Object.hasOwn(GRAPHICS_RANGES, key)) {
		value = normalizeRange(value, GRAPHICS_RANGES[key], settings[key]);
	} else return;
	if (settings[key] === value) return;
	settings[key] = value;
	publish();
}

export function setGrassVisible(value) { setGraphicsSetting('showGrass', value); }
export function setGrassDistance(value) { setGraphicsSetting('grassDistance', value); }
export function setGrassDensity(value) { setGraphicsSetting('grassDensity', value); }

function publish() {
	try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* Keep the in-memory choice. */ }
	for (const listener of listeners) listener();
}

/** @param {() => void} listener */
export function subscribeGraphics(listener) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}
