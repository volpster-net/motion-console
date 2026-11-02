/**
 * Everything before the first ball: the landing screen and getting your
 * bowler ready.
 *
 *   landing ─A─▶ choose ─A─▶ name ─Done─▶ hand ─A─▶ bowl!
 *      ▲           │B          │B           │B
 *      └───────────┘◀──────────┘◀───────────┘
 *
 *   landing  the title, with the bowlers taking turns rolling behind it (attract.js)
 *   choose   all four bowlers lined up; the D-pad picks one, their stats underneath
 *   name     type your name on your phone, with its own keyboard; it shows here as you type
 *   hand     left- or right-handed: the bowler swaps the ball into that hand
 *
 * It draws the words over the lane (into `screen`) and tells the game what the
 * 3D scene should show (view()); the game owns the clock, the renderer, and
 * the phones.
 */
import { createAttract } from './attract.js';
import { standingPose } from './bowler.js';
import { CHARACTERS, STAT_NAMES } from './characters.js';
import { playerColor, playerLabel } from '../../core/players.js';
import { BUTTONS, parseText } from '../../core/protocol.js';
import { rackPins } from './lane.js';

/** @typedef {'landing' | 'choose' | 'name' | 'hand'} Step */
/** @typedef {import('./bowler.js').Hand} Hand */
/**
 * @typedef {{ character: import('./characters.js').Character, name: string, hand: Hand }} Choice
 *   who's bowling, as picked
 */

/** Where the bowlers stand in the lineup (lane metres): looking back from the lane, left to right on screen. */
const LINEUP_Z = -1.2;
const LINEUP_X = CHARACTERS.map((_, i) => 2.2 - i * 1.47);

/** The lineup camera: on the lane, looking back up the approach at the bowlers. */
const LINEUP_SHOT = { eye: [0, 1.3, 5.4], target: [0, 0.3, LINEUP_Z], fov: 29 };

const escapeHtml = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * @param {{
 *   screen: HTMLElement,
 *   root: HTMLElement,
 *   config: typeof import('./config.js').CONFIG,
 *   controller: import('../game.js').GameController,
 *   activePlayer: () => import('../../console/players.js').Player | undefined,
 *   sounds: ReturnType<typeof import('./sounds.js').createSounds>,
 *   personalBest: () => number,
 *   onDemo: (event: { type: string, roll: typeof import('./attract.js').DEMO_ROLLS[number] }) => void,
 *   onStart: (choice: Choice) => void,
 *   onLeaveLanding: () => void,   stop anything the demo started, like a big-screen clip
 * }} deps
 */
