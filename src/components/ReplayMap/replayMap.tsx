// A player's deaths or kills on the 3D map, coloured by the dead player's team
// (red = Hidden King, blue = Archmother). Click a point for who killed whom.

import { useEffect, useMemo, useRef, useState } from "react";

// visuals
import { KDBarChart } from ".././kdBarChart";
import SoulsLineChart from ".././soulsLineChart";
import Slider from '@mui/material/Slider';
import MapPoints, { type MapPoint } from ".././MapPoints";
import MapView from ".././MapView";
import MatchSelector from "./matchSelector";

//types 
import * as C from "./replayConstants";
import type { PlayerRow, TrooperRow, BossRow } from "../../types/rowTypes";

// hooks
import { usePlayerDeathTicks, usePlayerTickStats } from "./usePlayerTickStats";
import { useTrooperTickStats } from "./useTrooperTickStats";
import { useBossTickStats } from "./useBossTickStats";
import { useGeneralMatchInfo, useHighestKillGame } from "./useGeneralMatchInfo";

// utils
import { mapRangeToHex, formatTime, gloatImages } from "../../utils/formatting";

const TEAM_COLORS: Record<number, string> = { 0: "#d7191c", 1: "#82dcff" };
const TEAM_COLORS_RANGE: Record<number, string[]> = { 0: ["#ffd517", "#d7191c"], 1: ["#995aff", "#82ffc9"] };

// Creates each player point
function playerPoint(r: PlayerRow): MapPoint {
  return {
    id: r.account_id, // keeps a clicked player selected as frames change
    x: r.x,
    y: r.y,
    z: r.z,
    color: mapRangeToHex(r.hero_id, 1, 44, TEAM_COLORS_RANGE[r.team][0], TEAM_COLORS_RANGE[r.team][1]),
    radius: 50,
    type: "player",
    imageUrl: gloatImages[r.name],
    // TODO: add a tooltip with the player's name and hero's nam
   

    label: () => (
      <>
        {r.name} Played by {r.player_name}
        <br />
        Souls: {r.gold_net_worth}
        <br />
        KDA: {r.kills} / {r.deaths} / {r.assists}
        <br />
        Hero Damage: {r.hero_damage} Obj Damage: {r.objective_damage}
        <br />
        rejuv?: {r.has_rejuvenator == true ? "yes" : "No"}

      </>
    ),
  };
}

function trooperPoint(t: TrooperRow): MapPoint {
  return {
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
  };
}




