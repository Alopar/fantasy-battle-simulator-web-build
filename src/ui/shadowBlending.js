/** Order-independent coverage: strongest silhouette plus 25% of additional coverage. */
import * as THREE from '../vendor/three.module.js';

export function markShadowMesh(mesh) { mesh.userData.projectedShadow = true; }

export function createShadowCompositor(renderer) {
	const target = new THREE.WebGLRenderTarget(1, 1, {
		minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
		depthBuffer: true, stencilBuffer: false,
	});
	const maskCache = new Map();
	const size = new THREE.Vector2(), clearColor = new THREE.Color();
	const material = new THREE.ShaderMaterial({
		uniforms: { uMask: { value: target.texture } },
		vertexShader: `varying vec2 vUv;
		void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
		fragmentShader: `uniform sampler2D uMask; varying vec2 vUv;
		void main() {
			vec4 mask = texture2D(uMask, vUv);
			float alpha = mask.r + 0.25 * max(0.0, mask.a - mask.r);
			if (alpha < 0.001) discard;
			gl_FragColor = vec4(0.045, 0.055, 0.035, alpha);
		}`,
		transparent: true, depthWrite: false, depthTest: false,
	});
	const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
	quad.frustumCulled = false; quad.renderOrder = -1; quad.visible = false;
	const maskMaterial = source => {
		if (maskCache.has(source)) return maskCache.get(source);
		const mask = source.clone();
		mask.uniforms = source.uniforms;
		mask.fragmentShader = source.fragmentShader.replace(/}\s*$/, `
			float coverage = gl_FragColor.a;
			gl_FragColor = vec4(vec3(coverage), coverage);
		}`);
		mask.blending = THREE.CustomBlending;
		mask.blendEquation = THREE.MaxEquation;
		mask.blendSrc = THREE.OneFactor; mask.blendDst = THREE.OneFactor;
		mask.blendEquationAlpha = THREE.AddEquation;
		mask.blendSrcAlpha = THREE.OneFactor; mask.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
		maskCache.set(source, mask);
		return mask;
	};
	return {
		render(scene, camera, enabled = true) {
			if (quad.parent !== scene) scene.add(quad);
			quad.visible = false;
			const objects = [];
			scene.traverseVisible(object => {
				if (object.material && object !== quad) objects.push({ object, material: object.material });
			});
			const shadows = objects.filter(({ object }) => object.userData.projectedShadow);
			const activeMaterials = new Set(enabled ? shadows.map(item => item.material) : []);
			for (const [source, mask] of maskCache) if (!activeMaterials.has(source)) {
				mask.dispose(); maskCache.delete(source);
			}
			if (!enabled || !shadows.length) {
				target.setSize(1, 1);
				for (const { object } of shadows) object.visible = false;
				try { renderer.render(scene, camera); }
				finally { for (const { object } of shadows) object.visible = true; }
				return;
			}
			renderer.getDrawingBufferSize(size); target.setSize(size.x, size.y);
			const oldTarget = renderer.getRenderTarget(), oldAutoClear = renderer.autoClear;
			const oldBackground = scene.background, oldAlpha = renderer.getClearAlpha();
			renderer.getClearColor(clearColor);
			const colorWrites = new Map();
			try {
				scene.background = null;
				// Use the real alpha-cutout shaders for depth, so hills and units occlude shadows.
				for (const { object, material } of objects) {
					if (object.userData.projectedShadow) { object.visible = false; continue; }
					for (const m of Array.isArray(material) ? material : [material]) {
						if (!colorWrites.has(m)) colorWrites.set(m, m.colorWrite);
						m.colorWrite = false;
					}
				}
				renderer.setRenderTarget(target); renderer.setClearColor(0, 0); renderer.autoClear = true;
				renderer.render(scene, camera);
				for (const [m, value] of colorWrites) m.colorWrite = value;
				for (const { object, material } of objects) {
					object.visible = Boolean(object.userData.projectedShadow);
					if (object.visible) object.material = maskMaterial(material);
				}
				// R keeps maximum alpha; A accumulates ordinary alpha, independently of order.
				renderer.autoClear = false; renderer.render(scene, camera);
			} finally {
				for (const [m, value] of colorWrites) m.colorWrite = value;
				for (const { object, material } of objects) { object.visible = true; object.material = material; }
				scene.background = oldBackground;
				renderer.setRenderTarget(oldTarget); renderer.setClearColor(clearColor, oldAlpha); renderer.autoClear = oldAutoClear;
			}
			for (const { object } of shadows) object.visible = false;
			quad.visible = true;
			try { renderer.render(scene, camera); }
			finally { quad.visible = false; for (const { object } of shadows) object.visible = true; }
		},
		dispose() {
			quad.removeFromParent(); quad.geometry.dispose(); material.dispose(); target.dispose();
			for (const mask of maskCache.values()) mask.dispose();
			maskCache.clear();
		},
	};
}
