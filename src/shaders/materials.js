// Material factories for every celestial phenomenon.
import * as THREE from 'three';
import { NOISE, LOGV_PARS, LOGV, LOGF_PARS, LOGF } from './common.js';

export const lin = (c) => new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
export const v3 = (c) => new THREE.Vector3(...c);
// shared uniforms updated once per frame (pixel angular size for LOD)
export const GLOBAL_UNIFORMS = { uPix: { value: 0.001 } };

/* ------------------------------------------------------------------ */
/* Planet surface (rocky + gas giants)                                 */
/* ------------------------------------------------------------------ */
const PLANET_VERT = /* glsl */ `
${LOGV_PARS}
varying vec3 vLocal;
varying vec3 vWorld;
varying vec3 vNormalW;
void main(){
  vLocal = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  ${LOGV}
}`;

const PLANET_FRAG = /* glsl */ `
${LOGF_PARS}
${NOISE}
uniform vec3 uSeed; uniform float uScale; uniform float uWarp;
uniform vec3 uDeep, uShallow, uLow, uMid, uHigh, uPeak;
uniform float uSea, uIce, uLava, uCrystal, uCity, uCraters;
uniform vec3 uSunPos; uniform vec3 uSunColor;
uniform vec3 uB0, uB1, uB2, uB3; uniform float uStorm; uniform vec3 uStormDir; uniform float uBandFreq;
uniform float uTime;
uniform vec3 uCenter; uniform vec3 uRingN; uniform float uRingIn, uRingOut;
uniform mat3 uRot; // object->world rotation
uniform float uRadius; uniform float uPix;
varying vec3 vLocal; varying vec3 vWorld; varying vec3 vNormalW;

vec3 perturb(vec3 pos, vec3 N, float h, float k){
  vec3 dpdx = dFdx(pos), dpdy = dFdy(pos);
  float dhx = dFdx(h), dhy = dFdy(h);
  vec3 r1 = cross(dpdy, N), r2 = cross(N, dpdx);
  float det = dot(dpdx, r1);
  vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
  return normalize(abs(det) * N - k * grad);
}

float craters(vec3 p){
  vec3 c = floor(p); vec3 f = fract(p);
  float res = 0.0;
  for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) for(int z=-1;z<=1;z++){
    vec3 g = vec3(float(x),float(y),float(z));
    vec3 o = hash33(c+g);
    float rad = 0.25 + 0.2*o.x;
    float d = length(g + o - f) / rad;
    if(d < 1.4){
      float bowl = smoothstep(1.0, 0.0, d) ;
      float rim = smoothstep(0.75, 1.0, d) * smoothstep(1.4, 1.0, d);
      res += -bowl*bowl*0.6 + rim*0.35;
    }
  }
  return res;
}

void main(){
  ${LOGF}
  vec3 p = normalize(vLocal);
  vec3 Nbase = normalize(vNormalW);
  vec3 L = normalize(uSunPos - vWorld);
  vec3 V = normalize(cameraPosition - vWorld);
  float distU = length(cameraPosition - vWorld) / uRadius;
  float footprint = distU * uPix * uScale + 1e-7;
  float lod = log2(1.0 / footprint) - 0.5;
  float day = smoothstep(-0.12, 0.25, dot(Nbase, L));
  vec3 col; vec3 emis = vec3(0.0); vec3 N = Nbase; float spec = 0.0;

#ifdef GAS
  float lat = p.y;
  float ang = uTime * 0.01 * (1.0 + sin(lat * 7.0 + uSeed.x) * 0.7);
  float ca = cos(ang), sa = sin(ang);
  vec3 pr = vec3(ca*p.x - sa*p.z, p.y, sa*p.x + ca*p.z);
  vec3 q = pr * 2.0 + uSeed * 0.05;
  float glod = clamp(lod - 2.0, 3.0, 8.0);
  int oct = int(glod);
  float turb = fbmL(vec3(q.x * 1.2, q.y * 4.0, q.z * 1.2), glod);
  float b = lat * uBandFreq + turb * 0.65;
  float s1 = sin(b * 2.0) * 0.5 + 0.5;
  float s2 = sin(b * 4.7 + 1.3) * 0.5 + 0.5;
  col = mix(uB0, uB1, smoothstep(0.15, 0.85, s1));
  col = mix(col, uB2, s2 * 0.5);
  col *= 0.92 + 0.16 * fbm(q * vec3(3.0, 10.0, 3.0), max(oct - 3, 2));
  if(uStorm > 0.0){
    vec3 sd = normalize(uStormDir);
    vec3 T = normalize(cross(vec3(0.0,1.0,0.0), sd));
    vec3 B = cross(sd, T);
    vec3 e = pr - sd;
    vec2 uv = vec2(dot(e, T), dot(e, B) * 1.7);
    float r = length(uv);
    float sz = 0.2 * uStorm;
    if(r < sz * 1.6){
      float a = atan(uv.y, uv.x) + (sz - r) * 30.0 + uTime * 0.05;
      float sw = fbm(vec3(cos(a) * r * 18.0, sin(a) * r * 18.0, uSeed.z), 4);
      float m = smoothstep(sz * 1.5, sz * 0.3, r);
      col = mix(col, mix(uB3, uB1, sw * 0.5 + 0.5), m * 0.9);
    }
  }
  float mu = clamp(dot(Nbase, V), 0.0, 1.0);
  col *= 0.65 + 0.35 * pow(mu, 0.4);
  float diff = clamp(dot(Nbase, L) * 0.85 + 0.15, 0.0, 1.0);
  vec3 lit = col * uSunColor * diff * day * 1.25 + col * 0.006;
#else
  vec3 q = p * uScale + uSeed;
  vec3 w = vec3(snoise(q * 0.6), snoise(q * 0.6 + vec3(13.1, 7.3, 1.7)), snoise(q * 0.6 + vec3(3.3, 17.9, 5.1)));
  q += w * uWarp * 0.35;
  float c = fbmL(q, clamp(lod, 3.0, 11.0));
  float h = c * 0.55 + 0.5;
  float m = ridgedL(q * 1.6 + 5.0, clamp(lod - 1.0, 2.0, 8.0));
  h += (m - 0.4) * 0.38 * smoothstep(0.42, 0.75, h);
  if(uCraters > 0.0){
    h += craters(p * uScale * 2.5 + uSeed) * 0.12 * uCraters;
    h += craters(p * uScale * 7.0 + uSeed.zxy) * 0.05 * uCraters;
  }
  bool water = uSea > 0.0 && h < uSea;
  vec3 Nobj = normalize(vLocal);
  if(water){
    float depth = (uSea - h) / max(uSea, 0.01);
    col = mix(uShallow, uDeep, smoothstep(0.0, 0.3, depth));
    float wav = snoise(q * 40.0 + vec3(uTime * 0.2)) * 0.0004;
    N = normalize(uRot * perturb(vLocal, Nobj, wav, 1.0));
    vec3 H = normalize(L + V);
    float fres = 0.04 + 0.96 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
    spec = pow(max(dot(N, H), 0.0), 90.0) * 1.2 + fres * 0.12;
  } else {
    float base = max(uSea, 0.0);
    float t = clamp((h - base) / (1.0 - base), 0.0, 1.0);
    col = mix(uLow, uMid, smoothstep(0.0, 0.35, t));
    col = mix(col, uHigh, smoothstep(0.35, 0.65, t));
    col = mix(col, uPeak, smoothstep(0.72, 0.95, t));
    if(uSea > 0.0) col = mix(col, vec3(0.76, 0.7, 0.55), smoothstep(0.03, 0.0, t) * 0.7);
    col *= 0.85 + 0.3 * snoise(q * 6.0);
    float graze = smoothstep(0.0, 0.35, dot(Nbase, V));
    vec3 nb = perturb(vLocal, Nobj, h, (0.035 + 0.12 * smoothstep(5.0, 10.0, lod)) * graze);
    N = normalize(uRot * nb);
  }
  // ice caps
  if(uIce > 0.0){
    float lat = abs(p.y) + snoise(p * 5.0 + uSeed) * 0.06;
    float ice = smoothstep(uIce, uIce + 0.06, lat + h * 0.15);
    col = mix(col, vec3(0.92, 0.95, 1.0), ice);
    if(ice > 0.5) spec *= 0.2;
  }
  float diff = max(dot(N, L), 0.0);
  vec3 lit = col * uSunColor * diff * day * 1.1 + col * 0.008 + uSunColor * spec * day;
  float night = 1.0 - smoothstep(-0.25, 0.05, dot(Nbase, L));
  if(uLava > 0.0){
    float cracks = pow(1.0 - abs(snoise(q * 5.0)), 10.0);
    float pools = smoothstep(0.42, 0.25, h);
    emis += vec3(1.0, 0.28, 0.04) * (pools * 1.6 + cracks * 1.2) * uLava * (0.6 + 0.4 * night) * 2.2;
  }
  if(uCrystal > 0.0){
    float veins = pow(ridged(q * 3.0, 4), 3.0);
    emis += uPeak * veins * uCrystal * (0.5 + night) * 1.5;
  }
  if(uCity > 0.0 && !water){
    float region = smoothstep(0.1, 0.5, snoise(q * 2.0 + 9.0));
    float lights = smoothstep(0.55, 0.9, snoise(q * 45.0)) + smoothstep(0.7, 0.95, snoise(q * 120.0)) * 0.6;
    emis += vec3(1.0, 0.7, 0.35) * region * lights * night * 2.2;
  }
  // ring shadow on surface
  if(uRingOut > 0.0){
    float dn = dot(L, uRingN);
    if(abs(dn) > 1e-3){
      float t = dot(uCenter - vWorld, uRingN) / dn;
      if(t > 0.0){
        float rr = length(vWorld + L * t - uCenter);
        float sh = smoothstep(uRingIn, uRingIn * 1.05, rr) * smoothstep(uRingOut, uRingOut * 0.95, rr);
        lit *= 1.0 - sh * 0.55;
      }
    }
  }
  lit += emis;
#endif
  gl_FragColor = vec4(lit, 1.0);
}`;

