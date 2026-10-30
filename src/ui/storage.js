/**
 * Хранение пресетов в localStorage. Формат — presetToJson из core/preset.js.
 * Ключ с версией: если формат поменяется, старые данные не сломают загрузку.
 */

import { createDefaultPreset, presetFromJson, presetToJson } from '../core/preset.js';
import { t } from '../i18n/index.js';

const STORAGE_KEY = 'fantasy-battle-simulator.presets.v1';

/** @returns {string} Новый уникальный id пресета. */
export function newPresetId() {
	if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
	return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Загружает пресеты. Если хранилища ещё не было, создаёт стартовый пресет.
 * Некорректные записи пропускаются с предупреждением в консоли.
 * @returns {import('../core/preset.js').Preset[]}
 */
export function loadPresets() {
	const raw = localStorage.getItem(STORAGE_KEY);
	if (raw === null) {
		const starter = createDefaultPreset(newPresetId());
		savePresets([starter]);
		return [starter];
	}

	/** @type {unknown} */
	let list;
	try {
		list = JSON.parse(raw);
	} catch (error) {
		console.warn('Пресеты в localStorage повреждены, список пуст', error);
		return [];
	}
	if (!Array.isArray(list)) return [];

	const presets = [];
	for (const item of list) {
		const preset = presetFromJson(item);
		if (preset) presets.push(preset);
		else console.warn('Пропущен некорректный пресет', item);
	}
	return presets;
}

/**
 * Сохраняет весь список пресетов.
 * @param {import('../core/preset.js').Preset[]} presets
 * @throws {Error} Если браузер не даёт записать (например, переполнена квота).
 */
export function savePresets(presets) {
	const data = JSON.stringify(presets.map(presetToJson));
	try {
		localStorage.setItem(STORAGE_KEY, data);
	} catch (error) {
		throw new Error(t('error.savePresets', { message: error instanceof Error ? error.message : String(error) }));
	}
}
