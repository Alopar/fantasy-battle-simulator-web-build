/** Summer meadow surface. Image data is shared; GPU textures belong to each terrain. */
import * as THREE from '../vendor/three.module.js';
import { SUN_DIRECTION } from './daylight.js';

const SURFACES = ['meadow', 'dry-meadow', 'woodland-soil', 'limestone'];
let loading;
let loadedImages;
export function loadTerrainTextures() {
	if (!loading) loading = Promise.all(SURFACES.map((name) => new Promise((resolve, reject) => {
		const image = new Image();
		image.onload = () => resolve(image);
		image.onerror = () => reject(new Error(`Terrain texture failed: ${name}`));
		image.src = `assets/terrain/summer/${name}.png`;
	}))).then((images) => { loadedImages = images; return images; }).catch((error) => { loading = null; throw error; });
	return loading;
}

const LAND_INPUTS_SHADER = /* glsl */ `
uniform sampler2D uMeadow;
uniform sampler2D uDryMeadow;
uniform sampler2D uSoil;
uniform sampler2D uStone;
uniform vec2 uTerrainSeed;
uniform vec2 uTerrainField;
uniform float uSurfaceScale;

float landHash(vec2 p) {
	return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float landNoise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(landHash(i), landHash(i + vec2(1, 0)), f.x),
		mix(landHash(i + vec2(0, 1)), landHash(i + vec2(1, 1)), f.x), f.y);
}
`;

const DETAILED_SHADER = /* glsl */ `
uniform float uCloudTime;
uniform vec2 uCloudProjection;
varying vec3 vTerrainPosition;
varying float vTerrainSun;

// Large, soft cloud silhouettes move in world space and dim direct sun only.
float landCloudSun() {
	vec2 p = vTerrainPosition.xz;
	vec2 outside = max(max(-p, p - uTerrainField), vec2(0.0));
	float regionalMix = smoothstep(uSurfaceScale, uSurfaceScale * 6.0, length(outside));
	// Project the elevated ground toward the same cloud layer along the sun direction.
	vec2 q = p - vTerrainPosition.y * uCloudProjection + uTerrainSeed * 2.7;
	q -= vec2(1.30, 0.46) * uCloudTime;
	float local = landNoise(q * 0.025 + 137.2) * 0.78
		+ landNoise(q * 0.061 + 59.4) * 0.22;
	float regional = landNoise(q * 0.007 + 81.6) * 0.80
		+ landNoise(q * 0.017 + 23.8) * 0.20;
	float cloud = smoothstep(0.40, 0.70, mix(local, regional, regionalMix));
	return 1.0 - cloud * 0.48;
}
// Analytic gradient of quintic value noise: smooth through cell boundaries,
// independent of texture texels, frame time and finite-difference sampling.
vec2 landHeightGradient(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	vec2 u = f*f*f*(f*(f*6.0-15.0)+10.0);
	vec2 du = 30.0*f*f*(f-1.0)*(f-1.0);
	float a = landHash(i), b = landHash(i+vec2(1,0));
	float c = landHash(i+vec2(0,1)), d = landHash(i+vec2(1,1));
	return vec2(mix(b-a,d-c,u.y)*du.x, mix(c-a,d-b,u.x)*du.y);
}
vec2 landSurfaceSlope() {
	vec2 p = vTerrainPosition.xz + uTerrainSeed;
	// Filter each band before its features become subpixel, keeping distant ground stable.
	vec2 footprint = max(abs(dFdx(vTerrainPosition.xz)), abs(dFdy(vTerrainPosition.xz)));
	float pixels = max(footprint.x, footprint.y);
	float broad = 1.0-smoothstep(0.12,0.42,pixels*0.35);
	float fine = 1.0-smoothstep(0.12,0.42,pixels*0.85);
	return landHeightGradient(p*0.35) * (0.198*0.35) * broad
		+ landHeightGradient(p*0.85+vec2(37.2,91.4)) * (0.044*0.85) * fine;
}
`;

