/**
 * Спрайты декора поля: кусты и трава. Готовые PNG в assets/decor/.
 *
 * Кадры кустов 512×512, травы 1024×1024 (атлас уменьшается до 256 на кадр).
 * Кусты — вид сбоку: низ кадра — земля, пустое поле прозрачно. Высота куста
 * на картинке и есть его высота рядом с юнитом: полный кадр рисуется с той же мировой высотой,
 * что и кадр юнита.
 *
 * Кусты: assets/decor/shrubs/shrub_<n>.png, билборд.
 *
 * Новый вариант: положить PNG 512×512 и добавить имя в SHRUB_FILES.
 * Загрузка идёт вместе со спрайтами юнитов, до первого экрана.
 */

import { t } from '../i18n/index.js';
import { loadImage, FRAME_WIDTH, FRAME_HEIGHT } from './sprites.js';

export const PROP_FRAME_WIDTH = FRAME_WIDTH;
export const PROP_FRAME_HEIGHT = FRAME_HEIGHT;
/** Папка с декором относительно index.html. */
const DECOR_DIR = 'assets/decor';
/** Варианты кустов в порядке атласа. */
const SHRUB_FILES = ['shrubs/shrub_1.png', 'shrubs/shrub_2.png', 'shrubs/shrub_3.png', 'shrubs/shrub_4.png'];
const GRASS_FILES = ['grass/grass_1.png', 'grass/grass_2.png', 'grass/grass_3.png', 'grass/grass_4.png'];
let grassAtlasCanvas = null;

/** @type {Promise<void> | null} */
let decorLoading = null;
/** @type {HTMLCanvasElement | null} */
let shrubAtlasCanvas = null;

/**
 * Собирает кадры в один атлас в ряд.
 * @param {HTMLImageElement[]} images
 * @param {number} [size]
 * @returns {HTMLCanvasElement}
 */
function buildAtlas(images, size = PROP_FRAME_WIDTH) {
	const canvas = document.createElement('canvas');
	canvas.width = size * images.length;
	canvas.height = size;
	const ctx = canvas.getContext('2d');
	images.forEach((image, i) => {
		ctx.drawImage(image, i * size, 0, size, size);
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
			const jobs = [...SHRUB_FILES, ...GRASS_FILES].map((file, i) => ({ file,
				label: t(i < SHRUB_FILES.length ? 'load.shrub' : 'load.grass', { n: i % SHRUB_FILES.length + 1 }) }));
			const total = jobs.length;
			let done = 0;
			const images = await Promise.all(
				jobs.map(async (job) => {
					const url = `${DECOR_DIR}/${job.file}`;
					const image = await loadImage(url);
					const size = job.file.startsWith('grass/') ? 1024 : PROP_FRAME_WIDTH;
					if (image.naturalWidth !== size || image.naturalHeight !== size) {
						throw new Error(
							t('error.spriteSize', {
								url,
								expectedWidth: size,
								expectedHeight: size,
								width: image.naturalWidth,
								height: image.naturalHeight,
							}),
						);
					}
					done++;
					if (onProgress) onProgress({ done, total, label: job.label });
					return image;
				}),
			);

			shrubAtlasCanvas = buildAtlas(images.slice(0, SHRUB_FILES.length));
			// Small runtime atlas: source silhouettes need no unit-sized texture on the GPU.
			grassAtlasCanvas = buildAtlas(images.slice(SHRUB_FILES.length), 256);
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

export function getGrassAtlas() {
	if (!grassAtlasCanvas) throw new Error('Call loadDecorAssets() before getGrassAtlas()');
	return { canvas: grassAtlasCanvas, frameCount: GRASS_FILES.length };
}
