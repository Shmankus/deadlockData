// A player's deaths or kills on the 3D map, coloured by the dead player's team
// (red = Hidden King, blue = Archmother). Click a point for who killed whom.

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { query } from "../utils/db";
import { mapRangeToHex, formatTime } from "../utils/formatting";
import MapPoints, { type MapPoint } from "./MapPoints";
import MapView from "./MapView";

import type { PlayerRow, TrooperRow, BossRow } from "../types/rowTypes";
import { KDBarChart } from "./kdBarChart";
import SoulsLineChart from "./soulsLineChart";
import Slider from '@mui/material/Slider';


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

// Game seconds between points on the souls line chart.
const SOULS_CHART_INTERVAL_SECONDS = 5;
// Real-time milliseconds between souls line chart updates during playback.
const SOULS_CHART_REFRESH_MS = 5000;
// Loads about 1 minute of gameplay per sql chunk pulled
const CHUNK_TICKS = 64 * 60;

export default function ReplayMap({ accountId }: { accountId: number }) {
  const [matchId, setWantedMatchId] = useState<number>(0) // test 142137546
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

  // The souls chart shows the match up to soulsChartTick, which catches up to the
  // replay clock every SOULS_CHART_REFRESH_MS of real time instead of every frame.
  const [soulsChartTick, setSoulsChartTick] = useState(0);
  const frameTickRef = useRef(frameTick);
  useEffect(() => {
    frameTickRef.current = frameTick;
    // Jumping back (scrubbing, looping, a new match) updates the chart right away,
    // so it never shows souls from past the replay clock.
    if (frameTick < soulsChartTick) setSoulsChartTick(frameTick);
  }, [frameTick, soulsChartTick]);
  useEffect(() => {
    const id = setInterval(() => setSoulsChartTick(frameTickRef.current), SOULS_CHART_REFRESH_MS);
    return () => clearInterval(id);
  }, []);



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

  // Chart Y axis tops for the whole match, so the charts are fixed from the start
  // instead of growing as playback goes on. Asked of the database because player
  // rows load a minute at a time.
  // max_souls: highest souls either team reaches. Sums each player's highest net
  //   worth per team, which can only be at or slightly above the real team peak.
  // max_kd: highest kills or deaths any one player ends up with.
  const [maxTeamSouls, setMaxTeamSouls] = useState(0);
  const [maxKillsDeaths, setMaxKillsDeaths] = useState(0);
  const MATCH_MAXES_SQL = `
    SELECT
      (SELECT MAX(team_souls) FROM (
        SELECT p.team, SUM(pm.max_nw) AS team_souls
        FROM (
          SELECT steam_id, MAX(gold_net_worth) AS max_nw
          FROM player_ticks WHERE match_id = $1 GROUP BY steam_id
        ) pm
        JOIN players p ON p.match_id = $1 AND p.account_id = pm.steam_id - 76561197960265728
        GROUP BY p.team
      )) AS max_souls,
      (SELECT GREATEST(MAX(kills), MAX(deaths)) FROM player_ticks WHERE match_id = $1) AS max_kd;
  `;
  useEffect(() => {
    const controller = new AbortController();
    query<{ max_souls: number | null; max_kd: number | null }>(MATCH_MAXES_SQL, [matchId], controller.signal)
      .then(({ rows }) => {
        setMaxTeamSouls(Number(rows[0]?.max_souls ?? 0));
        setMaxKillsDeaths(Number(rows[0]?.max_kd ?? 0));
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

  // Souls per team for the line chart. Memoized so the chart only re-renders when
  // teamTotals changes, not on every playback frame.
  // One point every SOULS_CHART_INTERVAL_SECONDS: teamTotals has one entry per
  // frame (8 ticks), so keep every (64 * seconds / 8)th entry.
  const soulsChartData = useMemo(() => {
    const framesPerPoint = (64 * SOULS_CHART_INTERVAL_SECONDS) / PLAYER_TICK_STEP;
    const out: { timeStamp: number; hiddenKing: number; archMother: number }[] = [];
    for (let i = 0; i < teamTotals.length; i += framesPerPoint) {
      out.push({
        timeStamp: i * PLAYER_TICK_STEP,
        hiddenKing: teamTotals[i].souls[0],
        archMother: teamTotals[i].souls[1],
      });
    }
    return out;
  }, [teamTotals]);

  // The points up to soulsChartTick (soulsChartData is in tick order).
  const visibleSoulsChartData = useMemo(() => {
    const ticksPerPoint = 64 * SOULS_CHART_INTERVAL_SECONDS;
    return soulsChartData.slice(0, Math.floor(soulsChartTick / ticksPerPoint) + 1);
  }, [soulsChartData, soulsChartTick]);

  // Past the loaded rows, keep showing the last known totals.
  const totals = teamTotals[Math.min(frameTick / PLAYER_TICK_STEP, teamTotals.length - 1)];
  const [kills0, kills1] = totals?.kills ?? [0, 0]; // total kills per team (hiddenking , archmother)
  const [souls0, souls1] = totals?.souls ?? [0, 0]; // total souls per team (hiddenking , archmother)


  /***************************************************************************
  PLAYER INFO PER TICK
  ****************************************************************************/

  // Load player rows chunk by chunk: the first chunk when the match changes, then
  // the next one whenever playback is within half a minute of the end of what's
  // loaded. Scrubbing past the loaded part fetches everything up to a minute past
  // the replay clock in one request, instead of one minute at a time. Rows stay
  // contiguous from tick 0 because team totals and the K/D chart carry each
  // player's latest values forward.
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
    const to = Math.max(from, frameTickRef.current) + CHUNK_TICKS;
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


  interface DeathTick {
    tick: number;
  }
  const [deathTicks, setDeathTicks] = useState<DeathTick[]>([]);

  const DEATH_TICKS_SQL = `SELECT tick
           FROM (
               SELECT t.*,
                      LAG(deaths, 1, 0) OVER (PARTITION BY match_id, steam_id ORDER BY tick) AS prev_val
               FROM player_ticks t
           ) x
           WHERE deaths > prev_val
             AND match_id = ?
             AND steam_id = ? + 76561197960265728;`;

  useEffect(() => {
    const controller = new AbortController();
    query<DeathTick>(DEATH_TICKS_SQL, [matchId, accountId], controller.signal)
      .then(({ rows }) => {
        setDeathTicks(rows);
        setError(null);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
      });
    return () => controller.abort();
  }, [matchId, accountId]);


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
    // Same as players: scrubbing ahead loads up to a minute past the clock in one go.
    const to = Math.max(from, frameTickRef.current) + CHUNK_TICKS;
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
   * CURRENT KILLS AND DEATHS PER CHARACTER IN GAME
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

  const marks = deathTicks.map(({ tick }: { tick: number }) => ({
    value: tick / 8,
    label: "X",
  }));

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
            <Slider
              min={0}
              max={totalFrames}
              value={currFrame}
              onChange={(_, newValue) => setcurrFrame(newValue as number)}
              marks={marks}
              valueLabelDisplay="auto"
              valueLabelFormat={(val) => new Date(val).toLocaleTimeString()}
              sx={{
                // Unselected mark dots (on the inactive rail)
                '& .MuiSlider-mark': {
                  backgroundColor: '#9e9e9e',
                  height: 8,
                  width: 2,
                },
                // Active mark dots (on the filled track)
                '& .MuiSlider-markActive': {
                  backgroundColor: '#ffffff',
                  opacity: 1,
                },
                // Mark text labels
                '& .MuiSlider-markLabel': {
                  color: '#757575',
                },
                // Active mark text labels (marks <= current slider value)
                '& .MuiSlider-markLabelActive': {
                  color: '#d21919',
                  fontWeight: 'bold',
                },
              }}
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
        <KDBarChart allHeroStats={heroStats} maxKillsDeaths={maxKillsDeaths} />
        <SoulsLineChart chartData={visibleSoulsChartData} maxTick={totalMatchTicks} maxSouls={maxTeamSouls} />
      </section>

    </>
  );
}