export function planetMaterial(planet, sunColor) {
  const L = planet.look;
  const gas = !!L.bands;
  const u = {
    uSeed: { value: v3(planet.seed) },
    uScale: { value: L.scale },
    uWarp: { value: L.warp },
    uDeep: { value: lin(L.deep) }, uShallow: { value: lin(L.shallow) },
    uLow: { value: lin(L.low) }, uMid: { value: lin(L.mid) }, uHigh: { value: lin(L.high) }, uPeak: { value: lin(L.peak) },
    uSea: { value: L.sea }, uIce: { value: L.ice }, uLava: { value: L.lava }, uCrystal: { value: L.crystal },
    uCity: { value: L.city || 0 }, uCraters: { value: L.craters },
    uSunPos: { value: new THREE.Vector3() }, uSunColor: { value: sunColor.clone() },
    uB0: { value: lin(gas ? L.bands[0] : [0, 0, 0]) }, uB1: { value: lin(gas ? L.bands[1] : [0, 0, 0]) },
    uB2: { value: lin(gas ? L.bands[2] : [0, 0, 0]) }, uB3: { value: lin(gas ? L.bands[3] : [0, 0, 0]) },
    uStorm: { value: L.storm }, uStormDir: { value: new THREE.Vector3(Math.cos(planet.seed[0]), (planet.seed[1] % 1) * 0.6 - 0.3, Math.sin(planet.seed[0])).normalize() },
    uBandFreq: { value: 4 + Math.abs(planet.seed[2] % 6) },
    uTime: { value: 0 },
    uCenter: { value: new THREE.Vector3() }, uRingN: { value: new THREE.Vector3(0, 1, 0) },
    uRingIn: { value: planet.rings ? planet.rings.inner : 0 }, uRingOut: { value: planet.rings ? planet.rings.outer : 0 },
    uRot: { value: new THREE.Matrix3() },
    uRadius: { value: planet.radius },
    uPix: GLOBAL_UNIFORMS.uPix,
  };
  return new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: PLANET_VERT,
    fragmentShader: PLANET_FRAG,
    defines: gas ? { GAS: 1 } : {},
    extensions: { derivatives: true },
  });
}

