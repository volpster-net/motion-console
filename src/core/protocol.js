/**
 * Wire protocol shared by the console and every controller.
 *
 * Every message is a single envelope sent on one Supabase broadcast event.
 * Routing happens in our code, keyed by `ch` (namespace) + `type`, so the
 * transport never needs to know which games exist.
 *
 *   {
 *     v:    2,            protocol version; mismatches are dropped
 *     ch:   'input',      namespace: 'sys' | 'input' | a channel id
 *     type: 'motion',     message type within the namespace
 *     from: 'p_k3j9x2qa', sender's client id
 *     to:   'p_k3j9x2qa', optional; omitted means everyone in the room
 *     seq:  1042,         per-sender counter, used to detect lost messages
 *     d:    { ... }       payload, shape defined per type below
 *   }
 */

// v2: controllers send raw `motion` (rotation rate) instead of `orient` angles.
export const PROTOCOL_VERSION = 2;

/** The one Supabase broadcast event name all envelopes travel on. */
export const BROADCAST_EVENT = 'msg';

/** Namespaces owned by the core. Every other `ch` value belongs to a channel. */
export const NS = Object.freeze({
  SYS: 'sys',
  INPUT: 'input',
  OUTPUT: 'output',
});

export const RESERVED_NAMESPACES = new Set(Object.values(NS));

/** `sys` messages: session plumbing between console and controllers. */
export const SYS = Object.freeze({
  /** controller → console. d: {} — "I'm here, please assign me a slot." */
  HELLO: 'hello',
  /** console → one controller. d: { slot: number | null, channel: string | null } */
  WELCOME: 'welcome',
  /** console → everyone. d: { id: string } — the active channel changed. */
  CHANNEL: 'channel',
});

/** `input` messages: controller state, consumed by whichever channel is active. */
export const INPUT = Object.freeze({
  /**
   * d: { alpha, beta, gamma, gx, gy, gz, t } — the phone's raw sensor readings.
   *   alpha, beta, gamma  rotation rate in degrees per second, 0.1 precision
   *                       (DeviceMotionEvent.rotationRate). Which phone axis each
   *                       name means varies by browser; see AXIS_ORDERS in src/aim.
   *   gx, gy, gz          accelerometer including gravity, m/s², along the phone's
   *                       x, y, z axes (accelerationIncludingGravity). Optional.
   *   t                   when the phone measured it, in ms on the phone's own clock.
   *                       Only differences between samples mean anything.
   */
  MOTION: 'motion',
  /** d: { id: 'a' | 'recenter' | 'home', down: boolean } — sent on both press and release. */
  BUTTON: 'button',
  /**
   * d: { value: string, done: boolean } — what's typed in the phone's text box
   * (see OUTPUT.ASK_TEXT). Sent on every keystroke, so the console can show
   * it as it's typed, and once more with `done: true` when the player taps Done.
   * Anyone in the room can send anything here: read it with parseText().
   */
  TEXT: 'text',
});

/** `output` messages: console → one controller, things the phone should do. */
export const OUTPUT = Object.freeze({
  /**
   * d: { pattern: number | number[] } — buzz the phone, in the format of
   * navigator.vibrate(): one duration in ms, or alternating buzz/pause durations.
   */
  VIBRATE: 'vibrate',
  /**
   * d: { label: string, value: string, maxLength: number } — open a text box on
   * the phone, over its buttons, with the phone's own keyboard: for typing a
   * name, say. What's typed comes back as INPUT.TEXT.
   */
  ASK_TEXT: 'ask-text',
  /** d: {} — close the text box, if it's open. */
  END_TEXT: 'end-text',
});

/** The longest text a phone may send, whatever a game asks for. */
export const MAX_TEXT_LENGTH = 32;

/**
 * Cleans up text typed on a phone: drops control characters, squashes runs of
 * spaces, and cuts it to `maxLength` characters. Returns '' for anything
 * that isn't a string. It's still plain text: escape it before putting it
 * into HTML.
 *
 * @param {unknown} value
 * @param {number} [maxLength]
 * @returns {string}
 */
export function parseText(value, maxLength = MAX_TEXT_LENGTH) {
  if (typeof value !== 'string') return '';
  const limit = Math.max(0, Math.min(MAX_TEXT_LENGTH, maxLength));
  const clean = value
    .replace(/\s+/gu, ' ')
    .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '')
    .trimStart();
  // Cut by characters, not UTF-16 units, so an emoji isn't split in half.
  return [...clean].slice(0, limit).join('');
}

/** Longest vibration a phone will accept from the console, so a bug can't buzz it forever. */
export const MAX_VIBRATION_MS = 1000;

/**
 * Validates a vibration pattern from the network. Returns a safe pattern, or
 * null if it's malformed or too long in total.
 *
 * @param {unknown} pattern
 * @returns {number | number[] | null}
 */
export function parseVibration(pattern) {
  const steps = Array.isArray(pattern) ? pattern : [pattern];
  if (steps.length === 0 || steps.length > 10) return null;
  if (!steps.every((ms) => Number.isFinite(ms) && ms >= 0)) return null;
  if (steps.reduce((total, ms) => total + ms, 0) > MAX_VIBRATION_MS) return null;
  return /** @type {number | number[]} */ (pattern);
}

/**
 * The phone's buttons, laid out like a classic games controller: a D-pad and
 * four face buttons in a diamond (X top, Y left, A right, B bottom). A is the
 * main action: pick, start, shoot, and hold-and-swing throws.
 */
export const BUTTONS = Object.freeze({
  RECENTER: 'recenter',
  /** Back to the launcher menu, like the Wii Remote's Home button. */
  HOME: 'home',
  /** The D-pad. Games that don't use it simply ignore these. */
  UP: 'up',
  DOWN: 'down',
  LEFT: 'left',
  RIGHT: 'right',
  /** The main action button. */
  A: 'a',
  /** The other face buttons, for whatever a game wants: back, switch modes, and so on. */
  B: 'b',
  X: 'x',
  Y: 'y',
});

/**
 * @typedef {object} Envelope
 * @property {string} ch
 * @property {string} type
 * @property {string} from
 * @property {string | null} to
 * @property {number} seq
 * @property {Record<string, unknown>} d
 */

/**
 * @param {{ ch: string, type: string, data?: object, from: string, to?: string | null, seq: number }} fields
 */
export function createEnvelope({ ch, type, data = {}, from, to = null, seq }) {
  const envelope = { v: PROTOCOL_VERSION, ch, type, from, seq, d: data };
  if (to) envelope.to = to;
  return envelope;
}

/**
 * Validates an incoming payload. Returns a normalized envelope, or null if the
 * payload is malformed or from an incompatible protocol version.
 *
 * @param {unknown} raw
 * @returns {Envelope | null}
 */
export function parseEnvelope(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const { v, ch, type, from, to, seq, d } = /** @type {Record<string, unknown>} */ (raw);
  if (v !== PROTOCOL_VERSION) return null;
  if (typeof ch !== 'string' || typeof type !== 'string' || typeof from !== 'string') return null;
  if (!Number.isInteger(seq)) return null;
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  if (to != null && typeof to !== 'string') return null;
  return {
    ch,
    type,
    from,
    to: to ?? null,
    seq: /** @type {number} */ (seq),
    d: /** @type {Record<string, unknown>} */ (d),
  };
}
