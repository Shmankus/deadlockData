import { gloatImages, dateToTimestamp, timestampToDate } from "../../utils/formatting";
import { memo, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { query } from "../../utils/db";

interface selectableMatch {
    match_id: number;
    date: number; // Expecting int64 timestamp from SQL
    kills: number;
    deaths: number;
    didWin: boolean;
    playedCharacter: string;
}

const MatchCard = memo(function MatchCard({
    match,
    setWantedMatchId,
    selectedMatchId
}: {
    match: selectableMatch;
    setWantedMatchId: Dispatch<SetStateAction<number>>;
    selectedMatchId: number
}) {
    return (
        <div
            onClick={() => setWantedMatchId(match.match_id)}
            className={`w-full h-30 overflow-hidden hover:bg-gray-900 transition cursor-pointer border-b border-gray-800 whitespace-nowrap ${selectedMatchId == match.match_id ? "bg-inherit" : match.didWin ? "bg-green-900" : "bg-red-900"}`}
        >
            <div className="grid grid-cols-3 h-full">
                {/* Changed to items-center justify-start to align image to left and center vertically */}
                <div className="size-full flex items-center justify-start">
                    <img
                        src={gloatImages[match.playedCharacter]}
                        alt={match.playedCharacter}
                        className="h-full object-contain"
                    />
                </div>

                <div>
                    <div className="text-white font-bold">
                        {match.date
                            ? new Date(timestampToDate(match.date) as string | number | Date).toLocaleString(
                                "en-US",
                                { timeZone: "America/New_York" }
                            )
                            : "N/A"}
                    </div>
                    <div className="text-white font-bold">Kills: {match.kills}</div>
                    <div className="text-white font-bold">Deaths: {match.deaths}</div>
                    <div className="text-white font-bold">Won?: {match.didWin ? "Yes" : "No"}</div>

                </div>
                <div>

                </div>
            </div>
        </div>
    );
});

function FilterCard({

    allHeroNames,

    startDateStr,
    setStartDateStr,
    endDateStr,
    setEndDateStr,
    orderBy,
    setOrderBy,
    ascDesc,
    setAscDesc,

    playedBy,
    setPlayedBy,

    resetFilters

}: {

    allHeroNames: string[];

    startDateStr: string;
    setStartDateStr: Dispatch<SetStateAction<string>>;
    endDateStr: string;
    setEndDateStr: Dispatch<SetStateAction<string>>;

    orderBy: string;
    setOrderBy: Dispatch<SetStateAction<string>>;

    ascDesc: string;
    setAscDesc: Dispatch<SetStateAction<string>>;

    playedBy: string;
    setPlayedBy: Dispatch<SetStateAction<string>>;

    resetFilters: () => void;

}) {
    return (
        <>
            <div className="border-b-1 border-t-1">
                <div className="text-white font-bold mb-2">Filter by Date Range</div>

                <div className="flex flex-col sm:flex-row gap-4 items-center justify-center">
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

                        <input
                            type="date"
                            value={endDateStr}
                            onChange={(e) => setEndDateStr(e.target.value)}
                            className="bg-gray-800 text-white px-3 py-2 rounded border border-gray-600 w-full sm:w-auto focus:ring-2 focus:ring-blue-500 outline-none"
                        />
                        <label className="text-gray-400 text-sm">:End</label>
                    </div>
                </div>
            </div>
            <div className="border-b-1">
                <div className="text-white font-bold mb-2">Sort By</div>


                <select
                    id="order-by"
                    value={orderBy}
                    onChange={(e) => setOrderBy(e.target.value)}
                    className=""
                >
                    <option value="date">Date</option>
                    <option value="kills">Kills</option>
                    <option value="deaths">Deaths</option>
                </select>


                <select
                    id="asc-desc"
                    value={ascDesc}
                    onChange={(e) => setAscDesc(e.target.value)}
                    className=""
                >
                    <option value="ASC">ascending</option>
                    <option value="DESC">descending</option>
                </select>
            </div>

            <div className="border-b-1">
                <div className="text-white font-bold mb-2">Played By</div>
                <select
                    id="played-by"
                    value={playedBy ?? undefined}
                    onChange={(e) => setPlayedBy(e.target.value)}
                    className=""
                >

                     <option value={undefined}> None</option>
                    {allHeroNames.map((allHeroNames) =>(
                        
                    <option key={allHeroNames} value={allHeroNames}> {allHeroNames}</option>
                    
                    
                    ))}

                    
                    
                </select>


            </div>



            {(startDateStr || endDateStr || orderBy != "date" || ascDesc != "DESC" || playedBy != "None") && (
                <button
                    onClick={resetFilters}
                    className="text-xs hover:text-white underline mt-2 sm:mt-0"
                >
                    Clear Filters
                </button>
            )}

        </>



    );





}

function MatchSelector({
    accountId,
    setWantedMatchId,
    selectedMatchId,
    allHeroNames
}: {
    accountId: number;
    setWantedMatchId: Dispatch<SetStateAction<number>>;
    selectedMatchId: number;
    allHeroNames: string[];

}) {

    console.log(selectedMatchId);
    const [selectableMatches, setSelectableMatches] = useState<selectableMatch[]>([]);

    // Inputs are strings (YYYY-MM-DD)
    const [startDateStr, setStartDateStr] = useState<string>("");
    const [endDateStr, setEndDateStr] = useState<string>("");

    // Order by 
    const [orderBy, setOrderBy] = useState<string>("date");
    const [ascDesc, setAscDesc] = useState<string>("DESC");

    // played by this character
    const [playedBy, setPlayedBy] = useState<string>("None");


    const [showFilters, setShowFilters] = useState<boolean>(false);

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


        if (playedBy != "None") {

            sqlWhere += ` AND hn.name = '${playedBy}' `;
        }

        let sqlOrder = `ORDER BY ${orderBy} ${ascDesc}`;

        return { sqlWhere, sqlOrder };
    };

    useEffect(() => {
        if (!accountId) return;

        const controller = new AbortController();
        const { sqlWhere, sqlOrder } = getFilterParams();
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
            ${sqlOrder};
        `, [accountId], controller.signal)
            .then(({ rows }) => {
                setSelectableMatches(rows);
            })
            .catch((err) => {
                if (!controller.signal.aborted) {
                    console.error("Fetch error:", err);
                }
            });

        return () => controller.abort();
    }, [accountId, startDateStr, endDateStr, orderBy, ascDesc, playedBy]);

    const resetFilters = () => {
        setStartDateStr("");
        setEndDateStr("");
        setOrderBy("date");
        setAscDesc("DESC");
        setPlayedBy("None");   

    };

    return (
        <>
            <div className="shrink-0 mb-4 bg-gray-900 p-4 rounded-lg border border-gray-700">

                <div className="flex flex-row justify-between">
                    <div className="">Downloaded Replays</div>
                    <div className="flex  justify-end">
                        <input
                            type="button"
                            value={showFilters ? ("Hide Filters") : "Show Filters"}
                            onClick={() => { setShowFilters((p) => !p) }}
                        />
                    </div>
                </div>

                {showFilters && (
                    <FilterCard
                        allHeroNames={allHeroNames}

                        startDateStr={startDateStr}
                        setStartDateStr={setStartDateStr}
                        endDateStr={endDateStr}
                        setEndDateStr={setEndDateStr}
                        orderBy={orderBy}
                        setOrderBy={setOrderBy}
                        ascDesc={ascDesc}
                        setAscDesc={setAscDesc}
                        playedBy={playedBy}
                        setPlayedBy={setPlayedBy}

                        resetFilters={resetFilters}
                    />
                )}




            </div>

            <div className="flex-1 min-h-0 overflow-y-auto">
                {selectableMatches.length > 0 ? (
                    selectableMatches.map((match) => (
                        <MatchCard
                            key={match.match_id}
                            match={match}
                            setWantedMatchId={setWantedMatchId}
                            selectedMatchId={selectedMatchId}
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

export default memo(MatchSelector);