/**
 * Google Analytics 4 events. gtag.js is loaded by a snippet in each page's
 * <head>; if it's blocked or missing, track() does nothing. Analytics must
 * never break gameplay, so every call is wrapped in try/catch.
 *
 * Never send room codes, player ids, names, or anything personal.
 */

/** Our game ids (folder names) → the names reported to GA. */
const GAME_NAMES = {
  baseball: 'home_run_derby',
  basketball: 'hoops',
  bowling: 'bowling',
  'target-practice': 'target_practice',
};

/** @param {string} gameId */
export const gameName = (gameId) => GAME_NAMES[gameId] ?? gameId;

/**
 * @param {string} eventName
 * @param {Record<string, string | number>} [params]
 */
export function track(eventName, params = {}) {
  try {
    if (typeof window === 'undefined' || typeof window.gtag !== 'function') return;
    // 'controller' on the phone page, 'console' on the big screen.
    const pageRole = location.pathname.includes('/controller') ? 'controller' : 'console';
    const event = { ...params, page_role: pageRole };
    // ?debug_ga=1: tag each event for GA4 DebugView. The Google tag ignores
    // debug_mode in gtag('config'), but honors it on the event itself.
    if (new URLSearchParams(location.search).get('debug_ga') === '1') event.debug_mode = true;
    window.gtag('event', eventName, event);
  } catch {
    // Never let analytics break the game.
  }
}

/**
 * Reports a finished game.
 *
 * @param {string} gameId
 * @param {number} score
 */
export function trackGameCompleted(gameId, score) {
  track('game_completed', { game_name: gameName(gameId), score: Number(score) || 0 });
}