const ALBEDO_SHADER = /* glsl */ `
// Two rotated, offset samples hide tile landmarks without a texture atlas or seams.
vec3 landSample(sampler2D surface, vec2 p, float blend) {
	vec3 a = texture2D(surface, p).rgb;
	vec3 b = texture2D(surface, mat2(0.6, -0.8, 0.8, 0.6) * p + vec2(0.37, 0.71)).rgb;
	return mix(a, b, blend);
}
vec3 summerGround(vec2 p) {
	vec2 q = p + uTerrainSeed;
	// Blend independent fixed-coordinate masks, rather than stretching coordinates
	// radially: this keeps the transition from producing concentric bands.
	vec2 outside = max(max(-p, p - uTerrainField), vec2(0.0));
	float regionalMix = smoothstep(uSurfaceScale * 0.5, uSurfaceScale * 5.0, length(outside));
	vec2 warp = vec2(landNoise(q * 0.006 + 17.2), landNoise(q * 0.006 + 83.1)) - 0.5;
	vec2 regional = mat2(0.8, -0.6, 0.6, 0.8) * q + warp * 38.0;
	float broad = mix(landNoise(q * 0.035), landNoise(regional * 0.007 + 41.3), regionalMix);
	float medium = mix(landNoise(q * 0.13 + 29.3), landNoise(regional * 0.022 + 67.1), regionalMix);
	float fine = mix(landNoise(q * 0.63 + 71.7), landNoise(regional * 0.055 + 13.9), regionalMix);
	float moisture = broad * 0.65 + medium * 0.35;
	// Lush green is a rare reward; most of the meadow is softly sun-dried.
	float lush = 1.0 - smoothstep(0.25, 0.43, moisture);
	float dry = mix(0.68, 0.10, lush);
	float soil = smoothstep(0.65, 0.87, mix(medium * 0.68 + fine * 0.32, medium * 0.90 + fine * 0.10, regionalMix)) * 0.72;
	float stone = smoothstep(0.69, 0.88, mix(landNoise(q * 0.085 + 113.2), landNoise(regional * 0.014 + 113.2), regionalMix) * 0.8 + fine * 0.2);
	vec2 uv = p / 3.0;
	float blend = smoothstep(0.18, 0.82, medium);
	vec3 grass = landSample(uMeadow, uv, blend);
	vec3 straw = landSample(uDryMeadow, uv, blend);
	vec3 earth = landSample(uSoil, uv, blend);
	vec3 rock = landSample(uStone, uv, blend);
	// Neutralize yellow in the source albedos, preserving their fine detail.
	float grassLuma = dot(grass, vec3(0.2126, 0.7152, 0.0722));
	grass = mix(vec3(grassLuma), grass, mix(0.72, 0.90, lush)) * vec3(0.95, 1.025, 1.12);
	float strawLuma = dot(straw, vec3(0.2126, 0.7152, 0.0722));
	straw = mix(vec3(strawLuma) * vec3(0.88, 1.035, 0.78), straw, 0.50);
	earth *= vec3(0.98, 1.02, 1.10);
	vec3 surface = mix(grass, straw, dry);
	surface = mix(surface, earth, soil);
	surface = mix(surface, rock, stone * 0.75);
	// Broad color structure stays visible after the small texture details mip away.
	vec3 cool = vec3(0.96, 1.02, 1.06), warm = vec3(1.025, 1.02, 1.0);
	return surface * 1.12 * mix(cool, warm, broad) * mix(0.94, 1.07, medium);
}
`;

const BAKE_MAPPING_SHADER = /* glsl */ `
uniform vec2 uBakeCenter;
uniform vec2 uBakeScale;
const float BAKE_LIMIT = 0.96;
`;

function terrainTexture(image, anisotropy) {
	const texture = new THREE.Texture(image);
	texture.needsUpdate = true;
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.wrapS = texture.wrapT = THREE.MirroredRepeatWrapping;
	texture.anisotropy = anisotropy;
	return texture;
}

