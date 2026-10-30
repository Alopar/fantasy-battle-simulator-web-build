/**
 * Кадр игры держит соотношение сторон окна в диапазоне от 16:9 до 21:9.
 * 16:9 — самое высокое: окно выше не растягивает кадр, поля остаются сверху и снизу.
 * 21:9 — самое широкое: дальше кадр не тянется, поля остаются по бокам.
 * Внутри диапазона, включая ровно 16:9, кадр заполняет окно целиком.
 */

/** Высота кадра. Ширина считается из соотношения сторон. */
const STAGE_HEIGHT = 1080;
/** Самое высокое соотношение: 16:9. */
const TALLEST = 16 / 9;
/** Самое широкое соотношение: 21:9. */
const WIDEST = 21 / 9;

let scale = 1;

/** Текущий масштаб кадра относительно окна. */
export function stageScale() {
	return scale;
}

/** Подгоняет кадр под окно в пределах 16:9…21:9. */
export function fitStage() {
	const app = document.getElementById('app');
	if (!app) return;
	const windowRatio = window.innerWidth / Math.max(1, window.innerHeight);
	const ratio = Math.min(WIDEST, Math.max(TALLEST, windowRatio));
	const width = STAGE_HEIGHT * ratio;
	app.style.width = `${width}px`;
	app.style.height = `${STAGE_HEIGHT}px`;
	scale = Math.min(window.innerWidth / width, window.innerHeight / STAGE_HEIGHT);
	app.style.transform = `scale(${scale})`;
}
