
import { useState, useEffect } from "react";
import { query } from "../utils/db";

export interface DatabaseInfo {
    size: number;
    rowsWithReplays: number;
    rowsNoReplays: number;
}


export function useDatabaseInfo() {
    const [databaseInfo, setDatabaseInfo] = useState<DatabaseInfo>({
        size: 0,
        rowsWithReplays: 0,
        rowsNoReplays: 0,
    });





    useEffect(() => {

        let queryString = `Select total_blocks * block_size AS size_bytes from pragma_database_size();`

        query<{ size_bytes: number }>("database_info",queryString)
            .then(({ rows }) => {
                if (rows.length > 0) {
                    setDatabaseInfo(prev => ({
                        ...prev,
                        size: rows[0]?.size_bytes ?? prev.size,
                    }));
                } else {
                    throw new Error(`Error finding database size`);
                }
            })
            .catch((err) => {
                throw new Error(`Error fetching player name: ${err instanceof Error ? err.message : String(err)}`);
            });

    }, []);



    useEffect(() => {
        let queryString = `select count(*) AS replayMatches from matches where has_replay;`

        query<{ replayMatches: number }>("total_replays",queryString)
            .then(({ rows }) => {
                if (rows.length > 0) {


                    setDatabaseInfo(prev => ({
                        ...prev,
                        rowsWithReplays: rows[0]?.replayMatches ?? prev.size,
                    }));
                } else {
                    throw new Error(`Error finding amount of replay matches`);
                }
            })
            .catch((err) => {
                throw new Error(`Error fetching player name: ${err instanceof Error ? err.message : String(err)}`);
            });

    }, []);


    useEffect(() => {
        let queryString = `select count(*) AS noReplayMatches from matches where not has_replay;`

        query<{ noReplayMatches: number }>("total_non_replays",queryString)
            .then(({ rows }) => {
                if (rows.length > 0) {



                    setDatabaseInfo(prev => ({
                        ...prev,
                        rowsNoReplays: rows[0]?.noReplayMatches ?? prev.size,
                    }));
                } else {
                    throw new Error(`Error finding amount of non-replay matches`);
                }
            })
            .catch((err) => {
                throw new Error(`Error fetching player name: ${err instanceof Error ? err.message : String(err)}`);
            });

    }, []);












    return databaseInfo;
}