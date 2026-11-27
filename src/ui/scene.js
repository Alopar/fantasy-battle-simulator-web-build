import { createPlantMap } from '../core/plants.js';
/**
 * Three.js сцена: поле внутри цельного ландшафта, небо, свет и камера.
 *
 * Небо — равнопромежуточная панорама 2:1 из assets/sky/day.png. Её нужно загрузить
 * через loadSky до первого боя: пока картинки нет, фон остаётся плоским цветом.
 *
 * Камера по умолчанию смотрит под наклоном 28° с горизонтом.
 * Управление: левый клик выбирает клетку, средняя кнопка вращает камеру,
 * правая перетаскивает её по полю, колесо меняет зум, WASD или стрелки тоже двигают камеру.
 * Вращение: по горизонтали вокруг вертикальной оси без ограничений,
 * по вертикали наклон от почти горизонтального взгляда до почти сверху.
 * Сенсорные джойстики управляют свободным полётом и направлением взгляда.
 */

import * as THREE from '../vendor/three.module.js';
import { createShadowCompositor } from './shadowBlending.js';
import { t } from '../i18n/index.js';
import { planDecor, createShrubs, createLandscapeDecor } from './decor.js';
import { createTerrain } from './terrain.js';
import { bakeTerrainTexture } from './terrainMaterial.js';
import { SUN_DIRECTION } from './daylight.js';
import { battlefieldFogRange, landscapeFogDepth } from './atmosphere.js';
import { createGrass } from './grass.js';
import { getGraphicsSettings, subscribeGraphics } from './graphicsSettings.js';
import { bindBattleCamera } from './input/battleCamera.js';
import { createBattleFlight } from './battleFlight.js';
import { getBattleSettings, setBattleGridVisible } from './battleSettings.js';

/** Вертикальный угол шире удвоенного наклона: горизонт входит в начальный кадр. */
const FOV = 65;
/** Угол над плоскостью поля, под которым камера смотрит при старте. */
const DEFAULT_ELEVATION = THREE.MathUtils.degToRad(28);
/** Пределы наклона: почти горизонт и почти вертикаль (ровно 90° даёт вырождение lookAt). */
const MIN_ELEVATION = THREE.MathUtils.degToRad(1);
const MAX_ELEVATION = THREE.MathUtils.degToRad(89);
/** Радиан поворота на один пиксель перемещения указателя. */
const ROTATE_RAD_PER_PX = 0.006;
/**
 * Нижняя граница sin(наклона) при пересчёте вертикального пана в мировые единицы.
 * Почти у горизонта без неё один пиксель уводил бы цель на десятки клеток.
 */
const PAN_MIN_SIN = 0.25;
const MIN_DISTANCE = 4;
const MAX_DISTANCE = 45;
const KEY_PAN_SPEED = 0.9;
/** Панорама неба относительно index.html. Дневной скайбокс Kenney, 4096×2048. */
const SKY_URL = 'assets/sky/day.png';
/** Запасной цвет фона, если панорама ещё не загружена. */
const SKY_FALLBACK = 0xb9cbd5;

/** Round up the terrain coverage so nearby slider values can share the same meshes. */
function landscapeGeometryDistance(distance) {
	return Math.ceil(distance / 25) * 25;
}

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
	if (onProgress) onProgress({ done: 0, total: 1, label: t('load.sky') });
	if (!skyLoading) {
		skyLoading = new Promise((resolve, reject) => {
			const image = new Image();
			image.onload = () => resolve(image);
			image.onerror = () => reject(new Error(t('error.sky', { url: SKY_URL })));
			image.src = SKY_URL;
		});
	}
	return skyLoading.then((image) => {
		skyImage = image;
		if (onProgress) onProgress({ done: 1, total: 1, label: t('load.sky') });
	});
}

