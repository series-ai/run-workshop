import { describe, expect, it } from 'vitest';
import { createSkyriverTierManager } from '../src/main';
import { SkyriverQualityTier as Tier } from '../src/render/scene';

function advance(manager: ReturnType<typeof createSkyriverTierManager>, milliseconds: number, frameMs: number): void {
  for (let time = 0; time < milliseconds; time += frameMs) manager.sample(frameMs);
}

describe('automatic quality retry', () => {
  it('waits thirty seconds after a downgrade before collecting upgrade headroom', () => {
    const changes: Tier[] = [], manager = createSkyriverTierManager(Tier.High, tier => changes.push(tier));
    advance(manager, 2000, 25);
    expect(manager.tier).toBe(Tier.Medium);
    advance(manager, 29000, 16);
    expect(changes).toEqual([Tier.Medium]);
    advance(manager, 6000, 16);
    expect(changes).toEqual([Tier.Medium, Tier.High]);
  });

  it('allows a further downgrade during the upgrade retry period', () => {
    const changes: Tier[] = [], manager = createSkyriverTierManager(Tier.High, tier => changes.push(tier));
    advance(manager, 2000, 25);
    expect(manager.tier).toBe(Tier.Medium);
    advance(manager, 3000, 25);
    expect(changes).toEqual([Tier.Medium, Tier.Low]);
    advance(manager, 29000, 16);
    expect(manager.tier).toBe(Tier.Low);
    advance(manager, 6000, 16);
    expect(manager.tier).toBe(Tier.Medium);
  });

  it('keeps manual pins immediate and prevents automatic changes while pinned', () => {
    const changes: Tier[] = [], manager = createSkyriverTierManager(Tier.High, tier => changes.push(tier));
    advance(manager, 2000, 25);
    manager.pin(Tier.High);
    expect(manager.tier).toBe(Tier.High);
    expect(manager.auto).toBe(false);
    advance(manager, 40000, 40);
    expect(manager.tier).toBe(Tier.High);
    manager.pin(Tier.Low);
    expect(manager.tier).toBe(Tier.Low);
    expect(changes).toEqual([Tier.Medium, Tier.High, Tier.Low]);
  });

  it('keeps the initial upgrade rule when no downgrade occurred', () => {
    const manager = createSkyriverTierManager(Tier.Medium, () => {});
    advance(manager, 6200, 16);
    expect(manager.tier).toBe(Tier.High);
  });
});