function albedoUniforms(textures, seed, field) {
	return {
		uTerrainField: { value: new THREE.Vector2(field.width, field.height) },
		uSurfaceScale: { value: Math.max(12, Math.min(65, Math.hypot(field.width, field.height) * 0.16)) },
		uMeadow: { value: textures[0] }, uDryMeadow: { value: textures[1] },
		uSoil: { value: textures[2] }, uStone: { value: textures[3] },
		uTerrainSeed: { value: new THREE.Vector2((seed >>> 0) % 997, ((seed >>> 0) * 0.61803398875) % 991) },
	};
}

/** Bake the seed-specific ground color once, using the battle renderer's GPU context. */
export function bakeTerrainTexture(renderer, seed, field) {
	if (!loadedImages) return null;
	const center = new THREE.Vector2(field.width / 2, field.height / 2);
	// Reserve most texels for the battlefield and nearby terrain, with gradually
	// lower texel density across the distant hills. The inverse is used in the bake.
	const scale = center.clone().addScalar(24);
	const maxSize = Math.min(2048, renderer.capabilities.maxTextureSize);
	const texelsPerUnit = maxSize / Math.max(scale.x, scale.y);
	const width = Math.min(maxSize, Math.max(256, Math.ceil(scale.x * texelsPerUnit / 64) * 64));
	const height = Math.min(maxSize, Math.max(256, Math.ceil(scale.y * texelsPerUnit / 64) * 64));
	const target = new THREE.WebGLRenderTarget(width, height, {
		depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true,
	});
	target.texture.name = 'terrain-baked-albedo';
	const textures = loadedImages.map(image => terrainTexture(image, 1));
	const material = new THREE.ShaderMaterial({
		uniforms: { ...albedoUniforms(textures, seed, field), uBakeCenter: { value: center }, uBakeScale: { value: scale } },
		vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
		fragmentShader: LAND_INPUTS_SHADER + ALBEDO_SHADER + BAKE_MAPPING_SHADER + /* glsl */ `
			varying vec2 vUv;
			void main() {
				vec2 normalized = (vUv * 2.0 - 1.0) * BAKE_LIMIT;
				vec2 p = uBakeCenter + uBakeScale * normalized / (1.0 - abs(normalized));
				gl_FragColor = vec4(summerGround(p), 1.0);
			}`,
		depthTest: false, depthWrite: false, toneMapped: false,
	});
	const geometry = new THREE.PlaneGeometry(2, 2);
	const quad = new THREE.Mesh(geometry, material);
	quad.frustumCulled = false;
	const scene = new THREE.Scene();
	scene.add(quad);
	const previous = renderer.getRenderTarget();
	const cubeFace = renderer.getActiveCubeFace();
	const mipLevel = renderer.getActiveMipmapLevel();
	try {
		renderer.setRenderTarget(target);
		renderer.render(scene, new THREE.Camera());
	} catch (error) {
		target.dispose();
		throw error;
	} finally {
		renderer.setRenderTarget(previous, cubeFace, mipLevel);
		geometry.dispose();
		material.dispose();
		for (const texture of textures) texture.dispose();
	}
	return { texture: target.texture, center, scale, dispose() { target.dispose(); } };
}

