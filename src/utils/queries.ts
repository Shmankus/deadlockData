
import { useEffect } from "react";
import { query } from "./db";



export function getUsernameFromID(accountId: number): Promise<string> {

    const queryString = `select distinct player_name from players where account_id = ?;
`

    return query<{ player_name: string }>("get_player_name",queryString, [accountId])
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

export function getAllHeroNames(): Promise<string[]> {
    const queryString = `select name from hero_names;`;

    const namesToRemove = new Set(["Cadence", "hero_testhero", "Fathom", "The Boss", "Bomber", "Thumper", "Raven", "Shield Guy", "Opera" , "Trapper" , "Druid" , "Swan" , "hero_base" , "Gunslinger" , "Boho" , "Rutger" , "Generic Person" , "Graf" , "Fortuna" , "Skyrunner" , "Vandal" , "TargetDummy" , "Kali" , "Wrecker" ]);
    
    return query<{ name: string }>("get_hero_names",queryString)
        .then(({ rows }) => {
            return rows.map(row => row.name ).filter(name => !namesToRemove.has(name)).toSorted();
        })
        .catch((err) => {
            throw new Error(`Error fetching hero names: ${err instanceof Error ? err.message : String(err)}`);
        });
}