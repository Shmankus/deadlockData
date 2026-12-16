import { useEffect } from "react";
import { query } from "../../utils/db";

export function useGeneralMatchInfo(matchId: number, setTotalMatchTicks: React.Dispatch<React.SetStateAction<number>>, setMaxTeamSouls: React.Dispatch<React.SetStateAction<number>>, setMaxKillsDeaths: React.Dispatch<React.SetStateAction<number>>, setWantedMatchId: React.Dispatch<React.SetStateAction<number>>, setError: React.Dispatch<React.SetStateAction<string | null>>) {
    const MATCH_SQL = `
 select total_ticks from matches where matches.match_id = ?;
`;
    useEffect(() => {
        const controller = new AbortController();
        query<{ total_ticks: number }>("get_general_replay_info", MATCH_SQL, [matchId], controller.signal)
            .then(({ rows }) => {
                setTotalMatchTicks(rows[0]?.total_ticks ?? 0);
                setError(null);
            })
            .catch((err) => {
                if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
            });
        return () => controller.abort();
    }, [matchId]);

    // Chart Y axis tops for the whole match, so the charts are fixed from the start
    // instead of growing as playback goes on. Asked of the database because player
    // rows load a minute at a time.
    // max_souls: highest souls either team reaches. Sums each player's highest net
    //   worth per team, which can only be at or slightly above the real team peak.
    // max_kd: highest kills or deaths any one player ends up with.

    const MATCH_MAXES_SQL = `
    SELECT
      (SELECT MAX(team_souls) FROM (
        SELECT p.team, SUM(pm.max_nw) AS team_souls
        FROM (
          SELECT steam_id, MAX(gold_net_worth) AS max_nw
          FROM player_ticks WHERE match_id = $1 GROUP BY steam_id
        ) pm
        JOIN players p ON p.match_id = $1 AND p.account_id = pm.steam_id - 76561197960265728
        GROUP BY p.team
      )) AS max_souls,
      (SELECT GREATEST(MAX(kills), MAX(deaths)) FROM player_ticks WHERE match_id = $1) AS max_kd;
  `;
    useEffect(() => {
        const controller = new AbortController();
        query<{ max_souls: number | null; max_kd: number | null }>("get_replay_maxs",MATCH_MAXES_SQL, [matchId], controller.signal)
            .then(({ rows }) => {
                setMaxTeamSouls(Number(rows[0]?.max_souls ?? 0));
                setMaxKillsDeaths(Number(rows[0]?.max_kd ?? 0));
                setError(null);
            })
            .catch((err) => {
                if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
            });
        return () => controller.abort();
    }, [matchId]);

}

export function useHighestKillGame(accountId: number, setWantedMatchId: React.Dispatch<React.SetStateAction<number>>, setError: React.Dispatch<React.SetStateAction<string | null>>) {
    // highest kill game match_id
    const HIGHEST_KILL_GAME_SQL = `
 SELECT ps.match_id
           FROM player_stats ps JOIN matches m ON ps.match_id = m.match_id 
           WHERE m.has_replay = true AND ps.account_id = ? ORDER BY ps.kills DESC
           LIMIT 1;
`;
    useEffect(() => {
        const controller = new AbortController();
        query<{ match_id: number }>("get_highest_kill_match",HIGHEST_KILL_GAME_SQL, [accountId], controller.signal)
            .then(({ rows }) => {
                setWantedMatchId(rows[0]?.match_id ?? 0);
                setError(null);
            })
            .catch((err) => {
                if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
            });
        return () => controller.abort();
    }, [accountId]);
}