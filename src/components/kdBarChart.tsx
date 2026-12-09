// True when both lists show the same players with the same kills and deaths,

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CustomHeroTick } from "../utils/gloatTicks";
import { memo } from "react";
import type { PlayerRow } from "../types/rowTypes";
// i.e. the chart would draw exactly the same bars.
type KDBarChartProps = { allHeroStats: PlayerRow[]; maxKillsDeaths: number, orientation?: "left" | "right", setTrackedPlayerId: (id: number) => void };

function sameKillsDeaths(a: KDBarChartProps, b: KDBarChartProps) {
  const x = a.allHeroStats, y = b.allHeroStats;
  return a.maxKillsDeaths === b.maxKillsDeaths && x.length === y.length && x.every((p, i) =>
    p.account_id === y[i].account_id && p.kills === y[i].kills && p.deaths === y[i].deaths);
}

// Kills and deaths per player at the current frame, one bar pair per hero.
// Declared outside ReplayMap so it isn't a new component (and remounted) every frame.
// memo + sameKillsDeaths: ReplayMap re-renders every frame, but the chart only
// re-renders when someone's kills or deaths change, not 8 times a second.
// maxKillsDeaths is the highest kills or deaths any player reaches in the match:
// the X (value) axis is fixed to it so the bars don't rescale as the match goes on.
export const KDBarChart = memo(function KDBarChart({ allHeroStats, maxKillsDeaths, orientation, setTrackedPlayerId }: KDBarChartProps) {
  return (
    <div style={{ width: "100%", height: "100%" }}>
      <ResponsiveContainer width="100%" height="100%">
        {/* layout="vertical" makes the bars run horizontally: heroes down the Y axis, counts along X */}
        <BarChart
          layout="vertical"
          data={allHeroStats}
          margin={{ top: 5, right: 16, left: 0, bottom: 5 }}
        >
    
          <YAxis
            type="category"
            dataKey="name"
            tick={<CustomHeroTick side={orientation} size={32} setTrackedPlayerId={setTrackedPlayerId} rows={allHeroStats} />}
            interval={0}
            width={44}
            orientation={orientation}
            reversed={orientation === "right"
              
              
            }
          />

          {/* "dataMax" fallback: until the match's max arrives, fit the bars on screen. */}
          <XAxis
            type="number"
            allowDecimals={false}
            domain={[0, maxKillsDeaths > 0 ? maxKillsDeaths : "dataMax"]}
            reversed={orientation === "right"}
          />
          <Tooltip />
          <Legend />
          {/* animation off: a kill shouldn't make every bar regrow */}
          <Bar dataKey="kills" name="Kills" fill="#00b4e1" radius={[0, 10, 10, 0]} isAnimationActive={false} />
          <Bar dataKey="deaths" name="Deaths" fill="#d04500" radius={[0, 10, 10, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}, sameKillsDeaths);