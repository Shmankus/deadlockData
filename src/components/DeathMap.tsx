// A player's deaths or kills on the 3D map, coloured by the dead player's team
// (red = Hidden King, blue = Archmother). Click a point for who killed whom.

import { useEffect, useMemo, useState } from "react";
import { query } from "../utils/db";
import MapPoints, { type MapPoint } from "../components/MapPoints";
import MapView from "./MapView";

interface DeathRow {
  death_pos_x: number;
  death_pos_y: number;
  death_pos_z: number;
  match_id: number;
  time: string;
  team: number;
  victim_name: string | null;
  victim_hero: string | null;
  killer_name: string | null;
  killer_hero: string | null;
  start_time: number;
}

const TEAM_COLORS: Record<number, string> = { 0: "#d7191c", 1: "#82dcff" };

// $1 = account id. The WHERE clause is filled in per mode below.
const DEATHS_SQL = `
  SELECT d.death_pos_x, d.death_pos_y, d.death_pos_z, d.match_id,
         printf('%d:%02d', d.game_time_s // 60, d.game_time_s % 60) AS time,
         p.team,
         p.player_name  AS victim_name,
         coalesce(h.name, 'hero ' || d.hero_id) AS victim_hero,
         kp.player_name AS killer_name,
         k.name         AS killer_hero,
         m.start_time
  FROM player_deaths d
  LEFT JOIN hero_names h ON h.hero_id = d.hero_id
  LEFT JOIN hero_names k ON k.hero_id = d.killer_hero_id
  JOIN players p  ON p.match_id  = d.match_id AND p.account_id  = d.account_id
  JOIN players kp ON kp.match_id = d.match_id AND kp.account_id = d.killer_account_id
  JOIN matches m  ON m.match_id  = d.match_id
  WHERE `;
const WHERE = {
  deaths: "d.account_id = $1",
  kills: "d.killer_account_id = $1",
};

type Mode = keyof typeof WHERE;

export default function DeathMap({ deadlockID }: { deadlockID: number }) {
  const [mode, setMode] = useState<Mode>("deaths");
  const [rows, setRows] = useState<DeathRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    query<DeathRow>("deaths_kills",DEATHS_SQL + WHERE[mode], [deadlockID], controller.signal)
      .then(({ rows }) => {
        setRows(rows);
        setError(null);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
      });
    return () => controller.abort();
  }, [deadlockID, mode]);

  const points = useMemo<MapPoint[]>(
    () =>
      rows.map((r) => ({
        x: r.death_pos_x,
        y: r.death_pos_y,
        z: r.death_pos_z,
        radius: 50,
        type: "player",
        color: TEAM_COLORS[r.team],
        label: (
          <>
            {r.killer_name} ({r.killer_hero}) killed {r.victim_name} ({r.victim_hero})
            <br />
            match {r.match_id} at {r.time},{" "}
            {new Date(r.start_time * 1000).toLocaleString("en-US", { timeZone: "America/New_York" })}
          </>
        ),
      })),
    [rows],
  );

  return (
    <section className="h-full">
      <div className="bg-[#0b0d12]">
        <select value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
          <option value="deaths">Deaths</option>
          <option value="kills">Kills</option>
        </select>{" "}
        on the map ({rows.length})
      </div>
      {error && <pre>Error: {error}</pre>}
      <MapView>
        <MapPoints points={points} />
      </MapView>
    </section>
  );
}
