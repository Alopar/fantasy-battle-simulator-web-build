/**
 * Спрайты декора поля: кусты. Готовые PNG в assets/decor/, в коде не рисуются.
 *
 * Все кадры 512×512. Кусты — вид сбоку: низ кадра — земля, пустое поле прозрачно. Высота куста
 * на картинке и есть его высота рядом с юнитом: полный кадр рисуется с той же мировой высотой,
 * что и кадр юнита.
 *
 * Кусты: assets/decor/shrubs/shrub_<n>.png, билборд.
 *
 * Новый вариант: положить PNG 512×512 и добавить имя в SHRUB_FILES.
 * Загрузка идёт вместе со спрайтами юнитов, до первого экрана.
 */

import { loadImage, FRAME_WIDTH, FRAME_HEIGHT } from './sprites.js';

export const PROP_FRAME_WIDTH = FRAME_WIDTH;
export const PROP_FRAME_HEIGHT = FRAME_HEIGHT;
/** Папка с декором относительно index.html. */
const DECOR_DIR = 'assets/decor';
/** Варианты кустов в порядке атласа. */
const SHRUB_FILES = ['shrubs/shrub_1.png', 'shrubs/shrub_2.png', 'shrubs/shrub_3.png', 'shrubs/shrub_4.png'];

/** @type {Promise<void> | null} */
let decorLoading = null;
/** @type {HTMLCanvasElement | null} */
let shrubAtlasCanvas = null;

/**
 * Собирает кадры в один атлас в ряд.
 * @param {HTMLImageElement[]} images
 * @returns {HTMLCanvasElement}
 */
function buildAtlas(images) {
	const canvas = document.createElement('canvas');
	canvas.width = PROP_FRAME_WIDTH * images.length;
	canvas.height = PROP_FRAME_HEIGHT;
	const ctx = canvas.getContext('2d');
	images.forEach((image, i) => {
		ctx.drawImage(image, i * PROP_FRAME_WIDTH, 0);
	});
	return canvas;
}

/**
 * Загружает все варианты декора и собирает атлас кустов.
 * Повторные вызовы возвращают тот же промис, файлы не грузятся второй раз.
 * @param {(progress: {done: number, total: number, label: string}) => void} [onProgress] Вызывается после каждого загруженного файла.
 * @returns {Promise<void>}
 */
export function loadDecorAssets(onProgress) {
	if (!decorLoading) {
		decorLoading = (async () => {
			const jobs = SHRUB_FILES.map((file, i) => ({ file, label: `кустарник, вариант ${i + 1}` }));
			const total = jobs.length;
			let done = 0;
			const images = await Promise.all(
				jobs.map(async (job) => {
					const url = `${DECOR_DIR}/${job.file}`;
					const image = await loadImage(url);
					if (image.naturalWidth !== PROP_FRAME_WIDTH || image.naturalHeight !== PROP_FRAME_HEIGHT) {
						throw new Error(
							`Спрайт ${url} должен быть ${PROP_FRAME_WIDTH}×${PROP_FRAME_HEIGHT}, а он ${image.naturalWidth}×${image.naturalHeight}`,
						);
					}
					done++;
					if (onProgress) onProgress({ done, total, label: job.label });
					return image;
				}),
			);

			shrubAtlasCanvas = buildAtlas(images);
		})();
	}
	return decorLoading;
}

/**
 * @returns {{canvas: HTMLCanvasElement, frameCount: number}} Атлас кустов, кадры в одну строку.
 */
export function getShrubAtlas() {
	if (!shrubAtlasCanvas) {
		throw new Error('Декор не загружен: сначала дождитесь loadDecorAssets()');
	}
	return { canvas: shrubAtlasCanvas, frameCount: SHRUB_FILES.length };
}
