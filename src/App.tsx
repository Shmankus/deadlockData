import { useEffect, useState } from "react";
import { query } from "./db";
import DeathMap from "./DeathMap";
import ReplayMap from "./replayMap";
import { Navbar } from "./Navbar";
import { Settings } from "./settingsPage";
import { About } from "./aboutPage";
import './index.css';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, XAxis, YAxis, ResponsiveContainer, Tooltip } from 'recharts';
import { BrowserRouter, Routes, Route, Router } from 'react-router-dom';
// Adjust the relative path ('./assets/gloats/...' vs '../assets/gloats/...') to match your file location
const gloatModules = import.meta.glob<{ default: string }>(
  './assets/gloats/*.{png,jpg,jpeg,svg,webp,gif}',
  { eager: true }
);

// Creates a lookup map: { "filename": "resolved-url" }
const gloatImages: Record<string, string> = {};

for (const [path, module] of Object.entries(gloatModules)) {
  // Extracts "Abrams" from "./assets/gloats/Abrams.png"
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


/**************************************************
*
* MAIN ENTRY POINT
*
****************************************************/

export default function MatchesCountTest() {
  const [error, setError] = useState<string | null>(null);
  const [greeting, setGreeting] = useState<string>("Enter a Deadlock ID");
  const [wanted_id, setWantedID] = useState<number>(906921224);
  const [mapType, setMapType] = useState<string>("deaths");

  // any errors stops the page
  if (error) return <pre>Error: {error}</pre>;


  function Main() {
    return (
      <>
        <div className="justify-center">
          <input className=''
            id="username"
            type="text"
            value={wanted_id?.toString()}
            onChange={(e) => setWantedID(Number.isNaN(parseInt(e.target.value)) ? 0 : parseInt(e.target.value))}
            placeholder="Enter text..."
          />
          <div>Select A Map Type</div>
          <div className="flex justify-center">
            <input
              type="button"
              value="All Deaths Or Kills"
              onClick={() => { setMapType("deaths") }}
            />
            <input
              type="button"
              value="Replay (WIP)"
              onClick={() => { setMapType("replay") }}
            />
          </div>
          {mapType == "replay" && (<ReplayMap accountId={wanted_id} />)}
          {mapType == "deaths" && (<DeathMap accountId={wanted_id} />)}
          <h1></h1>
        </div>
      </>
    );
  }

  return (
    <>
      <BrowserRouter>
        <Navbar userName={greeting} />
        <Routes>
          <Route path="/" element={<Main />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/about" element={<About />} />
        </Routes>
      </BrowserRouter>
    </>
  );
}
