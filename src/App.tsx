import { useEffect, useState } from "react";
import { query } from "./utils/db";
import DeathMap from "./components//DeathMap";
import ReplayMap from "./components/ReplayMap/replayMap";
import { Navbar } from "./components/Navbar";
import { Settings } from "./pages/settingsPage";
import { About } from "./pages/aboutPage";
import './index.css';
import { BrowserRouter, Routes, Route, Router } from 'react-router-dom';
import { getUsernameFromID } from "./utils/queries";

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
  getUsernameFromID(deadlockID).then((name) => {
    setGreeting(name);
  }).catch((err) => {
    setError(err instanceof Error ? err.message : String(err));
  });

  // any errors stops the page
  if (error) return <pre>Error: {error}</pre>;


  function Main() {
    return (
      <>
        <div className="justify-center">
         
          {/* <div>Select A Map Type</div> */}
          <div className="flex justify-center">
            {/* <input
              type="button"
              value="All Deaths Or Kills"
              onClick={() => { setMapType("deaths") }}
            /> */}
            {/* <input
              type="button"
              value="Replay (WIP)"
              onClick={() => { setMapType("replay") }}
            /> */}
          </div>
          {mapType == "replay" && (<ReplayMap accountId={deadlockID} />)}
          {mapType == "deaths" && (<DeathMap accountId={deadlockID} />)}
          <h1></h1>
        </div>
      </>
    );
  }

  return (
    <>
      <BrowserRouter>
        <Navbar userName={greeting} setDeadlockID={setDeadlockID} deadlockID={deadlockID} />
        <Routes>
          <Route path="/" element={<Main />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/about" element={<About />} />
        </Routes>
      </BrowserRouter>
    </>
  );
}
