// A player's deaths or kills on the 3D map, coloured by the dead player's team
// (red = Hidden King, blue = Archmother). Click a point for who killed whom.

import { useEffect, useMemo, useState, useRef } from "react";
import { query } from "./db";
import MapPoints, { type MapPoint } from "./MapPoints";
import MapView from "./MapView";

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

// troopers are stored every 64 ticks (TICK_SAMPLING in scripts/addMatch.py)
const TROOPER_TICK_STEP = 64;

// $1 = account id. The WHERE clause is filled in per mode below.


export default function ReplayMap() {
  const [matchId, setWantedMatchId] = useState<number>(146574328)
  const [totalMatchTicks, setTotalMatchTicks] = useState<number>(0)
  const [currTick, setCurrTick] = useState<number>(0);
  const [replaySpeed, setReplaySpeed] = useState<number>(20); // real time speed is 125
  const [replayPlaying, setReplayPlaying] = useState<boolean>(true);
  const [loadingMap, setLoadingMap] = useState<boolean>(false);


  const [hiddenKingSouls, setHiddenKingSouls] = useState<number>(0);
  const [archmotherSouls, setArchmotherSouls] = useState<number>(0);



  useEffect(() => {
    if (!replayPlaying) return;
    const id = setInterval(() => setCurrTick((t) => t + 1), replaySpeed);
    return () => clearInterval(id);
  }, [replayPlaying, replaySpeed]);




  const [rows, setRows] = useState<PlayerRow[]>([]);
  const [trooperRows, setTrooperRows] = useState<TrooperRow[]>([]);
  const [bossRows, setBossRows] = useState<BossRow[]>([]);
  const [error, setError] = useState<string | null>(null);



  /***************************************************************************
  MATCH GENERAL INFO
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




  /***************************************************************************
    PLAYER INFO PER TICK
  ****************************************************************************/
  const PLAYER_SQL = `
  SELECT pt.tick, p.account_id, pt.hero_id, hn.name, p.player_name, p.team, pt.x, pt.y, pt.z, pt.souls, pt.gold_net_worth, pt.kills, pt.deaths, pt.assists, pt.hero_damage, pt.objective_damage, pt.denies, pt.has_rejuvenator
  FROM player_ticks pt
  JOIN players p
  ON p.match_id = pt.match_id
  AND p.account_id = pt.steam_id - 76561197960265728
  JOIN hero_names hn ON hn.hero_id = pt.hero_id
  WHERE pt.match_id = ?
  ORDER BY pt.tick, p.account_id;
`;

  useEffect(() => {
    const controller = new AbortController();
    query<PlayerRow>(PLAYER_SQL, [matchId], controller.signal)
      .then(({ rows }) => {
        setRows(rows);
        setError(null);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
      });
    return () => controller.abort();
  }, [matchId]);

  // One frame per tick, holding every player recorded at that tick. Not every
  // tick has all 12 players, so frames have to be split by tick, not by row count.
  const { frames, frameTicks } = useMemo(() => {
    const byTick = new Map<number, MapPoint[]>();
    for (const r of rows) {
      let frame = byTick.get(r.tick);
      if (!frame) byTick.set(r.tick, (frame = []));
      frame.push({
        id: r.account_id, // keeps a clicked player selected as frames change
        x: r.x,
        y: r.y,
        z: r.z,
        color: mapRangeToHex(r.hero_id, 1, 44, TEAM_COLORS_RANGE[r.team][0], TEAM_COLORS_RANGE[r.team][1]),
        radius: 50,
        type: "player",
        label: (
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
      });
    }
    // frameTicks[i] is the game tick that frames[i] shows.
    return { frames: [...byTick.values()], frameTicks: [...byTick.keys()] };
  }, [rows, matchId]);

  /***************************************************************************
    TROOPER INFO PER TICK
  ****************************************************************************/
  const TROOPER_SQL = `
  SELECT tick, entity_id, team_num, lane, trooper_type, x, y, z
  FROM troopers
  WHERE match_id = ?
  ORDER BY tick, entity_id;
`;

  useEffect(() => {
    const controller = new AbortController();
    query<TrooperRow>(TROOPER_SQL, [matchId], controller.signal)
      .then(({ rows }) => {
        setTrooperRows(rows);
        setError(null);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
      });
    return () => controller.abort();
  }, [matchId]);

  // Troopers by tick. They're only sampled every TROOPER_TICK_STEP ticks (1/s),
  // so each player frame shows the latest trooper sample at or before it.
  const trooperFrames = useMemo(() => {
    const byTick = new Map<number, MapPoint[]>();
    for (const t of trooperRows) {
      let f = byTick.get(t.tick);
      if (!f) byTick.set(t.tick, (f = []));
      f.push({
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
      });
    }
    return byTick;
  }, [trooperRows]);


  /***************************************************************************
    BOSS INFO PER TICK
  ****************************************************************************/
  const BOSS_SQL = `
  SELECT tick, entity_id, team_num, lane, health,objective_type, x, y, z                    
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

  // objective_events only has a row when something changes (all objectives at tick 0,
  // then health changes), so carry each objective's latest state forward to every frame.
  const bossFrames = useMemo<MapPoint[][]>(() => {
    const events = [...bossRows].sort((a, b) => a.tick - b.tick);
    const current = new Map<number, BossRow>(); // entity_id -> latest event so far
    const out: MapPoint[][] = [];
    let e = 0;
    for (const tick of frameTicks) {
      while (e < events.length && events[e].tick <= tick) {
        current.set(events[e].entity_id, events[e]);
        e++;
      }
      const points: MapPoint[] = [];
      for (const b of current.values()) {
        if (b.health <= 0) continue; // destroyed (the mid-boss comes back with a new event)
        points.push({
          id: b.entity_id,
          x: b.x, y: b.y, z: b.z,
          color: TEAM_COLORS[b.team_num - 2], // neutral mid-boss falls back to the default colour
          label: <>{b.objective_type}<br />lane {b.lane}<br />{b.health} / {b.max_health} hp</>,
          type: b.objective_type,
          radius: 100
        });
      }
      out.push(points);
    }
    return out;
  }, [bossRows, frameTicks]);



  // parse data to correct tick



  const teamSouls = useMemo<[number, number][]>(() => {
    const latest = new Map<number, { team: number; souls: number }>(); // account_id -> latest
    const out: [number, number][] = [];
    let i = 0;
    for (const tick of frameTicks) {
      while (i < rows.length && rows[i].tick <= tick) {
        const r = rows[i++];
        latest.set(r.account_id, { team: r.team, souls: r.gold_net_worth });
      }
      const sums: [number, number] = [0, 0];
      for (const p of latest.values()) sums[p.team] += p.souls;
      out.push(sums);
    }
    return out;
  }, [rows, frameTicks]);



  const teamKills = useMemo<[number, number][]>(() => {
    const latest = new Map<number, { team: number; kills: number }>(); // account_id -> latest
    const out: [number, number][] = [];
    let i = 0;
    for (const tick of frameTicks) {
      while (i < rows.length && rows[i].tick <= tick) {
        const r = rows[i++];
        latest.set(r.account_id, { team: r.team, kills: r.kills });
      }
      const sums: [number, number] = [0, 0];
      for (const p of latest.values()) sums[p.team] += p.kills;
      out.push(sums);
    }
    return out;
  }, [rows, frameTicks]);



  // Loop back to the start when the replay runs off either end. currTick counts
  // frames (8 game ticks each), so compare it with frames.length, not totalMatchTicks.
  useEffect(() => {
    if (currTick >= frames.length || currTick < 0) setCurrTick(0);
  }, [currTick, frames.length]);

  const frameIndex = frames.length ? currTick % frames.length : 0;
  const frame = frames[frameIndex] ?? [];
  const frameTick = frameTicks[frameIndex] ?? 0;
  const troopers = trooperFrames.get(frameTick - (frameTick % TROOPER_TICK_STEP)) ?? [];
  const bosses = bossFrames[frameIndex] ?? [];
  const [kills0, kills1] = teamKills[frameIndex] ?? [0, 0];
  const [souls0, souls1] = teamSouls[frameIndex] ?? [0, 0];


  return (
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
                setCurrTick(0)
              }
            }
            placeholder="Enter text..."
          />
          <div className="flex justify-center">
            <input
              type="button"
              value="<<<"
              onClick={() => { setCurrTick(prev => prev - (60 * 8)) }}
            />
            <input
              type="button"
              value={!replayPlaying ? "||" : ">|"}
              onClick={() => setReplayPlaying((p) => !p)}
            />
            <input
              type="button"
              value=">>>"
              onClick={() => { setCurrTick(prev => prev + (60 * 8)) }}
            />
          </div>
          <div>{formatTime(currTick / 8)} / {formatTime(totalMatchTicks / 64)}</div>
        </div>

        <div>Archmother Stats
          <div>Souls: {souls1}</div>
          <div>kills: {kills1}</div>
        </div>
      </div>
      {error && <pre>Error: {error}</pre>}



      <MapView>
        <MapPoints points={frame} />
        <MapPoints points={troopers} lift={20} />
        <MapPoints points={bosses} lift={20} />
      </MapView>
    </section>
  );
}
