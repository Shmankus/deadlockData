// True when both lists show the same players with the same kills and deaths,

import { Bar, BarChart, CartesianGrid, createHorizontalChart, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis, Line } from "recharts";
import { CustomHeroTick } from "../utils/gloatTicks";
import { memo } from "react";


// i.e. the chart would draw exactly the same bars.
import { useState } from "react";

type SoulsDataType = {
    timeStamp: number;
    hiddenKing: number;
    archMother: number;
};

const Typed = createHorizontalChart<SoulsDataType, number, number>()({
    XAxis,
    YAxis,
    Tooltip,
    Line,
});

// maxTick is the match length: the X axis always spans the whole match, so it
// doesn't rescale as the line grows. maxSouls is the highest souls either team
// reaches in the match, for the same reason on the Y axis.
function SoulsLineChart({ chartData, maxTick, maxSouls }: { chartData: SoulsDataType[]; maxTick: number; maxSouls: number }) {
    return (
        <div style={{ width: "100%", height: "400px" }}>
            <Typed.LineChart
                style={{ width: "100%", height: "100%", maxHeight: "70vh", aspectRatio: 1.618 }}
                responsive
                data={chartData}
                margin={{
                    top: 5,
                    right: 0,
                    left: 0,
                    bottom: 5,
                }}
            >
                <CartesianGrid />
                <Typed.XAxis
                    type="number"
                    dataKey="timeStamp"
                    domain={[0, maxTick]}
                />
                {/* Both teams start at 3600 souls. The top is the highest souls either
                team reaches in the match, rounded up to the next 10k so the top
                tick is a clean number. allowDataOverflow keeps Recharts from
                rounding the bottom of the axis down to 0. */}
                <Typed.YAxis
                    width="auto"
                    type="number"
                    domain={[3600, Math.max(3600, Math.ceil(maxSouls / 10000) * 10000)]}
                    allowDataOverflow
                />
                <Tooltip />
                <Legend />
                <Typed.Line stroke="#ff5722" dataKey="hiddenKing" dot={false} isAnimationActive={false} />
                <Typed.Line stroke="#2196f3" dataKey="archMother" dot={false} isAnimationActive={false} />
            </Typed.LineChart>
        </div>
    );
}

export default memo(SoulsLineChart);