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
 * Graphic-Novel Stylized Western Post-Processing Pass (Sable × Moebius × Borderlands × BotW):
 * - Screen-space Roberts-Cross Depth + View-Space Normal ink linework (warm sepia-espresso ink!)
 * - Grazing-angle depth guard so flat dirt roads & meadows NEVER get noisy false contour lines
 * - Distance-faded aerial-perspective ink attenuation so far mesas stay painterly silhouettes
 * - Subtle pen crosshatching in deep shadows + cold-press paper grain
 * - Warm sunset-apricot highlights & luminous cool indigo-violet shadow split-toning!
 */
const GraphicNovelShader = {
  uniforms: {
    tDiffuse: { value: null },
    tNormal: { value: null },
    tDepth: { value: null },
    uTexelSize: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
    uCameraNear: { value: 0.5 },
    uCameraFar: { value: 2200.0 },
    uOutlineStrength: { value: 1.0 },
    uSunScreenPos: { value: new THREE.Vector2(0.5, 0.5) },
    uSunVisibility: { value: 0.0 },
    uVignette: { value: 0.2 },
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
    uniform sampler2D tNormal;
    uniform sampler2D tDepth;
    uniform vec2 uTexelSize;
    uniform float uCameraNear;
    uniform float uCameraFar;
    uniform float uOutlineStrength;
    uniform vec2 uSunScreenPos;
    uniform float uSunVisibility;
    uniform float uVignette;
    varying vec2 vUv;

    float linearizeDepth(float depthSample) {
      float z = depthSample * 2.0 - 1.0;
      float denom = max(0.0001, uCameraFar + uCameraNear - z * (uCameraFar - uCameraNear));
      return (2.0 * uCameraNear * uCameraFar) / denom;
    }

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;

      float dC = linearizeDepth(texture2D(tDepth, vUv).r);
      vec3 nC = texture2D(tNormal, vUv).rgb * 2.0 - 1.0;

      // 1. Crisp Sable / Borderlands Ink Outline via 4-tap Roberts Cross on Depth + Normals!
      if (uOutlineStrength > 0.01) {
        vec2 off = uTexelSize * 1.15;
        vec2 uvTL = clamp(vUv + vec2(-off.x,  off.y), vec2(0.001), vec2(0.999));
        vec2 uvBR = clamp(vUv + vec2( off.x, -off.y), vec2(0.001), vec2(0.999));
        vec2 uvTR = clamp(vUv + vec2( off.x,  off.y), vec2(0.001), vec2(0.999));
        vec2 uvBL = clamp(vUv + vec2(-off.x, -off.y), vec2(0.001), vec2(0.999));

        float dTL = linearizeDepth(texture2D(tDepth, uvTL).r);
        float dBR = linearizeDepth(texture2D(tDepth, uvBR).r);
        float dTR = linearizeDepth(texture2D(tDepth, uvTR).r);
        float dBL = linearizeDepth(texture2D(tDepth, uvBL).r);

        vec3 nTL = texture2D(tNormal, uvTL).rgb * 2.0 - 1.0;
        vec3 nBR = texture2D(tNormal, uvBR).rgb * 2.0 - 1.0;
        vec3 nTR = texture2D(tNormal, uvTR).rgb * 2.0 - 1.0;
        vec3 nBL = texture2D(tNormal, uvBL).rgb * 2.0 - 1.0;

        float minD = min(dC, min(min(dTL, dBR), min(dTR, dBL)));
        if (minD < uCameraFar * 0.65) {
          // Grazing-angle guard prevents false depth lines on shallow dirt floors while keeping crisp silhouettes!
          float viewGrazing = 1.0 - clamp(abs(nC.z), 0.0, 1.0);
          float depthDiff = (abs(dTL - dBR) + abs(dTR - dBL)) / max(2.2, minD);
          float depthThresh = 0.048 + viewGrazing * 0.14;
          float depthEdge = smoothstep(depthThresh, depthThresh * 2.1, depthDiff);

          // Interior architectural & silhouette crease edges from view-space normals
          float normDiff = length(nTL - nBR) + length(nTR - nBL);
          float normEdge = smoothstep(0.62, 1.25, normDiff) * (1.0 - smoothstep(115.0, 260.0, minD));

          float distFade = 1.0 - smoothstep(145.0, 420.0, minD);
          float ink = clamp(max(depthEdge * 0.92, normEdge * 0.64) * distFade * uOutlineStrength, 0.0, 0.88);

          // Suppress X-ray outlines of hidden background objects bleeding through opaque bright foreground smoke puffs!
          vec3 cTL = texture2D(tDiffuse, uvTL).rgb;
          vec3 cBR = texture2D(tDiffuse, uvBR).rgb;
          vec3 cTR = texture2D(tDiffuse, uvTR).rgb;
          vec3 cBL = texture2D(tDiffuse, uvBL).rgb;
          float colDiff = length(cTL - cBR) + length(cTR - cBL);
          float minCh = min(col.r, min(col.g, col.b));
          float maxCh = max(col.r, max(col.g, col.b));
          float isOpaqueSmoke = smoothstep(0.56, 0.72, minCh) * (1.0 - smoothstep(0.14, 0.28, maxCh - minCh));
          float smokeSuppress = isOpaqueSmoke * (1.0 - smoothstep(0.03, 0.14, colDiff));
          ink *= (1.0 - smokeSuppress * 0.96);

          // Deep warm sepia-espresso India ink (harmonizes with Moebius ochre & terracotta — never harsh #000!)
          vec3 inkColor = vec3(0.075, 0.038, 0.030);
          col = mix(col, inkColor, ink);
        }
      }

      // 2. Subtle Graphic-Novel Diagonal Shadow Pen-Hatching inside deepest foreground shadows!
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      if (dC < 95.0 && luma < 0.22) {
        float shadowBand = (1.0 - smoothstep(0.05, 0.22, luma)) * (1.0 - smoothstep(45.0, 95.0, dC));
        float hatch = smoothstep(0.55, 0.92, sin((gl_FragCoord.x + gl_FragCoord.y) * 1.15));
        col *= 1.0 - shadowBand * hatch * 0.12;
      }

      // 3. Moebius / Firewatch warm-apricot highlight & luminous cool-indigo shadow split-toning
      vec3 shadowTint = vec3(0.89, 0.94, 1.13);
      vec3 highlightTint = vec3(1.08, 1.01, 0.90);
      col *= mix(shadowTint, highlightTint, smoothstep(0.06, 0.74, luma));

      // Crisp illustrated color vibrance without clipping
      float avg = (col.r + col.g + col.b) / 3.0;
      col = max(vec3(0.0), mix(vec3(avg), col, 1.22));

      // Gentle warm solar atmosphere wash when camera faces the sunset sun
      if (uSunVisibility > 0.001) {
        vec2 aspectDelta = (vUv - uSunScreenPos) * vec2(1.77, 1.0);
        float sunDist = length(aspectDelta);
        float glow = exp(-sunDist * 2.5) * uSunVisibility * 0.22;
        col += vec3(1.0, 0.82, 0.50) * glow;
      }

      // Subtle cinematic comic-frame vignette
      vec2 center = vUv - 0.5;
      float vig = 1.0 - dot(center, center) * uVignette * 2.1;
      col *= clamp(vig, 0.72, 1.0);

      gl_FragColor = vec4(col, tex.a);
    }
  `,
};

export interface PostPipeline {
  render(camera: THREE.PerspectiveCamera, sunDir: THREE.Vector3): void;
  setSize(w: number, h: number): void;
  setQuality(preset: QualityPreset): void;
  setOutlineExcluded(objects: THREE.Object3D[]): void;
  dispose(): void;
}

export function createPostPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  quality: QualityPreset,
): PostPipeline {
  let activeQuality = quality;
  let rt: THREE.WebGLRenderTarget | null = null;
  let normalDepthRT: THREE.WebGLRenderTarget | null = null;
  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let gradePass: ShaderPass | null = null;
  let outlineExcluded: THREE.Object3D[] = [];
  const normalOverrideMat = new THREE.MeshNormalMaterial();

  const ensureComposer = (): void => {
    if (composer) return;
    const dpr = renderer.getPixelRatio();
    const w = Math.max(1, Math.floor(window.innerWidth * dpr));
    const h = Math.max(1, Math.floor(window.innerHeight * dpr));

    rt = new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, {
      type: THREE.HalfFloatType,
      samples: 0,
    });

    // Crisp Normal + Depth buffer for Sable / Borderlands screen-space ink outlines!
    const depthTexture = new THREE.DepthTexture(w, h);
    depthTexture.type = THREE.UnsignedIntType;
    depthTexture.minFilter = THREE.NearestFilter;
    depthTexture.magFilter = THREE.NearestFilter;

    normalDepthRT = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
      depthTexture,
      samples: 0,
    });

    composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new ShaderPass(HdrSanitizeShader));

    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.16,
      0.4,
      1.18,
    );
    bloomPass.enabled = activeQuality.enableBloom;
    composer.addPass(bloomPass);

    gradePass = new ShaderPass(GraphicNovelShader);
    gradePass.uniforms.tNormal!.value = normalDepthRT.texture;
    gradePass.uniforms.tDepth!.value = normalDepthRT.depthTexture;
    gradePass.uniforms.uTexelSize!.value.set(1 / w, 1 / h);
    gradePass.uniforms.uCameraNear!.value = camera.near;
    gradePass.uniforms.uCameraFar!.value = camera.far;
    composer.addPass(gradePass);

    composer.addPass(new OutputPass());
  };

  if (activeQuality.enablePostProcess) {
    ensureComposer();
  }

  const tmpSunWorld = new THREE.Vector3();
  const tmpCamFwd = new THREE.Vector3();
  const savedVis: boolean[] = [];

  return {
    setOutlineExcluded(objects: THREE.Object3D[]) {
      outlineExcluded = objects;
    },
    render(cam: THREE.PerspectiveCamera, sunDir: THREE.Vector3) {
      if (!activeQuality.enablePostProcess) {
        renderer.render(scene, cam);
        return;
      }

      ensureComposer();
      if (!composer || !gradePass || !normalDepthRT) {
        renderer.render(scene, cam);
        return;
      }

      // 1. Lightweight Normal+Depth pre-pass on Layer 0 solid silhouettes ONLY (skips Layer 1 beams/shadows & grass/water/smoke!)
      savedVis.length = outlineExcluded.length;
      for (let i = 0; i < outlineExcluded.length; i++) {
        const obj = outlineExcluded[i]!;
        savedVis[i] = obj.visible;
        obj.visible = false;
      }
      const prevBg = scene.background;
      const prevFog = scene.fog;
      const prevLayerMask = cam.layers.mask;
      cam.layers.set(0);
      scene.background = null;
      scene.fog = null;
      scene.overrideMaterial = normalOverrideMat;
      renderer.setRenderTarget(normalDepthRT);
      renderer.setClearColor(0x8080ff, 1);
      renderer.clear(true, true, false);
      renderer.render(scene, cam);
      scene.overrideMaterial = null;
      scene.background = prevBg;
      scene.fog = prevFog;
      cam.layers.mask = prevLayerMask;
      renderer.setRenderTarget(null);
      for (let i = 0; i < outlineExcluded.length; i++) {
        outlineExcluded[i]!.visible = savedVis[i]!;
      }

      // 2. Update graphic-novel outline & sunset glow uniforms, then compose final frame!
      gradePass.uniforms.uCameraNear!.value = cam.near;
      gradePass.uniforms.uCameraFar!.value = cam.far;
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
      if (normalDepthRT && gradePass) {
        const dpr = renderer.getPixelRatio();
        const pw = Math.max(1, Math.floor(width * dpr));
        const ph = Math.max(1, Math.floor(height * dpr));
        normalDepthRT.setSize(pw, ph);
        gradePass.uniforms.uTexelSize!.value.set(1 / pw, 1 / ph);
      }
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
      normalDepthRT?.dispose();
      normalOverrideMat.dispose();
    },
  };
}
