/** Instanced sprite silhouettes projected onto the flat battlefield away from the sun. */
import * as THREE from '../vendor/three.module.js';
import { addAtmosphere } from './atmosphere.js';
import { markShadowMesh } from './shadowBlending.js';
import { SUN_DIRECTION } from './daylight.js';
import { UNIT_TYPE_LIST } from '../data/units.js';
import { createSpriteShadowAtlas, unitSpriteFrame, SPRITE_WORLD_HEIGHT, FRAME_WIDTH, FRAME_HEIGHT } from './sprites.js';

const VERTEX_SHADER = /* glsl */ `
attribute vec2 aCenter;
attribute float aSize;
attribute float aFrame;
attribute float aFlip;
attribute float aOpacity;
uniform vec2 uSunProjection;
uniform vec2 uAcross;
uniform vec2 uAtlasGrid;
uniform float uInset;
varying vec2 vUv;
varying float vOpacity;
void main() {
 float height = (position.y + 0.5) * aSize;
 vec2 ground = aCenter + uAcross * position.x * aSize * ${(FRAME_WIDTH / FRAME_HEIGHT).toFixed(2)} - uSunProjection * height;
 vec3 world = vec3(ground.x, 0.012, ground.y);
 vec2 local = vec2(mix(uv.x, 1.0-uv.x, aFlip), uv.y);
 local = mix(vec2(uInset), vec2(1.0-uInset), local);
 vec2 tile = vec2(mod(aFrame, uAtlasGrid.x), uAtlasGrid.y-1.0-floor(aFrame/uAtlasGrid.x));
 vUv = (tile+local)/uAtlasGrid;
 vOpacity = aOpacity;
 gl_Position = projectionMatrix * modelViewMatrix * vec4(world, 1.0);
}
`;
const FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;
varying float vOpacity;
void main() {
 float alpha = texture2D(uMap, vUv).a * vOpacity;
 if (alpha < 0.004) discard;
 gl_FragColor = vec4(0.045, 0.055, 0.035, alpha);
}
`;

/** Requires loadUnitSprites(); one ground quad and one low-resolution atlas sample per unit. */
export function createUnitShadows(unitTypes) {
 const n = unitTypes.length, atlas = createSpriteShadowAtlas();
 const sizes = Float32Array.from(unitTypes, type => SPRITE_WORLD_HEIGHT * UNIT_TYPE_LIST[type].scale);
 const plane = new THREE.PlaneGeometry(1, 1);
 const geometry = new THREE.InstancedBufferGeometry();
 geometry.index = plane.index;
 geometry.setAttribute('position', plane.attributes.position);
 geometry.setAttribute('uv', plane.attributes.uv);
 geometry.instanceCount = n;
 const centers = new THREE.InstancedBufferAttribute(new Float32Array(n*2),2);
 const size = new THREE.InstancedBufferAttribute(new Float32Array(n),1);
 const frameIndex = new THREE.InstancedBufferAttribute(new Float32Array(n),1);
 const flip = new THREE.InstancedBufferAttribute(new Float32Array(n),1);
 const opacity = new THREE.InstancedBufferAttribute(new Float32Array(n),1);
 for (const [name,attr] of Object.entries({aCenter:centers,aSize:size,aFrame:frameIndex,aFlip:flip,aOpacity:opacity})) {
  attr.setUsage(THREE.DynamicDrawUsage);geometry.setAttribute(name,attr);
 }
 const across = new THREE.Vector2(SUN_DIRECTION.z, -SUN_DIRECTION.x).normalize();
 const material = new THREE.ShaderMaterial({
  uniforms:{uMap:{value:atlas.texture},uAtlasGrid:{value:new THREE.Vector2(atlas.columns,atlas.rows)},
   uInset:{value:atlas.inset},uAcross:{value:across},
   uSunProjection:{value:new THREE.Vector2(SUN_DIRECTION.x/SUN_DIRECTION.y,SUN_DIRECTION.z/SUN_DIRECTION.y)}},
  vertexShader:VERTEX_SHADER,fragmentShader:FRAGMENT_SHADER,
  transparent:true,depthWrite:false,side:THREE.DoubleSide,
  polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
 });
 addAtmosphere(material,'modelViewMatrix * vec4(world, 1.0)',true);
 const mesh = new THREE.Mesh(geometry,material);mesh.frustumCulled=false;
 markShadowMesh(mesh);
 return {
  mesh,
  update(frame) {
   for(let i=0;i<n;i++) {
    const dying=frame.dying?.[i] || 0;
    const fade=dying ? 1-frame.deathProgress[i] : 1;
    const visible=(frame.alive[i] || dying) && !frame.mounted[i];
    centers.array[i*2]=frame.x[i];centers.array[i*2+1]=frame.z[i];
    size.array[i]=visible ? sizes[i]*fade*(frame.spriteScale?.[i] ?? 1) : 0;
    frameIndex.array[i]=unitSpriteFrame(unitTypes[i],frame.attacking?.[i] || 0,frame.stance?.[i] || false);
    flip.array[i]=frame.flip?.[i] || 0;
    opacity.array[i]=visible ? 0.50*fade : 0;
   }
   for(const attr of [centers,size,frameIndex,flip,opacity])attr.needsUpdate=true;
  },
  dispose() {geometry.dispose();material.dispose();atlas.texture.dispose();plane.dispose();},
 };
}
