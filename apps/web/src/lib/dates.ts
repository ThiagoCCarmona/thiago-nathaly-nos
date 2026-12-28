/**
 * Returns a local YYYY-MM-DD calendar date string derived from local clock
 * components so late-evening timestamps (e.g. after 21:00 BRT) never roll
 * forward into tomorrow's UTC date.
 */
export function getLocalTodayIsoDate(now: Date = new Date()): string {
  const year = String(now.getFullYear()).padStart(4, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
