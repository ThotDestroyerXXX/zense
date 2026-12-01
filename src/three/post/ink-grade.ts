import { BlendFunction, Effect } from "postprocessing";
import { Uniform, Vector3 } from "three";

/**
 * "Drained, then bloom": grades the journey toward sumi-e ink. Saturation
 * drains to near-monochrome with a faint violet in the shadows and a firmer
 * contrast, except for the torii-red band (the ronin's sash, embers, spider
 * lilies), which keeps its colour. Lightning lifts the whole frame briefly.
 * At `uSat = 1` (the hero) the image passes through untouched.
 */
const fragmentShader = /* glsl */ `
  uniform float uSat;
  uniform float uContrast;
  uniform vec3 uInkTint;
  uniform float uRedKeep;
  uniform float uFlash;

  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    vec3 c = inputColor.rgb;
    float drain = 1.0 - uSat;
    if (drain <= 0.0001 && uFlash <= 0.0001) {
      outputColor = inputColor;
      return;
    }
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));

    // How "torii red" this pixel is: red-dominant and saturated.
    float mx = max(c.r, max(c.g, c.b));
    float mn = min(c.r, min(c.g, c.b));
    float chroma = (mx - mn) / max(mx, 1e-4);
    float red = smoothstep(0.3, 0.65, chroma) * smoothstep(0.02, 0.16, c.r - max(c.g, c.b) * 1.05);
    float keep = mix(uSat, 1.0, red * uRedKeep);

    vec3 g = mix(vec3(l), c, keep);

    // Ink tone: firmer contrast, violet-tinted shadows.
    vec3 curved = clamp((g - 0.42) * uContrast + 0.42, 0.0, 1.0);
    g = mix(g, curved, drain);
    float shadow = 1.0 - smoothstep(0.0, 0.45, l);
    g = mix(g, g * uInkTint, drain * shadow * 0.7);

    g += vec3(0.82, 0.85, 1.0) * uFlash * 0.09 * (0.4 + l);
    outputColor = vec4(g, inputColor.a);
  }
`;

export class InkGradeEffect extends Effect {
  constructor() {
    super("InkGradeEffect", fragmentShader, {
      blendFunction: BlendFunction.SRC,
      uniforms: new Map<string, Uniform>([
        ["uSat", new Uniform(1)],
        ["uContrast", new Uniform(1.2)],
        ["uInkTint", new Uniform(new Vector3(0.9, 0.86, 1.04))],
        ["uRedKeep", new Uniform(1)],
        ["uFlash", new Uniform(0)],
      ]),
    });
  }

  set saturation(v: number) {
    (this.uniforms.get("uSat") as Uniform<number>).value = v;
  }

  set contrast(v: number) {
    (this.uniforms.get("uContrast") as Uniform<number>).value = v;
  }

  set flash(v: number) {
    (this.uniforms.get("uFlash") as Uniform<number>).value = v;
  }
}

/** One grade per page (one world canvas). The atmosphere driver writes it. */
export const inkGrade = { effect: null as InkGradeEffect | null, saturation: 1, contrast: 1.2 };
