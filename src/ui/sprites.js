/**
 * Спрайты юнитов: отдельные PNG по типам и кадрам, сборка общего атласа при загрузке, billboard-инстансинг.
 *
 * Файлы: assets/units/<id>/idle.png (боевая готовность), attack.png (удар или выстрел) и corpse.png (труп).
 * У типа один комплект. Второй комплект есть только у лучников и у лошади.
 * У типа с meleeSprites: assets/units/<id>/melee/idle.png и attack.png.
 * У типа с riderSprites: assets/units/<id>/rider/idle.png и attack.png.
 * Тип с attackless не имеет attack.png в основном комплекте: его ячейка атаки берёт тот же файл покоя.
 * Второй комплект всё равно грузит свой attack.png (лошадь без всадника не бьёт, в седле бьёт).
 * Труп общий: второй комплект получает тот же corpse.png, что и основной комплект.
 * При noCorpse кадр трупа не загружается: пустая ячейка атласа растворяет юнита в пустоту.
 * Все кадры 512×512, низ кадра — земля. Атлас собирается в canvas один раз: три кадра на комплект в строку.
 * Индекс кадра = ячейка комплекта * FRAMES_PER_SET + номер кадра из FRAME_NAMES (см. atlasFrame).
 * Новый тип юнита: добавить его в config/units.json и положить файлы в assets/units/<id>/
 * (три файла, либо два с attackless).
 *
 * Нейтральные типы (объекты, деревья) имеют только idle.png в assets/objects/<id>/.
 * Этот кадр ставится во все три слота атласа. Атаки и трупа у объекта нет.
 *
 * Трупы рисуются билбордами, как юниты, см. createCorpseSprites.
 *
 * Атлас грузится асинхронно: loadUnitSprites() нужно дождаться до создания сцены и редактора.
 */

import * as THREE from '../vendor/three.module.js';
import { addAtmosphere } from './atmosphere.js';
import { addSpriteLighting } from './spriteLighting.js';
import { UNIT_TYPE_LIST } from '../data/units.js';
import { t, objectName, unitName } from '../i18n/index.js';

import { FRAME_WIDTH, FRAME_HEIGHT, SPRITE_WORLD_HEIGHT } from '../data/sprite-spec.js';
export { FRAME_WIDTH, FRAME_HEIGHT, SPRITE_WORLD_HEIGHT } from '../data/sprite-spec.js';
/** Высота спрайта в мировых единицах (одна клетка = 1). Стоячая фигура занимает около 70% кадра. */

/** Кадры каждого типа в порядке атласа. Имя файла совпадает с названием кадра. */
const FRAME_NAMES = /** @type {const} */ (['idle', 'attack', 'corpse']);
/** Сколько кадров в атласе на один комплект спрайтов. */
const FRAMES_PER_SET = FRAME_NAMES.length;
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
 * Ячейки комплектов в атласе. Основной комплект типа занимает ячейку SET_BASE[type].
 * Для типа со вторым комплектом следующая ячейка — этот комплект: STANCE_BASE[type] (-1, если нет).
 * setCells — всего ячеек комплектов в атласе.
 */
const SET_BASE = [];
const STANCE_BASE = [];
let setCells = 0;

/** Раскладывает комплекты по атласу. Вызывается при загрузке, когда конфиг юнитов уже разобран. */
function buildAtlasLayout() {
	SET_BASE.length = 0;
	STANCE_BASE.length = 0;
	setCells = 0;
	const objectSets = new Map();
	for (const type of UNIT_TYPE_LIST) {
		const objectSet = type.neutral ? (type.spriteSet ?? type.id) : null;
		if (objectSet && objectSets.has(objectSet)) {
			SET_BASE.push(objectSets.get(objectSet)); STANCE_BASE.push(-1); continue;
		}
		if (objectSet) objectSets.set(objectSet, setCells);
		SET_BASE.push(setCells);
		setCells += 1;
		const hasStance = stanceFolder(type) !== null;
		STANCE_BASE.push(hasStance ? setCells : -1);
		if (hasStance) setCells += 1;
	}
}
/** Номер кадра трупа в атласе. */
const FRAME_CORPSE = FRAME_NAMES.indexOf('corpse');
/** Номер кадра атаки в атласе. */
const FRAME_ATTACK = FRAME_NAMES.indexOf('attack');
/** Ключи подписей кадров для окна загрузки. */
const FRAME_LABELS = /** @type {Record<typeof FRAME_NAMES[number], string>} */ ({
	idle: 'frame.idle',
	attack: 'frame.attack',
	corpse: 'frame.corpse',
});
/** Ключи подписей вторых комплектов для окна загрузки. */
const STANCE_LABELS = /** @type {Record<string, string>} */ ({
	melee: 'stance.melee',
	rider: 'stance.rider',
});
/** Папка со спрайтами юнитов относительно index.html. */
const SPRITES_DIR = 'assets/units';
/** Папка со спрайтами объектов. У объекта один кадр покоя. */
const OBJECT_SPRITES_DIR = 'assets/objects';

