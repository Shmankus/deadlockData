
import { useEffect } from "react";
import { query } from "./db";



export function getUsernameFromID(accountId: number): Promise<string>  {

    const queryString = `select distinct player_name from players where account_id = ?;
`

    return query<{ player_name: string }>(queryString, [accountId])
        .then(({ rows }) => {
            if (rows.length > 0) {
                return rows[0].player_name;
            } else {
                throw new Error(`No player found with account_id ${accountId}`);
            }
        })
        .catch((err) => {
            throw new Error(`Error fetching player name: ${err instanceof Error ? err.message : String(err)}`);
        });

        

}