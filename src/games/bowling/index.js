/**
 * Bowling: a full 10-frame game on a 3D lane. First pick a bowler, type your
 * name on your phone, and say which hand you bowl with. Then line up along
 * the foul line with the D-pad, hold A to pick up the ball, swing your arm
 * back and forward underhand, and let go of A to roll. Swing faster for a
 * faster ball; twist your wrist as you let go to hook it.
 *
 * Files in this folder:
 *   index.js       this file: screens, rolling, and the game loop
 *   config.js      every setting, in one place
 *   setup.js       the landing screen, then picking your bowler, name, and hand
 *   attract.js     the landing screen's demo: the bowlers taking turns (tested)
 *   characters.js  the four bowlers and their stats (tested)
 *   lane.js        the ball and pins seen from above: physics, hooks, pins knocking pins (tested)
 *   throw.js    reading speed, aim, and spin from the swing (tested)
 *   scoring.js  ten-pin scoring: strikes, spares, the 10th frame (tested)
 *   bowler.js   the bowler's body on the approach, swinging with the phone (tested)
 *   render.js   drawing the alley in 3D with three.js
 *   clips.js    the big-screen cartoon clips for strikes, spares, and turkeys
 *   sounds.js   sound effects, made with the shared synthesizer
 */
import './bowling.css';
import { createAimTracker, loadAimSettings } from '../../aim/index.js';
import { BUTTONS, INPUT } from '../../core/protocol.js';
import { trackGameCompleted } from '../../analytics.js';
import { createPersonalBest } from '../shared/personal-best.js';
import { STANCE_ARM, bowlerPose } from './bowler.js';
import { CHARACTERS, applyStats, statEffects } from './characters.js';
import { createClipScreen } from './clips.js';
import { isSplit, laneSettled, rackPins, rollBall, standingPins, stepLane } from './lane.js';
import meta from './meta.js';
import { createRenderer } from './render.js';
import { nextRoll, scorecard, totalScore } from './scoring.js';
import { createSounds } from './sounds.js';
import { createSetup } from './setup.js';
import { createThrowMemory, releaseBall } from './throw.js';
import { CONFIG } from './config.js';

// Every number that shapes how the game feels lives in config.js.
export { CONFIG };

// The name and description live in meta.js, so the launcher can show them
// without loading the game.
export const { id, name, description } = meta;

/** The running game, if any. Only one can run at a time. */
let session = null;

/**
 * @param {HTMLElement} container
 * @param {import('../game.js').GameController} controller
 */
export function start(container, controller) {
  stop();
  session = createSession(container, controller);
}

/** Stops the game and removes every trace of it: loops, listeners, sounds, and elements. */
export function stop() {
  session?.destroy();
  session = null;
}

/** Freezes the game until resume(). */
export function pause() {
  session?.pause();
}

/** Carries on from exactly where pause() stopped. */
export function resume() {
  session?.resume();
}

/** @type {import('../game.js').Game} */
export default { id, name, description, start, stop, pause, resume };

/** A run of strikes has a name. */
const STRIKE_NAMES = { 2: 'Double!', 3: 'Turkey!' };

const escapeHtml = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * @param {HTMLElement} container
 * @param {import('../game.js').GameController} controller
 */
