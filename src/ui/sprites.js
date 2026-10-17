/**
 * Спрайты юнитов: отдельные PNG по типам и кадрам, сборка общего атласа при загрузке, billboard-инстансинг.
 *
 * Файлы: assets/units/<id>/<буква набора>/idle.png (боевая готовность), attack.png (удар или выстрел) и corpse.png (труп).
 * Набор — один из вариантов внешнего вида типа (variants в UNIT_TYPE_LIST): a, b, c... У воина три набора, у остальных один.
 * У типа с meleeSprites есть ещё комплект ближнего боя: assets/units/<id>/<буква>/melee/idle.png и attack.png.
 * У типа с riderSprites — комплект со всадником: assets/units/<id>/<буква>/rider/idle.png и attack.png.
 * Тип с attackless не имеет attack.png в основном наборе: его ячейка атаки берёт тот же файл покоя.
 * Второй комплект всё равно грузит свой attack.png (лошадь без всадника не бьёт, в седле бьёт).
 * Труп общий: второй комплект получает тот же corpse.png, что и основной набор.
 * Все кадры 512×512, низ кадра — земля. Атлас собирается в canvas один раз: три кадра на каждый набор в строку.
 * Индекс кадра = (ячейка набора) * FRAMES_PER_VARIANT + номер кадра из FRAME_NAMES (см. atlasFrame).
 * Новый тип юнита: добавить его в UNIT_TYPE_LIST с полем variants и положить файлы в папку набора a
 * (три файла, либо два с attackless).
 *
 * Нейтральные типы (деревья) имеют только idle.png: этот кадр ставится во все три слота атласа.
 *
 * Трупы рисуются билбордами, как юниты, см. createCorpseSprites.
 *
 * Атлас грузится асинхронно: loadUnitSprites() нужно дождаться до создания сцены и редактора.
 */

import * as THREE from '../vendor/three.module.js';
import { UNIT_TYPE_LIST } from '../data/units.js';

export const FRAME_WIDTH = 512;
export const FRAME_HEIGHT = 512;
/** Высота спрайта в мировых единицах (одна клетка = 1). Стоячая фигура занимает около 70% кадра. */
export const SPRITE_WORLD_HEIGHT = 0.775;
/** Кадры каждого типа в порядке атласа. Имя файла совпадает с названием кадра. */
const FRAME_NAMES = /** @type {const} */ (['idle', 'attack', 'corpse']);
/** Сколько кадров в атласе на один набор спрайтов. */
const FRAMES_PER_VARIANT = FRAME_NAMES.length;
/**
 * Папка второго комплекта типа: melee (лучник с мечом вплотную) или rider (лошадь со всадником). Нет комплекта — null.
 * @param {import('../data/units.js').UnitType} type
 * @returns {string | null}
 */
function stanceFolder(type) {
	if (type.meleeSprites) return 'melee';
	if (type.riderSprites) return 'rider';
	return null;
}

/**
 * Ячейки наборов в атласе. Основные наборы каждого типа идут подряд: набор v занимает ячейку VARIANT_BASE[type] + v.
 * Для типа со вторым комплектом сразу за его основными наборами идут эти комплекты: STANCE_BASE[type] + v (-1, если нет).
 * setCells — всего ячеек наборов в атласе.
 */
const VARIANT_BASE = [];
const STANCE_BASE = [];
let setCells = 0;
for (const type of UNIT_TYPE_LIST) {
	VARIANT_BASE.push(setCells);
	setCells += type.variants;
	const hasStance = stanceFolder(type) !== null;
	STANCE_BASE.push(hasStance ? setCells : -1);
	if (hasStance) setCells += type.variants;
}
/** Номер кадра трупа в атласе. */
const FRAME_CORPSE = FRAME_NAMES.indexOf('corpse');
/** Номер кадра атаки в атласе. */
const FRAME_ATTACK = FRAME_NAMES.indexOf('attack');
/** Подписи кадров для окна загрузки. */
const FRAME_LABELS = /** @type {Record<typeof FRAME_NAMES[number], string>} */ ({
	idle: 'покой',
	attack: 'атака',
	corpse: 'труп',
});
/** Подписи вторых комплектов для окна загрузки. */
const STANCE_LABELS = /** @type {Record<string, string>} */ ({
	melee: 'ближний бой',
	rider: 'со всадником',
});
/** Папка с спрайтами относительно index.html. */
const SPRITES_DIR = 'assets/units';

