import type * as THREE from 'three';

export type QualityTier = 'ultra' | 'high' | 'balanced';

export interface QualityPreset {
  tier: QualityTier;
  maxPixelRatio: number;
  shadowMapSize: number;
  waterReflectionSize: number;
  waterReflectionInterval: number;
  grassBladeCount: number;
  grassRadius: number;
  enableBloom: boolean;
  enablePostProcess: boolean;
  terrainSegments: number;
}

export const QUALITY_PRESETS: Record<QualityTier, QualityPreset> = {
  ultra: {
    tier: 'ultra',
    maxPixelRatio: 2.0,
    shadowMapSize: 2048,
    waterReflectionSize: 1024,
    waterReflectionInterval: 1,
    grassBladeCount: 30000,
    grassRadius: 115,
    enableBloom: true,
    enablePostProcess: true,
    terrainSegments: 220,
  },
  high: {
    tier: 'high',
    maxPixelRatio: 1.5,
    shadowMapSize: 2048,
    waterReflectionSize: 512,
    waterReflectionInterval: 1,
    grassBladeCount: 15000,
    grassRadius: 95,
    enableBloom: true,
    enablePostProcess: true,
    terrainSegments: 190,
  },
  balanced: {
    tier: 'balanced',
    maxPixelRatio: 1.0,
    shadowMapSize: 512,
    waterReflectionSize: 256,
    waterReflectionInterval: 10,
    grassBladeCount: 1200,
    grassRadius: 42,
    enableBloom: false,
    enablePostProcess: false,
    terrainSegments: 110,
  },
};

export function detectInitialQuality(renderer: THREE.WebGLRenderer): QualityTier {
  const params = new URLSearchParams(window.location.search);
  const forced = params.get('quality')?.toLowerCase();
  if (forced === 'ultra' || forced === 'high' || forced === 'balanced') {
    return forced;
  }

  try {
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const gpu = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '').toLowerCase();
      if (gpu.includes('swiftshader') || gpu.includes('llvmpipe') || gpu.includes('software')) {
        return 'balanced';
      }
    }
  } catch {
    // Fallback to ultra on standard hardware browsers
  }

  const isMobile = /android|iphone|ipad|mobile/i.test(navigator.userAgent);
  return isMobile ? 'high' : 'ultra';
}
