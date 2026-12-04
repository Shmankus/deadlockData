// A player's deaths or kills on the 3D map, coloured by the dead player's team
// (red = Hidden King, blue = Archmother). Click a point for who killed whom.

import { memo, useEffect, useMemo, useState } from "react";
import { query } from "../utils/db";
import MapPoints, { type MapPoint } from "./MapPoints";
import MapView from "./MapView";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CustomHeroTick } from "../utils/gloatTicks";

interface PlayerRow {
  tick: number;
  account_id: number;
  x: number;
  y: number;
  z: number;
  team: number;
  name: string;
  player_name: string;

  hero_id: number,
  // extras
  kills: number;
  deaths: number;
  assists: number;
  hero_damage: number;
  objective_damage: number;
  denies: number;
  souls: number;

  has_rejuvenator: boolean;
  gold_net_worth: number;

}

interface TrooperRow {
  tick: number;
  entity_id: number;
  lane: number;
  x: number;
  y: number;
  z: number;
  trooper_type: string;
  team_num: number;
  has_rejuvenator: boolean;
}

interface BossRow {
  tick: number;
  entity_id: number;
  lane: number;
  x: number;
  y: number;
  z: number;
  health: number;
  max_health: number;
  objective_type: string;
  team_num: number;
}

function mapRangeToHex(
  value: number,
  minVal: number,
  maxVal: number,
  startHex: string,
  endHex: string
): string {
  const ratio =
    maxVal === minVal
      ? 0
      : (Math.min(Math.max(value, minVal), maxVal) - minVal) / (maxVal - minVal);
  const hexToRgb = (hex: string): [number, number, number] => {
    const clean = hex.replace(/^#/, '');
    const full = clean.length === 3
      ? clean.split('').map((c) => c + c).join('')
      : clean;
    const num = parseInt(full, 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  };
  const [r1, g1, b1] = hexToRgb(startHex);
  const [r2, g2, b2] = hexToRgb(endHex);
  const toHex = (n: number) => Math.round(n).toString(16).padStart(2, '0');
  const r = toHex(r1 + ratio * (r2 - r1));
  const g = toHex(g1 + ratio * (g2 - g1));
  const b = toHex(b1 + ratio * (b2 - b1));
  return `#${r}${g}${b}`;
}

function formatTime(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.floor(totalSeconds % 60);

  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

const TEAM_COLORS: Record<number, string> = { 0: "#d7191c", 1: "#82dcff" };
const TEAM_COLORS_RANGE: Record<number, string[]> = { 0: ["#ffd517", "#d7191c"], 1: ["#995aff", "#82ffc9"] };

// Creates each player point
function playerPoint(r: PlayerRow): MapPoint {
  return {
    id: r.account_id, // keeps a clicked player selected as frames change
    x: r.x,
    y: r.y,
    z: r.z,
    color: mapRangeToHex(r.hero_id, 1, 44, TEAM_COLORS_RANGE[r.team][0], TEAM_COLORS_RANGE[r.team][1]),
    radius: 50,
    type: "player",
    label: () => (
      <>
        {r.name} Played by {r.player_name}
        <br />
        Souls: {r.gold_net_worth}
        <br />
        KDA: {r.kills} / {r.deaths} / {r.assists}
        <br />
        Hero Damage: {r.hero_damage} Obj Damage: {r.objective_damage}
        <br />
        rejuv?: {r.has_rejuvenator == true ? "yes" : "No"}

      </>
    ),
  };
}

function trooperPoint(t: TrooperRow): MapPoint {
  return {
    id: t.entity_id,
    x: t.x,
    y: t.y,
    z: t.z,
    // troopers.team_num is 2/3; players.team is 0/1 (2 = Hidden King = 0)
    color: TEAM_COLORS[t.team_num - 2],
    radius: 20,
    type: t.trooper_type,
    label: (
      <>
        {t.trooper_type}
        <br />
        lane {t.lane}
      </>
    ),
  };
}


// troopers are stored every 64 ticks (TICK_SAMPLING in scripts/addMatch.py)
const TROOPER_TICK_STEP = 64;

// player_ticks keeps every 8th game tick (TICK_SAMPLING in scripts/addMatch.py),
// so one replay frame = 8 ticks and currFrame counts frames.
const PLAYER_TICK_STEP = 8;

// Loads about 1 minute of gameplay per sql chunk pulled
const CHUNK_TICKS = 64 * 60;

// True when both lists show the same players with the same kills and deaths,
// i.e. the chart would draw exactly the same bars.
function sameKillsDeaths(a: { allHeroStats: PlayerRow[] }, b: { allHeroStats: PlayerRow[] }) {
  const x = a.allHeroStats, y = b.allHeroStats;
  return x.length === y.length && x.every((p, i) =>
    p.account_id === y[i].account_id && p.kills === y[i].kills && p.deaths === y[i].deaths);
}

// Kills and deaths per player at the current frame, one bar pair per hero.
// Declared outside ReplayMap so it isn't a new component (and remounted) every frame.
// memo + sameKillsDeaths: ReplayMap re-renders every frame, but the chart only
// re-renders when someone's kills or deaths change, not 8 times a second.
const KDBarChart = memo(function KDBarChart({ allHeroStats }: { allHeroStats: PlayerRow[] }) {
  return (
    <div style={{ width: "100%", height: "400px" }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={allHeroStats}
          margin={{
            top: 5,
            right: 16,
            left: 0,
            bottom: 20, // Increased slightly so 24px icons aren't clipped
          }}
        >
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="name" tick={<CustomHeroTick />} interval={0} height={45} />

          <YAxis width={50} allowDecimals={false} />
          <Tooltip />
          <Legend />
          {/* animation off: a kill shouldn't make every bar regrow */}
          <Bar dataKey="kills" name="Kills" fill="#00b4e1" radius={[10, 10, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="deaths" name="Deaths" fill="#d04500" radius={[10, 10, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}, sameKillsDeaths);

export default function ReplayMap({ accountId }: { accountId: number }) {
  const [matchId, setWantedMatchId] = useState<number>(0) // test 146574328
  const [totalMatchTicks, setTotalMatchTicks] = useState<number>(0)
  const [currFrame, setcurrFrame] = useState<number>(0);
  const [replaySpeed, setReplaySpeed] = useState<number>(6); // real time delay is 125
  const [replayPlaying, setReplayPlaying] = useState<boolean>(true);

  useEffect(() => {
    if (!replayPlaying) return;
    const id = setInterval(() => setcurrFrame((t) => t + 1), 125 / replaySpeed);
    return () => clearInterval(id);
  }, [replayPlaying, replaySpeed]);

  const [rows, setRows] = useState<PlayerRow[]>([]);
  const [trooperRows, setTrooperRows] = useState<TrooperRow[]>([]);
  const [bossRows, setBossRows] = useState<BossRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loadedPlayers, setLoadedPlayers] = useState({ matchId, until: 0 });

  /*******
   * The replay clock. currFrame counts frames of PLAYER_TICK_STEP (8) game ticks,
   * so the game tick on screen is just currFrame * 8. It doesn't depend on any
   * loaded data: players, troopers, objectives and team totals each look up
   * their own rows for frameTick, and show nothing (or their last known values)
   * where they have no data yet.
   *******/
  // Frames in the whole match. Until the match length is known, stay on frame 0.
  const totalFrames =
    totalMatchTicks > 0 ? Math.floor(totalMatchTicks / PLAYER_TICK_STEP) + 1 : 1;

  // Loop back to the start when the replay runs off either end.
  useEffect(() => {
    if (currFrame >= totalFrames || currFrame < 0) setcurrFrame(0);
  }, [currFrame, totalFrames]);

  const frameTick = Math.max(0, currFrame) * PLAYER_TICK_STEP; // based on player tick step since its 8 ticks per second



  /***************************************************************************
  *
  *   MATCH GENERAL INFO (Not tick based)
  * 
  ****************************************************************************/

  const MATCH_SQL = `
 select total_ticks from matches where matches.match_id = ?;
`;
  useEffect(() => {
    const controller = new AbortController();
    query<{ total_ticks: number }>(MATCH_SQL, [matchId], controller.signal)
      .then(({ rows }) => {
        setTotalMatchTicks(rows[0]?.total_ticks ?? 0);
        setError(null);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
      });
    return () => controller.abort();
  }, [matchId]);

  // highest kill game match_id


  const HIGHEST_KILL_GAME_SQL = `
 SELECT ps.match_id
           FROM player_stats ps JOIN matches m ON ps.match_id = m.match_id 
           WHERE m.has_replay = true AND ps.account_id = ? ORDER BY ps.kills DESC
           LIMIT 1;
`;
  useEffect(() => {
    const controller = new AbortController();
    query<{ match_id: number }>(HIGHEST_KILL_GAME_SQL, [accountId], controller.signal)
      .then(({ rows }) => {
        setWantedMatchId(rows[0]?.match_id ?? 0);
        setError(null);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
      });
    return () => controller.abort();
  }, [accountId]);


  /***************************************************************************
   * 
   * PER TEAM INFO PER FRAME
   * 
  ****************************************************************************/
  // Team souls and kills for every frame up to the last loaded player row, indexed
  // by frame number (tick / 8). Players are missing from some ticks, so each
  // player's latest value is carried forward instead of summing only the rows present.
  const teamTotals = useMemo(() => {
    const latest = new Map<number, PlayerRow>(); // account_id -> latest row
    const out: { souls: [number, number]; kills: [number, number] }[] = [];
    const lastTick = rows.length ? rows[rows.length - 1].tick : -1;
    let i = 0;
    for (let tick = 0; tick <= lastTick; tick += PLAYER_TICK_STEP) {
      while (i < rows.length && rows[i].tick <= tick) {
        latest.set(rows[i].account_id, rows[i]);
        i++;
      }
      const souls: [number, number] = [0, 0];
      const kills: [number, number] = [0, 0];
      for (const r of latest.values()) {
        souls[r.team] += r.gold_net_worth;
        kills[r.team] += r.kills;
      }
      out.push({ souls, kills });
    }
    return out;
  }, [rows]);

  // Past the loaded rows, keep showing the last known totals.
  const totals = teamTotals[Math.min(frameTick / PLAYER_TICK_STEP, teamTotals.length - 1)];
  const [kills0, kills1] = totals?.kills ?? [0, 0]; // total kills per team (hiddenking , archmother)
  const [souls0, souls1] = totals?.souls ?? [0, 0]; // total souls per team (hiddenking , archmother)


  /***************************************************************************
  PLAYER INFO PER TICK
  ****************************************************************************/

  // Load player rows chunk by chunk: the first chunk when the match changes, then
  // the next one whenever playback is within a minute of the end of what's loaded.
  const freshMatchPlayers = loadedPlayers.matchId !== matchId;
  const allLoadedPlayers = totalMatchTicks > 0 && loadedPlayers.until > totalMatchTicks;
  const needMorePlayers =
    freshMatchPlayers || (!allLoadedPlayers && frameTick + CHUNK_TICKS / 2 >= loadedPlayers.until);

  const PLAYER_SQL = `
    SELECT pt.tick, p.account_id, pt.hero_id, hn.name, p.player_name, p.team, pt.x, pt.y, pt.z, pt.souls, pt.gold_net_worth, pt.kills, pt.deaths, pt.assists, pt.hero_damage, pt.objective_damage, pt.denies, pt.has_rejuvenator
    FROM player_ticks pt
    JOIN players p
    ON p.match_id = pt.match_id
    AND p.account_id = pt.steam_id - 76561197960265728
    JOIN hero_names hn ON hn.hero_id = pt.hero_id
    WHERE pt.match_id = ? AND pt.tick >= ? AND pt.tick < ?
    ORDER BY pt.tick, p.account_id;
  `;

  useEffect(() => {
    if (!needMorePlayers) return;
    const from = freshMatchPlayers ? 0 : loadedPlayers.until;
    const to = from + CHUNK_TICKS;
    const controller = new AbortController();
    query<PlayerRow>(PLAYER_SQL, [matchId, from, to], controller.signal)
      .then(({ rows: chunk }) => {
        setRows((prev) => (freshMatchPlayers ? chunk : [...prev, ...chunk])); // append, except for a new match
        setLoadedPlayers({ matchId, until: to });
        setError(null);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
      });
    // Stops the request if the match changes (or playback jumps back) before it finishes.
    return () => controller.abort();
    // frameTick isn't a dependency on purpose: needMore stays true while a chunk
    // loads, so the request isn't cancelled and restarted on every frame.
  }, [needMorePlayers, freshMatchPlayers, loadedPlayers, matchId]);

  // Where each tick's player rows sit in `rows`: tick -> [first row, last row + 1].
  // Not every tick has all 12 players, so this goes by where the tick changes.
  // Rebuilt only when a player chunk arrives.
  const playerRanges = useMemo(() => {
    const ranges = new Map<number, [number, number]>();
    rows.forEach((r, i) => {
      const range = ranges.get(r.tick);
      if (range) range[1] = i + 1;
      else ranges.set(r.tick, [i, i + 1]);
    });
    return ranges;
  }, [rows]);

  // Players at the tick on screen; none if that part of the match isn't loaded yet.
  const players = useMemo(() => {
    const range = playerRanges.get(frameTick);
    return range ? rows.slice(range[0], range[1]).map(playerPoint) : [];
  }, [rows, playerRanges, frameTick]);


  /***************************************************************************
* 
*  TROOPER INFO PER FRAME
* 
****************************************************************************/
  const [loadedTroopers, setLoadedTroopers] = useState({ matchId, until: 0 });
  // Load troopers rows chunk by chunk: the first chunk when the match changes, then
  // the next one whenever playback is within a minute of the end of what's loaded.
  const freshMatchTroopers = loadedTroopers.matchId !== matchId;
  const allLoadedTroopers = totalMatchTicks > 0 && loadedTroopers.until > totalMatchTicks;
  const needMoreTroopers =
    freshMatchTroopers || (!allLoadedTroopers && frameTick + CHUNK_TICKS / 2 >= loadedTroopers.until);


  const TROOPER_SQL = `
  SELECT tick, entity_id, team_num, lane, trooper_type, x, y, z
  FROM troopers
  WHERE match_id = ? AND tick >= ? AND tick < ?
  ORDER BY tick, entity_id;
`;

  useEffect(() => {
    if (!needMoreTroopers) return;
    const from = freshMatchTroopers ? 0 : loadedTroopers.until;
    const to = from + CHUNK_TICKS;
    const controller = new AbortController();
    query<TrooperRow>(TROOPER_SQL, [matchId, from, to], controller.signal)
      .then(({ rows: chunk }) => {
        setTrooperRows((prev) => (freshMatchTroopers ? chunk : [...prev, ...chunk])); // append, except for a new match
        setLoadedTroopers({ matchId, until: to });
        setError(null);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
      });
    // Stops the request if the match changes (or playback jumps back) before it finishes.
    return () => controller.abort();
  }, [needMoreTroopers, freshMatchTroopers, loadedTroopers, matchId]);

  // Where each trooper sample (one tick, every 64 ticks) sits in trooperRows:
  // tick -> [first row, last row + 1]. Rebuilt only when a trooper chunk arrives.
  const trooperRanges = useMemo(() => {
    const ranges = new Map<number, [number, number]>();
    trooperRows.forEach((t, i) => {
      const r = ranges.get(t.tick);
      if (r) r[1] = i + 1;
      else ranges.set(t.tick, [i, i + 1]);
    });
    return ranges;
  }, [trooperRows]);

  // Troopers are only recorded every 64 ticks, so show the latest sample at or
  // before the frame on screen.
  const trooperTick = frameTick - (frameTick % TROOPER_TICK_STEP);
  const troopers = useMemo(() => {
    const r = trooperRanges.get(trooperTick);
    return r ? trooperRows.slice(r[0], r[1]).map(trooperPoint) : [];
  }, [trooperRows, trooperRanges, trooperTick]);

  /***************************************************************************
* 
*  BOSS INFO PER FRAME
* 
****************************************************************************/
  const BOSS_SQL = `
  SELECT tick, entity_id, team_num, lane, health, max_health, objective_type, x, y, z                    
  FROM objective_events
  WHERE match_id = ?
  ORDER BY tick, entity_id;
`;
  useEffect(() => {
    const controller = new AbortController();
    query<BossRow>(BOSS_SQL, [matchId], controller.signal)
      .then(({ rows }) => {
        setBossRows(rows);
        setError(null);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
      });
    return () => controller.abort();
  }, [matchId]);

  // Each objective as of its latest event at or before this frame; destroyed ones
  // (health 0) are left out. The mid-boss comes back with a new event.
  const bosses = useMemo(() => {
    const current = new Map<number, BossRow>(); // entity_id -> latest event so far
    for (const e of bossRows) {
      if (e.tick > frameTick) break;
      current.set(e.entity_id, e);
    }
    const points: MapPoint[] = [];
    for (const b of current.values()) {
      if (b.health <= 0) continue;
      points.push({
        id: b.entity_id,
        x: b.x, y: b.y, z: b.z,
        color: TEAM_COLORS[b.team_num - 2], // neutral mid-boss falls back to the default colour
        label: () => <>{b.objective_type}<br />lane {b.lane}<br />{b.health} / {b.max_health} hp</>,
        type: b.objective_type,
        radius: 100,
      });
    }
    return points;
  }, [bossRows, frameTick]);




  /**
   * 
   * 
   * 
   * CURRENT KILLS AND DEATHS PER CHARACTER IN GAME
   * 
   * 
   */


  // Each player's latest row at or before this frame. Players are missing from
  // some ticks, so this looks back until it has all 12; otherwise their bars
  // would drop out and come back during playback.
  const heroStats = useMemo(() => {
    const latest = new Map<number, PlayerRow>(); // account_id -> latest row
    for (let t = frameTick; t >= 0 && latest.size < 12; t -= PLAYER_TICK_STEP) {
      const range = playerRanges.get(t);
      if (!range) continue;
      for (let i = range[0]; i < range[1]; i++) {
        if (!latest.has(rows[i].account_id)) latest.set(rows[i].account_id, rows[i]);
      }
    }
    // Hidden King first, then Archmother
    return [...latest.values()].sort((a, b) => a.team - b.team || a.hero_id - b.hero_id);
  }, [rows, playerRanges, frameTick]);

  return (
    <>
      <section className="bg-[#0b0d12]">
        <div className="grid grid-cols-3 gap-4">
          <div>
            Hidden King Stats
            <div>Souls: {souls0}</div>
            <div>kills: {kills0}</div>
          </div>
          <div>
            <input
              id="username"
              type="text"
              value={matchId?.toString()}
              onChange={
                (e) => {
                  setWantedMatchId(Number.isNaN(parseInt(e.target.value)) ? 0 : parseInt(e.target.value))
                  setcurrFrame(0)
                }
              }
              placeholder="Enter text..."
            />
            <div className="flex justify-center">
              <input
                type="button"
                value="<<<"
                onClick={() => { setReplaySpeed(prev => Math.max(.5, prev - .5)) }}
              />
              <input
                type="button"
                value={!replayPlaying ? "||" : (replaySpeed) + "x"}
                onClick={() => setReplayPlaying((p) => !p)}
              />
              <input
                type="button"
                value=">>>"
                onClick={() => { setReplaySpeed(prev => Math.min(50, prev + .5)) }}
              />
            </div>
            <div>{formatTime(frameTick / 64)} / {formatTime(totalMatchTicks / 64)}</div>
            <input
              id="volume-slider"
              type="range"
              min={0}
              max={totalFrames}
              step={1}
              value={currFrame}
              onChange={(e) => setcurrFrame(Number(e.target.value))}
              className="w-full cursor-pointer accent-blue-600"
            />
          </div>

          <div>Archmother Stats
            <div>Souls: {souls1}</div>
            <div>kills: {kills1}</div>
          </div>
        </div>
        {error && <pre>Error: {error}</pre>}
        <MapView>
          <MapPoints points={players} />
          <MapPoints points={troopers} lift={20} />
          <MapPoints points={bosses} lift={20} />
        </MapView>
      </section>
      <section className="bg-[#0b0d12]">
        <KDBarChart allHeroStats={heroStats} />
      </section>

    </>
  );
}
