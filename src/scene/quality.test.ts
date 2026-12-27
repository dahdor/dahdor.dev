import { describe, expect, test } from 'bun:test';

import { AdaptiveDprController, isSoftwareRendererName, selectQualityProfile } from './quality';

describe('GPU quality tiering & adaptive DPR controller', () => {
  test('detects software renderers and selects potato profile', () => {
    expect(isSoftwareRendererName('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))')).toBe(true);
    expect(isSoftwareRendererName('llvmpipe (LLVM 17.0.6)')).toBe(true);
    expect(isSoftwareRendererName('ANGLE (NVIDIA, NVIDIA GeForce RTX 5050 Laptop GPU)')).toBe(
      false,
    );

    const potato = selectQualityProfile({
      rendererName: 'Google SwiftShader',
      viewportWidth: 1440,
      hardwareConcurrency: 16,
    });
    expect(potato.tier).toBe('potato');
    expect(potato.isSoftware).toBe(true);
    expect(potato.maxDpr).toBeLessThan(1.0);

    const mobile = selectQualityProfile({
      rendererName: 'Apple GPU',
      viewportWidth: 390,
      hardwareConcurrency: 6,
    });
    expect(mobile.tier).toBe('medium');

    const desktop = selectQualityProfile({
      rendererName: 'NVIDIA GeForce RTX 5050',
      viewportWidth: 1440,
      hardwareConcurrency: 16,
    });
    expect(desktop.tier).toBe('high');

    for (const profile of [potato, mobile, desktop]) {
      expect(profile.maxDpr).toBeLessThanOrEqual(1.5);
      expect(profile.minDpr).toBeGreaterThan(0);
      expect(profile.minDpr).toBeLessThanOrEqual(profile.maxDpr);
    }
  });

  test('AdaptiveDprController steps down under sustained slow frames and stays 1.0 at 60+ FPS', () => {
    const fast = new AdaptiveDprController(0.55);
    for (let i = 0; i < 60; i++) {
      expect(fast.recordFrame(6.1, i * 0.1)).toBe(false);
    }
    expect(fast.getScale()).toBe(1.0);

    const slow = new AdaptiveDprController(0.55);
    let dropped = false;
    for (let i = 0; i < 30; i++) {
      if (slow.recordFrame(34.0, 2.0 + i * 0.04)) dropped = true;
    }
    expect(dropped).toBe(true);
    expect(slow.getScale()).toBeLessThan(1.0);
    expect(slow.getScale()).toBeGreaterThanOrEqual(0.55);

    // Locked 60Hz (~16.67ms) recovers cleanly after transient drop.
    const loweredScale = slow.getScale();
    let recovered = false;
    for (let i = 0; i < 48; i++) {
      if (slow.recordFrame(16.67, 12.0 + i * 0.017)) recovered = true;
    }
    expect(recovered).toBe(true);
    expect(slow.getScale()).toBeGreaterThan(loweredScale);
  });
});
