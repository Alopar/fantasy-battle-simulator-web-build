/** Textured arrows. Playback supplies the tip and flight direction; the GPU turns
 * each plane around its long axis toward the current camera, including stuck arrows.
 */
import * as THREE from '../vendor/three.module.js';
import { ARROW_LENGTH } from '../data/projectiles.js';
import { PROJECTILE_VISUALS } from '../data/projectile-visuals.js';

const images = new Map();
const viewport = new THREE.Vector2();
const up = new THREE.Vector3(0, 1, 0);
const dir = new THREE.Vector3();
const pos = new THREE.Vector3();
const quat = new THREE.Quaternion();
const scale = new THREE.Vector3(1, 1, 1);
const matrix = new THREE.Matrix4();

/** Load all declared projectile assets before mounting the battle. */
export async function loadProjectileSprites() {
	await Promise.all(Object.entries(PROJECTILE_VISUALS).map(async ([id, visual]) => {
		const image = new Image();
		image.src = new URL(`../../${visual.sprite}`, import.meta.url).href;
		await image.decode();
		images.set(id, image);
	}));
}

/** Soft contact shadows, instanced once and revealed with the stuck arrows. */
function createContactShadows(stuck, visual) {
	const geometry = new THREE.PlaneGeometry(visual.shadowRadius * 2, visual.shadowRadius * 2);
	geometry.rotateX(-Math.PI / 2);
	const material = new THREE.ShaderMaterial({
		uniforms: { opacity: { value: visual.shadowOpacity } },
		transparent: true,
		depthWrite: false,
		side: THREE.DoubleSide,
		vertexShader: `
			varying vec2 vUv;
			void main() {
				vUv = uv;
				gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
			}`,
		fragmentShader: `
			uniform float opacity;
			varying vec2 vUv;
			void main() {
				float radius = length(vUv * 2.0 - 1.0);
				float alpha = (1.0 - smoothstep(0.0, 1.0, radius)) * opacity;
				if (alpha < 0.004) discard;
				gl_FragColor = vec4(0.047, 0.086, 0.031, alpha);
			}`,
	});
	const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, stuck.count));
	mesh.frustumCulled = false;
	mesh.count = 0;
	for (let i = 0; i < stuck.count; i++) {
		// The tip is buried. Follow the shaft back to y=0, where it actually enters
		// the ground; projecting the buried tip vertically offsets slanted arrows.
		const dy = stuck.dirY[i];
		const toSurface = stuck.y[i] < 0 && dy < -1e-6 ? -stuck.y[i] / dy : 0;
		matrix.makeTranslation(
			stuck.x[i] + stuck.dirX[i] * toSurface,
			0.003,
			stuck.z[i] + stuck.dirZ[i] * toSurface,
		);
		mesh.setMatrixAt(i, matrix);
	}
	mesh.instanceMatrix.needsUpdate = true;
	return { mesh, dispose() { mesh.dispose(); geometry.dispose(); material.dispose(); } };
}

function createLayer(capacity, geometry, material) {
	const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, capacity));
	mesh.count = 0;
	mesh.frustumCulled = false;
	mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
	return {
		mesh,
		set(i, x, y, z, dx, dy, dz) {
			dir.set(dx, dy, dz).normalize();
			quat.setFromUnitVectors(up, dir);
			pos.set(x, y, z);
			matrix.compose(pos, quat, scale);
			mesh.setMatrixAt(i, matrix);
		},
		flush() { mesh.instanceMatrix.needsUpdate = true; },
	};
}

/**
 * @param {number} flyingCapacity
 * @param {import('../core/playback.js').StuckArrows} stuck
 */
export function createProjectiles(flyingCapacity, stuck, visualId = 'arrow') {
	const visual = PROJECTILE_VISUALS[visualId];
	const image = images.get(visualId);
	if (!visual || !image) throw new Error(`Projectile sprite not loaded: ${visualId}`);
	const texture = new THREE.Texture(image);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.needsUpdate = true;
	const geometry = new THREE.PlaneGeometry(visual.width, ARROW_LENGTH);
	// Local Y=0 is the tip, negative Y runs toward the tail.
	geometry.translate(0, -ARROW_LENGTH / 2, 0);
	const material = new THREE.ShaderMaterial({
		uniforms: {
			map: { value: texture },
			spriteUv: { value: new THREE.Vector4(...visual.spriteUv) },
			viewportHeight: { value: 1 },
			minPixels: { value: visual.minPixels },
		},
		// Blend filtered alpha rather than cutting thin shafts out at a 50% threshold.
		transparent: true,
		depthWrite: false,
		side: THREE.DoubleSide,
		vertexShader: `
			uniform vec4 spriteUv;
			uniform float viewportHeight;
			uniform float minPixels;
			varying vec2 vUv;
			void main() {
				vUv = mix(spriteUv.xy, spriteUv.zw, uv);
				mat4 arrowView = modelViewMatrix * instanceMatrix;
				vec3 tip = (arrowView * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
				vec3 axis = normalize((arrowView * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
				vec3 side = cross(axis, normalize(-tip));
				// Looking along the shaft: use a stable camera-space perpendicular.
				if (dot(side, side) < 0.0001) {
					vec3 reference = abs(axis.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
					side = cross(axis, reference);
				}
				float pixelWorld = 2.0 * max(-tip.z, 0.0) / (projectionMatrix[1][1] * viewportHeight);
				float widthScale = max(1.0, minPixels * pixelWorld / ${visual.width.toFixed(6)});
				vec3 point = tip + axis * position.y + normalize(side) * position.x * widthScale;
				gl_Position = projectionMatrix * vec4(point, 1.0);
			}`,
		fragmentShader: `
			uniform sampler2D map;
			varying vec2 vUv;
			void main() {
				vec4 color = texture2D(map, vUv);
				// Suppress faint export halo while retaining filtered shaft coverage.
				color.a = smoothstep(0.10, 0.95, color.a);
				if (color.a < 0.004) discard;
				gl_FragColor = color;
				#include <tonemapping_fragment>
				#include <colorspace_fragment>
			}`,
	});
	const flying = createLayer(flyingCapacity, geometry, material);
	const stuckLayer = createLayer(stuck.count, geometry, material);
	for (let i = 0; i < stuck.count; i++) {
		stuckLayer.set(i, stuck.x[i], stuck.y[i], stuck.z[i], stuck.dirX[i], stuck.dirY[i], stuck.dirZ[i]);
	}
	stuckLayer.flush();
	const shadows = createContactShadows(stuck, visual);
	for (const layer of [flying, stuckLayer]) {
		layer.mesh.onBeforeRender = (renderer) => {
			renderer.getDrawingBufferSize(viewport);
			material.uniforms.viewportHeight.value = viewport.y;
			texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
		};
	}
	const group = new THREE.Group();
	group.add(shadows.mesh, flying.mesh, stuckLayer.mesh);
	return {
		group,
		/** @param {import('../core/playback.js').Frame} frame */
		update(frame) {
			for (let i = 0; i < frame.projectileCount; i++) {
				flying.set(i, frame.projX[i], frame.projY[i], frame.projZ[i], frame.projDirX[i], frame.projDirY[i], frame.projDirZ[i]);
			}
			flying.mesh.count = frame.projectileCount;
			flying.flush();
			stuckLayer.mesh.count = frame.stuckCount;
			shadows.mesh.count = frame.stuckCount;
		},
		dispose() {
			shadows.dispose();
			flying.mesh.dispose();
			stuckLayer.mesh.dispose();
			geometry.dispose();
			material.dispose();
			texture.dispose();
		},
	};
}
