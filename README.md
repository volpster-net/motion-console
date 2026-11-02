# Motion Console

A Wii-inspired game console that runs in the browser, with your phone as the motion controller.
Open the console on a laptop or TV, scan the QR code with an Android phone, and the phone's
gyroscope becomes a pointer, with buttons.

**Live demo: [motion.volpster.net](https://motion.volpster.net)**. Open it on a laptop or TV, then scan the QR code with your phone.

<p>
  <img src="docs/console.png" alt="Console page showing the room QR code, the connected players, and live input data" width="640" />
  <img src="docs/controller.png" alt="Controller page on a phone with a D-pad, A, B, X and Y buttons, and Re-center" width="150" />
</p>

**Status: Milestone 7.** After pairing, the console shows a **launcher menu**: point at a game and
press A to play. **Home** on your phone pauses, with Resume or Quit to menu. Four games
so far: **Bowling** (swing underhand and let go to roll; twist your wrist to hook it), **Home Run Derby** (swing your phone like a bat against a real pitcher's repertoire), **Target Practice** (hit rings before they vanish) and **Hoops** (hold A,
swing, and let go to shoot baskets, Wii Sports Resort style). New games plug into the menu by adding a folder.

## How it works

```mermaid
flowchart LR
  subgraph Phone["Phone · /controller/"]
    S[devicemotion rotation rate] -->|up to 60 Hz| T1[transport]
    B[D-pad / A B X Y / Re-center] --> T1
  end
  subgraph Supabase["Supabase Realtime · room:ABCD"]
    BC[(Broadcast)]
    PR[(Presence)]
  end
  subgraph Console["Console · /"]
    T2[transport] --> H[channel host]
    H --> C1[aim channel]
    C1 --> A[aim tracker]
    H -.-> C2[future games…]
    C2 -.-> A
  end
  T1 <--> BC <--> T2
  T1 <--> PR <--> T2
```

1. The console picks a 4-letter room code (no `I` or `O`, which look like `1` and `0`). It joins
   the Supabase Realtime channel `room:<CODE>` and shows a QR code for `/controller/?room=<CODE>`.
   It also checks, through presence, that no other console already owns that code.
2. The phone joins the same channel and sends `sys/hello`. The console replies with `sys/welcome`
   and a player slot (P1–P4).
3. The phone forwards its gyroscope's raw rotation rate (how fast it's turning, in degrees per
   second) up to 60 times a second, each reading stamped with the phone's clock. It also sends a
   press and a release event for each button. The phone does no maths.
4. The console routes each message to the active **channel**: a pluggable screen such as a game,
   a menu, or the Milestone 2 Aim screen. Channels turn motion into a crosshair with the shared
   **aim tracker** (below).

### Design decisions

| Decision                                     | Why                                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Vanilla JS + Vite, no framework**          | The app is two small pages plus a hot input loop, and future games will draw to canvas. A reactive framework would sit between sensor events and pixels and add weight to the phone page without paying for itself. Vite provides ES modules, HMR, env vars, a multi-page build, and `import.meta.glob` for plugin discovery. |
| **One broadcast event, routing in our code** | Every message is the same envelope on a single Supabase event. The core routes by namespace (`ch`), so Supabase never needs to know which games exist.                                                                                                                                                                        |
| **Transport behind one module**              | `src/core/transport.js` is the only file that imports Supabase. Swapping to WebRTC data channels for lower latency would change one file.                                                                                                                                                                                     |
| **A dumb phone, a smart console**            | The phone sends raw sensor data and button presses, nothing else. All aiming maths, tuning, and calibration live on the console, so they can change (or differ per game) without touching the phone page.                                                                                                                     |
| **Rotation rate, not orientation angles**    | Rotation rate comes straight from the gyroscope, so it responds instantly and games can apply their own deadzone and smoothing. It has to be added up over time (integrated), which the aim tracker does.                                                                                                                     |
| **Integrate by the phone's timestamps**      | Messages cross the internet in uneven bursts. Each sample carries the time the phone measured it, and the console replays samples by those times, so network jitter doesn't change crosshair speed.                                                                                                                           |
| **Rate-capped sending**                      | Phones fire `devicemotion` at 50–200+ Hz. Capping at 60 Hz keeps bandwidth and Supabase's message quota predictable; the timestamps mean skipped readings don't distort aiming.                                                                                                                                               |
| **Re-centering on the console**              | Re-center snaps the crosshair to the middle in the aim tracker. The phone just reports the button, so every game gets the same behaviour for free.                                                                                                                                                                            |
| **A games-controller layout**                | The phone is a D-pad plus X/Y/A/B in a diamond, with A as the main action. The page stays locked in portrait so a fast swing can't make the browser spin the buttons round mid-throw.                                                                                                                                         |
| **DOM updates once per frame**               | Messages only update state. `requestAnimationFrame` writes to the DOM, so 60 messages a second never cause 60 layouts.                                                                                                                                                                                                        |
| **`core/` has no DOM**                       | The protocol, IDs, and emitter are pure and unit-tested. So is the aiming maths in `src/aim/`.                                                                                                                                                                                                                                |