/* ------------------------------------------------------------------ */
/* Clouds                                                              */
/* ------------------------------------------------------------------ */
const CLOUD_FRAG = /* glsl */ `
${LOGF_PARS}
${NOISE}
uniform vec3 uSeed; uniform float uCover; uniform vec3 uColor; uniform vec3 uSunPos; uniform vec3 uSunColor; uniform float uTime;
uniform float uRadius; uniform float uPix;
varying vec3 vLocal; varying vec3 vWorld; varying vec3 vNormalW;
void main(){
  ${LOGF}
  vec3 p = normalize(vLocal);
  float ang = uTime * 0.004;
  float ca = cos(ang), sa = sin(ang);
  p = vec3(ca*p.x - sa*p.z, p.y, sa*p.x + ca*p.z);
  vec3 q = p * 2.6 + uSeed * 0.1;
  float footprint = length(cameraPosition - vWorld) / uRadius * uPix * 2.6 + 1e-7;
  float clod = clamp(log2(1.0/footprint) - 1.0, 3.0, 8.0);
  vec3 w = vec3(fbm(q * 0.8, 3), fbm(q * 0.8 + 7.0, 3), fbm(q * 0.8 + 13.0, 3));
  float n = fbmL(q + w * 0.8 + vec3(0.0, 0.0, uTime * 0.002), clod);
  float bands = sin(p.y * 9.0 + n * 3.0) * 0.08;
  float c = smoothstep(0.08, 0.42, n + bands + (uCover - 0.5) * 0.6);
  vec3 N = normalize(vNormalW);
  vec3 L = normalize(uSunPos - vWorld);
  float d = dot(N, L);
  float light = smoothstep(-0.2, 0.4, d);
  vec3 col = uColor * uSunColor * (light * 0.95 + 0.01);
  gl_FragColor = vec4(col, c * 0.92);
}`;

