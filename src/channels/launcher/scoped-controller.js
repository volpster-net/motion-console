/**
 * Gives a game its own copy of the controller API and keeps track of every
 * subscription the game makes through it. When the game is stopped, the
 * launcher calls `dispose()` to remove any the game forgot, so a buggy game
 * can't keep reacting to phones after it's gone.
 *
 * While the game is paused, `setMuted(true)` stops phone input reaching it,
 * so pressing A on the pause screen can't also fire in the game.
 *
 * Text boxes a game opens on phones (askText) are closed on dispose too, so
 * quitting mid-way through typing a name doesn't leave a phone stuck on it.
 *
 * @param {import('../../console/channel-host.js').ChannelApi} api  the launcher's own channel API
 * @returns {{
 *   controller: import('../../games/game.js').GameController,
 *   setMuted: (muted: boolean) => void,
 *   dispose: () => void,
 * }}
 */
export function createScopedController(api) {
  /** @type {Set<() => void>} */
  const subscriptions = new Set();
  let disposed = false;
  let muted = false;
  /** Players whose phones have a text box open. */
  const asking = new Set();

  /** Remembers an unsubscribe function, and returns one that also forgets it. */
  function track(off) {
    if (disposed) {
      off();
      return () => {};
    }
    const unsubscribe = () => {
      subscriptions.delete(unsubscribe);
      off();
    };
    subscriptions.add(unsubscribe);
    return unsubscribe;
  }

  return {
    controller: {
      players: {
        list: api.players.list,
        get: api.players.get,
        onChange: (fn) => track(api.players.onChange(fn)),
      },
      onInput: (type, fn) => track(api.onInput(type, (...args) => muted || fn(...args))),
      vibrate: (playerId, pattern) => !disposed && api.vibrate(playerId, pattern),
      askText: (playerId, prompt) => {
        if (disposed) return false;
        asking.add(playerId);
        return api.askText(playerId, prompt);
      },
      endText: (playerId) => {
        asking.delete(playerId);
        return !disposed && api.endText(playerId);
      },
    },

    setMuted(value) {
      muted = value;
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      for (const unsubscribe of [...subscriptions]) unsubscribe();
      for (const playerId of asking) api.endText(playerId);
      asking.clear();
    },
  };
}