## Message protocol

Every message is one envelope:

```js
{
  v: 2,              // protocol version; other versions are dropped
  ch: 'input',       // namespace: 'sys' | 'input' | <channel id>
  type: 'motion',    // message type within the namespace
  from: 'p_k3j9x2qa',// sender id
  to: 'console_…',   // optional: unicast. Omitted = everyone in the room
  seq: 1042,         // per-sender counter, used to count lost messages
  d: { … }           // payload
}
```

| `ch`           | `type`     | Direction                | `d`                                                                                                          |
| -------------- | ---------- | ------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `sys`          | `hello`    | controller → console     | `{}`                                                                                                         |
| `sys`          | `welcome`  | console → one controller | `{ slot: 1-4 \| null, channel }`                                                                             |
| `sys`          | `channel`  | console → all            | `{ id }` (active channel changed)                                                                            |
| `input`        | `motion`   | controller → console     | `{ alpha, beta, gamma, gx, gy, gz, t }`: see below                                                           |
| `input`        | `button`   | controller → console     | `{ id: 'a' \| 'recenter' \| 'home' \| 'up' \| 'down' \| 'left' \| 'right' \| 'a' \| 'b', down: boolean }`    |
| `output`       | `vibrate`  | console → one controller | `{ pattern }`, as for `navigator.vibrate()`, ≤ 1 s                                                           |
| `output`       | `ask-text` | console → one controller | `{ label, value, maxLength }`: show a text box (with the phone's keyboard) over the buttons                  |
| `output`       | `end-text` | console → one controller | `{}`: close the text box                                                                                     |
| `input`        | `text`     | controller → console     | `{ value, done }`: sent on every keystroke, and once more with `done: true` on Done; read with `parseText()` |
| `<channel id>` | anything   | either way               | defined by that channel                                                                                      |

`alpha`, `beta`, and `gamma` are the phone's raw rotation rate in degrees per second
([`DeviceMotionEvent.rotationRate`](https://developer.mozilla.org/docs/Web/API/DeviceMotionEvent/rotationRate)).
Which phone axis each one means depends on the browser (see [Aiming](#aiming)). `gx`, `gy`, `gz`
are the accelerometer including gravity, in m/s² along the phone's x, y, z axes; they're omitted
if the phone doesn't provide them.
`t` is when the phone measured them, in milliseconds on the phone's own clock; only the gaps
between samples matter. `sys`, `input`, and `output` are reserved. Any other `ch` value
belongs to the channel with that id, which isolates games from the core and from each other.

## Aiming

`src/aim/` turns a phone's spin into a crosshair position. Every game should use it rather than
doing its own maths. The code comments explain each step in plain language.

1. **Find left/right and up/down.** The gyroscope measures spin around the phone's own axes, but
   aiming happens in the room. The phone also sends its gravity reading, so the console knows which
   way is up. Left/right is spin around the vertical, and up/down is spin around a flat
   left-to-right line. Twisting your wrist is neither, so it's ignored. This works whether the
   phone is held flat like a TV remote, upright like a camera, or anywhere in between.
2. **Deadzone.** Turning slower than a threshold counts as still, so sensor noise and shaky hands
   don't make the crosshair creep.
3. **Integrate.** Speed × time = distance: each sample moves the crosshair by
   `rate × (time since the previous sample) × sensitivity`, using the phone's timestamps.
   At sensitivity 1, a 30° turn crosses one screen height; at the default 1.8×, about 17° does.
4. **Clamp.** The crosshair stops at the edges and comes back as soon as you turn back.
5. **Smooth.** The drawn crosshair glides towards the true position each frame, which hides jitter.
   The formula is frame-rate independent, so it feels the same at 60 Hz and 120 Hz.

Positions are in _screen heights_ from the centre, so the same wrist movement feels the same on a
laptop and a TV. `toPixels()` converts them for drawing.

**Browsers disagree about the axes.** The W3C spec says `alpha` is the spin around the axis out of
the screen, but Chrome on Android reports `alpha`, `beta`, `gamma` as the x, y, z axes in order.
Mixing them up turns wrist twists into aiming. The default is Android Chrome's order, and the tuning
panel can switch it.

**Tuning.** Press <kbd>D</kbd> on the console to open a panel with sliders for sensitivity,
deadzone, and smoothing, an axis-order menu, and each controller's live raw values next to the
turn/tip speeds aiming uses. Settings apply instantly and are saved in that browser.

## Writing a channel

A channel is a folder. Create `src/channels/<id>/index.js`:

```js
import { createAimTracker, loadAimSettings, toPixels } from '../../aim/index.js';
import { BUTTONS, INPUT } from '../../core/protocol.js';

/** @type {import('../../console/channel-host.js').Channel} */
export default {
  title: 'Target Practice',

  mount(root, api) {
    root.innerHTML = '<canvas></canvas>';
    const tracker = createAimTracker(loadAimSettings());

    api.onInput(INPUT.MOTION, (sample, { player }) => tracker.push(player.id, sample));
    api.onInput(INPUT.BUTTON, ({ id, down }, { player }) => {
      if (id === BUTTONS.RECENTER && down) tracker.recenter(player.id);
      if (id === BUTTONS.A && down) {
        /* check for a hit at tracker.get(player.id) */
      }
    });

    let frame = requestAnimationFrame(function loop(now) {
      tracker.update(now, 16 / 9);
      /* draw each player at toPixels(tracker.get(player.id), { width, height }) */
      frame = requestAnimationFrame(loop);
    });

    return () => cancelAnimationFrame(frame); // optional teardown
  },
};
```

`src/channels/index.js` discovers the folder with `import.meta.glob`, and Vite code-splits it
into its own chunk. No file in `core/` or `console/` changes. Subscriptions made through `api`
are removed automatically when the channel stops. [`src/channels/aim`](src/channels/aim/index.js)
is a complete working example.

The console runs the **launcher** channel by default. Developer tools are still channels you can
open with `?channel=<id>` on the console URL: `?channel=aim` for the aiming sandbox, or
`?channel=monitor` for the raw Input Monitor.

## Games

**Design rule: Wii Sports is the gold standard.** Each game copies how Wii Sports or Wii Sports
Resort handled that sport: one obvious motion plus a button, not multi-step gestures.

A game is a folder in `src/games/` with two files. Add the folder and the game appears in the
launcher menu; nothing else changes. [`src/games/game.js`](src/games/game.js) has the full contract.

- **`meta.js`**: what the menu shows. It's tiny, so the menu loads every game's `meta.js` up front.

  ```js
  export default {
    id: 'target-practice', // must match the folder name
    name: 'Target Practice',
    description: 'Aim with your phone and hit the rings before they vanish.',
    art: '<svg …>…</svg>', // optional tile picture
  };
  ```

- **`index.js`**: the game itself, downloaded only when someone picks it.

  ```js
  export default {
    ...meta,
    start(container, controller) {
      /* draw into container; listen with controller.onInput(...); buzz with controller.vibrate(...) */
    },
    stop() {
      /* undo everything: loops, timers, listeners, sounds, elements */
    },
    pause() {
      /* optional: freeze everything */
    },
    resume() {
      /* optional: carry on from where pause() stopped */
    },
  };
  ```

`controller` lets a game see the players (`players.list()`, `players.onChange()`), hear their phones
(`onInput(INPUT.MOTION | INPUT.BUTTON | INPUT.TEXT, …)`), buzz them (`vibrate(playerId, pattern)`),
and ask one of them to type something, like their name (`askText(playerId, { label, maxLength })`,
then `endText(playerId)`; any text box still open is closed when the game stops). Typed text is
untrusted: clean it with `parseText()` and escape it before it goes into HTML. Use the shared aim
tracker in `src/aim/` for anything that points.

### The launcher

- One tile per game, plus a "More games" placeholder. Every player's crosshair shows on the
  menu, and a tile lights up in the colour of whoever points at it. A starts it. You can also
  click a tile on the console, which is handy without a phone.
- **Home** on any phone, or **Esc** on the console, pauses the game: it freezes, and a pause
  screen offers **Resume** or **Quit to menu**, picked by pointing and pressing A. Home
  again also resumes. Resuming runs a 3-2-1 countdown so players can get their aim back.
- The game also pauses by itself if a player's phone disconnects or the console tab is hidden.
- While paused, the launcher stops phone input reaching the game, so pressing A on the pause
  screen can't also fire in the game. Games without `pause()`/`resume()` quit straight to the menu
  on Home.
- Each game gets its own copy of `controller`; when it stops, the launcher removes any
  subscriptions the game forgot. Timers and window listeners are still the game's job in `stop()`.
- The running game is kept in the address bar (`?game=target-practice`), so reloading the console
  goes straight back into it, and a link can open a game directly.
- Press <kbd>D</kbd> on the menu for the aim tuning panel.

### Target Practice

Title screen → 3-2-1 countdown → 60-second round → results → A to play again.

- Ring targets pop up at random, clear of the top bar, and vanish after about 2 seconds. Up to
  three are on screen at once.
- Outer ring 10, middle 25, bullseye 50. Five hits in a row doubles your points, ten triples
  them, and a miss resets the streak.
- **Gold** targets (about 1 in 8) are smaller and quicker but worth ×3, on top of the streak
  multiplier. **Bombs** (about 1 in 10, after the first 5 seconds) cost 100 points and reset
  your streak if you shoot them; letting one vanish is free. There's always at least one real
  target on screen.
- Targets shrink to about 40% of their starting size and vanish sooner as the round goes on.
- Hits burst and float their points, and buzz the phone hard; misses puff and buzz lightly.
  Sounds are synthesized with the Web Audio API. Browsers only allow sound after a click on the
  console page, so there's a button for that.
- Results show score, accuracy, best streak, gold hit, bombs hit, and personal best (saved in
  the browser).
- Single-player for now: the lowest-numbered player plays.

**Tuning the feel.** Every timing, size, and point value is in the `CONFIG` object at the top of
[`src/games/target-practice/index.js`](src/games/target-practice/index.js). Settings written as
`{ start, end }` ramp evenly over the round. The rules themselves live in `round.js`, which has
no screen or sound code and is unit-tested.

### Hoops

An arcade basketball shootout, and the first game that reads a **gesture** rather than just
pointing. Same flow as Target Practice: title → 3-2-1 → 60 seconds → results.

- **Aim** by turning the phone left or right; the crosshair sits at rim height so you can line it
  up with the hoop.
- **Throw the Wii Sports Resort way**: **hold A** to grab the ball (it lifts and glows on
  screen, and your aim locks), **swing your arm up**, and **let go of A** to release. How fast
  the phone was swinging up as you let go sets the power: every shot leaves at the same arc, so
  too soft falls short and too hard flies long. A tap with no swing is a limp toss.
- A **power meter** shows each throw's swing speed against the sweet spot, so players can learn
  it. Phones that send no motion data (no gyroscope) get a charge meter instead: hold A to
  charge, let go to shoot.
- The ball flies in 3D with gravity and bounces off the rim, backboard, and floor, so shots can
  swish, bank in, rattle in, or rim out. Shots still in the air at the buzzer count.
- A basket is 2, a swish 3. Three makes in a row puts you **on fire**: ×2 until you miss. The
  hoop starts sliding side to side halfway through the round.

How the throw is measured ([`toss.js`](src/games/basketball/toss.js)): while A is held, the
game remembers the phone's upward swing speed (its tip-up rate from the gyroscope, however it's
held). When A is let go, the fastest swing in the quarter-second before is the throw's
strength. The release is worked out one frame later, after every motion sample sent before it has
arrived, so network timing can't cut the swing short.

**Tuning the feel.** `CONFIG.toss` in [`src/games/basketball/index.js`](src/games/basketball/index.js)
sets which swing speeds count as weakest and strongest, and how wide the sweet spot is; the power
meter shows real swing speeds to tune from. `CONFIG` also holds the court (real metres), scoring,
and bounciness. The physics in `court.js` and the swing memory in `toss.js` are unit-tested.

### Home Run Derby

Wii Sports batting: grip the phone like a bat, both hands, over your shoulder, and **swing when
the pitch reaches the plate**. No buttons. Ten pitches, getting quicker; hit as many home runs as
you can.

- **Timing is everything.** Within about 90 ms of perfect is a home run. Early pulls the ball to
  left field, late pushes it to right; beyond about 180 ms it goes foul, and beyond 240 ms it's a
  swing and a miss. A truly on-time swing gets a "Perfect!". Swing speed adds a little distance.
- **It learns your timing.** Everyone's swing, phone, and network register a little early or late,
  so the game keeps the middle value of your last five swings and judges each swing against it
  (saved in the browser). Pulling the ball means swinging earlier than _you_ usually do.
- **Pitch location**: pitches cross anywhere in the strike zone, shown above the plate like the TV
  graphic, with a dot marking where each one crossed. The batter adjusts his swing to each pitch, so
  the bat meets the ball right where the dot is, and a hit leaves from that spot. Location nudges the hit, like the real game:
  inside pitches get pulled, outside ones pushed, high ones lifted, low ones hit lower.
- **A real ballpark**, in feet: the fence is 330 ft down the lines and 400 ft to centre, so pulled
  home runs are easier, like the real thing. The stands behind it are full of fans (randomised
  shirts and skin tones), who jump up and cheer when you hit one out; a home run disappears into
  the crowd when it lands in the seats.
- **The pitcher** has a full delivery: set, leg kick, stride, arm cocked, over-the-top release,
  and follow-through, and the ball leaves from his hand. He throws **fastballs, sinkers, sliders,
  curveballs, and changeups**, each with its own speed and movement (the first three pitches are
  fastballs, to find your timing) (a curve looks high and drops
  in; a slider breaks late and sharp; a changeup comes out of the same motion but slower). A radar
  readout shows each pitch's type and speed. Timing still decides the hit, so reading the speed
  matters.
- **Your batter**, in your player colour, stands side-on in the box facing the plate, front
  shoulder to the pitcher, with a bat waggle. He's a 3D skeleton seen through the same camera as
  the ballpark. His swing follows a real sequence: stance, stride with the bat laid back, launch,
  contact with the front leg firm and the back heel up, extension, and a follow-through with the
  bat wrapped behind the neck. It's a chain, like a real swing: the hips turn first, the shoulders
  follow, and the bat whips round at a fixed length in a true arc, fastest through contact and
  slowing into the follow-through ([`batter.js`](src/games/baseball/batter.js)).
- The camera sits behind home plate, close enough that the pitch visibly grows as it comes in,
  and tilts up to follow a hit. A small top-down map shows where every hit landed.
- Results show home runs, hits, longest and total distance, with personal bests for home runs
  and for the longest homer.

The pitcher and batter are animated from **key poses** ([`figure.js`](src/games/baseball/figure.js)):
each is a simple skeleton of joints, and an animation lists the important poses (like an
animator's key frames), blending smoothly between them. The pitcher is a flat figure facing the
camera; the batter's joints are 3D points, projected like everything else in the park. The delivery is in
[`pitcher.js`](src/games/baseball/pitcher.js) and the swing in
[`batter.js`](src/games/baseball/batter.js).

How a swing is spotted and timed ([`swing.js`](src/games/baseball/swing.js)):

- **Spotting it:** how fast the phone spins round the true **vertical** (using its gravity
  reading to know which way is up, so any grip works), with a direction. A right-handed swing turns
  you to the left; the **load** before it, and bringing the bat back after, turn the other way, so
  they're simply ignored. A swing is a spike past 450°/s in the swing's direction, and its fastest
  moment is when the bat meets the ball. Left-handed swingers are detected automatically.
- **Showing it in time:** the batter starts his swing the moment yours _begins_, not once it's
  over, and a pitch slows almost to a stop just past the plate while a swing's message could still
  be on its way. So contact is visible, even with the network's delay.
- **Timing it despite the network:** each phone sample carries the phone's own timestamp. The
  console keeps the smallest "arrived − measured" it has ever seen, which is the difference between
  the two clocks plus the quickest possible trip, and uses it to convert the swing's phone time to
  console time. So a swing is judged by when it _happened_, not by when its message arrived, and
  network jitter doesn't turn a perfect swing into a late one.

**Tuning the feel.** `CONFIG` at the top of
[`src/games/baseball/index.js`](src/games/baseball/index.js): pitch speeds and the pitcher's
repertoire (`pitchTypes`: how often, how fast, how much break), the timing window (`perfectMs`,
`windowMs`), `timing.biasMs` if swings consistently register early or late, exit speeds and launch
angles, air drag, and the fence in feet. The hit physics and the swing detector are unit-tested.

### Bowling

A full 10-frame game of ten-pin bowling on a 3D lane (three.js), with real scoring: strikes,
spares, and the 10th frame's bonus balls.

Before the first ball ([`setup.js`](src/games/bowling/setup.js)):

- **Landing screen**: a bouncing **BOWLING** logo with wobbling pins over a demo, like an arcade
  cabinet's attract mode ([`attract.js`](src/games/bowling/attract.js)). The bowlers take turns
  rolling on the real physics: Rocco blasts a straight strike, Ziggy hooks one huge and leaves the
  10 pin, Earl curves in a gentle strike, and Lola hooks one in left-handed. Strikes play the big
  screen's clip (quietly) in place of the logo. The demo rolls are scripted (speed, angle, hook, and
  a seed for the pin bounces) and stepped at a fixed rate, so they always come out the same;
  `attract.test.js` checks they still do. **Press A to Start.**
- **Choose your bowler**: all four line up on the approach, seen from the lane, with a card each
  below. The D-pad picks; the picked bowler steps forward into a spotlight and lifts their ball.
  Each has three stats from 1 to 5, adding up to 10
  ([`characters.js`](src/games/bowling/characters.js)), and the effects are deliberately light:

  | Bowler | Power | Hook | Control | Look                                      |
  | ------ | ----- | ---- | ------- | ----------------------------------------- |
  | Rocco  | 5     | 2    | 3       | buzz cut, red shirt, black ball           |
  | Ziggy  | 3     | 5    | 2       | spiky orange hair, purple                 |
  | Earl   | 2     | 3    | 5       | grey fringe and mustache, teal, blue ball |
  | Lola   | 4     | 3    | 3       | ponytail with a yellow bow, pink          |

  **Power** makes the ball faster for the same swing (4% a point above or below 3), **hook** makes
  the lane bend a spinning ball harder (15% a point), and **control** shrinks how far a wobbly swing
  pulls the ball off your chosen line (20% a point). `CONFIG.stats` sets all three.

- **Your name**: the phone swaps its buttons for a text box and its own keyboard (the new
  `output/ask-text` message), and the name appears on the TV as you type. Tap **Done**; leave it
  empty to bowl as the character. The name goes on the scorecard.
- **Which hand**: left or right with the D-pad, and the bowler swaps the ball into that hand. A
  left-hander is the right-hander's mirror image: they stand just right of the ball, slide on the
  right foot, and count boards from the left edge.

**B** goes back a step. After a game, **A** starts the setup again from choosing a bowler.

- **Line up** with the phone's **D-pad**: left/right steps along the foul line a board at a time
  (hold to keep stepping; the readout shows your board, 20 is the middle). Press **X** to switch
  left/right to **angling** the shot (the guide line turns yellow and swings), and **X** again to
  go back. Hold **up** to look down the lane at the pins; **B** resets to the middle, straight.
  Your stance carries over to the next ball, so a good line can be repeated.
- **Roll**: **hold A** to pick up the ball (your position locks), **swing your arm back and
  forward underhand**, and **let go of A**. How fast the phone tips forward as you let go sets
  the ball's speed (about 10 to 21 mph). Letting go without a swing puts the ball back down.
- **Aim** is the angle you picked, plus whatever the swing adds: if your arm drifts left or right
  as you let go, the ball goes off a little more that way.
- **Hook**: twist your wrist like a doorknob as you let go. Clockwise hooks right, anticlockwise
  hooks left. Like a real oiled lane, the ball skids straight for the first 12 m and only curves
  on the dry wood near the pins.
- **Your bowler** (Home Run Derby's cartoon player, dressed as the character you picked) stands behind the foul line
  cradling the ball. Hold A and they walk a four-step approach into a slide, and their bowling arm
  **follows your real arm**: the phone's forward/back tip speed is added up into the arm's angle,
  so your backswing is their backswing. The ball leaves from their hand, wherever it is when you
  let go, and the arm sweeps on into a follow-through.
- The camera watches from straight behind the bowler, looking down the lane through a long lens
  (far back and zoomed in, so the pins look close without shrinking the bowler), then widens out and chases the
  ball (passing over the bowler's head) and settles on the pins. Callouts name strikes, doubles, turkeys,
  spares, splits, and gutter balls; the phone buzzes on release, on impact, and for a strike.
  Phones without a gyroscope get a charge meter instead.
- Like a real alley's big screen, strikes, spares, and turkeys play a short cartoon clip
  ([`clips.js`](src/games/bowling/clips.js)): a pin rocket, a ball bowling over ten nervous pins,
  a pin kickline, a broom sweeping up a spare, two pins high-fiving, and a strutting turkey.
  They're drawn in code frame by frame (no video files), never repeat back to back, and pause with
  the game. `CONFIG.clips.enabled = false` turns them off.

How the throw is read ([`throw.js`](src/games/bowling/throw.js)): while A is held, the game
keeps the phone's forward tip speed, left/right turn speed, and wrist twist (a new `twist` on the
aim tracker's motion `body`). On release it takes the fastest forward swing in the last quarter
second, and averages the turn and twist just before letting go, ignoring small amounts so a plain
release rolls straight. It keeps recording until the release is read on the next frame, so the
last samples before letting go are never dropped.

The pins ([`lane.js`](src/games/bowling/lane.js)) are a top-down 2D physics model: the ball and
pins are circles that bump and swap momentum, pins hit hard enough fall and keep sliding into
other pins, light touches only wobble a pin, and the kickback walls bounce pins back into the
deck. That's enough for believable pocket strikes, splits, and messengers without a physics engine.

**Tuning the feel.** `CONFIG.throw` in [`src/games/bowling/index.js`](src/games/bowling/index.js)
sets the swing speeds for the slowest and fastest balls, the aim and twist deadzones, and how much
each moves the ball; the readout in the bottom right shows each roll's speed, angle, and hook.
`CONFIG.lane` holds the real lane dimensions and the pin physics (`knockSpeed`, `pinFriction`,
`pinBounce` decide how easily pins carry; `hookAccel` and `oilLength` shape the hook). Scoring,
the throw reader, and the lane physics are unit-tested.

### Shared by games

`src/games/shared/` holds what games have in common: `synth.js` (Web Audio sound effects from
tones and noise, no files) and `personal-best.js` (a best score per game in the browser). The aim
tracker's `onMotion()` lets any game watch each motion sample (turn and tip speeds, tilt, and
upward push, and wrist twist), for gestures like a basketball shot, a bat swing, or a hook ball.

## Project structure

```
index.html                  console page
controller/index.html       controller page (served at /controller/)
src/
  core/                     shared by both pages, no DOM
    protocol.js             envelope format, namespaces, message types
    transport.js            Supabase Realtime room (the only Supabase import)
    ids.js                  room codes and client ids
    emitter.js              tiny error-isolating event emitter
    players.js              slot count and colours
    config.js               env var loading
  console/
    main.js                 room claim, QR, handshake, player list
    players.js              slot assignment
    channel-host.js         mounts channels, routes messages (+ Channel API types)
  controller/
    main.js                 join flow, handshake, buttons
    motion.js               devicemotion wrapper (raw rotation rate + timestamp)
    motion-stream.js        rate-capped sender (tested)
    device.js               fullscreen, wake lock, vibration
  aim/                      shared aiming for every game, no DOM except the panel
    aim-math.js             deadzone, integration, clamping, smoothing (pure, tested)
    aim-tracker.js          one crosshair per player; what games use (tested)
    aim-settings.js         sensitivity/deadzone/smoothing defaults and saving
    debug-panel.js          hidden tuning panel (press D)
  games/
    game.js                 the game contract (meta + start/stop)
    index.js                game discovery: listGames(), loadGame()
    shared/                 helpers any game can use
      synth.js              Web Audio sound effects from tones and noise
      personal-best.js      best score per game, in localStorage
    target-practice/        Milestone 3: the first game
      meta.js               name, description, and tile art for the menu
      index.js              CONFIG, screens, and the game loop
      round.js              rules: spawning, difficulty, scoring (pure, tested)
      render.js             canvas drawing: targets, effects, crosshair
      sounds.js             sound effects
    baseball/               Milestone 6: Home Run Derby
      meta.js               name, description, and tile art for the menu
      index.js              CONFIG, screens, pitches, and the game loop
      field.js              pitch types and paths, timing → contact, flight, fence (pure, tested)
      swing.js              swing detection and phone-clock matching (pure, tested)
      figure.js             animated people from key poses
      pitcher.js            the pitcher's delivery
      batter.js             your batter's stance and swing (a turning chain, tested)
      render.js             canvas drawing: ballpark, people, ball, field map
      sounds.js             sound effects
    bowling/                Milestone 7: Bowling
      meta.js               name, description, and tile art for the menu
      index.js              screens, rolling, scorecard, and the game loop
      config.js             CONFIG: every setting, in one place
      setup.js              landing screen, then picking bowler, name, and hand
      attract.js            the landing screen's scripted demo rolls (tested)
      characters.js         the four bowlers, their looks and stats (pure, tested)
      lane.js               ball, hook, and pin physics, seen from above (pure, tested)
      bowler.js             approach, slide, phone-driven arm, left-handed mirror (pure, tested)
      throw.js              reading speed, aim, and spin from the swing (pure, tested)
      scoring.js            ten-pin scoring and the 10th frame (pure, tested)
      render.js             three.js drawing: lane, pins, ball, camera
      clips.js              big-screen cartoon clips for strikes, spares, and turkeys
      sounds.js             sound effects
    basketball/             Milestone 5: Hoops
      meta.js               name, description, and tile art for the menu
      index.js              CONFIG, screens, shooting, and the game loop
      court.js              3D ball flight, bounces, scoring, perspective (pure, tested)
      toss.js               measuring the throwing swing (pure, tested)
      render.js             canvas drawing: court, hoop, net, balls
      sounds.js             sound effects
  channels/
    index.js                channel discovery and loading
    launcher/               Milestone 4: the home menu (the default channel)
      index.js              menu ↔ loading ↔ playing ↔ paused, Home and Esc, ?game=
      menu.js               the game tiles
      picker.js             point-and-shoot picking, shared by the menu and pause screen
      pause.js              the pause screen and resume countdown
      scoped-controller.js  per-game controller: mutes input while paused, cleans up (tested)
    aim/                    Milestone 2: aiming sandbox (?channel=aim)
    monitor/                raw input monitor (?channel=monitor)
  ui/                       shared styles and DOM helpers
```

## Setup

### 1. Supabase

The app uses **Broadcast** and **Presence** only. There are no tables, no SQL, and no RLS policies.

1. Create a project at [supabase.com](https://supabase.com). The free plan is fine; pick a
   region close to you, because every message round-trips through it.
2. Copy two values. Both are also listed in the **Connect** dialog on the project home page:
   - **Project URL**: **Project Settings → Data API** (`https://<project-ref>.supabase.co`).
   - **Publishable key**: **Project Settings → API Keys** (`sb_publishable_…`). A legacy
     **anon** key also works. Never use the secret/`service_role` key: this key ships to the browser.
3. Open **Realtime → Settings** and make sure public channel access is **allowed**, which is the
   default. This app uses public channels. If "private channels only" is turned on, joins fail
   with an authorization error.

That's all. Channels are created on the fly when the first client joins `room:<CODE>`.

### 2. Run locally

```bash
npm install
cp .env.example .env.local   # then fill in the two values
npm run dev
```

Phones only expose motion sensors over **HTTPS**, so the dev server uses a self-signed
certificate and listens on your LAN. Open the console with the **Network** URL that Vite prints
(e.g. `https://192.168.1.20:5173`), not `localhost`: the QR code points at whatever host the
console was opened on. Your phone must be on the same Wi-Fi. It will warn about the certificate
once; accept it to continue.

You can also test the controller on a desktop: it has no sensor, but **Space** fires and **R**
re-centers.

### 3. Deploy to Vercel

1. Push the repo to GitHub and import it in Vercel. It detects Vite automatically
   (build `npm run build`, output `dist`).
2. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` under
   **Settings → Environment Variables** for Production and Preview.
3. Redeploy. Vite inlines these values at build time, so a deploy that ran before you added
   them has no config and shows an error screen.

## Scripts

| Command           |                             |
| ----------------- | --------------------------- |
| `npm run dev`     | HTTPS dev server on the LAN |
| `npm run build`   | production build to `dist/` |
| `npm run preview` | serve the production build  |
| `npm test`        | unit tests (Vitest)         |
| `npm run format`  | Prettier                    |

Tuning: add `?hz=30` to a controller URL to change its send rate (10–60, default 60). Press
<kbd>D</kbd> on the console for the aim tuning panel.

## Limitations and roadmap

- **Quota.** Supabase meters Realtime messages per second and per month. At 60 Hz one controller
  sends about 216k messages an hour, and every broadcast is also delivered to everyone else in the
  room. Several players can hit free-tier limits, so check your plan's quotas, or lower the rate
  with `?hz=30`.
- **Latency.** Every message goes through a Supabase region, which typically adds tens of
  milliseconds. That's fine for pointing and Wii-style party games. A WebRTC data channel,
  signalled over this same room, is the upgrade path, and `transport.js` is the seam for it.
- **Room security.** Rooms are public: anyone who knows a 4-letter code can join it. Next step:
  private channels with Supabase anonymous sign-ins and an RLS policy on `realtime.messages`.
- **Gravity is approximate while moving.** The accelerometer feels hand movement as well as
  gravity. The console follows it slowly to filter that out, but fast, jerky swings can briefly
  tilt its idea of "up".
- **Drift.** Adding up speeds over time also adds up tiny sensor errors, so after a while the
  crosshair and the phone can disagree about where "centre" is. The deadzone slows this down, and
  Re-center fixes it.
- **Console reload reassigns slots.** Controllers reconnect automatically but may swap slot numbers.
- **Bowling's swing reading is untested on real phones yet.** The swing, turn, and twist ranges
  in `CONFIG.throw` are first guesses; the roll readout shows real values to tune from.
- **Swing speeds vary by person.** Hoops' swing range is a starting guess; the power meter shows
  real swing speeds to tune it from.
- **Swing timing leans on an assumed quickest trip** (`timing.quickestTripMs`, 30 ms). If swings
  feel consistently early or late on your network, nudge `timing.biasMs`.
- Next milestones: multiplayer (take turns at bat, shared shootouts), and controller-side game UIs
  (`sys/channel` already tells phones which channel is active).