export function cloudMaterial(planet, sunColor) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSeed: { value: v3(planet.seed) }, uCover: { value: planet.look.clouds },
      uColor: { value: lin(planet.look.cloudColor) }, uSunPos: { value: new THREE.Vector3() },
      uSunColor: { value: sunColor.clone() }, uTime: { value: 0 },
      uRadius: { value: planet.radius }, uPix: GLOBAL_UNIFORMS.uPix,
    },
    vertexShader: PLANET_VERT,
    fragmentShader: CLOUD_FRAG,
    transparent: true,
    depthWrite: false,
  });
}

/* ------------------------------------------------------------------ */
/* Atmosphere — analytic ray-marched scattering shell                  */
/* ------------------------------------------------------------------ */
const ATMO_VERT = /* glsl */ `
${LOGV_PARS}
uniform float uRa;
varying vec3 vPos;
void main(){
  vPos = position * uRa;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  ${LOGV}
}`;
const ATMO_FRAG = /* glsl */ `
${LOGF_PARS}
uniform vec3 uCam; uniform vec3 uSunDir; uniform float uRp; uniform float uRa; uniform vec3 uColor; uniform float uDensity; uniform vec3 uSunColor;
varying vec3 vPos;
vec2 rsi(vec3 ro, vec3 rd, float r){
  float b = dot(ro, rd); float c = dot(ro, ro) - r*r; float d = b*b - c;
  if(d < 0.0) return vec2(1e9, -1e9);
  d = sqrt(d); return vec2(-b - d, -b + d);
}
void main(){
  ${LOGF}
  vec3 ro = uCam; vec3 rd = normalize(vPos - uCam);
  vec2 ta = rsi(ro, rd, uRa);
  if(ta.x > ta.y) discard;
  float t0 = max(ta.x, 0.0), t1 = ta.y;
  vec2 tp = rsi(ro, rd, uRp);
  if(tp.x < tp.y && tp.x > 0.0) t1 = min(t1, tp.x);
  float ds = (t1 - t0) / 12.0;
  float H = uRa - uRp;
  vec3 sum = vec3(0.0); float od = 0.0;
  for(int i = 0; i < 12; i++){
    vec3 sp = ro + rd * (t0 + ds * (float(i) + 0.5));
    float h = clamp((length(sp) - uRp) / H, 0.0, 1.0);
    float dens = exp(-h * 5.0) * (1.0 - h);
    float mu = dot(normalize(sp), uSunDir);
    float light = smoothstep(-0.28, 0.25, mu);
    float sunset = smoothstep(-0.3, 0.0, mu) * smoothstep(0.35, 0.0, mu);
    vec3 c = mix(uColor, vec3(1.0, 0.42, 0.15), sunset * 0.75);
    od += dens * ds / H;
    sum += c * dens * light * exp(-od * 0.35) * ds / H;
  }
  float cosT = dot(rd, uSunDir);
  float mie = pow(max(cosT, 0.0), 12.0) * 0.6 + 0.1 * (1.0 + cosT * cosT);
  vec3 col = sum * uDensity * 0.55 * (1.0 + mie) * uSunColor;
  gl_FragColor = vec4(col, 1.0);
}`;

export function atmosphereMaterial(planet, sunColor, ra) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uCam: { value: new THREE.Vector3() }, uSunDir: { value: new THREE.Vector3(1, 0, 0) },
      uRp: { value: planet.radius }, uRa: { value: ra }, uColor: { value: lin(planet.look.atmo) },
      uDensity: { value: planet.look.atmoDensity }, uSunColor: { value: sunColor.clone() },
    },
    vertexShader: ATMO_VERT,
    fragmentShader: ATMO_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
}

/* ------------------------------------------------------------------ */
/* Rings                                                               */
/* ------------------------------------------------------------------ */
const RING_VERT = /* glsl */ `
${LOGV_PARS}
varying vec3 vLocal; varying vec3 vWorld;
void main(){
  vLocal = position;
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  ${LOGV}
}`;
const RING_FRAG = /* glsl */ `
${LOGF_PARS}
${NOISE}
uniform float uIn, uOut, uSeed, uOpacity; uniform vec3 uColor, uColor2, uSunPos, uCenter, uSunColor; uniform float uPR;
varying vec3 vLocal; varying vec3 vWorld;
void main(){
  ${LOGF}
  float r = length(vLocal.xy);
  float t = (r - uIn) / (uOut - uIn);
  float fw = fwidth(t) + 1e-5;
  float d = 0.55 + 0.35 * snoise(vec3(t * 9.0, uSeed, 0.0)) + 0.25 * snoise(vec3(t * 45.0, uSeed, 3.0)) * clamp(1.0 - fw * 45.0, 0.0, 1.0) + 0.15 * snoise(vec3(t * 140.0, uSeed, 7.0)) * clamp(1.0 - fw * 140.0, 0.0, 1.0);
  d *= smoothstep(0.0, 0.04, t) * smoothstep(1.0, 0.9, t);
  float gap = smoothstep(0.012, 0.0, abs(t - (0.55 + 0.1 * sin(uSeed))));
  d *= 1.0 - gap * 0.9;
  vec3 col = mix(uColor, uColor2, 0.5 + 0.5 * snoise(vec3(t * 20.0, uSeed + 4.0, 1.0)));
  // planet shadow
  vec3 L = normalize(uSunPos - vWorld);
  vec3 oc = vWorld - uCenter;
  float b = dot(oc, L); float c = dot(oc, oc) - uPR * uPR; float disc = b*b - c;
  float shadow = (disc > 0.0 && -b > 0.0) ? 1.0 : 0.0;
  float light = 1.0 - shadow * 0.92;
  gl_FragColor = vec4(col * uSunColor * light * 1.1 + col * 0.01, clamp(d, 0.0, 1.0) * uOpacity);
}`;

