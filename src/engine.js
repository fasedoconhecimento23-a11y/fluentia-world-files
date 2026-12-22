/**
 * FLUENTIA WORLD — Motor de revisão espaçada por aceção.
 */
export const DIRECTIONS = Object.freeze(['en-pt', 'pt-en']);
export const INTERVAL_DAYS = Object.freeze([1, 3, 7, 14, 30]);
export const DAY_MS = 86_400_000;
export const RELEARN_DELAY_MS = 10 * 60_000;
export const MAX_STEP = INTERVAL_DAYS.length;
export const ALL_DIRECTIONS = 'all';
