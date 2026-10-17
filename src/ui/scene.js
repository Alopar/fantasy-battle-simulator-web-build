/**
 * Three.js сцена: 3D-поле (диорама), небо, свет и камера.
 *
 * Небо — равнопромежуточная панорама 2:1 из assets/sky/day.png. Её нужно загрузить
 * через loadSky до первого боя: пока картинки нет, фон остаётся плоским цветом.
 *
 * Камера по умолчанию смотрит сверху под наклоном 55°.
 * Управление: перетаскивание мышью (пан), колесо (зум), WASD или стрелки (пан).
 * С зажатым Ctrl перетаскивание вращает камеру: по горизонтали вокруг вертикальной оси без ограничений,
 * по вертикали меняет наклон от почти горизонтального взгляда до почти сверху.
 */

import * as THREE from '../vendor/three.module.js';
import { MAX_HEIGHT, MAX_WIDTH } from '../core/preset.js';
import { planDecor, createShrubs } from './decor.js';

const FOV = 35;
/** Угол над плоскостью поля, под которым камера смотрит при старте. */
const DEFAULT_ELEVATION = THREE.MathUtils.degToRad(55);
/** Пределы наклона: почти горизонт и почти вертикаль (ровно 90° даёт вырождение lookAt). */
const MIN_ELEVATION = THREE.MathUtils.degToRad(1);
const MAX_ELEVATION = THREE.MathUtils.degToRad(89);
/** Радиан поворота на один пиксель перетаскивания с Ctrl. */
const ROTATE_RAD_PER_PX = 0.006;
/**
 * Нижняя граница sin(наклона) при пересчёте вертикального пана в мировые единицы.
 * Почти у горизонта без неё один пиксель уводил бы цель на десятки клеток.
 */
const PAN_MIN_SIN = 0.25;
const MIN_DISTANCE = 4;
const MAX_DISTANCE = 45;
const KEY_PAN_SPEED = 0.9;
/** Наибольший размер клетки в пикселях текстуры земли. Меньше, если поле не помещается в лимит видеокарты. */
const TILE_PX = 128;
/** Панорама неба относительно index.html. Дневной скайбокс Kenney, 4096×2048. */
const SKY_URL = 'assets/sky/day.png';
/** Запасной цвет фона, если панорама ещё не загружена. */
const SKY_FALLBACK = 0x8fc9ec;

/** @type {Promise<HTMLImageElement> | null} */
let skyLoading = null;
/** @type {HTMLImageElement | null} */
let skyImage = null;

/**
 * Грузит панораму неба до первого экрана. Повторный вызов ждёт ту же загрузку.
 * @param {(progress: {done: number, total: number, label: string}) => void} [onProgress]
 * @returns {Promise<void>}
 */
export function loadSky(onProgress) {
	if (onProgress) onProgress({ done: 0, total: 1, label: 'небо' });
	if (!skyLoading) {
		skyLoading = new Promise((resolve, reject) => {
			const image = new Image();
			image.onload = () => resolve(image);
			image.onerror = () => reject(new Error(`Не удалось загрузить небо: ${SKY_URL}`));
			image.src = SKY_URL;
		});
	}
	return skyLoading.then((image) => {
		skyImage = image;
		if (onProgress) onProgress({ done: 1, total: 1, label: 'небо' });
	});
}

/**
 * @typedef {object} SceneView
 * @property {THREE.Scene} scene
 * @property {THREE.PerspectiveCamera} camera
 * @property {(dtSeconds: number) => void} update Двигает камеру и рисует кадр.
 * @property {() => void} resetView Возвращает камеру к исходному виду: центр поля, наклон по умолчанию, без поворота, зум по размеру поля.
 * @property {() => void} dispose
 */

/**
 * @param {HTMLElement} container
 * @param {{width: number, height: number}} field Размер поля в клетках.
 * @returns {SceneView}
 */
