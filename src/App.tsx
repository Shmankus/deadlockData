import { useEffect, useState } from "react";
import { query } from "./db";
import DeathMap from "./DeathMap";
import ReplayMap from "./replayMap";
import './index.css'
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, XAxis, YAxis, ResponsiveContainer, Tooltip } from 'recharts';


// Adjust the relative path ('./assets/gloats/...' vs '../assets/gloats/...') to match your file location
const gloatModules = import.meta.glob<{ default: string }>(
  './assets/gloats/*.{png,jpg,jpeg,svg,webp,gif}',
  { eager: true }
);

// Creates a lookup map: { "filename": "resolved-url" }
const gloatImages: Record<string, string> = {};

for (const [path, module] of Object.entries(gloatModules)) {
  // Extracts "victory" from "./assets/gloats/victory.png"
  const fileName = path.split('/').pop()?.replace(/\.[^/.]+$/, '');
  if (fileName) {
    gloatImages[fileName] = module.default;
  }
}
interface HeroTickProps {
  x?: number;
  y?: number;
  payload?: {
    value: string;
  };
}



function CustomHeroTick({ x = 0, y = 0, payload }: HeroTickProps) {
  const heroName = payload?.value ?? "";
  const imageSrc = gloatImages[heroName]; // Dynamically picks the image for each hero

  return (
    <g transform={`translate(${x},${y})`}>
      {imageSrc ? (
        <image
          href={imageSrc}
          x={-25} // Centers a 24px wide image on the tick
          y={-10}   // Adds slight padding below the axis line
          width={50}
          height={50}
        />
      ) : (
        <text x={0} y={16} textAnchor="middle" fill="#666" fontSize={12}>
          {heroName}
        </text>
      )}
    </g>
  );
}

interface HeroStats {
  hero_id: number,
  name: String,
  total_kills: number,
  total_deaths: number
}



export function HeroList({ allHeroStats }: { allHeroStats: HeroStats[] }) {
  return (
    <div>
      {allHeroStats.map((hero) => (
        <p key={hero.hero_id}>
          {hero.name}: {hero.total_kills} kills
        </p>
      ))}
    </div>
  );
}

export function IndexLineChart({ allHeroStats }: { allHeroStats: HeroStats[] }) {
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

          <YAxis width={50} />
          <Tooltip />
          <Legend />
          <Bar dataKey="total_kills" fill="#00b4e1" radius={[10, 10, 0, 0]} />
          <Bar dataKey="total_deaths" fill="#d04500" radius={[10, 10, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}






/**************************************************

MAIN ENTRY POINT

****************************************************/

export default function MatchesCountTest() {
  const [error, setError] = useState<string | null>(null);
  const [greeting, setGreeting] = useState<string>("Enter a Deadlock ID");
  const [matchCount, setMatchCount] = useState<number | null>(null);
  const [totalWins, setTotalWins] = useState<number | null>(null);
  const [allHeroStats, setAllHeroStats] = useState<HeroStats[]>([]);
  const [wanted_id, setWantedID] = useState<number>(906921224);


  const [mapType, setMapType] = useState<string>("deaths");


  // parse total matches
  useEffect(() => {
    const controller = new AbortController();
    query<{ player_name: string }>(`SELECT DISTINCT player_name from players WHERE account_id = ${wanted_id}`, [], controller.signal)
      .then(({ rows }) => setGreeting("Welcome " + (rows[0]?.player_name ?? "") + "!"))
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
      });

    query<{ total: number }>(`SELECT COUNT(*) AS total FROM matches m JOIN players p ON m.match_id = p.match_id WHERE account_id = ${wanted_id}`, [], controller.signal)
      .then(({ rows }) => setMatchCount(rows[0]?.total ?? 0))
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
      });

    query<{ total: number }>(`SELECT COUNT(*) AS total FROM matches m JOIN players p ON m.match_id = p.match_id WHERE account_id = ${wanted_id} AND (p.team + 2) = m.winning_team_num `, [], controller.signal)
      .then(({ rows }) => setTotalWins(rows[0]?.total ?? 0))
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
      });

    query<HeroStats>(`SELECT
      p.hero_id,
      h.name        AS name,
      SUM(p.kills)  AS total_kills,
      SUM(p.deaths) AS total_deaths
      FROM players p
      LEFT JOIN hero_names h ON h.hero_id = p.hero_id
      WHERE p.account_id = ${wanted_id}
      GROUP BY p.hero_id, h.name
    ORDER BY total_kills DESC;`, [], controller.signal)
      .then(({ rows }) => {
        setAllHeroStats(rows as HeroStats[]);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
      });


    return () => controller.abort();
  }, [wanted_id]);

  // any errors stops the page
  if (error) return <pre>Error: {error}</pre>;

  return (



    <>
      <h1>{greeting}</h1>
      <input
        id="username"
        type="text"
        value={wanted_id?.toString()}
        onChange={(e) => setWantedID(Number.isNaN(parseInt(e.target.value)) ? 0 : parseInt(e.target.value))}
        placeholder="Enter text..."
      />
      {/* Play/Pause*/}


      <IndexLineChart allHeroStats={allHeroStats} />

      {/* <h1>Deadlock Stats</h1>


      {/* <DeathMap accountId={wanted_id} /> */}

      <div>Select A Map Type</div>

      <div className="flex justify-center">
        <input
          type="button"
          value="All Deaths"
          onClick={() => { setMapType("deaths") }}
        />
        <input
          type="button"
          value={"All Kils"}
          onClick={() => { setMapType("kills") }} // DOESNT HAVE MAP YET
        />
        <input
          type="button"
          value="Replay (WIP)"
          onClick={() => { setMapType("replay") }}
        />

      </div>


      {mapType == "replay" && (<ReplayMap />)}
      {mapType == "deaths" && (<DeathMap accountId={wanted_id} />)}


      <h1></h1>

    </>
  );
}
