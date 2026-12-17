
import DeathMap from "../components/DeathMap"

export function Hub({ deadlockID }: { deadlockID: number }) {
    return (
        <div className="h-full min-h-0">


            <div className="flex w-full h-full">
                <DeathMap deadlockID={deadlockID} />
            </div>
        </div>
    );
}