export function createScene(container, field) {
	const renderer = new THREE.WebGLRenderer({ antialias: true });
	renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
	renderer.domElement.className = 'battle-canvas';
	container.appendChild(renderer.domElement);

	const scene = new THREE.Scene();
	const sky = createSky();
	scene.background = sky ?? new THREE.Color(SKY_FALLBACK);

	scene.add(new THREE.AmbientLight(0xffffff, 0.75));
	const sun = new THREE.DirectionalLight(0xfff3e0, 0.9);
	sun.position.set(-8, 20, 10);
	scene.add(sun);

	scene.add(createBase(field));
	scene.add(createGround(field, renderer.capabilities.maxTextureSize));
	const shrubs = createShrubs(planDecor(field));
	scene.add(shrubs.mesh);

	// Дальняя плоскость растёт с полем: на стресс-тесте 2000×1000 обычные 300 клеток обрезали бы всю сцену.
	const span = Math.hypot(field.width, field.height);
	const far = Math.max(400, span * 6);
	const near = Math.max(0.1, far / 8000);
	const camera = new THREE.PerspectiveCamera(FOV, 1, near, far);
	const homeTarget = new THREE.Vector3(field.width / 2, 0, field.height / 2);
	const target = homeTarget.clone();
	let distance = MIN_DISTANCE;
	let maxDistance = MAX_DISTANCE;
	/** Угол поворота вокруг вертикальной оси. 0 — камера со стороны +Z, как раньше. */
	let yaw = 0;
	/** Угол над плоскостью поля. */
	let elevation = DEFAULT_ELEVATION;

	const clampTarget = () => {
		target.x = THREE.MathUtils.clamp(target.x, -2, field.width + 2);
		target.z = THREE.MathUtils.clamp(target.z, -2, field.height + 2);
	};
	const clampDistance = () => {
		distance = THREE.MathUtils.clamp(distance, MIN_DISTANCE, maxDistance);
	};

	/** Дистанция, при которой всё поле помещается в кадр с учётом пропорций окна. */
	const fitDistance = () => {
		const tanHalf = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
		const needWidth = (field.width / 2 + 1.5) / (tanHalf * camera.aspect);
		const needHeight = (field.height / 2 + 1.5) / tanHalf;
		return Math.max(needWidth, needHeight);
	};

	const placeCamera = () => {
		const horizontal = distance * Math.cos(elevation);
		camera.position.set(
			target.x + horizontal * Math.sin(yaw),
			target.y + distance * Math.sin(elevation),
			target.z + horizontal * Math.cos(yaw),
		);
		camera.lookAt(target);
	};

	/**
	 * Сдвигает цель в мировых единицах относительно взгляда камеры.
	 * @param {number} right Сдвиг вправо от камеры.
	 * @param {number} forward Сдвиг от камеры вглубь сцены.
	 */
	const panView = (right, forward) => {
		// Взгляд по плоскости поля: от камеры к цели. Вправо — перпендикуляр к нему.
		const forwardX = -Math.sin(yaw);
		const forwardZ = -Math.cos(yaw);
		const rightX = Math.cos(yaw);
		const rightZ = -Math.sin(yaw);
		target.x += rightX * right + forwardX * forward;
		target.z += rightZ * right + forwardZ * forward;
		clampTarget();
	};

	const pressed = new Set();
	const dom = renderer.domElement;
	let dragging = false;
	/** Режим фиксируется на нажатии: отпустили Ctrl посреди жеста, жест не меняется. */
	let dragRotates = false;
	let lastX = 0;
	let lastY = 0;

	/** Размер одного пикселя экрана в мировых единицах у цели. */
	const worldPerPixel = () => {
		const viewHeight = Math.max(1, dom.clientHeight);
		return (2 * distance * Math.tan(THREE.MathUtils.degToRad(FOV / 2))) / viewHeight;
	};

	const onPointerDown = (event) => {
		dragging = true;
		dragRotates = event.ctrlKey;
		lastX = event.clientX;
		lastY = event.clientY;
		dom.setPointerCapture(event.pointerId);
	};
	const onPointerMove = (event) => {
		if (!dragging) return;
		const dx = event.clientX - lastX;
		const dy = event.clientY - lastY;
		lastX = event.clientX;
		lastY = event.clientY;
		if (dragRotates) {
			// Горизонталь крутит вокруг вертикальной оси без предела, вертикаль меняет наклон в заданных пределах.
			yaw -= dx * ROTATE_RAD_PER_PX;
			elevation = THREE.MathUtils.clamp(
				elevation + dy * ROTATE_RAD_PER_PX,
				MIN_ELEVATION,
				MAX_ELEVATION,
			);
			return;
		}
		const scale = worldPerPixel();
		panView(-dx * scale, (dy * scale) / Math.max(Math.sin(elevation), PAN_MIN_SIN));
	};
	const onPointerUp = (event) => {
		dragging = false;
		if (dom.hasPointerCapture(event.pointerId)) dom.releasePointerCapture(event.pointerId);
	};
	const onWheel = (event) => {
		event.preventDefault();
		distance *= Math.exp(event.deltaY * 0.001);
		clampDistance();
	};
	const onKeyDown = (event) => {
		pressed.add(event.code);
	};
	const onKeyUp = (event) => {
		pressed.delete(event.code);
	};

	dom.addEventListener('pointerdown', onPointerDown);
	dom.addEventListener('pointermove', onPointerMove);
	dom.addEventListener('pointerup', onPointerUp);
	dom.addEventListener('pointercancel', onPointerUp);
	dom.addEventListener('wheel', onWheel, { passive: false });
	window.addEventListener('keydown', onKeyDown);
	window.addEventListener('keyup', onKeyUp);

	let initialized = false;
	const resize = () => {
		const width = Math.max(1, container.clientWidth);
		const height = Math.max(1, container.clientHeight);
		renderer.setSize(width, height, false);
		dom.style.width = `${width}px`;
		dom.style.height = `${height}px`;
		camera.aspect = width / height;
		camera.updateProjectionMatrix();
		if (!initialized) {
			initialized = true;
			const fit = fitDistance();
			maxDistance = Math.max(MAX_DISTANCE, fit * 2.5);
			distance = fit;
		}
	};
	const observer = new ResizeObserver(resize);
	observer.observe(container);
	resize();
	placeCamera();

	/**
	 * @param {number} dtSeconds
	 */
	const update = (dtSeconds) => {
		let dx = 0;
		let dz = 0;
		if (pressed.has('KeyA') || pressed.has('ArrowLeft')) dx -= 1;
		if (pressed.has('KeyD') || pressed.has('ArrowRight')) dx += 1;
		if (pressed.has('KeyW') || pressed.has('ArrowUp')) dz -= 1;
		if (pressed.has('KeyS') || pressed.has('ArrowDown')) dz += 1;
		if (dx !== 0 || dz !== 0) {
			const speed = distance * KEY_PAN_SPEED * dtSeconds;
			// W и S тянут по глубине сцены: W (dz < 0) — вперёд от камеры.
			panView(dx * speed, -dz * speed);
		}
		placeCamera();
		renderer.render(scene, camera);
	};

	const resetView = () => {
		target.copy(homeTarget);
		yaw = 0;
		elevation = DEFAULT_ELEVATION;
		distance = THREE.MathUtils.clamp(fitDistance(), MIN_DISTANCE, maxDistance);
		placeCamera();
	};

	const dispose = () => {
		observer.disconnect();
		dom.removeEventListener('pointerdown', onPointerDown);
		dom.removeEventListener('pointermove', onPointerMove);
		dom.removeEventListener('pointerup', onPointerUp);
		dom.removeEventListener('pointercancel', onPointerUp);
		dom.removeEventListener('wheel', onWheel);
		window.removeEventListener('keydown', onKeyDown);
		window.removeEventListener('keyup', onKeyUp);
		shrubs.dispose();
		sky?.dispose();
		renderer.dispose();
		// Освобождаем WebGL-контекст: при возврате в меню бои пересоздаются, а браузер ограничивает их число.
		renderer.forceContextLoss();
		dom.remove();
	};

	return { scene, camera, update, resetView, dispose };
}

