/**
 * Bowling's settings, kept apart from index.js so tests can load them
 * without the game's styles and 3D.
 */
/**
 * Every number that shapes how the game feels, in one place. Distances are
 * in metres and match a real lane; times are in milliseconds unless they say
 * otherwise.
 */
export const CONFIG = {
  /** The lane and the physics on it (lane.js explains each one). */
  lane: {
    laneWidth: 1.054,
    gutterWidth: 0.235,
    /** From the foul line to the head pin: 60 feet. */
    headPinZ: 18.29,
    /** Pins stand 12 inches apart. */
    pinSpacing: 0.3048,
    /** The back edge of the pin deck, where pins and the ball drop into the pit. */
    pitZ: 19.35,
    kickbackReach: 0.4,
    ballRadius: 0.108,
    ballMass: 6.8,
    ballDrag: 0.12,
    pinRadius: 0.0605,
    fallenPinRadius: 0.1,
    pinMass: 1.5,
    pinFriction: 4,
    pinBounce: 0.45,
    bounceVariety: 0.15,
    wallBounce: 0.5,
    /** Pushed faster than this (m/s), a pin falls; slower, it only wobbles. */
    knockSpeed: 0.6,
    wobbleFadeS: 0.5,
    restSpeed: 0.03,
    /** Stop waiting for pins to settle this long (s) after the ball reaches them. */
    maxSettleS: 3,
    /** The oil pattern: the ball skids straight for this far… */
    oilLength: 12,
    /** …then the hook builds up over this many metres… */
    hookRamp: 3,
    /** …to this much sideways pull (m/s²) at full spin. */
    hookAccel: 1.6,
  },

  /** Reading the throw (throw.js explains each one). Swing speeds are °/s. */
  throw: {
    swingWindowMs: 250,
    aimWindowMs: 120,
    spinWindowMs: 180,
    weakest: 100,
    strongest: 700,
    /** Letting go while swinging slower than this puts the ball back down, with a hint. */
    minSwing: 90,
    /** Ball speeds (m/s) for the weakest and strongest swings: about 10 and 21 mph. */
    slowestBall: 4.5,
    fastestBall: 9.5,
    turnDeadzone: 25,
    degreesPerTurn: 0.015,
    maxAngle: 3.5,
    twistDeadzone: 60,
    fullTwist: 450,
  },

  /**
   * Lining up with the D-pad: left/right steps along the foul line a board at
   * a time (a lane is 39 boards), or turns the aim after pressing A. Holding
   * a direction repeats.
   */
  stance: {
    boardsPerStep: 1,
    /** Degrees per step when angling, and the widest angle either side. */
    angleStep: 0.25,
    maxAngle: 4,
    repeatDelayMs: 350,
    repeatEveryMs: 70,
  },

  /** The bowler on screen (bowler.js). */
  bowler: {
    /** Holding A walks the four-step approach, taking this long to reach the slide. */
    approachMs: 1400,
    /** After letting go, the arm carries on up to here… */
    followThroughDeg: 150,
    /** …easing in over about this long. */
    followThroughMs: 160,
  },

  /**
   * Holding A charges a meter that swings up and down; let go to roll.
   * 'auto' allows it only for phones that send no motion data (no gyroscope),
   * so everyone else has to make the bowling motion. 'always' or 'never' to override.
   */
  charge: { mode: 'auto', cycleMs: 1600 },

  timing: {
    /** How long the result shows before the next ball. */
    resultMs: 1700,
    strikeResultMs: 2400,
    /** Give up on a roll this long (s) after release, whatever the pins are doing. */
    maxRollS: 9,
    /** Ignore the trigger this long after the game ends. */
    gameOverLockMs: 1500,
    /** A short beat after a big-screen clip ends, before the next ball. */
    afterClipMs: 250,
    /** How often a slice of rolling rumble plays. */
    rumbleEveryMs: 110,
  },

  vibration: {
    grab: 12,
    release: 25,
    hit: 35,
    strike: [70, 40, 70, 40, 140],
    spare: [50, 30, 90],
  },

  sound: { volume: 0.45 },

  /** The big-screen cartoon clips (clips.js) for strikes, spares, and turkeys. */
  clips: { enabled: true },

  /**
   * The bowlers' stats (characters.js): how much each point above or below 3
   * changes a roll. Power: ball speed (4% a point). Hook: how hard the lane
   * bends a spinning ball (15%). Control: how much a wobbly swing pulls the ball
   * off line (20% less a point).
   */
  stats: { power: 0.04, hook: 0.15, control: 0.2 },

  /** Before the game: the landing screen's demo (attract.js) and picking your bowler. */
  setup: {
    /** How long the demo lingers on the pins after each roll. */
    demoRestMs: 2600,
    /** The longest name you can type. */
    nameLength: 12,
    /** A picked bowler holds their ball up in the air this long. */
    cheerMs: 900,
  },
};
