import { useEffect, useState } from "react";
import { query } from "./utils/db";
import DeathMap from "./components//DeathMap";
import ReplayMap from "./components/ReplayMap/replayMap";
import { Navbar } from "./components/Navbar";
import { Settings } from "./pages/settingsPage";
import { About } from "./pages/aboutPage";
import './index.css';
import { BrowserRouter, Routes, Route, Router } from 'react-router-dom';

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