/**
 * Панорама как фон сцены. Three.js сам разворачивает её в куб по направлению взгляда,
 * поэтому небо не зависит от дальней плоскости камеры.
 * @returns {THREE.Texture | null}
 */
function createSky() {
	if (!skyImage) return null;
	const texture = new THREE.Texture(skyImage);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.mapping = THREE.EquirectangularReflectionMapping;
	// Шов панорамы смыкается: без повтора по горизонтали на стыке видна полоска.
	texture.wrapS = THREE.RepeatWrapping;
	texture.magFilter = THREE.LinearFilter;
	texture.minFilter = THREE.LinearFilter;
	texture.generateMipmaps = false;
	texture.needsUpdate = true;
	return texture;
}

/**
 * Объёмное основание диорамы под полем.
 * @param {{width: number, height: number}} field
 * @returns {THREE.Mesh}
 */
function createBase(field) {
	const geometry = new THREE.BoxGeometry(field.width + 0.8, 0.6, field.height + 0.8);
	const material = new THREE.MeshStandardMaterial({ color: 0x5a3d26, roughness: 0.9 });
	const mesh = new THREE.Mesh(geometry, material);
	// Верхняя грань основания на y = -0.02, чтобы не совпадать с поверхностью поля (z-fighting).
	mesh.position.set(field.width / 2, -0.32, field.height / 2);
	return mesh;
}

