import { gloatImages, dateToTimestamp, timestampToDate } from "../../utils/formatting";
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
            className="w-full py-2 flex flex-col justify-center  bg-black hover:bg-gray-900 transition cursor-pointer border-b border-gray-800"
        >

            <div className="grid grid-cols-3 gap-4">
                
                <svg width="100" height="100" viewBox="0 0 100 100" className="mt-2 self-start">
                    <image href={gloatImages[match.playedCharacter]} />
                </svg>

                <div>
                    <div className="text-white font-bold">Played on: {timestampToDate(match.date)}</div>
                    <div className="text-white font-bold">Kills: {match.kills}</div>
                    <div className="text-white font-bold">Deaths: {match.deaths}</div>
                </div>
            </div>
        </div>
    );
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

        let sqlWhere = "WHERE m.has_replay = true";

        if (startTs !== null) {
            sqlWhere += ` AND m.start_time >= ${startTs}`;
        }

        if (endTs !== null) {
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