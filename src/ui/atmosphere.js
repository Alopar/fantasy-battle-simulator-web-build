import * as THREE from '../vendor/three.module.js';

/** Clear the entire battle rectangle, then fade the surrounding landscape radially.
 * Radial distance also separates near/far ground when looking straight down. */
export function battlefieldFogRange(position, field, distance = 100) {
	const dx = Math.max(Math.abs(position.x), Math.abs(position.x - field.width));
	const dz = Math.max(Math.abs(position.z), Math.abs(position.z - field.height));
	const span = Math.hypot(field.width, field.height);
	const near = Math.hypot(dx, position.y, dz) + Math.max(4, span * 0.04);
	return { near, far: near + landscapeFogDepth(span, distance) };
}

export function landscapeFogDepth(span, distance) {
	return Math.max(18, Math.max(180, span * 2.5) * distance / 100);
}

/** Add Three's scene fog to a custom shader, using its actual (possibly instanced) position.
 * Transparent ground overlays fade out instead of painting a rectangle of fog over the terrain.
 * @param {THREE.ShaderMaterial} material
 * @param {string} viewPosition GLSL expression for the vertex in view space.
 * @param {boolean} [overlay]
 */
export function addAtmosphere(material, viewPosition, overlay = false) {
	material.fog = true;
	Object.assign(material.uniforms, THREE.UniformsUtils.clone(THREE.UniformsLib.fog));
	material.vertexShader = '#include <fog_pars_vertex>\n' + material.vertexShader;
	material.vertexShader = material.vertexShader.replace(/}\s*$/, `
		#ifdef USE_FOG
			vFogDepth = length((${viewPosition}).xyz);
		#endif
	}`);
	material.fragmentShader = '#include <fog_pars_fragment>\n' + material.fragmentShader;
	const fog = overlay ? `
		#ifdef USE_FOG
			#ifdef FOG_EXP2
				float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
			#else
				float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
			#endif
			gl_FragColor.a *= 1.0 - fogFactor;
		#endif` : `#include <fog_fragment>
		#ifdef USE_FOG
			// Fully obscured cutout sprites should reveal the atmospheric background.
			if (fogFactor > 0.999) discard;
		#endif`;
	material.fragmentShader = material.fragmentShader.replace(/}\s*$/, `${fog}\n}`);
}
