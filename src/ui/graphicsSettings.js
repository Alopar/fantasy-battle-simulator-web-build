/** Persistent graphics preferences shared by settings dialogs and live scenes. */
export const MIN_GRASS_DISTANCE = 20;
export const MAX_GRASS_DISTANCE = 200;
export const DEFAULT_GRASS_DISTANCE = 200;

export const MIN_GRASS_DENSITY = 25;
export const MAX_GRASS_DENSITY = 100;
export const DEFAULT_GRASS_DENSITY = 100;

export function normalizeGrassDensity(value) {
	return typeof value === 'number' && Number.isFinite(value)
		? Math.max(MIN_GRASS_DENSITY, Math.min(MAX_GRASS_DENSITY, Math.round(value / 5) * 5))
		: DEFAULT_GRASS_DENSITY;
}

export function normalizeGrassDistance(value) {
	return typeof value === 'number' && Number.isFinite(value)
		? Math.max(MIN_GRASS_DISTANCE, Math.min(MAX_GRASS_DISTANCE, Math.round(value / 5) * 5))
		: DEFAULT_GRASS_DISTANCE;
}

const STORAGE_KEY = 'fantasy-battle-simulator.graphics.v1';
let showGrass = true;
let grassDistance = DEFAULT_GRASS_DISTANCE;
let grassDensity = DEFAULT_GRASS_DENSITY;
try {
	const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
	if (typeof saved?.showGrass === 'boolean') showGrass = saved.showGrass;
	grassDistance = normalizeGrassDistance(saved?.grassDistance);
	grassDensity = normalizeGrassDensity(saved?.grassDensity);
} catch { /* Storage is optional; keep the default. */ }

/** @type {Set<() => void>} */
const listeners = new Set();

export function getGraphicsSettings() { return { showGrass, grassDistance, grassDensity }; }

/** @param {boolean} visible */
export function setGrassVisible(visible) {
	if (typeof visible !== 'boolean' || showGrass === visible) return;
	showGrass = visible;
	publish();
}

/** @param {number} distance Distance in world cells. */
export function setGrassDistance(distance) {
	if (typeof distance !== 'number' || !Number.isFinite(distance)) return;
	const value = normalizeGrassDistance(distance);
	if (grassDistance === value) return;
	grassDistance = value;
	publish();
}

/** @param {number} percent Percentage of the original grass population. */
export function setGrassDensity(percent) {
	if (typeof percent !== 'number' || !Number.isFinite(percent)) return;
	const value = normalizeGrassDensity(percent);
	if (grassDensity === value) return;
	grassDensity = value;
	publish();
}

function publish() {
	try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ showGrass, grassDistance, grassDensity })); } catch { /* Keep the in-memory choice. */ }
	for (const listener of listeners) listener();
}

/** @param {() => void} listener */
export function subscribeGraphics(listener) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}
