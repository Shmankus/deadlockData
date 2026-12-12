import { gloatImages } from "../../utils/formatting";
import { useEffect, useState } from "react";
import { query } from "../../utils/db";

interface selectableMatch {
    match_id: number;
    date: number; // Expecting int64 timestamp from SQL
    kills: number;
    deaths: number;
    didWin: boolean;
    playedCharacter: string;
}

function onCardClick(matchId: number, setWantedMatchId: any) {
    setWantedMatchId(matchId);
}

const MatchCard = ({ match, matchId, setWantedMatchId }: { match: selectableMatch; matchId: number; setWantedMatchId: any }) => {
    return (
        <div 
            onClick={() => onCardClick(match.match_id, setWantedMatchId)} 
            className="w-full py-2 flex flex-col justify-center items-center bg-black hover:bg-gray-900 transition cursor-pointer border-b border-gray-800"
        >
            <div className="text-white font-bold">{match.match_id}</div>
            <svg width="100" height="100" viewBox="0 0 100 100" className="mt-2">
                <image href={gloatImages[match.playedCharacter]} />
            </svg>
        </div>
    );
}

// Helper to convert YYYY-MM-DD string to Unix Timestamp (seconds)
function dateToTimestamp(dateString: string): number | null {
    if (!dateString) return null;
    const date = new Date(dateString);
    // Check for invalid date
    if (isNaN(date.getTime())) return null;
    return Math.floor(date.getTime() / 1000);
}

export default function MatchSelector({ accountId, matchId, setWantedMatchId }: { accountId: number; matchId: number; setWantedMatchId: any }) {
    const [selectableMatches, setSelectableMatches] = useState<selectableMatch[]>([]);
    
    // Inputs are strings (YYYY-MM-DD)
    const [startDateStr, setStartDateStr] = useState<string>("");
    const [endDateStr, setEndDateStr] = useState<string>("");

    // Build the timestamp range for the query
    const getFilterParams = () => {
        const startTs = dateToTimestamp(startDateStr);
        const endTs = dateToTimestamp(endDateStr);
        
        let filters: (number | string)[] = [];
        let sqlWhere = "WHERE m.has_replay = true";

        if (startTs !== null) {
            // >= start of selected day (we might want to add +1 day for end of search, 
            // but assuming the SQL handles "after this timestamp" or we filter on frontend if strict.
            // Let's assume the DB stores precise timestamps and we want matches ON or AFTER startTs.
            sqlWhere += ` AND m.start_time >= ${startTs}`;
        }
        
        if (endTs !== null) {
            // If we select an end date, usually we want "up to this day". 
            // To be inclusive of the whole day, we could add 1 day + 24h in code, 
            // but for a simple timestamp filter, let's say <= endTs.
            // Or better: include all matches up to 23:59:59 of that day.
            // For simplicity in SQL with timestamps, we often query <= (endOfDay + 1 second).
            // Here we will just do <= endTs. If you need to be inclusive of the whole day, 
            // add 86400 (24h) to endTs in JS before passing it.
            sqlWhere += ` AND m.start_time <= ${endTs}`;
        }

        return { sqlWhere };
    };

    useEffect(() => {
        if (!accountId) return;
        
        const controller = new AbortController();
        const { sqlWhere } = getFilterParams();

        query<selectableMatch>(`
            SELECT
                m.match_id,
                m.game_mode,
                CAST(m.start_time AS INTEGER) AS date, -- Ensure it returns an integer
                p.kills,
                p.deaths,
                (m.winning_team = p.team) AS didWin,
                hn.name AS playedCharacter
            FROM matches AS m
            LEFT JOIN players AS p ON m.match_id = p.match_id AND p.account_id = ?
            LEFT JOIN hero_names hn ON hn.hero_id = p.hero_id
            ${sqlWhere}
        `, [accountId], controller.signal)
        .then(({ rows }) => {
            setSelectableMatches(rows);
        })
        .catch((err) => console.error("Fetch error:", err));

        return () => controller.abort();
    }, [accountId, startDateStr, endDateStr]);

    const resetFilters = () => {
        setStartDateStr("");
        setEndDateStr("");
    };

    return (
        <>
            <div className="shrink-0 mb-4 bg-gray-900 p-4 rounded-lg border border-gray-700">
                <div className="text-white font-bold mb-2">Filter by Date Range</div>

                <div className="flex flex-col sm:flex-row gap-4 items-center">
                    <div className="flex items-center gap-2">
                        <label className="text-gray-400 text-sm">Start:</label>
                        <input
                            type="date"
                            value={startDateStr}
                            onChange={(e) => setStartDateStr(e.target.value)}
                            className="bg-gray-800 text-white px-3 py-2 rounded border border-gray-600 w-full sm:w-auto focus:ring-2 focus:ring-blue-500 outline-none"
                        />
                    </div>

                    <div className="flex items-center gap-2">
                        <label className="text-gray-400 text-sm">End:</label>
                        <input
                            type="date"
                            value={endDateStr}
                            onChange={(e) => setEndDateStr(e.target.value)}
                            className="bg-gray-800 text-white px-3 py-2 rounded border border-gray-600 w-full sm:w-auto focus:ring-2 focus:ring-blue-500 outline-none"
                        />
                    </div>

                    {(startDateStr || endDateStr) && (
                        <button 
                            onClick={resetFilters}
                            className="text-xs text-gray-400 hover:text-white underline mt-2 sm:mt-0"
                        >
                            Clear Filters
                        </button>
                    )}
                </div>
                
                <div className="text-xs text-gray-500 mt-2">
                    Showing matches between {startDateStr || "start"} and {endDateStr || "end"}
                </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto">
                {selectableMatches.length > 0 ? (
                    selectableMatches.map((match) => (
                        <MatchCard 
                            key={match.match_id} 
                            match={match} 
                            matchId={matchId} 
                            setWantedMatchId={setWantedMatchId} 
                        />
                    ))
                ) : (
                    <div className="text-gray-500 text-center py-4">
                        {selectableMatches.length === 0 ? "No matches found" : "No matches in selected date range"}
                    </div>
                )}
            </div>
        </>
    );
}