/**
 * @typedef {object} SceneView
 * @property {THREE.Scene} scene
 * @property {THREE.PerspectiveCamera} camera
 * @property {(texture: THREE.Texture | null) => void} setDirtTexture Shared cell staining for grass.
 * @property {(dtSeconds: number) => void} update Двигает камеру и рисует кадр.
 * @property {() => void} resetView Возвращает камеру к исходному виду: центр поля, наклон по умолчанию, без поворота, зум по размеру поля.
 * @property {() => boolean} toggleGrid Переключает сетку и возвращает её новое состояние.
 * @property {boolean} gridVisible Текущее состояние сетки.
 * @property {() => void} dispose
 * @property {{x: number, y: number} | null} selectedCell Клетка последнего левого клика. null, пока клик не попал в поле.
 * @property {{x: number, y: number} | null} hoveredCell Клетка под курсором, пересчитывается и при движении камеры.
 */

/**
 * @param {HTMLElement} container
 * @param {{width: number, height: number}} field Размер поля в клетках.
 * @param {{seed?: number, plants?: ReturnType<typeof createPlantMap>}} [options]
 * @returns {SceneView}
 */
export function createScene(container, field, { seed = 0, plants = createPlantMap(field,seed) } = {}) {
	const renderer = new THREE.WebGLRenderer({ antialias: true });
	const shadowCompositor = createShadowCompositor(renderer);
	renderer.domElement.className = 'battle-canvas';
	container.appendChild(renderer.domElement);

	const scene = new THREE.Scene();
	const haze = new THREE.Color(0xb8cbdc);
	const sky = createSky(haze);
	scene.background = sky ?? new THREE.Color(SKY_FALLBACK);
	scene.fog = new THREE.Fog(haze, 0, 1);

	scene.add(new THREE.AmbientLight(0xffffff, 0.04));
	scene.add(new THREE.HemisphereLight(0xe7efff, 0x8b8d7b, 0.26));
	const sun = new THREE.DirectionalLight(0xfffaf2, 2.9);
	sun.position.set(SUN_DIRECTION.x, SUN_DIRECTION.y, SUN_DIRECTION.z);
	scene.add(sun);

	let terrain = null;
	let bakedTerrain = null;
	let terrainBakeFailed = false;
	let environmentTime = 0;
	let landscape = null;
	let worldReach = 0;
	let builtDetail = 0;
	let builtDistance = 0;
	let rebuildTimer = 0;
	let graphics = getGraphicsSettings();
	let gridVisible = getBattleSettings().showGrid;
	const shrubs = createShrubs(planDecor(field,seed,plants));
	scene.add(shrubs.mesh);
	let grass = null;
	let dirtTexture = null;
	const syncGrass = () => {
		if (!terrain) return;
		const { showGrass, grassDistance, grassDensity } = graphics;
		if (showGrass) {
			if (grass) { grass.setDrawDistance(grassDistance); grass.setDensity(grassDensity); return; }
			grass = createGrass(field, seed, { plants, reach: worldReach, heightAt: terrain.heightAt, drawDistance: grassDistance, density: grassDensity });
			grass.setDirtTexture(dirtTexture);
			grass.update(0, camera);
			scene.add(grass.mesh);
		} else if (grass) {
			scene.remove(grass.mesh);
			grass.dispose();
			grass = null;
		}
	};
	const span = Math.hypot(field.width, field.height);
	const fogMargin = Math.max(32, span * 0.1);
	const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, Math.max(400, span * 6));
	const homeTarget = new THREE.Vector3(field.width / 2, 0, field.height / 2);
	const target = homeTarget.clone();
	let distance = MIN_DISTANCE;
	let maxDistance = MAX_DISTANCE;
	let flight = null;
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

	/** Fit the projected field corners AND sprite tops at the default viewing angle. */
	const fitDistance = () => {
		const tanHalf = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
		const sin = Math.sin(DEFAULT_ELEVATION), cos = Math.cos(DEFAULT_ELEVATION);
		let fit = MIN_DISTANCE;
		for (const x of [-field.width / 2 - 1, field.width / 2 + 1]) {
			for (const z of [-field.height / 2 - 1, field.height / 2 + 1]) {
				for (const y of [0, 4]) {
					const towardCamera = y * sin + z * cos;
					fit = Math.max(fit, towardCamera + Math.abs(x) / (tanHalf * camera.aspect),
						towardCamera + Math.abs(y * cos - z * sin) / tanHalf);
				}
			}
		}
		return fit * 1.12;
	};

	const syncTerrainMaterial = () => {
		if (graphics.bakedTerrain && !bakedTerrain && !terrainBakeFailed) {
			try { bakedTerrain = bakeTerrainTexture(renderer, seed, field); }
			catch (error) { terrainBakeFailed = true; console.warn('Terrain texture bake failed', error); }
		}
		terrain.setBakedSurface(graphics.bakedTerrain ? bakedTerrain : null);
	};

	// Cover even the widest permitted orbit; the outer edge is fully fogged before clipping.
	const configureLandscape = () => {
		const { terrainDetail } = graphics;
		const geometryDistance = landscapeGeometryDistance(graphics.landscapeDistance);
		// The camera can orbit outside the field. Include its offset, the farthest
		// battlefield corner, and room for the camera to rise above a hill.
		const furthestFog = maxDistance + Math.hypot(field.width + 2, field.height + 2) + 100
			+ Math.max(4, span * 0.04) + landscapeFogDepth(span, geometryDistance);
		const reach = Math.ceil(maxDistance + 2 + furthestFog + fogMargin);
		if (terrain && terrainDetail === builtDetail && geometryDistance === builtDistance && reach <= worldReach) return;
		if (terrain) {
			scene.remove(terrain.group, landscape.group);
			if (grass) { scene.remove(grass.mesh); grass.dispose(); grass = null; }
			terrain.dispose(); landscape.dispose();
		}
		worldReach = reach;
		builtDetail = terrainDetail;
		builtDistance = geometryDistance;
		terrain = createTerrain(field, { seed, reach, detail: terrainDetail / 100 });
		syncTerrainMaterial();
		landscape = createLandscapeDecor(field, terrain, seed, {
			compact: geometryDistance <= 50, showShadows: graphics.showShadows && graphics.showLandscapeShadows,
			treeDensity: graphics.treeDensity,
		});
		terrain.setGridVisible(gridVisible);
		scene.add(terrain.group, landscape.group);
		syncGrass();
	};

	const placeCamera = () => {
		if (flight) flight.apply(maxDistance);
		else {
			const horizontal = distance * Math.cos(elevation);
			camera.position.set(
				target.x + horizontal * Math.sin(yaw),
				target.y + distance * Math.sin(elevation),
				target.z + horizontal * Math.cos(yaw),
			);
			camera.position.y = Math.max(camera.position.y, (terrain?.heightAt(camera.position.x, camera.position.z) ?? 0) + 1);
			camera.lookAt(target);
		}
		const range = battlefieldFogRange(camera.position, field, graphics.landscapeDistance);
		scene.fog.near = range.near;
		scene.fog.far = range.far;
		const far = range.far + fogMargin;
		if (camera.far !== far) {
			camera.far = far;
			camera.updateProjectionMatrix();
		}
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

	const dom = renderer.domElement;
	/** @type {{x: number, y: number} | null} */
	let selectedCell = null;

	const raycaster = new THREE.Raycaster();
	const pointerNdc = new THREE.Vector2();
	const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
	const groundHit = new THREE.Vector3();

	/** Размер одного пикселя экрана в мировых единицах у цели. */
	const worldPerPixel = () => {
		const viewHeight = Math.max(1, dom.clientHeight);
		return (2 * distance * Math.tan(THREE.MathUtils.degToRad(FOV / 2))) / viewHeight;
	};

	/**
	 * Клетка поля под указателем. null, если луч не попал в поле.
	 * @param {number} clientX
	 * @param {number} clientY
	 * @returns {{x: number, y: number} | null}
	 */
	const cellAt = (clientX, clientY) => {
		const rect = dom.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return null;
		if (clientX < rect.left || clientX >= rect.right || clientY < rect.top || clientY >= rect.bottom) return null;
		pointerNdc.set(
			((clientX - rect.left) / rect.width) * 2 - 1,
			-((clientY - rect.top) / rect.height) * 2 + 1,
		);
		camera.updateMatrixWorld();
		raycaster.setFromCamera(pointerNdc, camera);
		if (!raycaster.ray.intersectPlane(groundPlane, groundHit)) return null;
		const x = Math.floor(groundHit.x);
		const y = Math.floor(groundHit.z);
		if (x < 0 || y < 0 || x >= field.width || y >= field.height) return null;
		return { x, y };
	};

	const startFlight = () => {
		if (!flight) {
			placeCamera();
			flight = createBattleFlight(camera, field, (x, z) => terrain.heightAt(x, z));
		}
		return flight;
	};

	const controls = bindBattleCamera(dom, {
		pan(dx, dy) {
			flight = null;
			const scale = worldPerPixel();
			panView(-dx * scale, (dy * scale) / Math.max(Math.sin(elevation), PAN_MIN_SIN));
		},
		rotate(dx, dy) {
			flight = null;
			yaw -= dx * ROTATE_RAD_PER_PX;
			elevation = THREE.MathUtils.clamp(elevation + dy * ROTATE_RAD_PER_PX, MIN_ELEVATION, MAX_ELEVATION);
		},
		zoom(factor) {
			flight = null;
			distance *= factor;
			clampDistance();
		},
		keyboardPan(right, forward, dt) {
			flight = null;
			const speed = distance * KEY_PAN_SPEED * dt;
			panView(right * speed, forward * speed);
		},
		fly(movement, look, dt) {
			startFlight().step(movement, look, dt);
		},
		dolly(scale) {
			startFlight().dolly(scale);
			// Each pinch update uses the bounded pose, even between render frames.
			flight.apply(maxDistance);
		},
		select({ x, y }) {
			// Apply pending camera motion before raycasting on the release frame.
			placeCamera();
			selectedCell = cellAt(x, y);
			dom.dispatchEvent(new CustomEvent('battle-cell-select', { bubbles: true, detail: selectedCell }));
		},
	});

	const resizeBuffer = () => {
		const width = Math.max(1, container.clientWidth);
		const height = Math.max(1, container.clientHeight);
		const rect = container.getBoundingClientRect();
		const screenWidth = Math.round((rect.width || width) * (window.devicePixelRatio || 1));
		const nativeRatio = Math.min(2, screenWidth / width);
		const ratio = Math.max(1 / Math.min(width, height), nativeRatio * graphics.renderScale / 100);
		if (dom.width !== Math.floor(width * ratio) || dom.height !== Math.floor(height * ratio)
			|| renderer.getPixelRatio() !== ratio) renderer.setDrawingBufferSize(width, height, ratio);
	};

	let initialized = false;
	const resize = () => {
		const width = Math.max(1, container.clientWidth);
		const height = Math.max(1, container.clientHeight);
		resizeBuffer();
		dom.style.width = `${width}px`;
		dom.style.height = `${height}px`;
		camera.aspect = width / height;
		camera.updateProjectionMatrix();
		if (!initialized) {
			initialized = true;
			const fit = fitDistance();
			maxDistance = Math.max(MAX_DISTANCE, fit * 2.5);
			distance = fit;
		} else {
			maxDistance = Math.max(MAX_DISTANCE, fitDistance() * 2.5);
			clampDistance();
		}
		configureLandscape();
		placeCamera();
	};
	const observer = new ResizeObserver(resize);
	observer.observe(container);
	window.addEventListener('resize', resize);
	resize();
	const unsubscribeGraphics = subscribeGraphics(() => {
		const previous = graphics;
		graphics = getGraphicsSettings();
		if (graphics.renderScale !== previous.renderScale) resizeBuffer();
		if (graphics.bakedTerrain !== previous.bakedTerrain) syncTerrainMaterial();
		if (graphics.terrainDetail !== previous.terrainDetail || graphics.treeDensity !== previous.treeDensity
			|| landscapeGeometryDistance(graphics.landscapeDistance) !== landscapeGeometryDistance(previous.landscapeDistance)) {
			// Coalesce geometry changes while a graphics slider is being dragged.
			clearTimeout(rebuildTimer);
			rebuildTimer = setTimeout(() => {
				rebuildTimer = 0;
				configureLandscape();
				landscape.setTreeDensity(graphics.treeDensity);
				landscape.setShadowsVisible(graphics.showShadows && graphics.showLandscapeShadows);
				placeCamera();
			}, 140);
		}
		const shadowsVisible = graphics.showShadows && graphics.showLandscapeShadows;
		if (!shadowsVisible || !rebuildTimer) landscape.setShadowsVisible(shadowsVisible);
		if (graphics.showGrass !== previous.showGrass || graphics.grassDistance !== previous.grassDistance
			|| graphics.grassDensity !== previous.grassDensity) syncGrass();
		placeCamera();
	});

	/**
	 * @param {number} dtSeconds
	 */
	const update = (dtSeconds) => {
		if (Number.isFinite(dtSeconds)) environmentTime += Math.max(0, Math.min(dtSeconds, 0.1));
		if (graphics.bakedTerrain && !bakedTerrain && !terrainBakeFailed) syncTerrainMaterial();
		terrain?.update(environmentTime);
		controls.update(dtSeconds);
		placeCamera();
		grass?.update(dtSeconds, camera);
		shadowCompositor.render(scene, camera, graphics.showShadows);
	};

	const resetView = () => {
		flight = null;
		target.copy(homeTarget);
		yaw = 0;
		elevation = DEFAULT_ELEVATION;
		distance = THREE.MathUtils.clamp(fitDistance(), MIN_DISTANCE, maxDistance);
		placeCamera();
	};

	const dispose = () => {
		clearTimeout(rebuildTimer);
		window.removeEventListener('resize', resize);
		observer.disconnect();
		controls.dispose();
		shrubs.dispose();
		unsubscribeGraphics();
		grass?.dispose();
		terrain.dispose();
		bakedTerrain?.dispose();
		landscape.dispose();
		sky?.dispose();
		shadowCompositor.dispose();
		renderer.dispose();
		// Освобождаем WebGL-контекст: при возврате в меню бои пересоздаются, а браузер ограничивает их число.
		renderer.forceContextLoss();
		dom.remove();
	};

	return {
		scene,
		camera,
		setDirtTexture(texture) { dirtTexture = texture; grass?.setDirtTexture(texture); },
		update,
		resetView,
		get gridVisible() { return gridVisible; },
		toggleGrid() {
			gridVisible = !gridVisible;
			terrain.setGridVisible(gridVisible);
			setBattleGridVisible(gridVisible);
			return gridVisible;
		},
		dispose,
		get hoveredCell() {
			const point = controls.hover;
			return point ? cellAt(point.x, point.y) : null;
		},
		get selectedCell() {
			return selectedCell ? { x: selectedCell.x, y: selectedCell.y } : null;
		},
	};
}

/**
 * Панорама как фон сцены. Three.js сам разворачивает её в куб по направлению взгляда,
 * поэтому небо не зависит от дальней плоскости камеры.
 * @returns {THREE.Texture | null}
 */
function createSky(haze) {
	if (!skyImage) return null;
	const canvas = document.createElement('canvas');
	canvas.width = skyImage.naturalWidth;
	canvas.height = skyImage.naturalHeight;
	const ctx = canvas.getContext('2d');
	ctx.drawImage(skyImage, 0, 0);
	// Merge every azimuth of the sky horizon into the same atmospheric color as the terrain.
	const rgb = haze.getStyle();
	const gradient = ctx.createLinearGradient(0, canvas.height * 0.28, 0, canvas.height * 0.5);
	gradient.addColorStop(0, 'rgba(185, 203, 213, 0)');
	gradient.addColorStop(1, rgb);
	ctx.fillStyle = gradient;
	ctx.fillRect(0, canvas.height * 0.28, canvas.width, canvas.height * 0.72);
	const texture = new THREE.CanvasTexture(canvas);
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