export function ringMaterial(rings, planetR, sunColor) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uIn: { value: rings.inner }, uOut: { value: rings.outer }, uSeed: { value: rings.seed },
      uOpacity: { value: rings.opacity }, uColor: { value: lin(rings.color) }, uColor2: { value: lin(rings.color2) },
      uSunPos: { value: new THREE.Vector3() }, uCenter: { value: new THREE.Vector3() }, uSunColor: { value: sunColor.clone() },
      uPR: { value: planetR },
    },
    vertexShader: RING_VERT,
    fragmentShader: RING_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/* ------------------------------------------------------------------ */
/* Star surface + corona                                               */
/* ------------------------------------------------------------------ */
const STAR_VERT = /* glsl */ `
${LOGV_PARS}
varying vec3 vLocal; varying vec3 vNormalV; varying vec3 vViewPos;
void main(){
  vLocal = position;
  vNormalV = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
  ${LOGV}
}`;
const STAR_FRAG = /* glsl */ `
${LOGF_PARS}
${NOISE}
uniform vec3 uColor; uniform float uTime; uniform float uSeed; uniform float uIntensity;
varying vec3 vLocal; varying vec3 vNormalV; varying vec3 vViewPos;
void main(){
  ${LOGF}
  vec3 p = normalize(vLocal);
  float n = fbm(p * 3.0 + vec3(uSeed, uTime * 0.015, 0.0), 5);
  float g = fbm(p * 28.0 + vec3(0.0, uTime * 0.06, uSeed), 4);
  float spots = smoothstep(0.5, 0.72, snoise(p * 2.2 + vec3(uSeed + uTime * 0.002)));
  float mu = clamp(dot(normalize(vNormalV), normalize(-vViewPos)), 0.0, 1.0);
  float limb = 0.35 + 0.65 * pow(mu, 0.5);
  vec3 col = uColor * (1.6 + n * 0.8 + g * 0.45);
  col = mix(col, vec3(1.0) * dot(col, vec3(0.33)), 0.25 * mu);
  col *= 1.0 - spots * 0.55;
  col *= limb;
  gl_FragColor = vec4(col * uIntensity, 1.0);
}`;

export function starMaterial(color, seed, intensity = 3.0) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: color.clone() }, uTime: { value: 0 }, uSeed: { value: seed }, uIntensity: { value: intensity } },
    vertexShader: STAR_VERT,
    fragmentShader: STAR_FRAG,
  });
}

const BILLBOARD_VERT = /* glsl */ `
${LOGV_PARS}
varying vec2 vUv;
void main(){
  vUv = uv * 2.0 - 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  ${LOGV}
}`;
const CORONA_FRAG = /* glsl */ `
${LOGF_PARS}
${NOISE}
uniform vec3 uColor; uniform float uTime; uniform float uScale; uniform float uIntensity;
varying vec2 vUv;
void main(){
  ${LOGF}
  float r = length(vUv) * uScale; // in star radii
  if(r < 0.98) discard;
  float a = atan(vUv.y, vUv.x);
  float rays = fbm(vec3(cos(a) * 4.0, sin(a) * 4.0, uTime * 0.03 + r * 0.15), 4) * 0.5 + 0.5;
  float glow = exp(-(r - 1.0) * 2.2) * 1.2 + 0.35 / (r * r);
  glow *= 0.65 + 0.9 * rays * smoothstep(1.0, 2.0, r);
  float edge = smoothstep(uScale, uScale * 0.6, r);
  vec3 col = uColor * glow * edge * uIntensity;
  gl_FragColor = vec4(col, 1.0);
}`;

export function coronaMaterial(color, scale, intensity = 1.0) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: color.clone() }, uTime: { value: 0 }, uScale: { value: scale }, uIntensity: { value: intensity } },
    vertexShader: BILLBOARD_VERT,
    fragmentShader: CORONA_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

