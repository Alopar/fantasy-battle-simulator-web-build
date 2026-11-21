/**
 * Локализация интерфейса. Словари экранов — обычные модули, без сборщика.
 * Названия и описания юнитов и объектов дописываются сюда после разбора конфигов.
 * Выбранный язык пишется в localStorage и сразу рассылается открытым экранам.
 */

import { en } from './en.js';
import { ru } from './ru.js';

const STORAGE_KEY = 'fantasy-battle-simulator.locale';

/** @type {Record<string, Record<string, string>>} */
const TABLES = { ru, en };

/** @type {'ru' | 'en'} */
let locale = 'ru';

/** @type {Set<() => void>} */
const listeners = new Set();

/**
 * @param {string} saved
 * @returns {saved is 'ru' | 'en'}
 */
function isLocale(saved) {
	return saved === 'ru' || saved === 'en';
}

function readSaved() {
	try {
		const saved = localStorage.getItem(STORAGE_KEY);
		if (isLocale(saved)) return saved;
	} catch {
		// Приватный режим может запретить чтение. Остаётся язык по умолчанию.
	}
	return 'ru';
}

function writeSaved() {
	try {
		localStorage.setItem(STORAGE_KEY, locale);
	} catch {
		// Без хранилища язык живёт до перезагрузки страницы.
	}
}

function applyDocumentLang() {
	document.documentElement.lang = locale;
}

/**
 * @param {string} template
 * @param {Record<string, string | number> | undefined} params
 * @returns {string}
 */
function interpolate(template, params) {
	if (!params) return template;
	return template.replace(/\{(\w+)\}/g, (match, name) =>
		Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
	);
}

/**
 * Дописывает строки в словарь языка. Конфиги вызывают это после разбора, до первого экрана.
 * @param {'ru' | 'en'} lang
 * @param {Record<string, string>} messages
 */
export function addMessages(lang, messages) {
	if (!isLocale(lang)) throw new Error(`Неизвестный язык: ${lang}`);
	Object.assign(TABLES[lang], messages);
}

/**
 * Строка текущего языка. Нет ключа — на экран попадает сам ключ.
 * @param {string} key
 * @param {Record<string, string | number>} [params]
 * @returns {string}
 */
export function t(key, params) {
	const template = TABLES[locale][key];
	if (template === undefined) return key;
	return interpolate(template, params);
}

/** @returns {'ru' | 'en'} */
export function getLocale() {
	return locale;
}

/**
 * Название стороны 0 (атакующие) или 1 (защищающиеся) на текущем языке.
 * @param {number} side
 * @returns {string}
 */
export function sideRole(side) {
	return t(`side.${side}`);
}

/**
 * Название типа юнита по id. Строка берётся из конфига юнитов, который публикуется в словари при загрузке.
 * @param {string} id
 * @returns {string}
 */
export function unitName(id) {
	return t(`unit.${id}`);
}

/**
 * Название объекта по id. Строка берётся из конфига объектов.
 * @param {string} id
 * @returns {string}
 */
export function objectName(id) {
	return t(`object.${id}`);
}

/**
 * @param {'ru' | 'en'} next
 */
export function setLocale(next) {
	if (!isLocale(next) || next === locale) return;
	locale = next;
	writeSaved();
	applyDocumentLang();
	for (const listener of listeners) listener();
}

/**
 * @param {() => void} listener
 * @returns {() => void} Отписка.
 */
export function subscribe(listener) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

/**
 * Заполняет элементы с data-i18n и data-i18n-title внутри root.
 * @param {ParentNode} root
 */
export function applyTranslations(root) {
	root.querySelectorAll('[data-i18n]').forEach((el) => {
		const key = el.getAttribute('data-i18n');
		if (key) el.textContent = t(key);
	});
	root.querySelectorAll('[data-i18n-title]').forEach((el) => {
		const key = el.getAttribute('data-i18n-title');
		if (key) el.setAttribute('data-tooltip', t(key));
	});
}

/**
 * Сразу проставляет текущий язык и обновляет корень при каждой смене.
 * @param {ParentNode} root
 * @param {() => void} [extra] Живые строки, которые не лежат в data-i18n.
 * @returns {() => void}
 */
export function bindLocale(root, extra) {
	const refresh = () => {
		applyTranslations(root);
		extra?.();
	};
	refresh();
	return subscribe(refresh);
}

locale = readSaved();
applyDocumentLang();