export default function ReplayMap({ accountId, allHeroNames }: { accountId: number, allHeroNames: string[] }) {

  // UI toggles
  const [selectingMatch, setSelectingMatch] = useState<boolean>(false);
  const [showHeroSprites , setShowHeroSprites]  = useState<boolean>(true);






  // match and replay states
  const [matchId, setWantedMatchId] = useState<number>(0) // test 142137546
  const [totalMatchTicks, setTotalMatchTicks] = useState<number>(0)
  const [currFrame, setcurrFrame] = useState<number>(0);
  const [replaySpeed, setReplaySpeed] = useState<number>(6); // real time delay is 125
  const [replayPlaying, setReplayPlaying] = useState<boolean>(true);


  // used for chunking of sql rows
  const [loadedPlayers, setLoadedPlayers] = useState({ matchId, until: 0 });
  const [loadedTroopers, setLoadedTroopers] = useState({ matchId, until: 0 });

  // data states
  const [playerRows, setPlayerRows] = useState<PlayerRow[]>([]);
  const [deathTicks, setDeathTicks] = useState<number[]>([]);

  const [trooperRows, setTrooperRows] = useState<TrooperRow[]>([]);

  const [bossRows, setBossRows] = useState<BossRow[]>([]);

  // max values for charts
  const [maxTeamSouls, setMaxTeamSouls] = useState(0); // highest souls either team reaches
  const [maxKillsDeaths, setMaxKillsDeaths] = useState(0); // either kills or deaths max


  // performance helpers

  // How far into the match (in ticks) the souls chart draws. A slower copy of frameTick: it only catches up every SOULS_CHART_REFRESH_MS, so the chart re-renders every
  const [soulsChartTick, setSoulsChartTick] = useState(0);

  // if error with sql or fetch
  const [error, setError] = useState<string | null>(null);

  // Replay clock: based on 125 as real time delay with a speed multiplier. 8 game ticks per second, so 1 frame = 8 ticks.
  useEffect(() => {
    if (!replayPlaying) return;
    const id = setInterval(() => setcurrFrame((t) => t + 1), 125 / replaySpeed);
    return () => clearInterval(id);
  }, [replayPlaying, replaySpeed]);


  // Frames in the whole match. Until the match length is known, stay on frame 0.
  const totalFrames =
    totalMatchTicks > 0 ? Math.floor(totalMatchTicks / C.PLAYER_TICK_STEP) + 1 : 1;

  // Loop back to the start when the replay runs off either end.
  useEffect(() => {
    if (currFrame >= totalFrames || currFrame < 0) setcurrFrame(0);
  }, [currFrame, totalFrames]);

  // listener for when match id changes, the curr frame gets reset to beginning
  useEffect(() => {
    setcurrFrame(0)
  }, [matchId]);

  const frameTick = Math.max(0, currFrame) * C.PLAYER_TICK_STEP; // based on player tick step since its 8 ticks per second

  // The souls chart shows the match up to soulsChartTick, which catches up to the
  // replay clock every SOULS_CHART_REFRESH_MS of real time instead of every frame.
  const frameTickRef = useRef(frameTick);
  useEffect(() => {
    frameTickRef.current = frameTick;
    // Jumping back (scrubbing, looping, a new match) updates the chart right away,
    // so it never shows souls from past the replay clock.
    if (frameTick < soulsChartTick) setSoulsChartTick(frameTick);
  }, [frameTick, soulsChartTick]);
  useEffect(() => {
    const id = setInterval(() => setSoulsChartTick(frameTickRef.current), C.SOULS_CHART_REFRESH_MS);
    return () => clearInterval(id);
  }, []);



  /***************************************************************************
  *
  *   MATCH GENERAL INFO (Not tick based)
  * 
  ****************************************************************************/


  useGeneralMatchInfo(matchId, setTotalMatchTicks, setMaxTeamSouls, setMaxKillsDeaths, setWantedMatchId, setError);
  useHighestKillGame(accountId, setWantedMatchId, setError);

  /***************************************************************************
   * 
   * PER TEAM INFO PER FRAME
   * 
  ****************************************************************************/

  // Team souls and kills for every frame up to the last loaded player row, indexed
  // by frame number (tick / 8). Players are missing from some ticks, so each
  // player's latest value is carried forward instead of summing only the rows present.
  const teamTotals = useMemo(() => {
    const latest = new Map<number, PlayerRow>(); // account_id -> latest row
    const out: { souls: [number, number]; kills: [number, number] }[] = [];
    const lastTick = playerRows.length ? playerRows[playerRows.length - 1].tick : -1;
    let i = 0;
    for (let tick = 0; tick <= lastTick; tick += C.PLAYER_TICK_STEP) {
      while (i < playerRows.length && playerRows[i].tick <= tick) {
        latest.set(playerRows[i].account_id, playerRows[i]);
        i++;
      }
      const souls: [number, number] = [0, 0];
      const kills: [number, number] = [0, 0];
      for (const r of latest.values()) {
        souls[r.team] += r.gold_net_worth;
        kills[r.team] += r.kills;
      }
      out.push({ souls, kills });
    }

    return out;
  }, [playerRows]);

  // Souls per team for the line chart. Memoized so the chart only re-renders when
  // teamTotals changes, not on every playback frame.
  // One point every SOULS_CHART_INTERVAL_SECONDS: teamTotals has one entry per
  // frame (8 ticks), so keep every (64 * seconds / 8)th entry.
  const soulsChartData = useMemo(() => {
    const framesPerPoint = (64 * C.SOULS_CHART_INTERVAL_SECONDS) / C.PLAYER_TICK_STEP;
    const out: { timeStamp: number; hiddenKing: number; archMother: number }[] = [];
    for (let i = 0; i < teamTotals.length; i += framesPerPoint) {
      out.push({
        timeStamp: i * C.PLAYER_TICK_STEP,
        hiddenKing: teamTotals[i].souls[0],
        archMother: teamTotals[i].souls[1],
      });
    }
    return out;
  }, [teamTotals]);

  // The points up to soulsChartTick (soulsChartData is in tick order).
  const visibleSoulsChartData = useMemo(() => {
    const ticksPerPoint = 64 * C.SOULS_CHART_INTERVAL_SECONDS;
    return soulsChartData.slice(0, Math.floor(soulsChartTick / ticksPerPoint) + 1);
  }, [soulsChartData, soulsChartTick]);

  // Past the loaded rows, keep showing the last known totals.
  const totals = teamTotals[Math.min(frameTick / C.PLAYER_TICK_STEP, teamTotals.length - 1)];
  const [kills0, kills1] = totals?.kills ?? [0, 0]; // total kills per team (hiddenking , archmother)
  const [souls0, souls1] = totals?.souls ?? [0, 0]; // total souls per team (hiddenking , archmother)


  /***************************************************************************
  PLAYER INFO PER TICK
  ****************************************************************************/

  // Load player rows chunk by chunk: the first chunk when the match changes, then
  // the next one whenever playback is within half a minute of the end of what's
  // loaded. Scrubbing past the loaded part fetches everything up to a minute past
  // the replay clock in one request, instead of one minute at a time. Rows stay
  // contiguous from tick 0 because team totals and the K/D chart carry each
  // player's latest values forward.

  usePlayerTickStats(loadedPlayers, matchId, frameTick, totalMatchTicks, frameTickRef, setPlayerRows, setLoadedPlayers, setError);
  // Where each tick's player rows sit in `playerRows`: tick -> [first row, last row + 1].
  // Not every tick has all 12 players, so this goes by where the tick changes.
  // Rebuilt only when a player chunk arrives.
  const playerRanges = useMemo(() => {
    const ranges = new Map<number, [number, number]>();
    playerRows.forEach((r, i) => {
      const range = ranges.get(r.tick);
      if (range) range[1] = i + 1;
      else ranges.set(r.tick, [i, i + 1]);
    });
    return ranges;
  }, [playerRows]);

  // Players at the tick on screen; none if that part of the match isn't loaded yet.
  const players = useMemo(() => {
    const range = playerRanges.get(frameTick);
    return range ? playerRows.slice(range[0], range[1]).map(playerPoint) : [];
  }, [playerRows, playerRanges, frameTick]);


  usePlayerDeathTicks(matchId, accountId, setDeathTicks, setError);

  /***************************************************************************
  * 
  *  TROOPER INFO PER FRAME
  * 
  ****************************************************************************/


  useTrooperTickStats(loadedTroopers, matchId, frameTick, totalMatchTicks, frameTickRef, trooperRows, setTrooperRows, setLoadedTroopers, setError);
  // Where each trooper sample (one tick, every 64 ticks) sits in trooperRows:
  // tick -> [first row, last row + 1]. Rebuilt only when a trooper chunk arrives.
  const trooperRanges = useMemo(() => {
    const ranges = new Map<number, [number, number]>();
    trooperRows.forEach((t, i) => {
      const r = ranges.get(t.tick);
      if (r) r[1] = i + 1;
      else ranges.set(t.tick, [i, i + 1]);
    });
    return ranges;
  }, [trooperRows]);

  // Troopers are only recorded every 64 ticks, so show the latest sample at or
  // before the frame on screen.
  const trooperTick = frameTick - (frameTick % C.TROOPER_TICK_STEP);
  const troopers = useMemo(() => {
    const r = trooperRanges.get(trooperTick);
    return r ? trooperRows.slice(r[0], r[1]).map(trooperPoint) : [];
  }, [trooperRows, trooperRanges, trooperTick]);



  /***************************************************************************
* 
*  BOSS INFO PER FRAME
* 
****************************************************************************/
  useBossTickStats(matchId, setBossRows, setError);

  // Each objective as of its latest event at or before this frame; destroyed ones
  // (health 0) are left out. The mid-boss comes back with a new event.
  const bosses = useMemo(() => {
    const current = new Map<number, BossRow>(); // entity_id -> latest event so far
    for (const e of bossRows) {
      if (e.tick > frameTick) break;
      current.set(e.entity_id, e);
    }
    const points: MapPoint[] = [];
    for (const b of current.values()) {
      if (b.health <= 0) continue;
      points.push({
        id: b.entity_id,
        x: b.x, y: b.y, z: b.z,
        color: TEAM_COLORS[b.team_num - 2], // neutral mid-boss falls back to the default colour
        label: () => <>{b.objective_type}<br />lane {b.lane}<br />{b.health} / {b.max_health} hp</>,
        type: b.objective_type,
        radius: 100,
      });
      
    }
    return points;
  }, [bossRows, frameTick]);

  /***************************************************************************
   * 
   * CURRENT KILLS AND DEATHS PER CHARACTER IN GAME
   * 
  ***************************************************************************/

  // Each player's latest row at or before this frame. Players are missing from
  // some ticks, so this looks back until it has all 12; otherwise their bars
  // would drop out and come back during playback.
  const heroStats = useMemo(() => {
    const latest = new Map<number, PlayerRow>(); // account_id -> latest row
    for (let t = frameTick; t >= 0 && latest.size < 12; t -= C.PLAYER_TICK_STEP) {
      const range = playerRanges.get(t);
      if (!range) continue;
      for (let i = range[0]; i < range[1]; i++) {
        if (!latest.has(playerRows[i].account_id)) latest.set(playerRows[i].account_id, playerRows[i]);
      }
    }
    // Hidden King first, then Archmother
    return [...latest.values()].sort((a, b) => a.team - b.team || a.hero_id - b.hero_id);
  }, [playerRows, playerRanges, frameTick]);

  const marks = deathTicks.map((tick) => ({
    value: tick / 8,
    label: "X",
  }));


  const [trackedPlayerId, setTrackedPlayerId] = useState<number>(accountId);

  return (
    <div className="flex flex-row h-screen">



      {selectingMatch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => setSelectingMatch(false)} // Optional: close when clicking outside
        >
          <div
            className="flex flex-col w-[80dvw] h-[80dvh] bg-black rounded-lg overflow-auto p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()} // Prevents clicks inside from closing the modal
          >
            <button onClick={() => setSelectingMatch(false)} type="button" className="flex justify-end bg-transparent border-0 p-0 text-inherit cursor-pointer hover:underline">
              ✖
            </button>
            <MatchSelector
              accountId={accountId}
              setWantedMatchId={setWantedMatchId}
              selectedMatchId={matchId}
              allHeroNames={allHeroNames}
            />
          </div>
        </div>
      )}



      <div className="flex z-0 w-full">

        {/* LEFT OF MAP*/}
        <div className="flex-1 min-w-0 border-l border-r border-gray-500 flex flex-col h-full"> {/* Added flex-col and h-full */}
          <div className="border-b-1 h-1/12" >

            <div className="flex  items-center w-full">

              <div className="flex-1 text-center"> Hidden King Stats</div>

            </div>
            <div>Souls: {souls0}</div>
            <div>kills: {kills0}</div>
          </div>


          <div className="flex flex-col flex-1 min-h-0">
            {/* Top 50% - Centered */}
            <div className="flex-1 min-h-0 flex items-center justify-center text-lg font-bold flex-col border-b border-gray-500">
              <svg width="100" height="100" viewBox="0 0 100 100">
                <image href={gloatImages[heroStats.find((p) => p.account_id === trackedPlayerId)?.name ?? ""]} width="100" height="100" />
              </svg>
              <div >~{heroStats.find((p) => p.account_id === trackedPlayerId)?.name ?? "Hero"}~</div>
              <div className="border-b border-gray-300">Played by {heroStats.find((p) => p.account_id === trackedPlayerId)?.player_name ?? "Unknown"}:</div>
              <div >
                KDA: {heroStats.find((p) => p.account_id === trackedPlayerId)?.kills ?? 0}{" / "}
                {heroStats.find((p) => p.account_id === trackedPlayerId)?.deaths ?? 0}{" / "}
                {heroStats.find((p) => p.account_id === trackedPlayerId)?.assists ?? 0}
              </div>
              <div>Souls: {heroStats.find((p) => p.account_id === trackedPlayerId)?.gold_net_worth ?? 0}</div>
              <div>Hero Damage: {heroStats.find((p) => p.account_id === trackedPlayerId)?.hero_damage ?? 0}</div>
              <div>Obj Damage: {heroStats.find((p) => p.account_id === trackedPlayerId)?.objective_damage ?? 0}</div>
              <div>rejuv?: {heroStats.find((p) => p.account_id === trackedPlayerId)?.has_rejuvenator == true ? "yes" : "No"}</div>
            </div>
            {/* Bottom 50% - Centered */}
            <div className="flex-1 min-h-0 items-center justify-center"> {/* Removed h-full, let flex-1 handle it */}
              <KDBarChart
                allHeroStats={heroStats.slice(0, 6)}
                maxKillsDeaths={maxKillsDeaths}
                orientation="right"
                setTrackedPlayerId={setTrackedPlayerId}
              />
            </div>
          </div>

        </div>


        {/* MAP*/}
        <div className="w-[50%] shrink-0 h-full border-l-1 border-r-1 border-gray-500 overflow-hidden">
          <div className="flex flex-1 flex-col items-center border-b-1 h-1/12">
            <div className="grid grid-cols-3 items-center w-full">
              <input
                type="button"
                value="Find More Matches"
                onClick={() => { setSelectingMatch((p) => !p); }}
                className="justify-self-start"
              />
              <div className="flex justify-self-center">
                <input
                  type="button"
                  value="<<<"
                  onClick={() => { setReplaySpeed(prev => Math.max(0.5, prev - 0.5)); }}
                />
                <input
                  type="button"
                  value={!replayPlaying ? "||" : `${replaySpeed}x`}
                  onClick={() => setReplayPlaying((p) => !p)}
                />
                <input
                  type="button"
                  value=">>>"
                  onClick={() => { setReplaySpeed(prev => Math.min(50, prev + 0.5)); }}
                />
              </div>
              <input
                type="button"
                value="Toggle Hero Icons"
                onClick={() => { setShowHeroSprites((p) => !p); }}
                className="justify-self-end"
              />
            </div>
            <div>{formatTime(frameTick / 64)} / {formatTime(totalMatchTicks / 64)}</div>
            <Slider
              min={0}
              max={totalFrames}
              value={currFrame}
              onChange={(_, newValue) => setcurrFrame(newValue as number)}
              marks={marks}
              valueLabelDisplay="auto"
              valueLabelFormat={(val) => new Date(val).toLocaleTimeString()}
              sx={{
                // Unselected mark dots (on the inactive rail)
                '& .MuiSlider-mark': {
                  backgroundColor: '#9e9e9e',
                  height: 8,
                  width: 2,
                },
                // Active mark dots (on the filled track)
                '& .MuiSlider-markActive': {
                  backgroundColor: '#ffffff',
                  opacity: 1,
                },
                // Mark text labels
                '& .MuiSlider-markLabel': {
                  color: '#757575',
                },
                // Active mark text labels (marks <= current slider value)
                '& .MuiSlider-markLabelActive': {
                  color: '#d21919',
                  fontWeight: 'bold',
                },
              }}
            />
          </div>

          <div className="flex flex-1 flex-col items-center h-full">
            <MapView >
              <MapPoints points={players} trackedPlayerId={trackedPlayerId} setTrackedPlayerId={setTrackedPlayerId} showLabels={false} showImages={showHeroSprites}/>
              <MapPoints points={troopers} lift={20} showLabels={false} />
              <MapPoints points={bosses} lift={20} />
            </MapView>
          </div>
        </div>


        {/* RIGHT OF MAP*/}
        <div className="flex-1 min-w-0 flex flex-col border-l border-r border-gray-500 overflow-hidden h-full">
          <div className="border-b-1 h-1/12" >
            Archmother Stats
            <div>Souls: {souls1}</div>
            <div>kills: {kills1}</div>
          </div>
          <div className="flex flex-col flex-1 min-h-0">
            {/* Top 50% - Centered */}
            <div className="flex-1 min-h-0 flex items-center justify-center text-lg font-bold flex-col border-b border-gray-500">
              <div className="border-b border-gray-300">
                <SoulsLineChart chartData={visibleSoulsChartData} maxTick={totalMatchTicks} maxSouls={maxTeamSouls} />
              </div>
            </div>
            {/* Bottom 50% - Centered */}
            <div className="flex-1 min-h-0 items-center justify-center ">
              <KDBarChart
                allHeroStats={heroStats.slice(6, 12)}
                maxKillsDeaths={maxKillsDeaths}
                orientation="left"
                setTrackedPlayerId={setTrackedPlayerId}
              />
            </div>
          </div>
        </div>




      </div>
    </div>
  );
}