export function createSetup({
  screen,
  root,
  config,
  controller,
  activePlayer,
  sounds,
  personalBest,
  onDemo,
  onStart,
  onLeaveLanding,
}) {
  const attract = createAttract(
    {
      lane: config.lane,
      approachMs: config.bowler.approachMs,
      restMs: config.setup.demoRestMs,
      maxRollS: config.timing.maxRollS,
    },
    { onEvent: onDemo },
  );
  const pins = rackPins(config.lane);

  /** @type {Step} */
  let step = 'landing';
  let active = false;
  /** The setup's own clock (ms), for the lineup's little animations. */
  let time = 0;
  let picked = 0;
  let name = '';
  /** @type {Hand} */
  let hand = 'right';
  /** When each bowler was last picked (time), for their hop and cheer. */
  const pickedAt = CHARACTERS.map(() => -Infinity);
  /** How far each bowler has stepped forward out of the line (0 to 1). */
  const forward = CHARACTERS.map(() => 0);
  /** The phone we asked for a name, so we can close its text box. */
  let askedPlayerId = null;

  const character = () => CHARACTERS[picked];

  // ---- Screens --------------------------------------------------------------
  function show(next) {
    if (step === 'name' && next !== 'name') closeTextBox();
    if (step === 'landing' && next !== 'landing') onLeaveLanding();
    step = next;
    root.dataset.step = step;
    if (step === 'landing') attract.reset();
    if (step === 'name') askForName();
    render();
  }

  function render() {
    if (step === 'landing') screen.innerHTML = landingHtml();
    else if (step === 'choose') screen.innerHTML = chooseHtml();
    else if (step === 'name') screen.innerHTML = nameHtml();
    else screen.innerHTML = handHtml();
  }

  function landingHtml() {
    const player = activePlayer();
    const best = personalBest();
    const letters = [...'BOWLING']
      .map((letter, i) => `<span style="--i: ${i}">${letter}</span>`)
      .join('');
    return `
      <div class="bw-landing">
        <h1 class="bw-logo" aria-label="Bowling">
          ${PIN_SVG.replace('<svg', '<svg class="bw-logo-pin is-left"')}
          <span class="bw-logo-word" aria-hidden="true">${letters}</span>
          ${PIN_SVG.replace('<svg', '<svg class="bw-logo-pin is-right"')}
        </h1>
        <p class="bw-tagline">Ten frames · four bowlers · one big swing</p>
        <div class="bw-landing-foot">
          <p class="bw-cta bw-press">${
            player
              ? `<span class="bw-player" style="--player: ${playerColor(player.slot)}">${playerLabel(player.slot)}</span> Press <kbd>A</kbd> to Start`
              : 'Scan the QR code with your phone to join'
          }</p>
          ${best ? `<p class="bw-hint">Your best game: <b>${best}</b></p>` : ''}
        </div>
      </div>`;
  }

  function chooseHtml() {
    const cards = CHARACTERS.map((c, i) => {
      const stats = STAT_NAMES.map(([key, label]) => {
        const pips = Array.from(
          { length: 5 },
          (_, k) => `<i${k < c.stats[key] ? ' class="is-on"' : ''}></i>`,
        ).join('');
        return `<div><dt>${label}</dt><dd aria-label="${c.stats[key]} of 5">${pips}</dd></div>`;
      }).join('');
      return `
        <li class="bw-pick${i === picked ? ' is-picked' : ''}" style="--shirt: ${c.shirt}">
          <b class="bw-pick-name">${c.name}</b>
          <p class="bw-pick-tag">${c.tagline}</p>
          <dl class="bw-stats">${stats}</dl>
        </li>`;
    }).join('');
    return `
      <div class="bw-setup is-choose">
        <header class="bw-setup-head">
          <p class="eyebrow">Step 1 of 3</p>
          <h2>Choose your bowler</h2>
        </header>
        <ol class="bw-roster">${cards}</ol>
        <p class="bw-keys"><kbd>←</kbd><kbd>→</kbd> choose · <kbd>A</kbd> pick · <kbd>B</kbd> back</p>
      </div>`;
  }

  function nameHtml() {
    const c = character();
    const typed = name ? escapeHtml(name) : '';
    return `
      <div class="bw-setup is-side" style="--shirt: ${c.shirt}">
        <header class="bw-setup-head">
          <p class="eyebrow">Step 2 of 3</p>
          <h2>What's your name?</h2>
        </header>
        <p class="bw-nameplate${typed ? '' : ' is-empty'}"><span class="bw-name-text">${typed || c.name}</span><span class="bw-caret"></span></p>
        <p class="bw-side-note">Type it on your phone, then tap <b>Done</b>.<br />Leave it empty to bowl as ${c.name}.</p>
      </div>`;
  }

  function handHtml() {
    const c = character();
    const option = (value, label) =>
      `<li class="bw-hand${hand === value ? ' is-picked' : ''}">${HAND_SVG.replace(
        '<svg',
        `<svg class="bw-hand-icon${value === 'left' ? ' is-left' : ''}"`,
      )}<b>${label}</b></li>`;
    const pocket = hand === 'left' ? 'just left of' : 'just right of';
    return `
      <div class="bw-setup is-side" style="--shirt: ${c.shirt}">
        <header class="bw-setup-head">
          <p class="eyebrow">Step 3 of 3</p>
          <h2>Which hand do you bowl with?</h2>
        </header>
        <ul class="bw-hands">${option('left', 'Left')}${option('right', 'Right')}</ul>
        <div class="bw-howto">
          <p><b>How to bowl:</b> the <b>D-pad</b> steps left and right; <b>X</b> switches to angling
          your shot; hold <b>up</b> to see the pins. <b>Hold A</b>, <b>swing your arm</b> back and
          forward underhand, and <b>let go of A</b> to roll. <b>Twist your wrist</b> as you let go to
          hook it.</p>
          <p>Aim for the pocket: ${pocket} the head pin.</p>
        </div>
        <p class="bw-keys"><kbd>←</kbd><kbd>→</kbd> choose · <kbd>A</kbd> let's bowl! · <kbd>B</kbd> back</p>
      </div>`;
  }

  /** Updates the name as it's typed, without redrawing (and restarting the animations of) the whole screen. */
  function showName() {
    const plate = screen.querySelector('.bw-nameplate');
    const text = screen.querySelector('.bw-name-text');
    if (!plate || !text) return render();
    text.textContent = name || character().name;
    plate.classList.toggle('is-empty', !name);
  }

  // ---- The phone's text box -------------------------------------------------
  function askForName() {
    const player = activePlayer();
    if (!player) return;
    askedPlayerId = player.id;
    controller.askText(player.id, {
      label: 'Your name',
      value: name,
      maxLength: config.setup.nameLength,
    });
  }

  function closeTextBox() {
    if (askedPlayerId) controller.endText(askedPlayerId);
    askedPlayerId = null;
  }

  // ---- Input ----------------------------------------------------------------
  /** A D-pad or face button. Returns true if it was used. */
  function button(id, down) {
    if (!active || !down) return false;
    const back = { choose: 'landing', name: 'choose', hand: 'name' };
    if (id === BUTTONS.B && back[step]) {
      sounds.step();
      show(back[step]);
      return true;
    }
    if (step === 'landing') {
      if (id !== BUTTONS.A) return false;
      sounds.grab();
      show('choose');
      return true;
    }
    if (step === 'choose') {
      if (id === BUTTONS.LEFT || id === BUTTONS.RIGHT) {
        const by = id === BUTTONS.LEFT ? -1 : 1;
        picked = (picked + by + CHARACTERS.length) % CHARACTERS.length;
        pickedAt[picked] = time;
        sounds.step();
        render();
        return true;
      }
      if (id === BUTTONS.A) {
        pickedAt[picked] = time;
        sounds.grab();
        show('name');
        return true;
      }
    }
    if (step === 'hand') {
      if (id === BUTTONS.LEFT || id === BUTTONS.RIGHT) {
        const next = id === BUTTONS.LEFT ? 'left' : 'right';
        if (next !== hand) {
          hand = next;
          pickedAt[picked] = time;
          sounds.step();
          render();
        }
        return true;
      }
      if (id === BUTTONS.A) {
        finish();
        return true;
      }
    }
    return false;
  }

  /** Text from the phone's text box. */
  function text(value, done, playerId) {
    if (!active || step !== 'name' || playerId !== askedPlayerId) return;
    name = parseText(value, config.setup.nameLength);
    if (!done) return showName();
    name = name.trim();
    askedPlayerId = null; // the phone closes its own text box on Done
    pickedAt[picked] = time;
    sounds.grab();
    show('hand');
  }

  function finish() {
    active = false;
    closeTextBox();
    delete root.dataset.step;
    onStart({ character: character(), name: name.trim() || character().name, hand });
  }

  // ---- The 3D scene ---------------------------------------------------------
  function update(ms) {
    if (!active) return;
    time += ms;
    if (step === 'landing') attract.step(ms);
    const ease = 1 - Math.exp(-ms / 140);
    forward.forEach((f, i) => {
      const goal = step !== 'landing' && i === picked ? 1 : 0;
      forward[i] = f + (goal - f) * ease;
    });
  }

  /** The lineup: everyone on the choose screen, just the picked bowler after that. */
  function lineupView() {
    const choosing = step === 'choose';
    const figures = [];
    CHARACTERS.forEach((c, i) => {
      if (!choosing && i !== picked) return;
      const since = time - pickedAt[i];
      // A hop when picked (two little bounces), and the ball held up for a moment.
      const hop =
        since < 500
          ? Math.abs(Math.sin((since / 500) * Math.PI * 2)) * 0.09 * (1 - since / 500)
          : 0;
      const cheering = since < config.setup.cheerMs ? 1 : 0;
      const cheer = cheering * Math.min(1, since / 150);
      figures.push({
        character: c,
        pose: standingPose({
          x: LINEUP_X[i],
          z: LINEUP_Z + forward[i] * 0.45,
          cheer,
          hop,
          breathe: Math.sin(time / 600 + i * 1.7),
          hand: i === picked ? hand : 'right',
        }),
        holdingBall: true,
      });
    });
    const x = LINEUP_X[picked];
    const z = LINEUP_Z + 0.45;
    // Choosing: the whole line. After that: up close, with the bowler on the left
    // of the screen (the lane's +x, looking back) and the words on the right.
    const shot = choosing
      ? LINEUP_SHOT
      : { eye: [x - 0.8, 1.1, z + 4.4], target: [x - 0.8, 0.72, z], fov: 30 };
    return {
      view: 'lineup',
      figures,
      guide: null,
      lane: null,
      pins,
      pinTime: 0,
      shot,
      spotlight: [x, 0, z],
    };
  }

  return {
    /** Starts the setup at `from`: the landing screen, or straight to choosing a bowler. */
    begin(from = /** @type {Step} */ ('landing')) {
      active = true;
      picked = 0;
      name = '';
      hand = 'right';
      show(from);
    },

    get active() {
      return active;
    },
    get step() {
      return step;
    },

    button,
    text,
    update,

    /** What the 3D scene shows (the renderer's draw state, less the clock). */
    view() {
      return step === 'landing' ? attract.view() : lineupView();
    },

    /** Someone joined or left: the landing screen says who can press A, and a name needs a phone. */
    playersChanged() {
      if (active && step === 'landing') render();
      if (active && step === 'name' && askedPlayerId !== activePlayer()?.id) {
        closeTextBox();
        askForName();
      }
    },

    /** The phone's text box is closed while paused (Home), and opened again after. */
    pause() {
      if (active && step === 'name') closeTextBox();
    },
    resume() {
      if (active && step === 'name') askForName();
    },

    /** Closes anything left open on the phone. */
    destroy() {
      closeTextBox();
    },
  };
}

