/**
 * Shared GLSL. Hash functions follow Dave Hoskins' "Hash without Sine"
 * (MIT). Everything else is original to Zense.
 *
 * Every custom shader starts with `decl` (the shared world uniforms, declared
 * exactly once), then pulls in the function chunks it needs.
 */

export const decl = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyAmbient;
uniform vec3 uGroundAmbient;
uniform vec3 uLanternPos;
uniform vec3 uLanternColor;
uniform float uLanternIntensity;
uniform float uLanternFalloff;
uniform float uNight;
uniform vec3 uSkyZenith;
uniform vec3 uSkyMid;
uniform vec3 uSkyHorizon;
uniform vec2 uWind;
uniform float uWindStrength;
uniform float uShake;
uniform vec3 uShakeDir;
uniform float uOvercast;
uniform float uWet;
uniform float uFlash;
uniform vec3 uFlashDir;
uniform float uVeil;
uniform float uFlare;
uniform vec3 uVeilColor;
`;

export const noise = /* glsl */ `
float zHash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float zHash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 zHash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float zNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = zHash12(i);
  float b = zHash12(i + vec2(1.0, 0.0));
  float c = zHash12(i + vec2(0.0, 1.0));
  float d = zHash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float zFbm2(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 4; i++) {
    v += a * zNoise2(p);
    p = m * p;
    a *= 0.5;
  }
  return v;
}
`;

/** Wind sway shared by branches and blossoms so the canopy moves as one. */
export const sway = /* glsl */ `
vec3 zenSway(vec3 p, float weight) {
  float t = uTime;
  float breeze = sin(t * 0.85 + p.x * 0.35 + p.z * 0.22) * 0.6 + sin(t * 1.9 + p.y * 0.9 + p.x) * 0.22;
  vec3 o = vec3(breeze * 0.06, breeze * 0.012, breeze * 0.035);
  float gust = 0.55 + 0.45 * sin(t * 2.6 + p.y * 1.4 + p.x * 0.7);
  o.x += uWind.x * gust * 0.55;
  o.z += uWind.y * gust * 0.4;
  o.y += uWindStrength * gust * 0.05;
  o += uShakeDir * uShake * sin(t * 15.0 + p.y * 2.3 + p.x * 1.7) * 0.16;
  return o * weight;
}
`;

/**
 * Stylised dusk lighting: hemisphere ambient, wrapped low sun, back-light
 * rim and translucency (the sun sits behind the subject from the camera's
 * point of view) and a warm point falloff from the stone lantern.
 */
export const light = /* glsl */ `
vec3 zenLightTint(vec3 albedo, vec3 N, vec3 V, vec3 P, float wrap, float translucency, vec3 rimTint) {
  float hemi = N.y * 0.5 + 0.5;
  vec3 ambient = mix(uGroundAmbient, uSkyAmbient, hemi);
  float ndl = dot(N, uSunDir);
  float diff = clamp((ndl + wrap) / (1.0 + wrap), 0.0, 1.0);
  float facing = clamp(dot(N, V), 0.0, 1.0);
  float towardSun = clamp(dot(-V, uSunDir), 0.0, 1.0);
  float rim = pow(1.0 - facing, 3.0) * (0.3 + 0.7 * towardSun);
  float trans = pow(towardSun, 3.0) * translucency * (0.35 + 0.65 * (1.0 - facing));

  vec3 Lv = uLanternPos - P;
  float d2 = dot(Lv, Lv);
  vec3 L = Lv * inversesqrt(max(d2, 1e-4));
  float lantern = clamp(dot(N, L) * 0.7 + 0.3, 0.0, 1.0) * uLanternIntensity / (1.0 + d2 * uLanternFalloff);

  float sunFade = 1.0 - uNight * 0.75;
  vec3 c = albedo * (ambient + uSunColor * diff * 0.5 * sunFade + uLanternColor * lantern);
  c += rimTint * (rim * 0.5 + trans) * sunFade;

  // Lightning: a cold wash from the sky, strongest on faces turned toward it.
  float flashFacing = clamp(dot(N, uFlashDir) * 0.6 + 0.4, 0.0, 1.0);
  c += (albedo * 0.75 + 0.04) * vec3(0.78, 0.8, 1.0) * uFlash * flashFacing * (0.45 + 0.55 * hemi);
  return c;
}

vec3 zenLight(vec3 albedo, vec3 N, vec3 V, vec3 P, float wrap, float translucency) {
  return zenLightTint(albedo, N, V, P, wrap, translucency, uSunColor * mix(vec3(1.0), albedo, 0.55));
}
`;

/** Dusk sky gradient, shared by the sky dome and the low-tier fake reflection. */
export const sky = /* glsl */ `
vec3 zenSky(vec3 dir) {
  float h = dir.y;
  float hp = max(h, 0.0);
  vec3 c = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.13, hp));
  c = mix(c, uSkyZenith, smoothstep(0.1, 0.42, hp));
  c = mix(c, uSkyHorizon * 0.85, smoothstep(0.0, -0.1, h));
  float s = max(dot(dir, uSunDir), 0.0);
  float sunFade = 1.0 - uNight * 0.85;
  c += uSunColor * (pow(s, 9.0) * 0.32 + pow(s, 60.0) * 0.75) * sunFade;
  c += mix(uSunColor, uSkyHorizon, 0.5) * 0.2 * exp(-abs(h) * 30.0) * sunFade;
  c = mix(c, c * vec3(0.3, 0.28, 0.55), uNight * 0.85);
  return c;
}
`;
