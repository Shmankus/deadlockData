
/**
 * 
 * Hooks for loading player tick data and death ticks from the database into the respective useEffects.
 * 
 */

import { useEffect } from "react";
import { query } from "../../utils/db";
import * as C from "./replayConstants";
import type { PlayerRow } from "../../types/rowTypes.ts";


// ============================================================================
// per match player tick data
// ============================================================================

export function usePlayerTickStats(loadedPlayers: { matchId: number; until: number }, matchId: number, frameTick: number, totalMatchTicks: number, frameTickRef: React.RefObject<number>, setPlayerRows: React.Dispatch<React.SetStateAction<PlayerRow[]>>, setLoadedPlayers: React.Dispatch<React.SetStateAction<{ matchId: number; until: number }>>, setError: React.Dispatch<React.SetStateAction<string | null>>) {
    const freshMatchPlayers = loadedPlayers.matchId !== matchId;
    const allLoadedPlayers = totalMatchTicks > 0 && loadedPlayers.until > totalMatchTicks;
    const needMorePlayers =
        freshMatchPlayers || (!allLoadedPlayers && frameTick + C.CHUNK_TICKS / 2 >= loadedPlayers.until);
    const PLAYER_SQL = `
    SELECT pt.tick, p.account_id, pt.hero_id, hn.name, p.player_name, p.team, pt.x, pt.y, pt.z, pt.souls, pt.gold_net_worth, pt.kills, pt.deaths, pt.assists, pt.hero_damage, pt.objective_damage, pt.denies, pt.has_rejuvenator
    FROM player_ticks pt
    JOIN players p
    ON p.match_id = pt.match_id
    AND p.account_id = pt.steam_id - 76561197960265728
    JOIN hero_names hn ON hn.hero_id = pt.hero_id
    WHERE pt.match_id = ? AND pt.tick >= ? AND pt.tick < ?
    ORDER BY pt.tick, p.account_id;
  `;

    useEffect(() => {
        if (!needMorePlayers) return;
        const from = freshMatchPlayers ? 0 : loadedPlayers.until;
        const to = Math.max(from, frameTickRef.current) + C.CHUNK_TICKS;
        const controller = new AbortController();
        query<PlayerRow>("get_player_rows",PLAYER_SQL, [matchId, from, to], controller.signal)
            .then(({ rows: chunk }) => {
                setPlayerRows((prev) => (freshMatchPlayers ? chunk : [...prev, ...chunk])); // append, except for a new match
                setLoadedPlayers({ matchId, until: to });
                setError(null);
            })
            .catch((err) => {
                if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
            });
        // Stops the request if the match changes (or playback jumps back) before it finishes.
        return () => controller.abort();
        // frameTick isn't a dependency on purpose: needMore stays true while a chunk
        // loads, so the request isn't cancelled and restarted on every frame.
    }, [needMorePlayers, freshMatchPlayers, loadedPlayers, matchId]);
}

// ============================================================================
// per death tick data
// ============================================================================

export function usePlayerDeathTicks(matchId: number, accountId: number, setDeathTicks: React.Dispatch<React.SetStateAction<number[]>>, setError: React.Dispatch<React.SetStateAction<string | null>>) {
    const DEATH_TICKS_SQL = `SELECT tick
               FROM (
                   SELECT t.*,
                          LAG(deaths, 1, 0) OVER (PARTITION BY match_id, steam_id ORDER BY tick) AS prev_val
                   FROM player_ticks t
               ) x
               WHERE deaths > prev_val
                 AND match_id = ?
                 AND steam_id = ? + 76561197960265728;`;

    useEffect(() => {
        const controller = new AbortController();
        // Each row is an object ({ tick }), not a bare number, so pull the tick out.
        query<{ tick: number }>("get_player_death_rows",DEATH_TICKS_SQL, [matchId, accountId], controller.signal)
            .then(({ rows }) => {
                setDeathTicks(rows.map((r) => r.tick));
                setError(null);
            })
            .catch((err) => {
                if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
            });
        return () => controller.abort();
    }, [matchId, accountId]);

}