/** A bowling pin, for the logo. */
const PIN_SVG = `<svg viewBox="0 0 40 110" aria-hidden="true">
  <path d="M20 2c6 0 8.5 7 7.5 15-1 7-5 11-4.5 17 .6 8 13 20 13 41 0 18-6 30-9 33H13c-3-3-9-15-9-33 0-21 12.4-33 13-41 .5-6-3.5-10-4.5-17C11.5 9 14 2 20 2z" fill="#fbfbf8" stroke="#1b1f2e" stroke-width="3"/>
  <path d="M14.5 26h11M13.2 31h13.6" stroke="#d8262f" stroke-width="3.2"/>
</svg>`;

/** A bowling ball held in an open hand (a right hand; flipped for the left). */
const HAND_SVG = `<svg viewBox="0 0 80 80" aria-hidden="true">
  <path d="M14 58c-4-8-6-20-2-30 2-5 8-4 9 1l3 13 1-25c0-6 8-6 8 0v22l3-26c1-6 9-5 8 1l-2 26 6-20c2-6 9-4 8 2l-6 26c4-4 9-8 13-6 3 2 2 6-1 9L55 68c-6 7-16 9-26 7-7-2-12-8-15-17z" fill="#f1c7a0" stroke="#1b1f2e" stroke-width="3" stroke-linejoin="round"/>
  <circle cx="40" cy="34" r="20" fill="var(--shirt)" stroke="#1b1f2e" stroke-width="3"/>
  <circle cx="35" cy="28" r="2.6" fill="#1b1f2e"/><circle cx="44" cy="27" r="2.6" fill="#1b1f2e"/><circle cx="40" cy="36" r="3.2" fill="#1b1f2e"/>
</svg>`;
