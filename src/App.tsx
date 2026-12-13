import { useEffect, useState, useCallback } from "react";
import { query } from "./utils/db";
import DeathMap from "./components//DeathMap";
import ReplayMap from "./components/ReplayMap/replayMap";
import { Navbar } from "./components/Navbar";
import { Settings } from "./pages/settingsPage";
import { About } from "./pages/aboutPage";
import './index.css';
import { BrowserRouter, Routes, Route, Router } from 'react-router-dom';
import { getAllHeroNames, getUsernameFromID } from "./utils/queries";

/**************************************************
*
* MAIN ENTRY POINT
*
****************************************************/

export default function MatchesCountTest() {
  const [error, setError] = useState<string | null>(null);
  const [greeting, setGreeting] = useState<string>("Unknown");
  const [deadlockID, setDeadlockID] = useState<number>(906921224);
  const [mapType, setMapType] = useState<string>("replay");

  


  // Fetch the username for the given account ID and set it as the greeting
  useEffect(() => {
    getUsernameFromID(deadlockID).then((name) => {
      setGreeting(name);
    }).catch((err) => {
      setError(err instanceof Error ? err.message : String(err));
    });
  }, [deadlockID]);

  const [allHeroNames, setAllHeroNames] = useState<string[]>([]);

  useEffect(() => {
    getAllHeroNames().then((rows) => {
      setAllHeroNames(rows);
    }).catch((err) => {
      setError(err instanceof Error ? err.message : String(err));
    });
  }, []);

  // any errors stops the page
  if (error) return <pre>Error: {error}</pre>;


  function Main() {
    return (
      <div className="h-full min-h-0">

        {mapType == "replay" && (<ReplayMap accountId={deadlockID} allHeroNames={allHeroNames} />)}
        {mapType == "deaths" && (<DeathMap accountId={deadlockID} />)}
      </div>
    );
  }

  return (
    <BrowserRouter>
      <div className="h-dvh flex flex-col overflow-hidden">
        <Navbar userName={greeting} setDeadlockID={setDeadlockID} deadlockID={deadlockID} />
        <main className="flex-1 min-h-0">
          <Routes>
            <Route path="/" element={<Main />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/about" element={<About />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}

