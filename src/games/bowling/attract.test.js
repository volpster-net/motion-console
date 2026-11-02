import { describe, expect, it } from 'vitest';
import { createAttract, DEMO_ROLLS, seeded, swingAt } from './attract.js';
import { STANCE_ARM } from './bowler.js';
import { CHARACTERS } from './characters.js';
import { CONFIG } from './config.js';

const config = { lane: CONFIG.lane, approachMs: 1400, restMs: 500, maxRollS: 9 };

/** Plays the demo through every roll, with frames `frameMs()` long, noting how each one ended. */
function playAll(frameMs) {
  const outcomes = [];
  const attract = createAttract(config, {
    onEvent: ({ type }) => (type === 'strike' || type === 'settled') && outcomes.push(type),
  });
  attract.reset();
  for (let i = 0; i < 100000 && outcomes.length < DEMO_ROLLS.length; i++) attract.step(frameMs());
  return outcomes;
}

describe('the attract-mode demo', () => {
  it('shows every bowler, and a left-hander', () => {
    expect(new Set(DEMO_ROLLS.map((roll) => roll.character))).toEqual(
      new Set(CHARACTERS.map((c) => c.id)),
    );
    expect(DEMO_ROLLS.some((roll) => roll.hand === 'left')).toBe(true);
  });

  it('rolls each demo the way it is written down, at any frame rate', () => {
    const expected = DEMO_ROLLS.map((roll) => (roll.strike ? 'strike' : 'settled'));
    expect(playAll(() => 1000 / 60)).toEqual(expected);
    expect(playAll(() => 1000 / 144)).toEqual(expected);
    const jitter = seeded(99);
    expect(playAll(() => 8 + jitter() * 30)).toEqual(expected);
  });

  it('goes back round to the first bowler', () => {
    const attract = createAttract(config);
    attract.reset();
    const seen = [];
    for (let i = 0; i < 20000 && seen.length < DEMO_ROLLS.length + 1; i++) {
      if (seen.at(-1) !== attract.roll) seen.push(attract.roll);
      attract.step(1000 / 60);
    }
    expect(seen.at(-1)).toBe(DEMO_ROLLS[0]);
  });
});

describe('swingAt', () => {
  it('starts cradled, swings back, and lets go out in front', () => {
    expect(swingAt(0)).toBe(STANCE_ARM);
    expect(Math.min(...[0.5, 0.6, 0.65, 0.7].map(swingAt))).toBeLessThan(-60);
    expect(swingAt(1)).toBeGreaterThan(60);
  });
});
