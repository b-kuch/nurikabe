const ID_KEY = 'nurikabe.player.v1';
const DAY_KEY = 'nurikabe.counted.v1';

let tried = '';

/**
 * Count this browser as a player, at most once a day. Called on real moves only, so crawlers
 * that merely load the page are not counted. Sends a random id and nothing about the game.
 */
export function trackPlay(): void {
  if (!import.meta.env.PROD) return;
  const day = new Date().toISOString().slice(0, 10);
  if (tried === day || navigator.webdriver) return;
  tried = day;
  try {
    if (localStorage.getItem(DAY_KEY) === day) return;
    let id = localStorage.getItem(ID_KEY);
    if (!id) localStorage.setItem(ID_KEY, (id = crypto.randomUUID()));
    fetch('/api/play', { method: 'POST', body: id, keepalive: true }).then(
      (res) => res.ok && localStorage.setItem(DAY_KEY, day),
      () => {
        /* offline: counted on a later visit */
      },
    );
  } catch {
    /* no storage: don't count, rather than count the same person again and again */
  }
}