function createSession(container, controller) {
  container.innerHTML = `
    <div class="bw card">
      <canvas class="bw-canvas"></canvas>
      <header class="bw-card-row" aria-label="Scorecard"></header>
      <canvas class="bw-clip" hidden></canvas>
      <p class="bw-callout" aria-live="polite"></p>
      <p class="bw-prompt"></p>
      <p class="bw-readout"></p>
      <div class="bw-screen"></div>
      <button type="button" class="bw-sound">Sound is off. Click here to turn it on.</button>
    </div>`;
  const root = /** @type {HTMLElement} */ (container.querySelector('.bw'));
  const canvas = /** @type {HTMLCanvasElement} */ (root.querySelector('.bw-canvas'));
  const card = /** @type {HTMLElement} */ (root.querySelector('.bw-card-row'));
  const callout = /** @type {HTMLElement} */ (root.querySelector('.bw-callout'));
  const prompt = /** @type {HTMLElement} */ (root.querySelector('.bw-prompt'));
  const readout = /** @type {HTMLElement} */ (root.querySelector('.bw-readout'));
  const screen = /** @type {HTMLElement} */ (root.querySelector('.bw-screen'));
  const soundButton = /** @type {HTMLElement} */ (root.querySelector('.bw-sound'));

  const tracker = createAimTracker(loadAimSettings());
  const renderer = createRenderer(canvas, CONFIG);
  const sounds = createSounds(CONFIG.sound);
  const best = createPersonalBest(id);
  const memory = createThrowMemory(CONFIG.throw);
  /** The landing screen's demo plays clips too, but quietly. */
  let clipSounds = true;
  const clips = createClipScreen(
    /** @type {HTMLCanvasElement} */ (root.querySelector('.bw-clip')),
    (sound) => clipSounds && sounds[sound]?.(),
  );
  const cleanups = [() => renderer.destroy()];

  // ---- Layout -------------------------------------------------------------
  let size = { width: 0, height: 0 };
  const resizeObserver = new ResizeObserver(() => {
    size = { width: root.clientWidth, height: root.clientHeight };
    renderer.resize(size.width, size.height);
  });
  resizeObserver.observe(root);
  cleanups.push(() => resizeObserver.disconnect());

  // ---- Sound switch -------------------------------------------------------
  const unlockSound = () => sounds.unlock();
  const showSoundState = () => (soundButton.hidden = sounds.enabled);
  window.addEventListener('pointerdown', unlockSound);
  window.addEventListener('keydown', unlockSound);
  sounds.onChange(showSoundState);
  showSoundState();
  cleanups.push(() => {
    window.removeEventListener('pointerdown', unlockSound);
    window.removeEventListener('keydown', unlockSound);
    sounds.close();
  });

  // ---- Players ------------------------------------------------------------
  // Single-player: the lowest-numbered player bowls.
  const activePlayer = () => controller.players.list().find((player) => player.slot !== null);

  // ---- Game state ---------------------------------------------------------
  /**
   * The game's own clock (ms). It only runs while the game isn't paused, so
   * pausing needs no bookkeeping: every timer here is measured on it.
   */
  let clock = 0;
  /**
   * @type {{ name: 'setup' }
   *   | { name: 'aiming' }
   *   | { name: 'rolling' }
   *   | { name: 'result', at: number, waitMs: number }
   *   | { name: 'over', at: number }}
   */
  let phase = { name: 'setup' };
  /** Who's bowling, as picked in the setup. */
  let bowler = { character: CHARACTERS[0], name: CHARACTERS[0].name, hand: 'right' };
  /** What their stats do (characters.js), and the lane as they roll on it: their hook bends the ball more or less. */
  let effects = statEffects(bowler.character, CONFIG.stats);
  let laneConfig = CONFIG.lane;
  /** Pins knocked down by each ball so far. */
  let rolls = [];
  /** The ball about to be (or being) rolled. */
  let current = nextRoll([]);
  /** @type {import('./lane.js').Pin[]} */
  let pins = rackPins(CONFIG.lane);
  /** @type {import('./lane.js').Lane | null} */
  let lane = null;
  let strikeStreak = 0;
  let personalBest = best.load();
  let lastRumbleAt = -Infinity;
  /** Whether this roll's ball has crashed into the pins yet. */
  let crashed = false;

  /** Where the ball is held along the foul line (m). Kept between balls, so a good line can be repeated. */
  let holdX = 0;
  /** The angle chosen to roll at, in degrees (positive = right). Kept between balls too. */
  let aimAngle = 0;
  /** What the D-pad's left and right change: where you stand, or the angle. X switches. */
  let adjusting = /** @type {'position' | 'angle'} */ ('position');
  /** The D-pad direction held down (-1 left, 1 right), and when it next repeats. */
  let heldDirection = null;
  let nextRepeatAt = 0;
  /** Holding up looks down the lane at the pins. */
  let lookingAtPins = false;
  /** When the bowler set off on the approach (A pressed), if they have. */
  let walkStartedAt = null;
  /**
   * The bowling arm's angle (bowler.js), following the phone: every motion
   * sample while A is held turns it by however far the phone tipped.
   */
  let armDeg = STANCE_ARM;
  /** The phone's timestamp of the last sample that moved the arm. */
  let lastArmT = null;
  /** When A was pressed to pick up the ball, if it's held. */
  let holdingSince = null;
  /** When the no-gyroscope charge meter started, if charging. */
  let chargingSince = null;
  /**
   * Set when A is let go. The throw is read on the next frame, after the
   * tracker has caught up on every motion sample from before the release.
   */
  let pendingRelease = false;

  // ---- Before the game: landing screen, bowler, name, and hand (setup.js) --
  const setup = createSetup({
    screen,
    root,
    onLeaveLanding: () => clips.stop(),
    config: CONFIG,
    controller,
    activePlayer,
    sounds,
    personalBest: () => personalBest,
    onDemo: demo,
    onStart: startGame,
  });

  /** Back to the setup: the landing screen, or (after a game) choosing a bowler. */
  function showSetup(from) {
    phase = { name: 'setup' };
    root.dataset.phase = 'setup';
    rolls = [];
    lane = null;
    pins = rackPins(CONFIG.lane);
    clips.stop();
    readout.textContent = '';
    setup.begin(from);
    drawCard();
  }

  /** The landing screen's demo rolls: a crash as they hit, and the big screen for a strike. */
  function demo({ type }) {
    if (type === 'crash') sounds.crash(7);
    if (type === 'strike' && CONFIG.clips.enabled) {
      clipSounds = false;
      clips.play('strike', clock);
    }
  }

  /** @param {import('./setup.js').Choice} choice */
  function startGame(choice) {
    bowler = choice;
    effects = statEffects(choice.character, CONFIG.stats);
    laneConfig = { ...CONFIG.lane, hookAccel: CONFIG.lane.hookAccel * effects.hook };
    clipSounds = true;
    clips.stop();
    rolls = [];
    strikeStreak = 0;
    screen.innerHTML = '';
    holdX = 0;
    aimAngle = 0;
    adjusting = 'position';
    setUpBall();
  }

  /** Sets the pins for the next ball, or ends the game after the last one. */
  function setUpBall() {
    const next = nextRoll(rolls);
    if (!next) return finish();
    const left = standingPins(pins);
    current = next;
    pins = next.freshRack ? rackPins(CONFIG.lane) : rackPins(CONFIG.lane, left);
    lane = null;
    clips.stop();
    holdingSince = null;
    heldDirection = null;
    resetBowler();
    chargingSince = null;
    pendingRelease = false;
    phase = { name: 'aiming' };
    root.dataset.phase = 'aiming';
    showPrompt();
    showStance();
    drawCard();
  }

  /** Bottom left: which ball this is, and what the buttons do right now. */
  function showPrompt() {
    const pinsLeft = current.freshRack
      ? ''
      : ` · ${pins.length} pin${pins.length === 1 ? '' : 's'} left`;
    const help =
      adjusting === 'angle'
        ? '<kbd>←</kbd><kbd>→</kbd> angle · <kbd>X</kbd> done'
        : '<kbd>←</kbd><kbd>→</kbd> move · <kbd>X</kbd> angle · <kbd>↑</kbd> pins · <kbd>B</kbd> reset';
    prompt.innerHTML = `<span><b>Frame ${current.frame + 1}</b> · Ball ${current.ball + 1}${pinsLeft}</span><small>${help}</small>`;
    root.dataset.adjusting = adjusting;
  }

  /** Bottom right while lining up: which board you're on and your angle. */
  function showStance() {
    readout.textContent = `Board ${boardOf(holdX)} · ${describeAngle(aimAngle)}`;
  }

  /**
   * Bowlers count boards from their bowling hand's edge, 1 to 39: a
   * right-hander from the right, a left-hander from the left. The middle is board 20.
   */
  function boardOf(x) {
    const board = CONFIG.lane.laneWidth / 39;
    const fromEdge =
      bowler.hand === 'left' ? CONFIG.lane.laneWidth / 2 + x : CONFIG.lane.laneWidth / 2 - x;
    return Math.round(fromEdge / board + 0.5);
  }

  const describeAngle = (angleDeg) =>
    Math.abs(angleDeg) < 0.05
      ? 'straight'
      : `${Math.abs(angleDeg).toFixed(1)}° ${angleDeg > 0 ? 'right' : 'left'}`;

  /** One press of left or right: a board along the foul line, or a notch of angle. */
  function nudge(direction) {
    const { stance, lane: size } = CONFIG;
    if (adjusting === 'position') {
      const limit = size.laneWidth / 2 - size.ballRadius - 0.01;
      const step = (size.laneWidth / 39) * stance.boardsPerStep;
      holdX = Math.max(-limit, Math.min(limit, holdX + direction * step));
    } else {
      const angle = Math.round((aimAngle + direction * stance.angleStep) * 100) / 100;
      aimAngle = Math.max(-stance.maxAngle, Math.min(stance.maxAngle, angle));
    }
    sounds.step();
    showStance();
  }

  /** The D-pad and the X and B buttons, used while lining up. */
  function press(button, down) {
    if (phase.name !== 'aiming') return;
    if (button === BUTTONS.UP) lookingAtPins = down;
    // Everything else waits while the ball is in your hand.
    if (holdingSince !== null || chargingSince !== null) return;
    if (button === BUTTONS.LEFT || button === BUTTONS.RIGHT) {
      const direction = button === BUTTONS.LEFT ? -1 : 1;
      if (down) {
        heldDirection = direction;
        nextRepeatAt = clock + CONFIG.stance.repeatDelayMs;
        nudge(direction);
      } else if (heldDirection === direction) {
        heldDirection = null;
      }
    }
    if (!down) return;
    if (button === BUTTONS.X) {
      adjusting = adjusting === 'position' ? 'angle' : 'position';
      sounds.step();
      showPrompt();
    }
    if (button === BUTTONS.B) {
      holdX = 0;
      aimAngle = 0;
      adjusting = 'position';
      sounds.step();
      showPrompt();
      showStance();
    }
  }

  function finish() {
    const total = totalScore(rolls);
    trackGameCompleted(id, total);
    const isNewBest = total > personalBest;
    if (isNewBest) {
      personalBest = total;
      best.save(total);
    }
    phase = { name: 'over', at: clock };
    root.dataset.phase = 'over';
    lane = null;
    sounds.finish();
    if (isNewBest) sounds.newBest();
    const frames = scorecard(rolls);
    const strikes = frames.reduce((n, f) => n + f.marks.filter((m) => m === 'X').length, 0);
    const spares = frames.reduce((n, f) => n + f.marks.filter((m) => m === '/').length, 0);
    screen.innerHTML = `
      <p class="eyebrow">Game over · ${escapeHtml(bowler.name)}</p>
      <h1 class="bw-final">${total}</h1>
      ${isNewBest ? '<p class="bw-best">New personal best!</p>' : ''}
      <dl class="bw-results">
        <div><dt>Strikes</dt><dd>${strikes}</dd></div>
        <div><dt>Spares</dt><dd>${spares}</dd></div>
        <div><dt>Personal best</dt><dd>${personalBest}</dd></div>
      </dl>
      <p class="bw-cta">Press <kbd>A</kbd> to bowl again</p>`;
    drawCard();
  }

  // ---- The scorecard ------------------------------------------------------
  function drawCard() {
    const frames = scorecard(rolls);
    const playing = phase.name !== 'setup' && phase.name !== 'over';
    card.style.setProperty('--shirt', bowler.character.shirt);
    card.innerHTML =
      `<div class="bw-frame is-name"><small aria-hidden="true">&nbsp;</small><b>${escapeHtml(bowler.name)}</b></div>` +
      frames
        .map((frame, f) => {
          const boxes = f === 9 ? 3 : 2;
          const marks = Array.from(
            { length: boxes },
            (_, i) => `<span>${frame.marks[i] ?? ''}</span>`,
          ).join('');
          const isCurrent = playing && current?.frame === f;
          return `<div class="bw-frame${isCurrent ? ' is-current' : ''}${f === 9 ? ' is-tenth' : ''}">
            <small>${f + 1}</small>
            <div class="bw-marks">${marks}</div>
            <b>${frame.total ?? ''}</b>
          </div>`;
        })
        .join('') +
      `<div class="bw-frame is-total"><small>Total</small><b>${totalScore(rolls)}</b></div>`;
  }

  // ---- Rolling ------------------------------------------------------------
  function grab(player) {
    holdingSince = clock;
    walkStartedAt = clock;
    armDeg = STANCE_ARM;
    lastArmT = null;
    heldDirection = null;
    memory.clear();
    sounds.grab();
    controller.vibrate(player.id, CONFIG.vibration.grab);
  }

  /** Reads the swing that's just ended and rolls the ball, or puts it back if there was no swing. */
  function throwFromSwing() {
    pendingRelease = false;
    const measured = memory.read();
    if (measured.swing < CONFIG.throw.minSwing) {
      resetBowler();
      showCallout('Swing your arm forward as you let go!', 'hint');
      return;
    }
    roll(releaseBall(measured, CONFIG.throw));
  }

  /**
   * Sends the ball down the lane.
   *
   * @param {{ speed: number, angleDeg: number, spin: number }} release
   */
  function roll(release) {
    const player = activePlayer();
    // The angle you chose, plus whatever sideways drift the swing added, as your bowler rolls it.
    const bowled = applyStats(release, effects);
    const rolled = { ...bowled, angleDeg: aimAngle + bowled.angleDeg };
    lane = rollBall({ ...rolled, x: holdX }, pins);
    // It leaves from the bowler's hand: at the foul line after the full approach, further back
    // if they let go early.
    lane.ball.z = Math.min(0, currentPose().rHand[2]);
    heldDirection = null;
    lookingAtPins = false;
    pins = lane.pins;
    phase = { name: 'rolling' };
    root.dataset.phase = 'rolling';
    lastRumbleAt = -Infinity;
    crashed = false;
    sounds.release();
    if (player) controller.vibrate(player.id, CONFIG.vibration.release);
    readout.textContent = describeRelease(rolled);
  }

  /** "16.8 mph · 1.2° left · hooks right", for tuning the feel. */
  function describeRelease({ speed, angleDeg, spin }) {
    const mph = (speed * 2.23694).toFixed(1);
    const angle = describeAngle(angleDeg);
    const hook =
      spin === 0
        ? 'no hook'
        : `${Math.abs(spin) > 0.6 ? 'big ' : ''}hook ${spin > 0 ? 'right' : 'left'}`;
    return `${mph} mph · ${angle} · ${hook}`;
  }

  /** Plays the sounds and buzzes for what just happened on the lane. */
  function react(events) {
    for (const event of events) {
      if (event.type === 'hit') sounds.clatter(event.speed, clock);
      else if (event.type === 'pinPin' || event.type === 'wall')
        sounds.clatter(event.speed * 0.6, clock);
      else if (event.type === 'gutter') sounds.gutter();
    }
    // The moment the ball first reaches the pins: a big crash, and a buzz.
    if (lane && lane.firstHitAt !== Infinity && !crashed) {
      crashed = true;
      sounds.crash(Math.hypot(lane.ball.vx, lane.ball.vz) + 2);
      const player = activePlayer();
      if (player) controller.vibrate(player.id, CONFIG.vibration.hit);
    }
  }

  /** The ball and pins have stopped: count them, say what happened, and move on. */
  function endRoll() {
    const down = pins.filter((pin) => pin.down).length;
    const left = standingPins(pins);
    const fresh = current.freshRack;
    rolls.push(down);
    const player = activePlayer();

    let waitMs = CONFIG.timing.resultMs;
    if (fresh && left.length === 0) {
      strikeStreak += 1;
      const turkey = strikeStreak === 3;
      waitMs = Math.max(CONFIG.timing.strikeResultMs, playClip(turkey ? 'turkey' : 'strike'));
      // The clip says "Strike!" or "Turkey!" itself; a double or a longer run gets its name below it.
      const streakName =
        strikeStreak >= 4 ? `${strikeStreak} in a row!` : STRIKE_NAMES[strikeStreak];
      if (!CONFIG.clips.enabled || (streakName && !turkey))
        showCallout(streakName ?? 'Strike!', 'strike');
      sounds.strike(strikeStreak);
      if (player) controller.vibrate(player.id, CONFIG.vibration.strike);
    } else {
      strikeStreak = 0;
      if (left.length === 0) {
        waitMs = Math.max(waitMs, playClip('spare'));
        if (!CONFIG.clips.enabled) showCallout('Spare!', 'spare');
        sounds.spare();
        if (player) controller.vibrate(player.id, CONFIG.vibration.spare);
      } else if (down === 0) {
        showCallout(lane?.ball.gutter ? 'Gutter ball' : 'Missed', 'miss');
        sounds.aww();
      } else if (fresh && isSplit(left)) {
        showCallout(`Split! ${down}`, 'split');
      } else {
        showCallout(`${down} pin${down === 1 ? '' : 's'}`, 'count');
      }
    }
    phase = { name: 'result', at: clock, waitMs };
    root.dataset.phase = 'result';
    drawCard();
  }

  /** Starts a big-screen clip, if they're on, and says how long to wait for it (ms). */
  function playClip(kind) {
    if (!CONFIG.clips.enabled) return 0;
    return clips.play(kind, clock) + CONFIG.timing.afterClipMs;
  }

  let calloutTimer = null;
  /** Shows a big message over the lane for a moment. */
  function showCallout(text, kind) {
    callout.textContent = text;
    callout.className = `bw-callout is-${kind}`;
    // Restart the pop-in animation.
    void callout.offsetWidth;
    callout.classList.add('is-shown');
    clearTimeout(calloutTimer);
    calloutTimer = setTimeout(() => callout.classList.remove('is-shown'), 1500);
  }
  cleanups.push(() => clearTimeout(calloutTimer));

  // ---- Input --------------------------------------------------------------
  let paused = false;

  cleanups.push(
    tracker.onMotion((playerId, rates, t, body) => {
      // Keep recording until a release is read: the last samples before letting go are
      // replayed on the frame after the button message, and they matter most.
      const recording = holdingSince !== null || pendingRelease;
      if (recording && playerId === activePlayer()?.id) {
        memory.add({ t, swing: rates.pitch, turn: rates.yaw, twist: body.twist });
        // The bowler's arm tips as the phone tips (positive = swinging forward).
        const gap = lastArmT === null ? 0 : t - lastArmT;
        if (gap > 0 && gap < 100) armDeg = clampArm(armDeg + (rates.pitch * gap) / 1000);
        lastArmT = t;
      }
    }),
    controller.onInput(INPUT.MOTION, (sample, { player }) => {
      if (!paused) tracker.push(player.id, /** @type {any} */ (sample));
    }),
    controller.onInput(INPUT.BUTTON, ({ id: button, down }, { player }) => {
      if (paused) return;
      if (player.id !== activePlayer()?.id) return;
      if (phase.name === 'setup') setup.button(button, down);
      else if (button === BUTTONS.A) trigger(player, down);
      else press(button, down);
    }),
    controller.onInput(INPUT.TEXT, ({ value, done }, { player }) => {
      if (!paused && phase.name === 'setup') setup.text(value, done === true, player.id);
    }),
    controller.players.onChange(() => {
      if (phase.name === 'setup') setup.playersChanged();
    }),
  );

  /** The trigger: starts games; while lining up, holding it picks up the ball and letting go rolls. */
  function trigger(player, down) {
    if (phase.name === 'over' && down && clock - phase.at >= CONFIG.timing.gameOverLockMs) {
      return showSetup('choose');
    }
    if (phase.name !== 'aiming') return;
    if (mayCharge(player)) {
      if (down) {
        chargingSince = clock;
        walkStartedAt = clock;
        heldDirection = null;
      } else if (chargingSince !== null) {
        const norm = chargeAt();
        chargingSince = null;
        const { weakest, strongest } = CONFIG.throw;
        roll(
          releaseBall(
            { swing: weakest + norm * (strongest - weakest), turn: 0, twist: 0 },
            CONFIG.throw,
          ),
        );
      }
      return;
    }
    if (down) grab(player);
    else if (holdingSince !== null) {
      holdingSince = null;
      pendingRelease = true;
    }
  }

  /** May this player use the hold-A charged roll? */
  function mayCharge(player) {
    if (CONFIG.charge.mode === 'always') return true;
    if (CONFIG.charge.mode === 'never') return false;
    return tracker.get(player.id).lastSample === null; // no motion data: no gyroscope
  }

  /** The charge meter swings from empty to full and back, over and over. */
  function chargeAt() {
    const t = ((clock - chargingSince) % CONFIG.charge.cycleMs) / CONFIG.charge.cycleMs;
    return t < 0.5 ? t * 2 : 2 - t * 2;
  }

  // ---- The game loop ------------------------------------------------------
  // About 60 times a second:
  //   1. the aim tracker catches up on phone movement (and the swing memory with it);
  //   2. the game moves forward: a throw is read, the ball and pins move, results show;
  //   3. everything is redrawn.
  // While paused, frames are skipped, so the picture freezes and the clock stops.
  let lastFrameAt = null;
  let frameRequest = requestAnimationFrame(function frame(now) {
    const dt = lastFrameAt === null ? 0 : Math.min(50, now - lastFrameAt);
    lastFrameAt = now;
    if (size.height > 0 && !paused) {
      clock += dt;
      tracker.update(now, size.width / size.height);
      advance(dt);
      draw(now);
    }
    frameRequest = requestAnimationFrame(frame);
  });
  cleanups.push(() => cancelAnimationFrame(frameRequest));

  /** The bowler back at the stance, cradling the ball. */
  function resetBowler() {
    walkStartedAt = null;
    armDeg = STANCE_ARM;
    lastArmT = null;
  }

  const clampArm = (deg) => Math.max(-110, Math.min(170, deg));

  /** Every joint of the bowler right now. */
  function currentPose() {
    const walk = walkStartedAt === null ? 0 : (clock - walkStartedAt) / CONFIG.bowler.approachMs;
    return bowlerPose({
      x: holdX,
      walk,
      armDeg,
      holding: walkStartedAt !== null,
      hand: bowler.hand,
    });
  }

  function advance(dt) {
    if (phase.name === 'setup') {
      setup.update(dt);
      return;
    }
    // No gyroscope: the arm swings with the charge meter instead.
    if (chargingSince !== null) armDeg = -60 + 170 * chargeAt();
    // After letting go, the arm sweeps on up into the follow-through.
    if (phase.name === 'rolling' || phase.name === 'result') {
      const ease = 1 - Math.exp(-dt / CONFIG.bowler.followThroughMs);
      armDeg += (CONFIG.bowler.followThroughDeg - armDeg) * ease;
    }

    // Holding left or right keeps stepping.
    if (phase.name === 'aiming' && heldDirection !== null && clock >= nextRepeatAt) {
      nextRepeatAt = clock + CONFIG.stance.repeatEveryMs;
      nudge(heldDirection);
    }

    if (pendingRelease) throwFromSwing();

    if (phase.name === 'rolling' && lane) {
      react(stepLane(lane, dt / 1000, laneConfig));
      const ball = lane.ball;
      if (!ball.inPit && clock - lastRumbleAt >= CONFIG.timing.rumbleEveryMs) {
        lastRumbleAt = clock;
        sounds.roll(Math.hypot(ball.vx, ball.vz), ball.gutter);
      }
      if (laneSettled(lane, laneConfig) || lane.time > CONFIG.timing.maxRollS) endRoll();
    } else if (phase.name === 'result' && clock - phase.at >= phase.waitMs) {
      setUpBall();
    }
  }

  function draw(now) {
    if (phase.name === 'setup') {
      renderer.draw({ now, ...setup.view() });
      clips.update(clock);
      return;
    }
    const aiming = phase.name === 'aiming';
    const ballNearPins = lane && (lane.ball.z > CONFIG.lane.headPinZ - 4 || lane.ball.inPit);
    const rolled = phase.name === 'rolling' || phase.name === 'result';
    renderer.draw({
      now,
      view:
        phase.name === 'result' ||
        (phase.name === 'rolling' && ballNearPins) ||
        (aiming && lookingAtPins)
          ? 'pins'
          : phase.name === 'rolling'
            ? 'follow'
            : 'approach',
      figures: [{ character: bowler.character, pose: currentPose(), holdingBall: !rolled }],
      guide: aiming ? { holdX, aimAngle, angling: adjusting === 'angle' } : null,
      lane: rolled ? lane : null,
      pins,
      pinTime: lane?.time ?? 0,
    });
    clips.update(clock);
    if (chargingSince !== null) readout.textContent = `Power ${Math.round(chargeAt() * 100)}%`;
  }

  showSetup('landing');

  return {
    pause() {
      paused = true;
      setup.pause();
    },

    /** The game clock simply stopped while paused, so there's nothing to shift. */
    resume() {
      if (!paused) return;
      // A swing interrupted by the pause doesn't count.
      if (holdingSince !== null) resetBowler();
      holdingSince = null;
      heldDirection = null;
      lookingAtPins = false;
      pendingRelease = false;
      memory.clear();
      lastFrameAt = null;
      paused = false;
      setup.resume();
    },

    destroy() {
      setup.destroy();
      for (const cleanup of cleanups) cleanup();
      container.replaceChildren();
    },
  };
}