// Generic soft glow billboard (beacons, leviathans, wormholes ...)
const GLOW_FRAG = /* glsl */ `
${LOGF_PARS}
uniform vec3 uColor; uniform float uIntensity; uniform float uPow;
varying vec2 vUv;
void main(){
  ${LOGF}
  float r = length(vUv);
  if(r > 1.0) discard;
  float g = pow(1.0 - r, uPow);
  gl_FragColor = vec4(uColor * g * uIntensity, 1.0);
}`;
export function glowMaterial(color, intensity = 1, pow = 2.5) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: color.clone() }, uIntensity: { value: intensity }, uPow: { value: pow } },
    vertexShader: BILLBOARD_VERT,
    fragmentShader: GLOW_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/* ------------------------------------------------------------------ */
/* Accretion disk                                                      */
/* ------------------------------------------------------------------ */
const DISK_FRAG = /* glsl */ `
${LOGF_PARS}
${NOISE}
uniform float uIn, uOut, uTime; uniform vec3 uCam; uniform vec3 uHot; uniform vec3 uCool; uniform float uIntensity;
varying vec3 vLocal; varying vec3 vWorld;
void main(){
  ${LOGF}
  vec2 p = vLocal.xy;
  float r = length(p);
  float t = clamp((r - uIn) / (uOut - uIn), 0.0, 1.0);
  float a = atan(p.y, p.x);
  float omega = 1.0 / pow(max(r / uIn, 1.0), 1.5);
  float ang = a + uTime * omega * 0.35;
  float rr = 2.0 + t * 4.0;
  float n = fbm(vec3(cos(ang) * rr, sin(ang) * rr, t * 18.0), 5) * 0.5 + 0.5;
  float streak = fbm(vec3(cos(ang) * 1.5, sin(ang) * 1.5, t * 60.0), 3) * 0.5 + 0.5;
  float temp = pow(1.0 - t, 1.6);
  vec3 col = mix(uCool, uHot, temp);
  vec3 tang = normalize(vec3(-p.y, p.x, 0.0));
  vec3 vd = normalize(vLocal - uCam);
  float dop = 1.0 + 0.5 * dot(tang, -vd);
  float beam = pow(max(dop, 0.15), 3.0);
  float dens = smoothstep(0.0, 0.05, t) * smoothstep(1.0, 0.45, t) * (0.35 + n * 0.9) * (0.7 + streak * 0.6);
  float I = (temp * 2.4 + 0.12) * dens * beam * uIntensity;
  gl_FragColor = vec4(col * I, 1.0);
}`;

export function diskMaterial(inner, outer, intensity = 1) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uIn: { value: inner }, uOut: { value: outer }, uTime: { value: 0 }, uCam: { value: new THREE.Vector3() },
      uHot: { value: new THREE.Color(1.0, 0.85, 0.6) }, uCool: { value: new THREE.Color(0.9, 0.25, 0.05) },
      uIntensity: { value: intensity },
    },
    vertexShader: RING_VERT,
    fragmentShader: DISK_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/* ------------------------------------------------------------------ */
/* Beams (pulsar jets, beacon beams)                                   */
/* ------------------------------------------------------------------ */
const BEAM_VERT = /* glsl */ `
${LOGV_PARS}
varying vec2 vUv;
void main(){
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  ${LOGV}
}`;
const BEAM_FRAG = /* glsl */ `
${LOGF_PARS}
${NOISE}
uniform vec3 uColor; uniform float uTime; uniform float uIntensity; uniform float uFlip;
varying vec2 vUv;
void main(){
  ${LOGF}
  float along = uFlip > 0.5 ? 1.0 - vUv.y : vUv.y;
  float n = snoise(vec3(vUv.x * 6.0, along * 8.0 - uTime * 4.0, 0.0)) * 0.5 + 0.5;
  float fade = pow(1.0 - along, 1.5) * smoothstep(0.0, 0.03, along);
  gl_FragColor = vec4(uColor * fade * (0.5 + n) * uIntensity, 1.0);
}`;
export function beamMaterial(color, intensity = 1, flip = false) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: color.clone() }, uTime: { value: 0 }, uIntensity: { value: intensity }, uFlip: { value: flip ? 1 : 0 } },
    vertexShader: BEAM_VERT,
    fragmentShader: BEAM_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/* ------------------------------------------------------------------ */
