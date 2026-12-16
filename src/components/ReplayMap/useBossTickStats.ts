/**
 * 
 * Hooks for loading boss tick data from the database into the respective useEffect(s).
 * 
 */

import { useEffect, useMemo } from "react";
import type { BossRow } from "../../types/rowTypes";
import { query } from "../../utils/db";




export function useBossTickStats(matchId: number, setBossRows: React.Dispatch<React.SetStateAction<BossRow[]>>, setError: React.Dispatch<React.SetStateAction<string | null>>) {

  const BOSS_SQL = `
  SELECT tick, entity_id, team_num, lane, health, max_health, objective_type, x, y, z                    
  FROM objective_events
  WHERE match_id = ?
  ORDER BY tick, entity_id;
`;
  useEffect(() => {
    const controller = new AbortController();
    query<BossRow>("get_boss_rows", BOSS_SQL, [matchId], controller.signal)
      .then(({ rows }) => {
        setBossRows(rows);
        setError(null);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
      });
    return () => controller.abort();
  }, [matchId]);

}

