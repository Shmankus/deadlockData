import { gloatImages } from "../../utils/formatting";
import { useEffect, useState } from "react";
import { query } from "../../utils/db";



interface selectableMatch {

    match_id: number;
    date: string;
    kills: number;
    deaths: number;
    didWin: boolean;
    playedCharacter: string;

}





function onCardClick(matchId: number, setWantedMatchId: any) {
    setWantedMatchId(matchId);
}

const testMatches = [
    { match_id: 1, date: "2022-01-03", kills: 15, deaths: 1, didWin: true, playedCharacter: "Haze" },
    { match_id: 2, date: "2022-01-05", kills: 3, deaths: 12, didWin: false, playedCharacter: "Victor" },
    { match_id: 3, date: "2022-01-21", kills: 6, deaths: 8, didWin: false, playedCharacter: "Shiv" },
] as selectableMatch[];

const MatchCard = ({ match, matchId, setWantedMatchId }: { match: selectableMatch; matchId: number; setWantedMatchId: any }) => {
    return (
        <div onClick={() => { onCardClick(match.match_id, setWantedMatchId) }} className="w-full py-2 flex flex-col justify-center items-center bg-black" >

            <div> {match.match_id}</div>
            <svg width="100" height="100" viewBox="0 0 100 100">
                <image href={gloatImages[match.playedCharacter]} />
            </svg>
        </div>
    );
}

export default function MatchSelector(
    { accountId, matchId, setWantedMatchId }
        :
        { accountId: number; matchId: number; setWantedMatchId: any }) {




    const [selectableMatches, setSelectableMatches] = useState<selectableMatch[]>([]);



    const BOSS_SQL = `
 SELECT 
             m.match_id,
             m.game_mode,
             m.start_time AS date,
             p.kills,
             p.deaths,
             (m.winning_team = p.team) AS didWin,
             hn.name AS playedCharacter
           FROM matches AS m
           LEFT JOIN players AS p
             ON m.match_id = p.match_id
             AND p.account_id = ?
           LEFT JOIN hero_names hn ON hn.hero_id = p.hero_id
           WHERE m.has_replay = true;
 
`;
    useEffect(() => {
        const controller = new AbortController();
        query<selectableMatch>(BOSS_SQL, [accountId], controller.signal)
            .then(({ rows }) => {
                setSelectableMatches(rows);

            })
            .catch((err) => {

            });
        return () => controller.abort();
    }, [accountId]);



    return (
        <>
            <div className="shrink-0"> MatchSelector</div>
            <div className="flex-1 min-h-0 overflow-y-auto">
                {selectableMatches.map((match) => (
                    <MatchCard match={match} matchId={matchId} setWantedMatchId={setWantedMatchId} />

                ))}
            </div>
        </>
    )
}