/* Sky: physically-motivated galactic band + nebulae + background      */
/* ------------------------------------------------------------------ */
export const GAL_DENSITY = /* glsl */ `
uniform float uR, uArms, uTwist, uThick, uBulge;
float galDisc(vec3 p){
  float r = length(p.xz);
  float th = atan(p.z, p.x);
  float spiral = cos(uArms * (th - uTwist * log(max(r, 1.0) / (uR * 0.08))));
  float arm = 0.25 + 1.4 * pow(max(spiral, 0.0), 3.0) * smoothstep(uR * 0.05, uR * 0.2, r);
  return exp(-r / (uR * 0.38)) * exp(-abs(p.y) / uThick) * arm * smoothstep(uR * 1.15, uR * 0.8, r);
}
float galBulge(vec3 p){
  return exp(-length(p * vec3(1.0, 1.9, 1.0)) / (uR * uBulge * 0.45)) * 3.5;
}
`;

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;
const SKY_FRAG = /* glsl */ `
${NOISE}
${GAL_DENSITY}
uniform vec3 uShip; uniform vec3 uNebA, uNebB; uniform float uNeb; uniform vec3 uNebSeed; uniform vec3 uTint;
uniform vec4 uGal[6]; uniform vec3 uGalCol[6]; uniform float uWarp;
varying vec3 vDir;
float starLayer(vec3 d, float scale, float th){
  vec3 p = d * scale; vec3 c = floor(p); vec3 f = fract(p);
  float h = hash13(c);
  if(h < th) return 0.0;
  vec3 o = hash33(c) * 0.7 + 0.15;
  float dist = length(f - o);
  return smoothstep(0.12, 0.0, dist) * (h - th) / (1.0 - th);
}
void main(){
  vec3 d = normalize(vDir);
  // integrate the galaxy along the view ray
  vec3 discC = vec3(0.0); vec3 bulgeC = vec3(0.0);
  float t = 1.5;
  float dust = 0.0;
  for(int i = 0; i < 28; i++){
    float dt = t * 0.33;
    vec3 sp = uShip + d * t;
    float dd = galDisc(sp);
    float bb = galBulge(sp);
    float lane = smoothstep(0.1, 0.6, snoise(sp * 0.012 + uNebSeed * 0.01)) * exp(-abs(sp.y) / (uThick * 0.6));
    dust += lane * dd * dt * 0.012;
    float ext = exp(-dust);
    discC += vec3(0.75, 0.82, 1.0) * dd * dt * ext;
    bulgeC += vec3(1.0, 0.78, 0.5) * bb * dt * ext;
    t += dt;
    if(t > uR * 3.0) break;
  }
  vec3 band = (discC * 0.004 + bulgeC * 0.0025) * uTint;
  band = 1.0 - exp(-band * 1.2);
  band *= 0.42;
  // fine mottling in the band
  band *= 0.92 + 0.12 * fbm(d * 30.0, 3);
  vec3 col = band * band * 1.2 + band * 0.15;
  // nebula
  float n = fbm(d * 2.2 + uNebSeed, 6);
  float n2 = fbm(d * 4.5 + uNebSeed * 1.7, 5);
  float neb = smoothstep(-0.05, 0.75, n) * uNeb;
  vec3 nebC = mix(uNebA, uNebB, smoothstep(-0.4, 0.5, n2));
  col += nebC * neb * neb * 0.22;
  col *= 1.0 - smoothstep(0.2, 0.7, fbm(d * 6.0 + uNebSeed * 3.0, 4)) * 0.5 * uNeb;
  // faint unresolved stars
  float s = starLayer(d, 260.0, 0.965) * 0.5 + starLayer(d, 520.0, 0.975) * 0.35 + starLayer(d, 130.0, 0.985) * 0.9;
  col += vec3(s) * 0.75;
  // distant galaxies
  for(int i = 0; i < 6; i++){
    vec3 gd = normalize(uGal[i].xyz);
    float cosA = dot(d, gd);
    if(cosA < 0.98) continue;
    vec3 tA = normalize(cross(gd, vec3(0.3, 1.0, 0.1)));
    vec3 tB = cross(gd, tA);
    vec3 e = d - gd;
    float u = dot(e, tA), v = dot(e, tB) * 3.0;
    float sz = uGal[i].w;
    float r2 = (u * u + v * v) / (sz * sz);
    float g = exp(-r2 * 3.0) * 0.12 + exp(-r2 * 40.0) * 0.3;
    float arm = 0.7 + 0.3 * sin(atan(v, u) * 2.0 - sqrt(r2) * 12.0);
    col += uGalCol[i] * g * arm;
  }
  gl_FragColor = vec4(col * (1.0 - uWarp * 0.7), 1.0);
}`;

export function skyMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uShip: { value: new THREE.Vector3() },
      uR: { value: 1300 }, uArms: { value: 3 }, uTwist: { value: 3 }, uThick: { value: 18 }, uBulge: { value: 0.16 },
      uNebA: { value: new THREE.Color(0.6, 0.2, 0.8) }, uNebB: { value: new THREE.Color(0.1, 0.5, 0.9) },
      uNeb: { value: 0.5 }, uNebSeed: { value: new THREE.Vector3() }, uTint: { value: new THREE.Color(1, 1, 1) },
      uGal: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 1, 0, 0.01)) },
      uGalCol: { value: Array.from({ length: 6 }, () => new THREE.Color(1, 1, 1)) },
      uWarp: { value: 0 },
    },
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
  });
}

