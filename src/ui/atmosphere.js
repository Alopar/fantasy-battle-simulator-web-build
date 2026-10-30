import * as THREE from '../vendor/three.module.js';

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
			vFogDepth = -(${viewPosition}).z;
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
		#endif` : '#include <fog_fragment>';
	material.fragmentShader = material.fragmentShader.replace(/}\s*$/, `${fog}\n}`);
}