/**
 * @typedef {object} SpriteLoadProgress
 * @property {number} done Сколько кадров уже загружено.
 * @property {number} total Всего кадров.
 * @property {string} label Что загружено последним, для подписи.
 */

const VERTEX_SHADER = /* glsl */ `
attribute vec3 aPos;
attribute float aSize;
attribute float aFrame;
attribute float aFlip;
attribute float aFlash;
uniform float uFrameCount;
uniform float uAspect;
varying vec2 vUv;
varying float vFlash;

void main() {
	vec4 mv = modelViewMatrix * vec4(aPos, 1.0);
	float w = aSize * uAspect;
	// Billboard в пространстве вида: низ спрайта стоит на точке земли.
	mv.xy += vec2(position.x * w, (position.y + 0.5) * aSize);
	// aFlip 1 отражает кадр внутри своей ячейки атласа, не залезая в соседний.
	float u = mix(uv.x, 1.0 - uv.x, aFlip);
	vUv = vec2((aFrame + u) / uFrameCount, uv.y);
	vFlash = aFlash;
	gl_Position = projectionMatrix * mv;
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;
varying float vFlash;

void main() {
	vec4 color = texture2D(uMap, vUv);
	if (color.a < 0.5) discard;
	// Доля красноты приходит из кадра и не бывает больше 0.5, поэтому силуэт не заливается целиком.
	color.rgb = mix(color.rgb, vec3(1.0, 0.16, 0.12), vFlash);
	gl_FragColor = color;
}
`;

/** @type {Promise<HTMLCanvasElement> | null} */
let atlasLoading = null;
/** @type {HTMLCanvasElement | null} */
let atlasCanvas = null;

/**
 * Буква папки набора: 0 — a, 1 — b и так далее.
 * @param {number} variant
 * @returns {string}
 */
function variantFolder(variant) {
	return String.fromCharCode('a'.charCodeAt(0) + variant);
}

/**
 * @param {number} typeIndex
 * @param {number} variant Набор типа.
 * @param {string} frameName
 * @param {boolean} [stance] Файл из второго комплекта (папка melee/ или rider/).
 * @returns {string} Путь к PNG кадра.
 */
function frameUrl(typeIndex, variant, frameName, stance = false) {
	const type = UNIT_TYPE_LIST[typeIndex];
	// Нейтральный объект (дерево) лежит без папки набора: assets/units/<id>/idle.png.
	if (type.neutral) return `${SPRITES_DIR}/${type.id}/${frameName}.png`;
	const folder = `${type.id}/${variantFolder(variant)}${stance ? `/${stanceFolder(type)}` : ''}`;
	return `${SPRITES_DIR}/${folder}/${frameName}.png`;
}

/**
 * Индекс кадра в атласе: ячейка набора типа, внутри неё кадр по порядку FRAME_NAMES.
 * @param {number} typeIndex Индекс в UNIT_TYPE_LIST.
 * @param {number} variant Набор типа.
 * @param {number} frameIndex Номер кадра в FRAME_NAMES.
 * @param {boolean} [stance] Второй комплект вместо основного.
 * @returns {number}
 */
function atlasFrame(typeIndex, variant, frameIndex, stance = false) {
	const base = stance ? STANCE_BASE[typeIndex] : VARIANT_BASE[typeIndex];
	return (base + variant) * FRAMES_PER_VARIANT + frameIndex;
}

/**
 * @param {string} url
 * @returns {Promise<HTMLImageElement>}
 */
export function loadImage(url) {
	return new Promise((resolve, reject) => {
		const image = new Image();
		image.onload = () => resolve(image);
		image.onerror = () => reject(new Error(`Не удалось загрузить спрайт: ${url}`));
		image.src = url;
	});
}

