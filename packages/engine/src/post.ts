import { HalfFloatType, Uniform, Vector2, type Camera, type Scene, type WebGLRenderer } from 'three';
import {
  BloomEffect,
  ChromaticAberrationEffect,
  Effect,
  EffectComposer,
  EffectPass,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
} from 'postprocessing';

/** Grain + vignette + fade-to-black. Grain is seeded by song time (not wall-clock) for determinism. */
class FinishEffect extends Effect {
  constructor() {
    super(
      'FinishEffect',
      /* glsl */ `
      uniform float uSongTime;
      uniform float uFade;
      uniform float uGrain;
      uniform float uVignette;
      float grainHash(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        vec3 c = inputColor.rgb;
        vec2 q = (uv - 0.5) * vec2(1.0, 0.92);
        c *= mix(1.0 - uVignette, 1.0, smoothstep(0.82, 0.18, length(q)));
        float n = grainHash(floor(uv * resolution) + floor(fract(uSongTime * 24.0) * 997.0)) - 0.5;
        c += n * uGrain * smoothstep(0.0, 0.25, dot(c, vec3(0.299, 0.587, 0.114)) + 0.04);
        c *= 1.0 - uFade;
        outputColor = vec4(c, inputColor.a);
      }`,
      {
        uniforms: new Map<string, Uniform>([
          ['uSongTime', new Uniform(0)],
          ['uFade', new Uniform(0)],
          ['uGrain', new Uniform(0.035)],
          ['uVignette', new Uniform(0.45)],
        ]),
      },
    );
  }
}

export interface PostOptions {
  multisampling: number;
  bloomIntensity: number;
  grain: number;
}

export class PostChain {
  readonly composer: EffectComposer;
  readonly bloom: BloomEffect;
  private readonly finish: FinishEffect;

  constructor(renderer: WebGLRenderer, scene: Scene, camera: Camera, opts: PostOptions) {
    this.composer = new EffectComposer(renderer, {
      frameBufferType: HalfFloatType,
      multisampling: opts.multisampling,
    });
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: 1.15,
      luminanceSmoothing: 0.2,
      intensity: opts.bloomIntensity,
      radius: 0.5,
      levels: 6,
    });
    // ACES keeps neon hues saturated (AgX desaturated them to pastel)
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    this.composer.addPass(new EffectPass(camera, this.bloom, tone));

    const chroma = new ChromaticAberrationEffect({
      offset: new Vector2(0.0009, 0.0007),
      radialModulation: true,
      modulationOffset: 0.3,
    });
    this.finish = new FinishEffect();
    this.finish.uniforms.get('uGrain')!.value = opts.grain;
    this.composer.addPass(new EffectPass(camera, chroma, this.finish));
  }

  setBloom(intensity: number) {
    this.bloom.intensity = intensity;
  }

  setGrain(grain: number) {
    this.finish.uniforms.get('uGrain')!.value = grain;
  }

  setSize(width: number, height: number) {
    this.composer.setSize(width, height, false);
  }

  render(songTime: number, fade: number) {
    this.finish.uniforms.get('uSongTime')!.value = songTime;
    this.finish.uniforms.get('uFade')!.value = fade;
    this.composer.render(0);
  }

  dispose() {
    this.composer.dispose();
  }
}