/**
 * Название типа для подписи загрузки. У объекта свой ключ, не ключ юнита.
 * @param {import('../data/units.js').UnitType} type
 * @returns {string}
 */
function typeName(type) {
	return type.neutral ? objectName(type.id) : unitName(type.id);
}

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
attribute float aBurning;
attribute vec2 aBuff;
attribute float aFlash;
attribute vec3 aFlashColor;
attribute float aDeath;
attribute float aCorpse;
attribute float aDeathFlip;
uniform float uFrameCount;
uniform float uAspect;
varying vec2 vUv;
varying float vBurning;
varying vec2 vBuff;
varying float vFlash;
varying vec3 vFlashColor;
varying float vDeath;
varying vec2 vCorpseUv;
varying float vTree;

void main() {
	vec4 mv = modelViewMatrix * vec4(aPos, 1.0);
	vTree = aVegetation;
	float w = aSize * uAspect;
	// Billboard в пространстве вида: низ спрайта стоит на точке земли.
	float fall = sin(aDeath * 3.14159265);
	mv.xy += vec2(position.x * w + (position.y + 0.5) * aSize * fall * 0.12 * (1.0 - 2.0 * aFlip),
		(position.y + 0.5) * aSize * (1.0 - fall * 0.12));
	// aFlip 1 отражает кадр внутри своей ячейки атласа, не залезая в соседний.
	float u = mix(uv.x, 1.0 - uv.x, aFlip);
	vUv = vec2((aFrame + u) / uFrameCount, uv.y);
	vBurning = aBurning;
	vBuff = aBuff;
	vFlash = aFlash;
	vFlashColor = aFlashColor;
	vDeath = aDeath;
	vCorpseUv = vec2((aCorpse + mix(uv.x, 1.0 - uv.x, aDeathFlip)) / uFrameCount, uv.y);
	gl_Position = projectionMatrix * mv;
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uMap;
uniform float uFrameCount;
uniform float uTime;
uniform vec2 uTexel;
varying vec2 vUv;
varying float vBurning;
varying vec2 vBuff;
varying float vFlash;
varying vec3 vFlashColor;
varying float vDeath;
varying vec2 vCorpseUv;
varying float vTree;

void main() {
	vec4 color = texture2D(uMap, vUv);
	// Экранное растворение сохраняет плотный силуэт без прозрачного двойника и сортировки слоёв.
	float dissolve = fract(dot(floor(gl_FragCoord.xy), vec2(0.75487766, 0.56984029)));
	float transition = smoothstep(0.12, 0.92, vDeath);
	if (vDeath > 0.0 && dissolve < transition) color = texture2D(uMap, vCorpseUv);
	// Ground contact shade: dark roots blend gradually into the unmodified trunk/crown.
	color.rgb *= mix(1.0, mix(0.50, 1.0, smoothstep(0.0, 0.24, vUv.y)), vTree);
	// Protection follows the alpha contour on the upper two thirds, not the quad.
 float ward = 0.0;
 if (vBuff.x > 0.5 && vDeath == 0.0) {
  float left = floor(vUv.x * uFrameCount) / uFrameCount;
  vec2 low = vec2(left + uTexel.x * 0.5, uTexel.y * 0.5);
  vec2 high = vec2(left + 1.0/uFrameCount - uTexel.x * 0.5, 1.0-uTexel.y*0.5);
  float nearAlpha=0.0, farAlpha=1.0;
  for(int i=0;i<8;i++) {
   float angle=float(i)*0.785398;
   vec2 delta=vec2(cos(angle),sin(angle))*uTexel*3.0;
   float a=texture2D(uMap,clamp(vUv+delta,low,high)).a;
   nearAlpha=max(nearAlpha,a);farAlpha=min(farAlpha,a);
  }
  ward=max(nearAlpha-color.a,color.a-farAlpha)*smoothstep(0.30,0.40,vUv.y);
  ward*=0.55+0.1*sin(uTime*3.0+vUv.y*9.0)+vBuff.y*0.35;
 }
 if (color.a < 0.5) {
  // Dithered outer halo retains the opaque sprite depth/sorting policy.
  if (ward < 0.02 || dissolve > ward*0.65) discard;
  color=vec4(0.20,0.68,1.0,1.0);
 } else {
  color.rgb += vec3(0.16,0.48,0.82)*ward;
 }
	vec3 tint = vFlashColor;
	float amount = vFlash;
	if (vDeath > 0.0) {
		float deathFlash = 0.65 * (1.0 - smoothstep(0.0, 0.3, vDeath));
		if (amount <= 0.0) tint = vec3(1.0, 0.16, 0.12);
		amount = max(amount, deathFlash);
	}
	color.rgb = mix(color.rgb, tint, amount);
	if (vBurning > 0.5 && vDeath == 0.0) {
		// Inner rim follows the alpha silhouette, only along upward facing edges.
		float frameLeft = floor(vUv.x * uFrameCount) / uFrameCount;
		vec2 above = vec2(clamp(vUv.x, frameLeft + uTexel.x, frameLeft + 1.0 / uFrameCount - uTexel.x), min(1.0, vUv.y + uTexel.y * 3.0));
		float edge = 1.0 - texture2D(uMap, above).a;
		float upper = smoothstep(0.28, 0.62, vUv.y);
		float flicker = 0.72 + 0.28 * sin(uTime * 9.0 + vUv.x * uFrameCount * 43.0 + vUv.y * 21.0);
		color.rgb += vec3(1.0, 0.34, 0.035) * edge * upper * flicker * 0.85;
	}
	gl_FragColor = color;
}
`;

/** @type {Promise<HTMLCanvasElement> | null} */
let atlasLoading = null;
/** @type {HTMLCanvasElement | null} */
let atlasCanvas = null;

/**
 * @param {number} typeIndex
 * @param {string} frameName
 * @param {boolean} [stance] Файл из второго комплекта (папка melee/ или rider/).
 * @returns {string} Путь к PNG кадра.
 */
function frameUrl(typeIndex, frameName, stance = false) {
	const type = UNIT_TYPE_LIST[typeIndex];
	if (type.neutral) return `${OBJECT_SPRITES_DIR}/${type.spriteSet ?? type.id}/${frameName}.png`;
	if (!stance) return `${SPRITES_DIR}/${type.spriteSet ?? type.id}/${frameName}.png`;
	return `${SPRITES_DIR}/${type.spriteSet ?? type.id}/${stanceFolder(type)}/${frameName}.png`;
}

/**
 * Индекс кадра в атласе: ячейка комплекта типа, внутри неё кадр по порядку FRAME_NAMES.
 * @param {number} typeIndex Индекс в UNIT_TYPE_LIST.
 * @param {number} frameIndex Номер кадра в FRAME_NAMES.
 * @param {boolean} [stance] Второй комплект вместо основного.
 * @returns {number}
 */
function atlasFrame(typeIndex, frameIndex, stance = false) {
	const base = stance ? STANCE_BASE[typeIndex] : SET_BASE[typeIndex];
	return base * FRAMES_PER_SET + frameIndex;
}

/**
 * @param {string} url
 * @returns {Promise<HTMLImageElement>}
 */
export function loadImage(url) {
	return new Promise((resolve, reject) => {
		const image = new Image();
		image.onload = () => resolve(image);
		image.onerror = () => reject(new Error(t('error.sprite', { url })));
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
			if (UNIT_TYPE_LIST.length === 0) {
				throw new Error('Типы юнитов не загружены: сначала дождитесь loadUnitConfig()');
			}
			buildAtlasLayout();
			/**
			 * Одна загрузка — один файл. cells — ячейки атласа, куда он рисуется. Труп общий для основного
			 * и второго комплекта, поэтому его файл попадает в две ячейки и грузится один раз.
			 */
			const jobs = [];
			UNIT_TYPE_LIST.forEach((type, typeIndex) => {
				if (type.neutral) {
					// У объекта один кадр (покой). Атаки и трупа у него нет, поэтому кадр ставится во все слоты.
					jobs.push({
						url: frameUrl(typeIndex, 'idle'),
						label: t('load.neutral', { name: typeName(type), frame: t(FRAME_LABELS.idle) }),
						cells: FRAME_NAMES.map((_, f) => atlasFrame(typeIndex, f)),
					});
					return;
				}
				const stance = stanceFolder(type);
				FRAME_NAMES.forEach((frameName, f) => {
					// Без кадра атаки файл покоя заодно рисуется в ячейку атаки.
					if (type.attackless && frameName === 'attack') return;
					// Пустая ячейка растворяет юнита при смерти без запроса файла трупа.
					if (type.noCorpse && frameName === 'corpse') return;
					const cells = [atlasFrame(typeIndex, f)];
					if (type.attackless && frameName === 'idle') {
						cells.push(atlasFrame(typeIndex, FRAME_ATTACK));
					}
					if (stance && frameName === 'corpse') {
						cells.push(atlasFrame(typeIndex, f, true));
					}
					jobs.push({
						url: frameUrl(typeIndex, frameName),
						label: t('load.frame', {
							name: typeName(type),
							frame: t(FRAME_LABELS[frameName]),
						}),
						cells,
					});
				});
				if (stance) {
					// Второй комплект всегда имеет свой кадр атаки, даже если основной комплект без него.
					for (const frameName of ['idle', 'attack']) {
						const f = FRAME_NAMES.indexOf(frameName);
						jobs.push({
							url: frameUrl(typeIndex, frameName, true),
							label: t('load.stance', {
								name: typeName(type),
								stance: t(STANCE_LABELS[stance]),
								frame: t(FRAME_LABELS[frameName]),
							}),
							cells: [atlasFrame(typeIndex, f, true)],
						});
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
							t('error.spriteSize', {
								url: job.url,
								expectedWidth: FRAME_WIDTH,
								expectedHeight: FRAME_HEIGHT,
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

			const canvas = document.createElement('canvas');
			canvas.width = FRAME_WIDTH * setCells * FRAMES_PER_SET;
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
 * Рисует idle-кадр типа в заданный прямоугольник (иконки палитры и карты редактора).
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} typeIndex Индекс в UNIT_TYPE_LIST.
 * @param {number} x
 * @param {number} y
 * @param {number} width
 * @param {number} height
 * @param {boolean} [flip] Отразить по горизонтали: спрайт нарисован лицом вправо.
 */
export function drawUnitIcon(ctx, typeIndex, x, y, width, height, flip = false, stance = false) {
	const sx = atlasFrame(typeIndex, 0, stance) * FRAME_WIDTH;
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
	return { texture, frameCount: setCells * FRAMES_PER_SET };
}

/** Resolve the same attack/stance frame for auxiliary sprite rendering. */
export function unitSpriteFrame(typeIndex, attacking = 0, stance = false) {
	return atlasFrame(typeIndex, 0, Boolean(stance && stanceFolder(UNIT_TYPE_LIST[typeIndex]))) + attacking;
}

let shadowAtlasSource = null;
let shadowAtlasCanvas = null;
/** Small, padded, softly blurred alpha silhouettes; never duplicate the full-resolution atlas on the GPU. */
export function createSpriteShadowAtlas() {
	const source = getAtlasCanvas();
	const frameCount = setCells * FRAMES_PER_SET;
	const columns = Math.min(16, frameCount), rows = Math.ceil(frameCount / columns);
	const tile = 96, padding = 4;
	if (shadowAtlasSource !== source) {
		shadowAtlasCanvas = document.createElement('canvas');
		shadowAtlasCanvas.width = columns * tile; shadowAtlasCanvas.height = rows * tile;
		const ctx = shadowAtlasCanvas.getContext('2d');
		const scratch = document.createElement('canvas'); scratch.width = scratch.height = tile;
		const brush = scratch.getContext('2d');
		for (let frame = 0; frame < frameCount; frame++) {
			brush.clearRect(0, 0, tile, tile);
			brush.filter = 'blur(1px)';
			brush.drawImage(source, frame * FRAME_WIDTH, 0, FRAME_WIDTH, FRAME_HEIGHT,
				padding, padding, tile - padding * 2, tile - padding * 2);
			ctx.drawImage(scratch, (frame % columns) * tile, Math.floor(frame / columns) * tile);
		}
		shadowAtlasSource = source;
	}
	const texture = new THREE.CanvasTexture(shadowAtlasCanvas);
	texture.minFilter = THREE.LinearMipmapLinearFilter;
	texture.magFilter = THREE.LinearFilter;
	return { texture, columns, rows, inset: padding / tile };
}

/**
 * Все юниты одним InstancedBufferGeometry, один draw call.
 * @param {Uint8Array} unitTypes Индекс типа каждого юнита.
 * @returns {{mesh: THREE.Mesh, update: (frame: import('../core/playback.js').Frame) => void, dispose: () => void}}
 */
export function createUnitSprites(unitTypes) {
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
	const aBurning = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
	const aBuff = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
	const aFlash = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
	const aFlashColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
	const aDeath = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
	const aCorpse = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
	const aDeathFlip = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
	for (const attr of [aPos, aSize, aFrame, aFlip, aBurning, aBuff, aFlash, aFlashColor, aDeath, aDeathFlip]) attr.setUsage(THREE.DynamicDrawUsage);
	/** Масштаб спрайта каждого юнита по его типу. */
	const scales = new Float32Array(n);
	/** Первый кадр комплекта каждого юнита в атласе: attack идёт сразу за idle, поэтому прибавляем attacking. */
	const baseFrame = new Float32Array(n);
	/** То же для второго комплекта (ближний бой или всадник). У типов без него совпадает с основным и не используется. */
	const stanceFrame = new Float32Array(n);
	for (let i = 0; i < n; i++) {
		const t = unitTypes[i];
		scales[i] = UNIT_TYPE_LIST[t].scale;
		baseFrame[i] = atlasFrame(t, 0);
		aCorpse.array[i] = atlasFrame(t, FRAME_CORPSE);
		stanceFrame[i] = stanceFolder(UNIT_TYPE_LIST[t]) ? atlasFrame(t, 0, true) : baseFrame[i];
	}
	geometry.setAttribute('aVegetation', new THREE.InstancedBufferAttribute(
		Float32Array.from(unitTypes,
			(type) => UNIT_TYPE_LIST[type]?.neutral ? 1 : 0), 1));
	geometry.setAttribute('aPos', aPos);
	geometry.setAttribute('aSize', aSize);
	geometry.setAttribute('aFrame', aFrame);
	geometry.setAttribute('aFlip', aFlip);
	geometry.setAttribute('aBurning', aBurning);
	geometry.setAttribute('aBuff', aBuff);
	geometry.setAttribute('aFlash', aFlash);
	geometry.setAttribute('aFlashColor', aFlashColor);
	geometry.setAttribute('aDeath', aDeath);
	geometry.setAttribute('aCorpse', aCorpse);
	geometry.setAttribute('aDeathFlip', aDeathFlip);

	const material = new THREE.ShaderMaterial({
		uniforms: {
			uMap: { value: atlas.texture },
			uTime: { value: 0 },
			uTexel: { value: new THREE.Vector2(1 / (atlas.frameCount * FRAME_WIDTH), 1 / FRAME_HEIGHT) },
			uFrameCount: { value: atlas.frameCount },
			uAspect: { value: FRAME_WIDTH / FRAME_HEIGHT },
		},
		vertexShader: VERTEX_SHADER,
		fragmentShader: FRAGMENT_SHADER,
		side: THREE.DoubleSide,
	});
	addSpriteLighting(material, 'aVegetation');
	addAtmosphere(material, 'mv', false);

	const mesh = new THREE.Mesh(geometry, material);
	mesh.frustumCulled = false;

	/**
	 * @param {import('../core/playback.js').Frame} frame
	 */
	const update = (frame) => {
		material.uniforms.uTime.value = frame.tick + frame.fraction;
		aBurning.array.set(frame.burning);
		aBurning.needsUpdate = true;
		for (let i=0;i<n;i++) {aBuff.array[i*2]=frame.protection?.[i]??0;aBuff.array[i*2+1]=frame.buffApply?.[i]??0;}
		aBuff.needsUpdate=true;
		for (let i = 0; i < n; i++) {
			aPos.array[i * 3] = frame.x[i];
			aPos.array[i * 3 + 1] = 0;
			aPos.array[i * 3 + 2] = frame.z[i];
			// Всадник в седле не рисуется отдельно: его показывает лошадь со своим комплектом.
			const dying = frame.dying?.[i] || 0;
			aSize.array[i] = (frame.alive[i] || dying) && !frame.mounted[i] ? SPRITE_WORLD_HEIGHT * scales[i] * (frame.spriteScale?.[i] ?? 1) : 0;
			aDeath.array[i] = dying ? Math.max(0.0001, frame.deathProgress[i]) : 0;
			aDeathFlip.array[i] = frame.deathFlip?.[i] || 0;
			aFrame.array[i] = (frame.stance[i] ? stanceFrame[i] : baseFrame[i]) + frame.attacking[i];
			aFlip.array[i] = frame.flip[i];
			aFlash.array[i] = frame.flash[i];
		}
		aPos.needsUpdate = true;
		aSize.needsUpdate = true;
		aFrame.needsUpdate = true;
		aFlip.needsUpdate = true;
		aFlashColor.array.set(frame.flashColor);
		aFlashColor.needsUpdate = true;
		aFlash.needsUpdate = true;
		aDeath.needsUpdate = true;
		aDeathFlip.needsUpdate = true;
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
	const aFlashColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
	for (let i = 0; i < n; i++) {
		aPos.array[i * 3] = corpses.x[i];
		aPos.array[i * 3 + 1] = 0;
		aPos.array[i * 3 + 2] = corpses.z[i];
		aSize.array[i] = SPRITE_WORLD_HEIGHT * UNIT_TYPE_LIST[corpses.types[i]].scale;
		aFrame.array[i] = atlasFrame(corpses.types[i], FRAME_CORPSE);
		aFlip.array[i] = corpses.flip[i];
	}
	geometry.setAttribute('aVegetation', new THREE.InstancedBufferAttribute(
		Float32Array.from({ length: capacity }, (_, i) => UNIT_TYPE_LIST[corpses.types[i]]?.neutral ? 1 : 0), 1));
	geometry.setAttribute('aPos', aPos);
	geometry.setAttribute('aSize', aSize);
	geometry.setAttribute('aFrame', aFrame);
	geometry.setAttribute('aFlip', aFlip);
	geometry.setAttribute('aFlash', aFlash);
	geometry.setAttribute('aFlashColor', aFlashColor);
	geometry.setAttribute('aBurning', new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1));
	geometry.setAttribute('aBuff', new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2));

	const material = new THREE.ShaderMaterial({
		uniforms: {
			uMap: { value: atlas.texture },
			uTime: { value: 0 },
			uTexel: { value: new THREE.Vector2(1 / (atlas.frameCount * FRAME_WIDTH), 1 / FRAME_HEIGHT) },
			uFrameCount: { value: atlas.frameCount },
			uAspect: { value: FRAME_WIDTH / FRAME_HEIGHT },
		},
		vertexShader: VERTEX_SHADER,
		fragmentShader: FRAGMENT_SHADER,
		side: THREE.DoubleSide,
	});
	addSpriteLighting(material, 'aVegetation');
	addAtmosphere(material, 'mv', false);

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

const crownCache = new Map();
/** Sparse points on the upper alpha silhouette, in local billboard coordinates. */
export function spriteCrown(frame) {
	if (crownCache.has(frame)) return crownCache.get(frame);
	const pixels = getAtlasCanvas().getContext('2d').getImageData(frame * FRAME_WIDTH, 0, FRAME_WIDTH, FRAME_HEIGHT).data;
	const points = [];
	for (let x = 4; x < FRAME_WIDTH; x += 8) {
		for (let y = 0; y < FRAME_HEIGHT * 0.7; y++) {
			if (pixels[(y * FRAME_WIDTH + x) * 4 + 3] < 128) continue;
			points.push([x / FRAME_WIDTH - 0.5, 1 - y / FRAME_HEIGHT]);
			break;
		}
	}
	crownCache.set(frame, points);
	return points;
}
