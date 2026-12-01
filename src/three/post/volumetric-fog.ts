import { BlendFunction, Effect, EffectAttribute } from "postprocessing";
import { Color, Matrix4, Uniform, Vector2, Vector3, type PerspectiveCamera } from "three";

/**
 * Volumetric height fog for the lands. For every pixel it marches the view
 * ray (a few jittered steps) through fog that thins with height above the
 * land and drifts with the wind as 3D noise, so mist pools in the hollows,
 * banks roll between the stalks and the light scatters forward around the
 * sun (or the lightning). It works on the rendered image and its depth, on
 * top of the scene's own (lighter) exponential fog.
 */

const fragmentShader = /* glsl */ `
  uniform mat4 uInvProjection;
  uniform mat4 uCameraWorld;
  uniform vec3 uCameraPos;
  uniform vec3 uFogColor;
  uniform vec3 uLightColor;
  uniform vec3 uLightDir;
  uniform float uDensity;
  uniform float uFalloff;
  uniform float uBase;
  uniform float uNoise;
  uniform float uScatter;
  uniform float uMaxDist;
  uniform float uAmount;
  uniform float uTime;
  uniform vec2 uDrift;

  float vfHash(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
  float vfNoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(vfHash(i), vfHash(i + vec3(1, 0, 0)), f.x), mix(vfHash(i + vec3(0, 1, 0)), vfHash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(vfHash(i + vec3(0, 0, 1)), vfHash(i + vec3(1, 0, 1)), f.x), mix(vfHash(i + vec3(0, 1, 1)), vfHash(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }
  float vfDensity(vec3 p) {
    float h = exp(-max(p.y - uBase, 0.0) * uFalloff);
    vec3 q = p * 0.07 + vec3(uDrift.x, 0.0, uDrift.y) * uTime;
    float n = vfNoise(q);
    return h * mix(1.0, n * 2.0, uNoise);
  }

  void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
    if (uAmount <= 0.001) {
      outputColor = inputColor;
      return;
    }
    vec4 ndc = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec4 view = uInvProjection * ndc;
    view /= view.w;
    vec3 world = (uCameraWorld * vec4(view.xyz, 1.0)).xyz;
    vec3 rd = world - uCameraPos;
    float dist = length(rd);
    rd /= max(dist, 1e-4);
    // The sky: march to the far reach of the fog.
    if (depth >= 0.99999) dist = uMaxDist;
    dist = min(dist, uMaxDist);

    float stepLen = dist / float(VF_STEPS);
    // Interleaved gradient noise: a per-pixel offset that grain hides.
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float optical = 0.0;
    for (int i = 0; i < VF_STEPS; i++) {
      vec3 p = uCameraPos + rd * ((float(i) + jitter) * stepLen);
      optical += vfDensity(p) * stepLen;
    }
    float transmittance = exp(-optical * uDensity);

    // Forward scattering (Henyey-Greenstein, g = 0.6) around the light.
    float mu = dot(rd, uLightDir);
    float g = 0.6;
    float phase = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5) * 0.0796;
    vec3 inscatter = uFogColor + uLightColor * phase * uScatter;
    vec3 fogged = mix(inscatter, inputColor.rgb, transmittance);
    outputColor = vec4(mix(inputColor.rgb, fogged, uAmount), inputColor.a);
  }
`;

export class VolumetricFogEffect extends Effect {
  readonly camera: PerspectiveCamera;

  constructor(steps: number, camera: PerspectiveCamera) {
    super("VolumetricFogEffect", fragmentShader, {
      blendFunction: BlendFunction.SRC,
      attributes: EffectAttribute.DEPTH,
      defines: new Map([["VF_STEPS", String(Math.max(1, steps))]]),
      uniforms: new Map<string, Uniform>([
        ["uInvProjection", new Uniform(new Matrix4())],
        ["uCameraWorld", new Uniform(new Matrix4())],
        ["uCameraPos", new Uniform(new Vector3())],
        ["uFogColor", new Uniform(new Color(0.5, 0.5, 0.5))],
        ["uLightColor", new Uniform(new Color(1, 1, 1))],
        ["uLightDir", new Uniform(new Vector3(0, 1, 0))],
        ["uDensity", new Uniform(0.03)],
        ["uFalloff", new Uniform(0.18)],
        ["uBase", new Uniform(0)],
        ["uNoise", new Uniform(0.7)],
        ["uScatter", new Uniform(0.6)],
        ["uMaxDist", new Uniform(160)],
        ["uAmount", new Uniform(0)],
        ["uTime", new Uniform(0)],
        ["uDrift", new Uniform(new Vector2(0.1, 0.03))],
      ]),
    });
    this.camera = camera;
  }

  private u<T>(name: string) {
    return this.uniforms.get(name) as Uniform<T>;
  }

  get fogColor() {
    return this.u<Color>("uFogColor").value;
  }
  get lightColor() {
    return this.u<Color>("uLightColor").value;
  }
  get lightDir() {
    return this.u<Vector3>("uLightDir").value;
  }
  get drift() {
    return this.u<Vector2>("uDrift").value;
  }

  set density(v: number) {
    this.u<number>("uDensity").value = v;
  }
  set falloff(v: number) {
    this.u<number>("uFalloff").value = v;
  }
  set base(v: number) {
    this.u<number>("uBase").value = v;
  }
  set noise(v: number) {
    this.u<number>("uNoise").value = v;
  }
  set scatter(v: number) {
    this.u<number>("uScatter").value = v;
  }
  get amount() {
    return this.u<number>("uAmount").value;
  }
  set amount(v: number) {
    this.u<number>("uAmount").value = v;
  }
  set time(v: number) {
    this.u<number>("uTime").value = v;
  }
  set maxDist(v: number) {
    this.u<number>("uMaxDist").value = v;
  }

  update() {
    const cam = this.camera;
    this.u<Matrix4>("uInvProjection").value.copy(cam.projectionMatrixInverse);
    this.u<Matrix4>("uCameraWorld").value.copy(cam.matrixWorld);
    this.u<Vector3>("uCameraPos").value.setFromMatrixPosition(cam.matrixWorld);
  }
}
