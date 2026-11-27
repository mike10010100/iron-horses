import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { QualityPreset } from './quality';

/**
 * IEEE-754 NaN / Infinity / FP16 Firefly Sanitizer Pass:
 * Runs immediately before UnrealBloomPass so NO invalid pixel from any hardware GPU shader
 * can ever propagate through the 5-level Gaussian bloom mip pyramid into black boxes!
 */
const HdrSanitizeShader = {
  uniforms: {
    tDiffuse: { value: null },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;

    float safeChannel(float x) {
      // For NaN, both comparisons evaluate false -> safely returns 0.0 on all WebGL1/WebGL2 GPUs!
      if (x >= 0.0 && x < 16.0) return x;
      return (x >= 16.0 && x < 65000.0) ? 16.0 : 0.0;
    }

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      gl_FragColor = vec4(
        safeChannel(tex.r),
        safeChannel(tex.g),
        safeChannel(tex.b),
        clamp(tex.a, 0.0, 1.0)
      );
    }
  `,
};

/**
 * Custom Western Cinematic Color-Grading Shader Pass:
 * - Warm golden-hour highlight split-toning & cool slate-blue desert shadows
 * - Filmic contrast S-curve + crisp vibrance
 * - Subtle radial lens vignette & soft solar flare wash when facing the sun
 */
const CinematicWesternShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSunScreenPos: { value: new THREE.Vector2(0.5, 0.5) },
    uSunVisibility: { value: 0.0 },
    uVignette: { value: 0.22 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uSunScreenPos;
    uniform float uSunVisibility;
    uniform float uVignette;
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;

      // Painterly Firewatch × BotW warm-vs-cool split-toning (apricot highlights, luminous cool indigo shadows!)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.91, 0.96, 1.10);
      vec3 highlightTint = vec3(1.07, 1.00, 0.91);
      col *= mix(shadowTint, highlightTint, smoothstep(0.06, 0.74, luma));

      // Crisp painterly color vibrance without clipping
      float avg = (col.r + col.g + col.b) / 3.0;
      col = max(vec3(0.0), mix(vec3(avg), col, 1.18));

      // Gentle warm solar atmosphere wash when camera faces the golden sun
      if (uSunVisibility > 0.001) {
        vec2 aspectDelta = (vUv - uSunScreenPos) * vec2(1.77, 1.0);
        float sunDist = length(aspectDelta);
        float glow = exp(-sunDist * 2.6) * uSunVisibility * 0.24;
        col += vec3(1.0, 0.82, 0.52) * glow;
      }

      // Soft cinematic lens vignette
      vec2 center = vUv - 0.5;
      float vig = 1.0 - dot(center, center) * uVignette * 2.2;
      col *= clamp(vig, 0.68, 1.0);

      gl_FragColor = vec4(col, tex.a);
    }
  `,
};

export interface PostPipeline {
  render(camera: THREE.Camera, sunDir: THREE.Vector3): void;
  setSize(w: number, h: number): void;
  setQuality(preset: QualityPreset): void;
  dispose(): void;
}

export function createPostPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  quality: QualityPreset,
): PostPipeline {
  let activeQuality = quality;
  let rt: THREE.WebGLRenderTarget | null = null;
  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let gradePass: ShaderPass | null = null;

  const ensureComposer = (): void => {
    if (composer) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    rt = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: 0,
    });
    composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new ShaderPass(HdrSanitizeShader));

    bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.17, 0.42, 1.15);
    bloomPass.enabled = activeQuality.enableBloom;
    composer.addPass(bloomPass);

    gradePass = new ShaderPass(CinematicWesternShader);
    composer.addPass(gradePass);

    composer.addPass(new OutputPass());
  };

  if (activeQuality.enablePostProcess) {
    ensureComposer();
  }

  const tmpSunWorld = new THREE.Vector3();
  const tmpCamFwd = new THREE.Vector3();

  return {
    render(cam: THREE.Camera, sunDir: THREE.Vector3) {
      if (!activeQuality.enablePostProcess) {
        renderer.render(scene, cam);
        return;
      }

      ensureComposer();
      if (!composer || !gradePass) {
        renderer.render(scene, cam);
        return;
      }

      // Project sun direction to screen space for subtle golden solar wash
      cam.getWorldDirection(tmpCamFwd);
      const facingSun = Math.max(0, tmpCamFwd.dot(sunDir));
      gradePass.uniforms.uSunVisibility!.value = facingSun ** 2.2;
      if (facingSun > 0.05) {
        tmpSunWorld.copy(cam.position).addScaledVector(sunDir, 1000).project(cam);
        gradePass.uniforms.uSunScreenPos!.value.set(tmpSunWorld.x * 0.5 + 0.5, tmpSunWorld.y * 0.5 + 0.5);
      }

      composer.render();
    },
    setSize(width: number, height: number) {
      composer?.setSize(width, height);
      bloomPass?.setSize(width, height);
    },
    setQuality(preset: QualityPreset) {
      activeQuality = preset;
      if (preset.enablePostProcess) {
        ensureComposer();
      }
      if (bloomPass) {
        bloomPass.enabled = preset.enableBloom;
      }
    },
    dispose() {
      composer?.dispose();
      rt?.dispose();
    },
  };
}