/**
 * Загружает все кадры всех типов из UNIT_TYPE_LIST и собирает из них атлас.
 * Повторные вызовы возвращают тот же промис, файлы не грузятся второй раз.
 * @param {(progress: SpriteLoadProgress) => void} [onProgress] Вызывается после каждого загруженного кадра.
 * @returns {Promise<HTMLCanvasElement>} Атлас: кадры в одну строку, FRAME_WIDTH на кадр.
 */
export function loadUnitSprites(onProgress) {
	if (!atlasLoading) {
		atlasLoading = (async () => {
			/**
			 * Одна загрузка — один файл. cells — ячейки атласа, куда он рисуется. Труп общий для основного
			 * и ближнего комплекта, поэтому его файл попадает в две ячейки и грузится один раз.
			 */
			const jobs = [];
			UNIT_TYPE_LIST.forEach((type, typeIndex) => {
				for (let variant = 0; variant < type.variants; variant++) {
					const letter = variantFolder(variant).toUpperCase();
					if (type.neutral) {
						// У дерева один кадр (покой). Атаки и трупа у него нет, поэтому кадр ставится во все слоты.
						jobs.push({
							url: frameUrl(typeIndex, variant, 'idle'),
							label: `${type.name}, ${FRAME_LABELS.idle}`,
							cells: FRAME_NAMES.map((_, f) => atlasFrame(typeIndex, variant, f)),
						});
						continue;
					}
					const stance = stanceFolder(type);
					FRAME_NAMES.forEach((frameName, f) => {
						// Без кадра атаки файл покоя заодно рисуется в ячейку атаки.
						if (type.attackless && frameName === 'attack') return;
						const cells = [atlasFrame(typeIndex, variant, f)];
						if (type.attackless && frameName === 'idle') {
							cells.push(atlasFrame(typeIndex, variant, FRAME_ATTACK));
						}
						if (stance && frameName === 'corpse') {
							cells.push(atlasFrame(typeIndex, variant, f, true));
						}
						jobs.push({
							url: frameUrl(typeIndex, variant, frameName),
							label: `${type.name}, набор ${letter}, ${FRAME_LABELS[frameName]}`,
							cells,
						});
					});
					if (stance) {
						// Второй комплект всегда имеет свой кадр атаки, даже если основной набор без него.
						for (const frameName of ['idle', 'attack']) {
							const f = FRAME_NAMES.indexOf(frameName);
							jobs.push({
								url: frameUrl(typeIndex, variant, frameName, true),
								label: `${type.name}, набор ${letter}, ${STANCE_LABELS[stance]}, ${FRAME_LABELS[frameName]}`,
								cells: [atlasFrame(typeIndex, variant, f, true)],
							});
						}
					}
				}
			});
			const total = jobs.length;
			let done = 0;
			const images = await Promise.all(
				jobs.map(async (job) => {
					const image = await loadImage(job.url);
					if (image.naturalWidth !== FRAME_WIDTH || image.naturalHeight !== FRAME_HEIGHT) {
						throw new Error(
							`Спрайт ${job.url} должен быть ${FRAME_WIDTH}×${FRAME_HEIGHT}, а он ${image.naturalWidth}×${image.naturalHeight}`,
						);
					}
					done++;
					if (onProgress) onProgress({ done, total, label: job.label });
					return image;
				}),
			);

			const canvas = document.createElement('canvas');
			canvas.width = FRAME_WIDTH * setCells * FRAMES_PER_VARIANT;
			canvas.height = FRAME_HEIGHT;
			const ctx = canvas.getContext('2d');
			jobs.forEach((job, i) => {
				for (const cell of job.cells) {
					ctx.drawImage(images[i], cell * FRAME_WIDTH, 0);
				}
			});
			atlasCanvas = canvas;
			return canvas;
		})();
	}
	return atlasLoading;
}

/**
 * @returns {HTMLCanvasElement} Собранный атлас.
 */
function getAtlasCanvas() {
	if (!atlasCanvas) {
		throw new Error('Спрайты юнитов не загружены: сначала дождитесь loadUnitSprites()');
	}
	return atlasCanvas;
}

