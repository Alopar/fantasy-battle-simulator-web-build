/** Lightweight lighting for painted billboards. No extra samples, passes or draw calls. */
import * as THREE from '../vendor/three.module.js';

const VERTEX_LIGHTS = /* glsl */ `
varying vec3 vPaintLight;
varying vec3 vPaintTint;
uniform vec3 ambientLightColor;
#if NUM_DIR_LIGHTS > 0
struct PaintSun { vec3 direction; vec3 color; };
uniform PaintSun directionalLights[NUM_DIR_LIGHTS];
#endif
#if NUM_HEMI_LIGHTS > 0
struct PaintSky { vec3 direction; vec3 skyColor; vec3 groundColor; };
uniform PaintSky hemisphereLights[NUM_HEMI_LIGHTS];
#endif
void paintLighting(vec3 center, float vegetation) {
 // A gently rounded billboard normal preserves the volume already painted in the PNG.
 vec3 n = normalize(vec3(position.x * 0.55, 0.30 + (position.y + 0.5) * 0.20, 1.0));
 vec3 light = ambientLightColor;
 #if NUM_HEMI_LIGHTS > 0
 for (int i=0; i<NUM_HEMI_LIGHTS; i++) {
  float sky = dot(n, hemisphereLights[i].direction) * 0.5 + 0.5;
  light += mix(hemisphereLights[i].groundColor, hemisphereLights[i].skyColor, sky);
 }
 #endif
 #if NUM_DIR_LIGHTS > 0
 for (int i=0; i<NUM_DIR_LIGHTS; i++) {
  float facing = max(0.0, dot(n, directionalLights[i].direction));
  light += directionalLights[i].color * (0.4 + 0.6 * facing) * 0.318309886;
 }
 #endif
 // Partial response avoids applying a second hard lighting model to baked-in shading.
 vPaintLight = mix(vec3(1.0), light, 0.65);
 #if NUM_DIR_LIGHTS == 0 && NUM_HEMI_LIGHTS == 0
 if (dot(ambientLightColor,vec3(1.0)) == 0.0) vPaintLight=vec3(1.0);
 #endif
 float variation = fract(sin(dot(center.xz, vec2(12.9898,78.233))) * 43758.5453) * 2.0 - 1.0;
 vPaintTint = vec3(1.0) + vegetation * variation * vec3(0.045, 0.025, -0.035);
}
`;
const FRAGMENT_LIGHTS = /* glsl */ `
varying vec3 vPaintLight;
varying vec3 vPaintTint;
vec3 paintDecode(vec3 c) {
 return mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, vec3(lessThanEqual(c,vec3(0.04045))));
}
vec3 paintEncode(vec3 c) {
 c=max(c,vec3(0));
 return mix(pow(c,vec3(1.0/2.4))*1.055-0.055, c*12.92, vec3(lessThanEqual(c,vec3(0.0031308))));
}
vec3 lightPaint(vec3 source) {
 // Atlases remain sRGB-encoded for existing canvas previews and effect colors.
 // Decode only the painted surface for lighting, then return to the output/effect space.
 vec3 linear = paintDecode(source);
 float luma=dot(linear,vec3(0.2126,0.7152,0.0722));
 float lift=smoothstep(0.001,0.02,luma)*(1.0-smoothstep(0.02,0.30,luma));
 linear *= 1.0 + 0.30*lift;
 linear = mix(vec3(dot(linear,vec3(0.2126,0.7152,0.0722))),linear,1.04);
 return paintEncode(max(linear,vec3(0))*vPaintLight*vPaintTint);
}
`;

export function addSpriteLighting(material, vegetation = '0.0') {
 material.lights = true;
 Object.assign(material.uniforms, THREE.UniformsUtils.clone(THREE.UniformsLib.lights));
 material.vertexShader = (vegetation === 'aVegetation' ? 'attribute float aVegetation;\n' : '') + VERTEX_LIGHTS + material.vertexShader;
 material.vertexShader = material.vertexShader.replace(/}\s*$/, `paintLighting(aPos, ${vegetation});\n}`);
 material.fragmentShader = FRAGMENT_LIGHTS + material.fragmentShader;
 const corpse = 'if (vDeath > 0.0 && dissolve < transition) color = texture2D(uMap, vCorpseUv);';
 if (material.fragmentShader.includes(corpse)) {
  material.fragmentShader = material.fragmentShader.replace(corpse, corpse + '\nif (color.a >= 0.5) color.rgb = lightPaint(color.rgb);');
 } else {
  material.fragmentShader = material.fragmentShader.replace('gl_FragColor = color;', 'color.rgb = lightPaint(color.rgb);\ngl_FragColor = color;');
 }
}
