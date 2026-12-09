
// troopers are stored every 64 ticks (TICK_SAMPLING in scripts/addMatch.py)
export const TROOPER_TICK_STEP = 64;
// player_ticks keeps every 8th game tick (TICK_SAMPLING in scripts/addMatch.py),
// so one replay frame = 8 ticks and currFrame counts frames.
export const PLAYER_TICK_STEP = 8;

// Game seconds between points on the souls line chart.
export const SOULS_CHART_INTERVAL_SECONDS = 5;
// Real-time milliseconds between souls line chart updates during playback.
export const SOULS_CHART_REFRESH_MS = 1000;
// Loads about 1 minute of gameplay per sql chunk pulled
export const CHUNK_TICKS = 64 * 60;

// colors

export const TEAM_COLORS: Record<number, string> = { 0: "#d7191c", 1: "#82dcff" };
export const TEAM_COLORS_RANGE: Record<number, string[]> = { 0: ["#ffd517", "#d7191c"], 1: ["#995aff", "#82ffc9"] };