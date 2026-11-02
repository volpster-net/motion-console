/**
 * The landing screen's demo, like an arcade cabinet's attract mode: the
 * bowlers take turns rolling on the lane behind the title, one after another,
 * on the real physics.
 *
 * Each demo roll is scripted: the bowler walks the four-step approach with a
 * scripted swing, lets go at the slide, and the ball rolls with the speed,
 * angle, and hook written down below. The pins bounce with a seeded random
 * number generator and the lane is stepped at a fixed rate, so a roll comes
 * out the same every time it plays: the strikes below are always strikes.
 *
 *   walk ─(let go)─▶ roll ─(pins settle)─▶ rest ─▶ next bowler's walk …
 */
import { bowlerPose, STANCE_ARM } from './bowler.js';
import { characterById } from './characters.js';
import { laneSettled, rackPins, rollBall, stepLane, standingPins } from './lane.js';

/**
 * The demo rolls, in order. Found by trying shots on the real physics (see
 * attract.test.js, which checks they still do what they say).
 *
 * @type {Array<{
 *   character: string, hand: 'right' | 'left',
 *   x: number, angleDeg: number, speed: number, spin: number,
 *   seed: number, strike: boolean,
 * }>}
 */
export const DEMO_ROLLS = [
  // Rocco: fast and nearly straight, right through the pocket.
  {
    character: 'rocco',
    hand: 'right',
    x: 0.12,
    angleDeg: 0,
    speed: 9.2,
    spin: -0.1,
    seed: 8,
    strike: true,
  },
  // Ziggy: a huge hook from the right… that leaves the 10 pin standing.
  {
    character: 'ziggy',
    hand: 'right',
    x: 0.3,
    angleDeg: 0.3,
    speed: 7.4,
    spin: -1,
    seed: 2,
    strike: false,
  },
  // Earl: slow, steady, a gentle curve. Strike.
  {
    character: 'earl',
    hand: 'right',
    x: 0.12,
    angleDeg: 0,
    speed: 7,
    spin: -0.4,
    seed: 1,
    strike: true,
  },
  // Lola, left-handed: a big hook from the left side.
  {
    character: 'lola',
    hand: 'left',
    x: -0.34,
    angleDeg: 0.3,
    speed: 7.8,
    spin: 0.9,
    seed: 4,
    strike: true,
  },
];

/** The lane steps at exactly this rate (s), whatever the screen's frame rate. */
const STEP_S = 1 / 120;

/**
 * @param {{ lane: import('./lane.js').LaneConfig, approachMs: number, restMs: number, maxRollS: number }} config
 * @param {{ onEvent?: (event: { type: 'release' | 'crash' | 'strike' | 'settled', roll: typeof DEMO_ROLLS[number] }) => void }} [hooks]
 */
export function createAttract(config, { onEvent = () => {} } = {}) {
  let index = 0;
  /** @type {'walk' | 'roll' | 'rest'} */
  let stage = 'walk';
  /** ms since this stage began */
  let t = 0;
  let pins = rackPins(config.lane);
  /** @type {import('./lane.js').Lane | null} */
  let lane = null;
  let random = seeded(DEMO_ROLLS[0].seed);
  let pending = 0;
  let armDeg = STANCE_ARM;
  let crashed = false;

  const roll = () => DEMO_ROLLS[index];

  function pose() {
    const walk = stage === 'walk' ? t / config.approachMs : 1;
    return bowlerPose({ x: roll().x, walk, armDeg, holding: true, hand: roll().hand });
  }

  function release() {
    const { x, angleDeg, speed, spin, seed } = roll();
    lane = rollBall({ x, angleDeg, speed, spin }, pins);
    lane.ball.z = Math.min(0, pose().rHand[2]);
    pins = lane.pins;
    random = seeded(seed);
    pending = 0;
    crashed = false;
    stage = 'roll';
    t = 0;
    onEvent({ type: 'release', roll: roll() });
  }

  function next() {
    index = (index + 1) % DEMO_ROLLS.length;
    pins = rackPins(config.lane);
    lane = null;
    armDeg = STANCE_ARM;
    stage = 'walk';
    t = 0;
  }

  return {
    /** Back to the first bowler, at the start of their approach. */
    reset() {
      index = DEMO_ROLLS.length - 1;
      next();
    },

    /** Moves the demo on by `ms`. */
    step(ms) {
      t += ms;
      if (stage === 'walk') {
        armDeg = swingAt(t / config.approachMs);
        if (t >= config.approachMs) release();
        return;
      }
      // After letting go, the arm sweeps up into the follow-through.
      armDeg += (150 - armDeg) * (1 - Math.exp(-ms / 160));
      if (stage === 'roll' && lane) {
        pending += ms / 1000;
        while (pending >= STEP_S && stage === 'roll') {
          pending -= STEP_S;
          stepLane(lane, STEP_S, config.lane, random);
          if (!crashed && lane.firstHitAt !== Infinity) {
            crashed = true;
            onEvent({ type: 'crash', roll: roll() });
          }
          if (laneSettled(lane, config.lane) || lane.time > config.maxRollS) {
            stage = 'rest';
            t = 0;
            const strike = standingPins(pins).length === 0;
            onEvent({ type: strike ? 'strike' : 'settled', roll: roll() });
          }
        }
      } else if (stage === 'rest' && t >= config.restMs) {
        next();
      }
    },

    /** What to draw: everything the renderer needs except the clock. */
    view() {
      const ballNearPins = lane && (lane.ball.z > config.lane.headPinZ - 4 || lane.ball.inPit);
      return {
        view: stage === 'rest' || ballNearPins ? 'pins' : stage === 'roll' ? 'follow' : 'approach',
        figures: [{ character: characterById(roll().character), pose: pose(), holdingBall: !lane }],
        guide: null,
        lane,
        pins,
        pinTime: lane?.time ?? 0,
      };
    },

    /** Who's bowling now. */
    get roll() {
      return roll();
    },
  };
}

/**
 * The scripted swing through the approach (walk 0 to 1), as the bowling arm's
 * angle (bowler.js): push the ball away, let it swing back, and bring it
 * through to let go out in front at the slide.
 */
export function swingAt(walk) {
  const keys = [
    [0, STANCE_ARM],
    [0.22, 30],
    [0.45, -40],
    [0.65, -75],
    [0.88, 10],
    [1, 85],
  ];
  const w = Math.max(0, Math.min(1, walk));
  for (let i = 1; i < keys.length; i++) {
    const [w1, a1] = keys[i];
    if (w <= w1) {
      const [w0, a0] = keys[i - 1];
      const k = (w - w0) / (w1 - w0);
      return a0 + (a1 - a0) * (k * k * (3 - 2 * k));
    }
  }
  return keys.at(-1)[1];
}

/** A small seeded random number generator (mulberry32): the same seed, the same numbers. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