export function createTerrainMaterial(seed, field, detailed = true) {
	let disposed = false;
	let bakedSurface = null;
	const cloudTime = { value: 0 };
	const colors = ['#72934d', '#9b9a66', '#89735a', '#a6a38d'];
	const textures = (detailed ? colors : colors.slice(0, 1)).map((color, i) => {
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = 1;
		const ctx = canvas.getContext('2d');
		ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1);
		return terrainTexture(loadedImages?.[i] ?? canvas, detailed ? 8 : 2);
	});
	const ready = loadTerrainTextures().then((images) => {
		if (disposed) return;
		textures.forEach((texture, i) => { texture.image = images[i]; texture.needsUpdate = true; });
	});
	// Standalone scene tools can render the fallback while loading, without unhandled rejections.
	ready.catch((error) => console.error(error));
	// Three reuses the material's uniform table when switching to a cached program.
	const uniforms = {
		...(detailed ? albedoUniforms(textures, seed, field) : { uMeadow: { value: textures[0] } }),
		uCloudTime: cloudTime,
		uCloudProjection: { value: new THREE.Vector2(SUN_DIRECTION.x / SUN_DIRECTION.y, SUN_DIRECTION.z / SUN_DIRECTION.y) },
		uBakedAlbedo: { value: null },
		uBakeCenter: { value: null },
		uBakeScale: { value: null },
	};
	const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
	material.name = 'summer-meadow';
	material.onBeforeCompile = (shader) => {
		const useDetailed = detailed && !bakedSurface;
		Object.assign(shader.uniforms, uniforms);
		shader.vertexShader = 'attribute float aTerrainSun;\nvarying float vTerrainSun;\nvarying vec3 vTerrainPosition;\n' + shader.vertexShader;
		shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
			'#include <begin_vertex>\nvTerrainSun = aTerrainSun;\nvTerrainPosition = (modelMatrix * vec4(position, 1.0)).xyz;');
		// Match radial atmospheric distance used by sprite and overlay shaders.
		shader.vertexShader = shader.vertexShader.replace('#include <fog_vertex>',
			THREE.ShaderChunk.fog_vertex.replace('- mvPosition.z', 'length(mvPosition.xyz)'));
		if (!useDetailed) {
			shader.fragmentShader = 'varying float vTerrainSun;\nvarying vec3 vTerrainPosition;\n' + shader.fragmentShader;
			if (bakedSurface) {
				shader.fragmentShader = 'uniform sampler2D uBakedAlbedo;\n' + BAKE_MAPPING_SHADER + shader.fragmentShader;
				shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
					vec2 offset = vTerrainPosition.xz - uBakeCenter;
					vec2 bakedUv = 0.5 + 0.5 / BAKE_LIMIT * offset / (uBakeScale + abs(offset));
					diffuseColor.rgb *= texture2D(uBakedAlbedo, bakedUv).rgb;
				`);
			} else {
				shader.fragmentShader = 'uniform sampler2D uMeadow;\n' + shader.fragmentShader;
				shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.rgb *= texture2D(uMeadow, vTerrainPosition.xz / 3.0).rgb;');
			}
		} else {
			shader.fragmentShader = LAND_INPUTS_SHADER + ALBEDO_SHADER + DETAILED_SHADER + shader.fragmentShader;
			shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.rgb *= summerGround(vTerrainPosition.xz);');
			shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
				#include <normal_fragment_maps>
				vec2 groundSlope = landSurfaceSlope();
				vec3 groundSlopeView = mat3(viewMatrix) * vec3(groundSlope.x, 0.0, groundSlope.y);
				// Add small ground slopes to the existing hill normal; project onto its tangent plane.
				groundSlopeView -= normal * dot(normal, groundSlopeView);
				normal = normalize(normal - groundSlopeView);
			`);
		}
		// Occlude only direct sunlight; skylight remains in sheltered valleys.
		shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>',
			THREE.ShaderChunk.lights_fragment_begin.replace(
				'getDirectionalLightInfo( directionalLight, directLight );',
				`getDirectionalLightInfo( directionalLight, directLight );\ndirectLight.color *= ${useDetailed ? 'vTerrainSun * landCloudSun()' : 'vTerrainSun'};`));
	};
	material.customProgramCacheKey = () => bakedSurface ? 'summer-meadow-baked' : detailed ? 'summer-meadow-v8' : 'summer-meadow-simple';
	return {
		material, ready,
		setBakedSurface(surface) {
			if (surface === bakedSurface) return;
			bakedSurface = surface;
			uniforms.uBakedAlbedo.value = surface?.texture ?? null;
			uniforms.uBakeCenter.value = surface?.center ?? null;
			uniforms.uBakeScale.value = surface?.scale ?? null;
			material.needsUpdate = true;
		},
		update(time) { if (Number.isFinite(time)) cloudTime.value = Math.max(0, time); },
		dispose() { disposed = true; material.dispose(); textures.forEach((t) => t.dispose()); },
	};
}
