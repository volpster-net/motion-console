import { describe, expect, it } from 'vitest';
import { CHARACTERS, applyStats, characterById, statEffects } from './characters.js';

const PER_POINT = { power: 0.04, hook: 0.15, control: 0.2 };

describe('characters', () => {
  it('has four bowlers with fair stats: 1 to 5 each, 10 in all', () => {
    expect(CHARACTERS).toHaveLength(4);
    expect(new Set(CHARACTERS.map((c) => c.id)).size).toBe(4);
    for (const { stats } of CHARACTERS) {
      for (const value of Object.values(stats)) expect(value).toBeGreaterThanOrEqual(1);
      for (const value of Object.values(stats)) expect(value).toBeLessThanOrEqual(5);
      expect(stats.power + stats.hook + stats.control).toBe(10);
    }
  });

  it('falls back to the first bowler for an unknown id', () => {
    expect(characterById('earl').name).toBe('Earl');
    expect(characterById('nobody')).toBe(CHARACTERS[0]);
  });
});

describe('statEffects', () => {
  it('leaves a plain 3 alone', () => {
    const plain = { stats: { power: 3, hook: 3, control: 3 } };
    expect(statEffects(/** @type {any} */ (plain), PER_POINT)).toEqual({
      speed: 1,
      hook: 1,
      drift: 1,
    });
  });

  it('makes power faster, hook curvier, and control steadier', () => {
    const rocco = statEffects(characterById('rocco'), PER_POINT);
    const ziggy = statEffects(characterById('ziggy'), PER_POINT);
    const earl = statEffects(characterById('earl'), PER_POINT);
    expect(rocco.speed).toBeGreaterThan(earl.speed);
    expect(ziggy.hook).toBeGreaterThan(rocco.hook);
    expect(earl.drift).toBeLessThan(ziggy.drift);
  });

  it('keeps the effects light', () => {
    for (const character of CHARACTERS) {
      const { speed, hook, drift } = statEffects(character, PER_POINT);
      expect(Math.abs(speed - 1)).toBeLessThanOrEqual(0.1 + 1e-9);
      expect(Math.abs(hook - 1)).toBeLessThanOrEqual(0.3 + 1e-9);
      expect(Math.abs(drift - 1)).toBeLessThanOrEqual(0.4 + 1e-9);
    }
  });
});

describe('applyStats', () => {
  it('scales the speed and the swing drift, and nothing else', () => {
    const release = { speed: 8, angleDeg: 2, spin: 0.5, power: 0.7 };
    expect(applyStats(release, { speed: 1.08, drift: 0.6 })).toEqual({
      speed: 8 * 1.08,
      angleDeg: 2 * 0.6,
      spin: 0.5,
      power: 0.7,
    });
  });
});
