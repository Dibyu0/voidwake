// Post-processing: gravitational lensing, lens flare, bloom, tone mapping, film grade.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const LensShader = {
  uniforms: {
    tDiffuse: { value: null },
    uAspect: { value: 1 },
    uLens: { value: new THREE.Vector3(0.5, 0.5, 0) },
    uLensOn: { value: 0 },
    uLensK: { value: 1 },
    uLensTint: { value: new THREE.Color(1, 0.7, 0.4) },
    uWorm: { value: 0 },
    uSun: { value: new THREE.Vector4(0.5, 0.5, 0, 0) },
    uSunColor: { value: new THREE.Color(1, 0.9, 0.7) },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uAspect; uniform vec3 uLens; uniform float uLensOn; uniform float uLensK;
    uniform vec3 uLensTint; uniform float uWorm; uniform vec4 uSun; uniform vec3 uSunColor; uniform float uTime;
    varying vec2 vUv;
    vec3 ghost(vec2 uv, vec2 c, float size, vec3 tint){
      vec2 d = uv - c; d.x *= uAspect;
      float r = length(d) / size;
      return tint * 0.55 * (smoothstep(1.0, 0.85, r) * 0.5 + smoothstep(1.0, 0.97, r) * smoothstep(0.9, 0.97, r) * 0.6);
    }
    void main(){
      vec2 uv = vUv;
      vec3 col;
      if(uLensOn > 0.5){
        vec2 d = uv - uLens.xy; d.x *= uAspect;
        float r = length(d);
        float rs = uLens.z;
        vec2 dir = d / max(r, 1e-5);
        float defl = uLensK * rs * rs / max(r, rs * 0.3);
        vec2 sd = d - dir * defl;
        vec2 uv2 = uLens.xy + vec2(sd.x / uAspect, sd.y);
        col = texture2D(tDiffuse, uv2).rgb;
        if(uWorm > 0.5){
          // inside the throat: a view of somewhere else
          float inside = smoothstep(rs, rs * 0.85, r);
          vec2 uv3 = uLens.xy + vec2(-d.x / uAspect, -d.y) * 3.5 * (1.0 + 0.1 * sin(uTime));
          vec3 other = texture2D(tDiffuse, fract(uv3)).rgb.bgr * uLensTint * 1.6;
          col = mix(col, other, inside);
          col += uLensTint * exp(-pow((r - rs) / (rs * 0.06), 2.0)) * 1.5;
        } else {
          float hor = smoothstep(rs * 1.0, rs * 0.94, r);
          col = mix(col, vec3(0.0), hor);
          col += uLensTint * exp(-pow((r - rs * 1.04) / (rs * 0.025), 2.0)) * 2.0;
        }
      } else {
        col = texture2D(tDiffuse, uv).rgb;
      }
      if(uSun.z > 0.001){
        vec2 sp = uSun.xy;
        vec2 toC = vec2(0.5) - sp;
        float I = uSun.z * uSun.w;
        vec3 fl = vec3(0.0);
        fl += ghost(uv, sp + toC * 0.55, 0.05, vec3(0.25, 0.4, 1.0) * 0.12);
        fl += ghost(uv, sp + toC * 0.9, 0.025, vec3(0.6, 1.0, 0.5) * 0.18);
        fl += ghost(uv, sp + toC * 1.3, 0.09, vec3(1.0, 0.5, 0.3) * 0.08);
        fl += ghost(uv, sp + toC * 1.7, 0.035, vec3(0.6, 0.4, 1.0) * 0.15);
        fl += ghost(uv, sp + toC * 2.15, 0.14, vec3(0.3, 0.8, 1.0) * 0.05);
        vec2 dd = uv - sp; dd.x *= uAspect;
        float streak = exp(-abs(dd.y) * 260.0) * exp(-abs(dd.x) * 2.2) * 0.4;
        float halo = exp(-length(dd) * 9.0) * 0.1;
        fl += uSunColor * (streak + halo);
        col += fl * I * vec3(1.0);
      }
      gl_FragColor = vec4(col, 1.0);
    }`,
};

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uChroma: { value: 0.0015 },
    uVig: { value: 0.55 },
    uFlash: { value: 0 },
    uFade: { value: 1 },
    uFlashColor: { value: new THREE.Color(1, 1, 1) },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes; uniform float uChroma; uniform float uVig;
    uniform float uFlash; uniform float uFade; uniform vec3 uFlashColor;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5;
      float k = dot(c, c);
      vec2 off = c * k * uChroma * 4.0;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - off).b;
      float vig = smoothstep(0.9, 0.2, length(c * vec2(1.0, 0.85)));
      col *= mix(1.0, vig, uVig);
      col += (hash(vUv * uRes + fract(uTime) * 100.0) - 0.5) * 0.028;
      col = mix(col, uFlashColor, clamp(uFlash, 0.0, 1.0));
      col *= uFade;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export function createPost(renderer, scene, camera) {
  const size = renderer.getSize(new THREE.Vector2());
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);
  const lens = new ShaderPass(LensShader);
  composer.addPass(lens);
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.8, 0.6, 1.0);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  return {
    composer, renderPass, lens, bloom, grade,
    setSize(w, h) {
      composer.setSize(w, h);
      lens.uniforms.uAspect.value = w / h;
      grade.uniforms.uRes.value.set(w, h);
    },
  };
}
