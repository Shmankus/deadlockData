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

const TEAM_COLORS: Record<number, string> = { 0: "#d7191c", 1: "#82dcff" };

// troopers are stored every 64 ticks (TICK_SAMPLING in scripts/addMatch.py)
const TROOPER_TICK_STEP = 64;

// $1 = account id. The WHERE clause is filled in per mode below.


export default function ReplayMap() {
  const [matchId, setWantedMatchId] = useState<number>(146574328)
  const [currTick, setCurrTick] = useState<number>(0);
  const [replaySpeed, setReplaySpeed] = useState<number>(20); // base speed is 125
  const [replayPlaying, setReplayPlaying] = useState<boolean>(true);
  const [loadingMap,setLoadingMap] = useState<boolean>(false);

  useEffect(() => {
    if (!replayPlaying) return;
    const id = setInterval(() => setCurrTick((t) => t + 1), replaySpeed);
    return () => clearInterval(id);
  }, [replayPlaying, replaySpeed]);




  const [rows, setRows] = useState<PlayerRow[]>([]);
  const [trooperRows, setTrooperRows] = useState<TrooperRow[]>([]);
  const [bossRows, setBossRows] = useState<BossRow[]>([]);
  const [error, setError] = useState<string | null>(null);


  // player query
  const PLAYER_SQL = `
  SELECT pt.tick, p.account_id, pt.hero_id, hn.name, p.player_name, p.team, pt.x, pt.y, pt.z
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

  // trooper query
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

  // Boss query
  const BOSS_SQL = `
  SELECT tick, entity_id, team_num, lane, objective_type, x, y, z                    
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
        color: TEAM_COLORS[r.team],
        radius: 50,
        type: "player",
        label: (
          <>
            match {matchId}
            <br />
            hero {r.name}
            <br />
            player {r.player_name}
          </>
        ),
      });
    }
    // frameTicks[i] is the game tick that frames[i] shows.
    return { frames: [...byTick.values()], frameTicks: [...byTick.keys()] };
  }, [rows, matchId]);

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



  const frameIndex = frames.length ? currTick % frames.length : 0;
  const frame = frames[frameIndex] ?? [];
  const frameTick = frameTicks[frameIndex] ?? 0;
  const troopers = trooperFrames.get(frameTick - (frameTick % TROOPER_TICK_STEP)) ?? [];
  const bosses = bossFrames[frameIndex] ?? [];




  return (
    <section className = "bg-[#0b0d12]">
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
          onClick={() => { console.log("hi") }}
        />
        <input
          type="button"
          value={!replayPlaying ? "||" : ">|"}
          onClick={() => setReplayPlaying((p) => !p)}
        />
        <input
          type="button"
          value=">>>"
          onClick={() => { console.log("hi") }}
        />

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
