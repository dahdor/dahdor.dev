export type QualityTier = 'high' | 'medium' | 'potato';

export interface QualityProfile {
  tier: QualityTier;
  isSoftware: boolean;
  maxDpr: number;
  minDpr: number;
  tepuySegX: number;
  tepuySegZ: number;
  basinRadial: number;
  basinAngular: number;
  lidarPoints: number;
  motePoints: number;
  fallsPoints: number;
}

const SOFTWARE_RENDERER_RE =
  /swiftshader|llvmpipe|softpipe|lavapipe|microsoft basic render|software/i;

export function isSoftwareRendererName(renderer: string): boolean {
  return SOFTWARE_RENDERER_RE.test(renderer);
}

export function selectQualityProfile(opts: {
  rendererName: string;
  viewportWidth: number;
  hardwareConcurrency?: number;
  deviceMemory?: number;
}): QualityProfile {
  const isSoftware = isSoftwareRendererName(opts.rendererName);
  if (isSoftware) {
    return {
      tier: 'potato',
      isSoftware: true,
      maxDpr: 0.78,
      minDpr: 0.5,
      tepuySegX: 136,
      tepuySegZ: 112,
      basinRadial: 60,
      basinAngular: 180,
      lidarPoints: 5600,
      motePoints: 200,
      fallsPoints: 340,
    };
  }

  const isLowSpec =
    opts.viewportWidth < 768 ||
    (opts.hardwareConcurrency !== undefined && opts.hardwareConcurrency <= 4) ||
    (opts.deviceMemory !== undefined && opts.deviceMemory <= 4);

  if (isLowSpec) {
    return {
      tier: 'medium',
      isSoftware: false,
      maxDpr: 1.35,
      minDpr: 0.72,
      tepuySegX: 176,
      tepuySegZ: 148,
      basinRadial: 76,
      basinAngular: 224,
      lidarPoints: 8400,
      motePoints: 260,
      fallsPoints: 440,
    };
  }

  return {
    tier: 'high',
    isSoftware: false,
    maxDpr: 1.5,
    minDpr: 0.75,
    tepuySegX: 220,
    tepuySegZ: 184,
    basinRadial: 108,
    basinAngular: 288,
    lidarPoints: 12000,
    motePoints: 420,
    fallsPoints: 520,
  };
}

/**
 * Smoothly steps internal canvas resolution down if sustained frame time exceeds budget,
 * keeping potato GPUs interactive while preserving full resolution on capable hardware.
 */
export class AdaptiveDprController {
  private minScale: number;
  private scale = 1.0;
  private frameSumMs = 0;
  private frameCount = 0;
  private lastAdjustSec = 0;
  private dropCount = 0;

  constructor(minScale = 0.55) {
    this.minScale = Math.min(Math.max(minScale, 0.25), 1.0);
  }

  public setMinScale(minScale: number): void {
    this.minScale = Math.min(Math.max(minScale, 0.25), 1.0);
    if (this.scale < this.minScale) {
      this.scale = this.minScale;
    }
  }

  public getScale(): number {
    return this.scale;
  }

  public recordFrame(dtMs: number, elapsedSec: number): boolean {
    if (dtMs > 250) return false;
    this.frameSumMs += dtMs;
    this.frameCount++;

    if (this.frameCount < 24) return false;
    const avgMs = this.frameSumMs / this.frameCount;
    this.frameSumMs = 0;
    this.frameCount = 0;

    if (avgMs > 23.5 && this.scale > this.minScale && elapsedSec - this.lastAdjustSec >= 1.2) {
      this.scale = Math.max(this.minScale, Number((this.scale * 0.84).toFixed(3)));
      this.lastAdjustSec = elapsedSec;
      this.dropCount++;
      return true;
    }

    // Threshold sits above 60Hz VSync (~16.67ms) with hysteresis below 23.5ms so 60Hz displays recover cleanly.
    const recoverCooldown = 2.5 * (1 + Math.min(this.dropCount, 4) * 0.5);
    if (avgMs < 18.0 && this.scale < 1.0 && elapsedSec - this.lastAdjustSec >= recoverCooldown) {
      this.scale = Math.min(1.0, Number((this.scale * 1.1).toFixed(3)));
      this.lastAdjustSec = elapsedSec;
      return true;
    }

    return false;
  }
}
