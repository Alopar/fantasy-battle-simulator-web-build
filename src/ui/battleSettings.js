/** View preferences persist across battles and browser reloads. */
import { seedError } from '../core/rng.js';

const SEED_STORAGE_KEY = 'fantasy-battle-simulator.battle.v1';
let seed = 1337;
try {
	const saved = JSON.parse(localStorage.getItem(SEED_STORAGE_KEY));
	if (saved && seedError(saved.seed) === null) seed = saved.seed;
} catch { /* Storage is optional; keep the default. */ }

export function getBattleSeed() { return seed; }

/** @param {number} value */
export function setBattleSeed(value) {
	if (seedError(value) !== null) return;
	seed = value;
	try { localStorage.setItem(SEED_STORAGE_KEY, JSON.stringify({ seed })); } catch { /* Keep the in-memory choice. */ }
}

const STORAGE_KEY = 'fantasy-battle-simulator.battle-settings.v1';

export function getBattleSettings() {
	try {
		const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
		return { showGrid: saved?.showGrid === true };
	} catch { return { showGrid: false }; }
}

export function setBattleGridVisible(showGrid) {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify({ showGrid: showGrid === true }));
	} catch { /* The scene still works when storage is unavailable. */ }
}
