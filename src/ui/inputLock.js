/**
 * Гасит браузерные жесты страницы: выделение, контекстное меню, перетаскивание
 * и копирование картинок, автопрокрутку средней кнопкой, жест масштаба,
 * а также клавиши и сочетания, которые уводят в интерфейс браузера.
 * Свои указатели и команды игры (камера, холст редактора, кнопки, поля) не трогает:
 * у события снимается только действие браузера, слушатели игры его по-прежнему получают.
 * Браузеру остаются F5 и Shift+F5 (перезагрузка и сброс кэша), F11, F12 и Escape.
 * Закрытие вкладки (Ctrl+W и соседние команды) браузер странице не отдаёт: уход спрашивает подтверждение.
 */

const FIELD_SELECTOR = 'input, textarea, select, [contenteditable="true"]';

/** Поля, в которых можно печатать. Ползунок боя сюда не входит: стрелки остаются командой камеры. */
const EDITABLE_SELECTOR = [
	'textarea',
	'select',
	'[contenteditable="true"]',
	'input:not([type="button"]):not([type="checkbox"]):not([type="color"]):not([type="file"]):not([type="image"]):not([type="radio"]):not([type="range"]):not([type="reset"]):not([type="submit"])',
].join(', ');

/** Клавиши, которые страница не перехватывает. Shift+F5 тоже: Shift здесь не мешает. */
const BROWSER_KEYS = new Set(['F5', 'F11', 'F12', 'Escape']);

/** Пока идёт перезагрузка по F5, подтверждение ухода не показываем. */
let reloadAllowed = false;
/** @type {number} */
let reloadTimer = 0;

/** Сочетания с Ctrl/Cmd, которые правят текст в поле, а не вызывают команду браузера. */
const FIELD_EDIT_CODES = new Set([
	'KeyA',
	'KeyC',
	'KeyV',
	'KeyX',
	'KeyZ',
	'KeyY',
	'ArrowLeft',
	'ArrowRight',
	'ArrowUp',
	'ArrowDown',
	'Home',
	'End',
	'Backspace',
	'Delete',
]);

/** @param {EventTarget | null} target */
function isTextField(target) {
	return target instanceof Element && target.closest(FIELD_SELECTOR) !== null;
}

/** @param {EventTarget | null} target */
function isEditableField(target) {
	return target instanceof Element && target.closest(EDITABLE_SELECTOR) !== null;
}

/**
 * F5, Shift+F5, F11, F12 и Escape без Ctrl, Alt и Cmd отдаём браузеру.
 * @param {KeyboardEvent} event
 */
function isBrowserPassthrough(event) {
	if (event.ctrlKey || event.metaKey || event.altKey) return false;
	return BROWSER_KEYS.has(event.key) || BROWSER_KEYS.has(event.code);
}

/** @param {KeyboardEvent} event */
function isReloadKey(event) {
	return isBrowserPassthrough(event) && (event.key === 'F5' || event.code === 'F5');
}

function allowPendingReload() {
	reloadAllowed = true;
	window.clearTimeout(reloadTimer);
	reloadTimer = window.setTimeout(() => {
		reloadAllowed = false;
	}, 2000);
}

/**
 * true — браузер должен выполнить действие сам: ввод в поле или оставленные ему клавиши.
 * @param {KeyboardEvent} event
 */
function allowKeyDefault(event) {
	if (isBrowserPassthrough(event)) return true;
	if (!isEditableField(event.target)) return false;
	// AltGr печатает символ и приходит как Ctrl+Alt без Shift.
	if (event.ctrlKey && event.altKey && !event.metaKey && !event.shiftKey) return true;
	if (event.altKey) return false;
	if (/^F\d{1,2}$/.test(event.key)) return false;
	if (event.ctrlKey || event.metaKey) return FIELD_EDIT_CODES.has(event.code);
	return true;
}

/** @param {KeyboardEvent} event */
function onBrowserKey(event) {
	if (event.type === 'keydown' && isReloadKey(event)) allowPendingReload();
	if (allowKeyDefault(event)) return;
	event.preventDefault();
}

export function lockBrowserGestures() {
	document.addEventListener('contextmenu', (event) => {
		event.preventDefault();
	}, true);

	document.addEventListener('dragstart', (event) => {
		event.preventDefault();
	}, true);

	document.addEventListener('dragover', (event) => {
		event.preventDefault();
	}, true);

	document.addEventListener('drop', (event) => {
		event.preventDefault();
	}, true);

	document.addEventListener('selectstart', (event) => {
		if (isTextField(event.target)) return;
		event.preventDefault();
	}, true);

	document.addEventListener('mousedown', (event) => {
		if (event.button === 1) event.preventDefault();
	}, true);

	document.addEventListener('gesturestart', (event) => {
		event.preventDefault();
	}, true);

	// capture: действие браузера снимается раньше его обработки, событие всё равно доходит до игры.
	document.addEventListener('keydown', onBrowserKey, true);
	document.addEventListener('keyup', onBrowserKey, true);

	// Ctrl/Cmd + колесо — масштаб страницы. Масштаб камеры и холста слушают то же событие сами.
	document.addEventListener('wheel', (event) => {
		if (event.ctrlKey || event.metaKey) event.preventDefault();
	}, { capture: true, passive: false });

	// Ctrl+W, Ctrl+T, Ctrl+N и закрытие окна браузер не отдаёт странице: preventDefault их не отменяет.
	// Подтверждение не даёт вкладке исчезнуть сразу. Жест нужен: до первого клика браузер диалог не покажет.
	window.addEventListener('beforeunload', (event) => {
		if (reloadAllowed) return;
		event.preventDefault();
		event.returnValue = '';
	});
}