/**
 * Рисует idle-кадр первого набора типа в заданный прямоугольник (иконки палитры и карты редактора).
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} typeIndex Индекс в UNIT_TYPE_LIST.
 * @param {number} x
 * @param {number} y
 * @param {number} width
 * @param {number} height
 * @param {boolean} [flip] Отразить по горизонтали: спрайт нарисован лицом вправо.
 */
export function drawUnitIcon(ctx, typeIndex, x, y, width, height, flip = false) {
	const sx = atlasFrame(typeIndex, 0, 0) * FRAME_WIDTH;
	if (!flip) {
		ctx.drawImage(getAtlasCanvas(), sx, 0, FRAME_WIDTH, FRAME_HEIGHT, x, y, width, height);
		return;
	}
	ctx.save();
	ctx.translate(x + width, y);
	ctx.scale(-1, 1);
	ctx.drawImage(getAtlasCanvas(), sx, 0, FRAME_WIDTH, FRAME_HEIGHT, 0, 0, width, height);
	ctx.restore();
}

/**
 * Текстура собранного атласа для шейдера.
 * @returns {{texture: THREE.CanvasTexture, frameCount: number}}
 */
export function createSpriteAtlas() {
	const texture = new THREE.CanvasTexture(getAtlasCanvas());
	texture.minFilter = THREE.LinearFilter;
	texture.magFilter = THREE.LinearFilter;
	texture.generateMipmaps = false;
	return { texture, frameCount: setCells * FRAMES_PER_VARIANT };
}

/**
 * Все юниты одним InstancedBufferGeometry, один draw call.
 * @param {Uint8Array} unitTypes Индекс типа каждого юнита.
 * @param {Uint8Array} unitVariants Набор спрайтов каждого юнита.
 * @returns {{mesh: THREE.Mesh, update: (frame: import('../core/playback.js').Frame) => void, dispose: () => void}}
 */
export function createUnitSprites(unitTypes, unitVariants) {
	const n = unitTypes.length;
	const atlas = createSpriteAtlas();

	const plane = new THREE.PlaneGeometry(1, 1);
	const geometry = new THREE.InstancedBufferGeometry();
	geometry.index = plane.index;
	geometry.setAttribute('position', plane.attributes.position);
	geometry.setAttribute('uv', plane.attributes.uv);
	geometry.instanceCount = n;

	const aPos = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
	const aSize = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
	const aFrame = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
	const aFlip = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
	const aFlash = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
	for (const attr of [aPos, aSize, aFrame, aFlip, aFlash]) attr.setUsage(THREE.DynamicDrawUsage);
	/** Масштаб спрайта каждого юнита по его типу. */
	const scales = new Float32Array(n);
	/** Первый кадр набора каждого юнита в атласе: attack идёт сразу за idle, поэтому прибавляем attacking. */
	const baseFrame = new Float32Array(n);
	/** То же для второго комплекта (ближний бой или всадник). У типов без него совпадает с основным и не используется. */
	const stanceFrame = new Float32Array(n);
	for (let i = 0; i < n; i++) {
		const t = unitTypes[i];
		scales[i] = UNIT_TYPE_LIST[t].scale;
		baseFrame[i] = atlasFrame(t, unitVariants[i], 0);
		stanceFrame[i] = stanceFolder(UNIT_TYPE_LIST[t]) ? atlasFrame(t, unitVariants[i], 0, true) : baseFrame[i];
	}
	geometry.setAttribute('aPos', aPos);
	geometry.setAttribute('aSize', aSize);
	geometry.setAttribute('aFrame', aFrame);
	geometry.setAttribute('aFlip', aFlip);
	geometry.setAttribute('aFlash', aFlash);

	const material = new THREE.ShaderMaterial({
		uniforms: {
			uMap: { value: atlas.texture },
			uFrameCount: { value: atlas.frameCount },
			uAspect: { value: FRAME_WIDTH / FRAME_HEIGHT },
		},
		vertexShader: VERTEX_SHADER,
		fragmentShader: FRAGMENT_SHADER,
		side: THREE.DoubleSide,
	});

	const mesh = new THREE.Mesh(geometry, material);
	mesh.frustumCulled = false;

	/**
	 * @param {import('../core/playback.js').Frame} frame
	 */
	const update = (frame) => {
		for (let i = 0; i < n; i++) {
			aPos.array[i * 3] = frame.x[i];
			aPos.array[i * 3 + 1] = 0;
			aPos.array[i * 3 + 2] = frame.z[i];
			// Всадник в седле не рисуется отдельно: его показывает лошадь со своим комплектом.
			aSize.array[i] = frame.alive[i] && !frame.mounted[i] ? SPRITE_WORLD_HEIGHT * scales[i] : 0;
			aFrame.array[i] = (frame.stance[i] ? stanceFrame[i] : baseFrame[i]) + frame.attacking[i];
			aFlip.array[i] = frame.flip[i];
			aFlash.array[i] = frame.flash[i];
		}
		aPos.needsUpdate = true;
		aSize.needsUpdate = true;
		aFrame.needsUpdate = true;
		aFlip.needsUpdate = true;
		aFlash.needsUpdate = true;
	};

	const dispose = () => {
		geometry.dispose();
		material.dispose();
		atlas.texture.dispose();
		plane.dispose();
	};

	return { mesh, update, dispose };
}

