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

const TEAM_COLORS: Record<number, string> = { 0: "#d7191c", 1: "#82dcff" };

// $1 = account id. The WHERE clause is filled in per mode below.


export default function ReplayMap({ matchId }: { matchId: number }) {


  const [currTick, setCurrTick] = useState<number>(0);
  const [replaySpeed, setReplaySpeed] = useState<number>(20); // base speed is 125
  const [replayPlaying, setReplayPlaying] = useState<boolean>(true)


  useEffect(() => {
    if (!replayPlaying) return;
    const id = setInterval(() => setCurrTick((t) => t + 1), replaySpeed);
    return () => clearInterval(id);
  }, [replayPlaying, replaySpeed]);




  const [rows, setRows] = useState<PlayerRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  const DEATHS_SQL = `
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
    query<PlayerRow>(DEATHS_SQL, [matchId], controller.signal)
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
  const frames = useMemo<MapPoint[][]>(() => {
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
    return [...byTick.values()];
  }, [rows, matchId]);

  const frame = frames.length ? frames[currTick % frames.length] : [];


  return (
    <section>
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
      </MapView>
    </section>
  );
}