/* Catalogue stars rendered in the sky with true parallax */
const SKYSTAR_VERT = /* glsl */ `
attribute vec3 aColor; attribute float aLum;
uniform vec3 uShip; uniform float uPR; uniform float uWarp;
varying vec3 vColor; varying float vA;
void main(){
  vec3 rel = position - uShip;
  float d = length(rel);
  vec3 dir = rel / max(d, 1e-4);
  vec4 vp = viewMatrix * vec4(dir * 1000.0, 0.0);
  vp.w = 1.0;
  vec4 cp = projectionMatrix * vp;
  gl_Position = cp.xyww;
  float b = aLum * 900.0 / (d * d);
  vA = clamp(b, 0.0, 1.0) * step(0.5, d) * (1.0 - uWarp);
  vColor = aColor * (1.0 + clamp(log(1.0 + b) * 0.6, 0.0, 3.0));
  gl_PointSize = (1.6 + clamp(log(1.0 + b) * 1.8, 0.0, 9.0)) * uPR;
  if(vA < 0.015) gl_PointSize = 0.0;
}`;
const SKYSTAR_FRAG = /* glsl */ `
varying vec3 vColor; varying float vA;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  float a = exp(-r * r * 9.0) + exp(-r * 3.5) * 0.12;
  gl_FragColor = vec4(vColor * a * vA, 1.0);
}`;
export function skyStarMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uShip: { value: new THREE.Vector3() }, uPR: { value: 1 }, uWarp: { value: 0 } },
    vertexShader: SKYSTAR_VERT,
    fragmentShader: SKYSTAR_FRAG,
    transparent: false,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
}

/* ------------------------------------------------------------------ */
/* Hyperspace tunnel                                                   */
/* ------------------------------------------------------------------ */
const TUNNEL_VERT = /* glsl */ `
varying vec2 vUv;
void main(){
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const TUNNEL_FRAG = /* glsl */ `
${NOISE}
uniform float uTime; uniform float uWarp; uniform vec3 uColA; uniform vec3 uColB;
varying vec2 vUv;
void main(){
  float a = vUv.x; float z = vUv.y;
  float cols = 220.0;
  float id = floor(a * cols);
  float h = hash13(vec3(id, 1.0, 7.0));
  float spd = 0.6 + h * 1.6;
  float s = fract(z * 2.0 + uTime * spd * 0.9 + h * 13.0);
  float streak = smoothstep(0.0, 0.015, s) * smoothstep(0.35, 0.0, s);
  float thin = smoothstep(0.5, 0.0, abs(fract(a * cols) - 0.5));
  streak *= thin * step(0.35, h);
  float ang = a * 6.2831853;
  float neb = fbm(vec3(cos(ang) * 2.0, sin(ang) * 2.0, z * 6.0 + uTime * 2.5), 4) * 0.5 + 0.5;
  vec3 c = mix(uColA, uColB, h) * streak * 4.0 + mix(uColB, uColA, neb) * pow(neb, 3.0) * 0.9;
  float fade = smoothstep(0.0, 0.25, z) * smoothstep(1.0, 0.5, z);
  gl_FragColor = vec4(c * fade * uWarp, 1.0);
}`;
export function tunnelMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uWarp: { value: 0 }, uColA: { value: new THREE.Color(0.3, 0.55, 1.0) }, uColB: { value: new THREE.Color(0.85, 0.4, 1.0) } },
    vertexShader: TUNNEL_VERT,
    fragmentShader: TUNNEL_FRAG,
    side: THREE.BackSide,
    transparent: false,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
}

/* Space dust around the ship to convey motion */
const DUST_VERT = /* glsl */ `
uniform vec3 uCam; uniform float uBox; uniform float uPR;
varying float vA;
void main(){
  vec3 p = mod(position - uCam, uBox) - uBox * 0.5;
  vec4 mv = vec4((viewMatrix * vec4(p, 0.0)).xyz, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = length(p) / (uBox * 0.5);
  vA = smoothstep(1.0, 0.3, d);
  gl_PointSize = uPR * 1.5;
}`;
const DUST_FRAG = /* glsl */ `
uniform float uAlpha;
varying float vA;
void main(){ gl_FragColor = vec4(vec3(0.7, 0.8, 1.0) * vA * uAlpha, 1.0); }`;
export function dustMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uCam: { value: new THREE.Vector3() }, uBox: { value: 0.6 }, uPR: { value: 1 }, uAlpha: { value: 0.6 } },
    vertexShader: DUST_VERT,
    fragmentShader: DUST_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}
