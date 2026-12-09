
/**
 * 
 * Hooks for loading trooper tick data from the database into the respective useEffect(s).
 * 
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { query } from "../../utils/db";
import * as C from "./replayConstants";
import type { TrooperRow } from "../../types/rowTypes";

export function useTrooperTickStats(loadedTroopers: { matchId: number; until: number }, matchId: number, frameTick: number, totalMatchTicks: number, frameTickRef: React.RefObject<number>, trooperRows: TrooperRow[], setTrooperRows: React.Dispatch<React.SetStateAction<TrooperRow[]>>, setLoadedTroopers: React.Dispatch<React.SetStateAction<{ matchId: number; until: number }>>, setError: React.Dispatch<React.SetStateAction<string | null>>) {

    // Load troopers rows chunk by chunk: the first chunk when the match changes, then
    // the next one whenever playback is within a minute of the end of what's loaded.
    const freshMatchTroopers = loadedTroopers.matchId !== matchId;
    const allLoadedTroopers = totalMatchTicks > 0 && loadedTroopers.until > totalMatchTicks;
    const needMoreTroopers =
        freshMatchTroopers || (!allLoadedTroopers && frameTick + C.CHUNK_TICKS / 2 >= loadedTroopers.until);

    const TROOPER_SQL = `
  SELECT tick, entity_id, team_num, lane, trooper_type, x, y, z
  FROM troopers
  WHERE match_id = ? AND tick >= ? AND tick < ?
  ORDER BY tick, entity_id;
`;

    useEffect(() => {
        if (!needMoreTroopers) return;
        const from = freshMatchTroopers ? 0 : loadedTroopers.until;
        // Same as players: scrubbing ahead loads up to a minute past the clock in one go.
        const to = Math.max(from, frameTickRef.current) + C.CHUNK_TICKS;
        const controller = new AbortController();
        query<TrooperRow>(TROOPER_SQL, [matchId, from, to], controller.signal)
            .then(({ rows: chunk }) => {
                setTrooperRows((prev) => (freshMatchTroopers ? chunk : [...prev, ...chunk])); // append, except for a new match
                setLoadedTroopers({ matchId, until: to });
                setError(null);
            })
            .catch((err) => {
                if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
            });
        // Stops the request if the match changes (or playback jumps back) before it finishes.
        return () => controller.abort();
    }, [needMoreTroopers, freshMatchTroopers, loadedTroopers, matchId]);

}