/**
 * Поверхность поля с сеткой клеток.
 * @param {{width: number, height: number}} field
 * @param {number} maxTextureSize Наибольший размер текстуры у видеокарты.
 * @returns {THREE.Mesh}
 */
function createGround(field, maxTextureSize) {
	const longest = Math.max(field.width, field.height, 1);
	const huge = field.width * field.height > MAX_WIDTH * MAX_HEIGHT;
	// На огромном поле текстура не больше 4096 по стороне: иначе холст не влезает в лимит видеокарты.
	const textureCap = huge ? Math.min(maxTextureSize, 4096) : maxTextureSize;
	const cellPx = Math.max(1, Math.min(TILE_PX, Math.floor(textureCap / longest)));
	const canvas = document.createElement('canvas');
	canvas.width = field.width * cellPx;
	canvas.height = field.height * cellPx;
	const ctx = canvas.getContext('2d');

	if (huge) {
		ctx.fillStyle = 'rgb(110, 164, 68)';
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		ctx.fillStyle = 'rgba(70, 120, 210, 0.12)';
		ctx.fillRect(0, 0, (field.width / 2) * cellPx, canvas.height);
		ctx.fillStyle = 'rgba(210, 70, 70, 0.12)';
		const mid = Math.ceil(field.width / 2) * cellPx;
		ctx.fillRect(mid, 0, canvas.width - mid, canvas.height);
	} else {
		for (let y = 0; y < field.height; y++) {
			for (let x = 0; x < field.width; x++) {
				const shade = (x * 37 + y * 91) % 23;
				ctx.fillStyle = `rgb(${96 + shade}, ${152 + shade}, ${56 + Math.floor(shade / 2)})`;
				ctx.fillRect(x * cellPx, y * cellPx, cellPx, cellPx);
			}
		}
	}
	ctx.strokeStyle = 'rgba(40, 80, 30, 0.35)';
	ctx.lineWidth = 1;
	for (let x = 0; x <= field.width; x++) {
		ctx.beginPath();
		ctx.moveTo(x * cellPx + 0.5, 0);
		ctx.lineTo(x * cellPx + 0.5, canvas.height);
		ctx.stroke();
	}
	for (let y = 0; y <= field.height; y++) {
		ctx.beginPath();
		ctx.moveTo(0, y * cellPx + 0.5);
		ctx.lineTo(canvas.width, y * cellPx + 0.5);
		ctx.stroke();
	}

	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.anisotropy = 4;

	const geometry = new THREE.PlaneGeometry(field.width, field.height);
	const material = new THREE.MeshStandardMaterial({ map: texture, roughness: 1 });
	const mesh = new THREE.Mesh(geometry, material);
	mesh.rotation.x = -Math.PI / 2;
	mesh.position.set(field.width / 2, 0, field.height / 2);
	return mesh;
}
