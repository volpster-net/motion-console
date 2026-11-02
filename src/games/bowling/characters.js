/**
 * The four bowlers you can pick from, and what their stats do to a roll.
 *
 * Each has three stats from 1 to 5, adding up to 10, so nobody is simply
 * better: more of one means less of another. 3 is plain, with no effect.
 *
 *   power    how fast the ball leaves your hand, for the same swing
 *   hook     how hard the ball curves for the same wrist twist
 *   control  how little a wobbly swing pulls the ball off your chosen line
 *
 * The effects are deliberately light (CONFIG.stats says how light): your own
 * swing matters far more than who you picked.
 */

/**
 * @typedef {object} Look  how the cartoon bowler is drawn (../baseball/players.js)
 * @property {number} skin
 * @property {number} hair
 * @property {'short' | 'buzz' | 'spiky' | 'balding' | 'ponytail'} hairStyle
 * @property {boolean} [mustache]
 * @property {string} [bow]   a hair bow, in this colour
 *
 * @typedef {object} Character
 * @property {string} id
 * @property {string} name
 * @property {string} tagline
 * @property {{ power: number, hook: number, control: number }} stats
 * @property {Look} look
 * @property {string} shirt   bowling shirt (and pants stripes)
 * @property {string} ball
 */

/** @type {Character[]} */
export const CHARACTERS = [
  {
    id: 'rocco',
    name: 'Rocco',
    tagline: 'Throws it so hard the pins file a complaint.',
    stats: { power: 5, hook: 2, control: 3 },
    look: { skin: 0xe2ae82, hair: 0x1d1a18, hairStyle: 'buzz' },
    shirt: '#e23b3b',
    ball: '#2b2b33',
  },
  {
    id: 'ziggy',
    name: 'Ziggy',
    tagline: 'Bends it like a boomerang. Usually.',
    stats: { power: 3, hook: 5, control: 2 },
    look: { skin: 0xf6d3b3, hair: 0xf28c28, hairStyle: 'spiky' },
    shirt: '#7b4bd6',
    ball: '#c13cf0',
  },
  {
    id: 'earl',
    name: 'Earl',
    tagline: 'Forty years of league nights. Never misses.',
    stats: { power: 2, hook: 3, control: 5 },
    look: { skin: 0x8d5a3b, hair: 0xdedede, hairStyle: 'balding', mustache: true },
    shirt: '#14a39a',
    ball: '#1b6fe0',
  },
  {
    id: 'lola',
    name: 'Lola',
    tagline: 'Smooth, steady, and sneaky strong.',
    stats: { power: 4, hook: 3, control: 3 },
    look: { skin: 0xc68863, hair: 0x3b2416, hairStyle: 'ponytail', bow: '#ffd34d' },
    shirt: '#ff4f9a',
    ball: '#e0307a',
  },
];

/** The names and order the select screen shows the stats in. */
export const STAT_NAMES = /** @type {const} */ ([
  ['power', 'Power'],
  ['hook', 'Hook'],
  ['control', 'Control'],
]);

/** @param {string} id */
export const characterById = (id) => CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];

/**
 * What a character's stats do, as multipliers.
 *
 * @param {Character} character
 * @param {{ power: number, hook: number, control: number }} perPoint
 *   how much each point above (or below) 3 changes ball speed, hook strength,
 *   and swing drift, e.g. 0.04 = 4% per point
 * @returns {{ speed: number, hook: number, drift: number }}
 */
export function statEffects({ stats }, perPoint) {
  return {
    speed: 1 + (stats.power - 3) * perPoint.power,
    hook: 1 + (stats.hook - 3) * perPoint.hook,
    // More control, less drift.
    drift: Math.max(0, 1 - (stats.control - 3) * perPoint.control),
  };
}

/**
 * A roll read from the swing (throw.js releaseBall), as this character rolls it.
 * The hook isn't changed here: it's how hard the lane bends the ball, so it
 * goes into the lane's settings instead (see statEffects().hook).
 *
 * @template {{ speed: number, angleDeg: number }} R
 * @param {R} release
 * @param {{ speed: number, drift: number }} effects  from statEffects()
 * @returns {R}
 */
export function applyStats(release, effects) {
  return {
    ...release,
    speed: release.speed * effects.speed,
    angleDeg: release.angleDeg * effects.drift,
  };
}
