import { NavLink } from 'react-router-dom';

export function Navbar({ userName, setDeadlockID, deadlockID }: { userName: string; setDeadlockID: (id: number) => void; deadlockID: number }) {
    const linkStyles = ({ isActive }: { isActive: boolean }) =>
        isActive
            ? 'text-blue-600 font-semibold border-b-2 border-blue-600 pb-1'
            : 'text-gray-600 hover:text-gray-900 pb-1';

    return (
        <>
            <nav className="flex items-center justify-between px-6 py-4 border-b">
                <div className="text-xl font-bold">{userName == "Unknown" ? "Unknown" : "Welcome, " + userName}</div>

                <div> <input className=''
                    id="username"
                    type="text"
                    value={deadlockID?.toString()}
                    onChange={(e) => setDeadlockID(Number.isNaN(parseInt(e.target.value)) ? 0 : parseInt(e.target.value))}
                    placeholder="Enter Deadlock ID..."
                /></div>

                <div className="flex gap-6">

                    
                    <NavLink to="/" className={linkStyles}>
                        Home
                    </NavLink>
                    <NavLink to="/replays" className={linkStyles}>
                        Replays
                    </NavLink>
                    <NavLink to="/about" className={linkStyles}>
                        About
                    </NavLink>
                    <NavLink to="/settings" className={linkStyles}>
                        Settings
                    </NavLink>
                </div>
            </nav>

        </>
    );
}