/**
 * Трупы одним InstancedBufferGeometry, билборды как у юнитов. Позиции, кадры и отражение влево или вправо
 * фиксированы с начала боя, в кадре меняется только количество видимых трупов (instanceCount): труп появляется
 * на тике смерти и больше не двигается.
 * @param {import('../core/corpses.js').Corpses} corpses
 * @returns {{mesh: THREE.Mesh, update: (frame: import('../core/playback.js').Frame) => void, dispose: () => void}}
 */
export function createCorpseSprites(corpses) {
	const n = corpses.count;
	const atlas = createSpriteAtlas();

	const plane = new THREE.PlaneGeometry(1, 1);
	const geometry = new THREE.InstancedBufferGeometry();
	geometry.index = plane.index;
	geometry.setAttribute('position', plane.attributes.position);
	geometry.setAttribute('uv', plane.attributes.uv);
	// Пока трупов нет, рисовать нечего. Количество задаёт update.
	geometry.instanceCount = 0;

	// Массивы не бывают нулевой длины: без трупов в бою остаётся один неиспользуемый элемент.
	const capacity = Math.max(1, n);
	const aPos = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
	const aSize = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
	const aFrame = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
	const aFlip = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
	const aFlash = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
	for (let i = 0; i < n; i++) {
		aPos.array[i * 3] = corpses.x[i];
		aPos.array[i * 3 + 1] = 0;
		aPos.array[i * 3 + 2] = corpses.z[i];
		aSize.array[i] = SPRITE_WORLD_HEIGHT * UNIT_TYPE_LIST[corpses.types[i]].scale;
		aFrame.array[i] = atlasFrame(corpses.types[i], corpses.variants[i], FRAME_CORPSE);
		aFlip.array[i] = corpses.flip[i];
	}
	geometry.setAttribute('aPos', aPos);
	geometry.setAttribute('aSize', aSize);
	geometry.setAttribute('aFrame', aFrame);
	geometry.setAttribute('aFlip', aFlip);
	geometry.setAttribute('aFlash', aFlash);

	const material = new THREE.ShaderMaterial({
		uniforms: {
			uMap: { value: atlas.texture },
			uFrameCount: { value: atlas.frameCount },
			uAspect: { value: FRAME_WIDTH / FRAME_HEIGHT },
		},
		vertexShader: VERTEX_SHADER,
		fragmentShader: FRAGMENT_SHADER,
		side: THREE.DoubleSide,
	});

	const mesh = new THREE.Mesh(geometry, material);
	mesh.frustumCulled = false;

	/**
	 * @param {import('../core/playback.js').Frame} frame
	 */
	const update = (frame) => {
		geometry.instanceCount = frame.corpseCount;
	};

	const dispose = () => {
		geometry.dispose();
		material.dispose();
		atlas.texture.dispose();
		plane.dispose();
	};

	return { mesh, update, dispose };
}
