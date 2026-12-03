import { NavLink } from 'react-router-dom';
import './index.css'
export function Navbar({ userName }: { userName: string }) {
    const linkStyles = ({ isActive }: { isActive: boolean }) =>
        isActive
            ? 'text-blue-600 font-semibold border-b-2 border-blue-600 pb-1'
            : 'text-gray-600 hover:text-gray-900 pb-1';

    return (
        <>
            <nav className="flex items-center justify-between px-6 py-4 border-b">
                <div className="text-xl font-bold">{userName}</div>

                <div className="flex gap-6">

                    <NavLink to="/about" className={linkStyles}>
                        About
                    </NavLink>
                    <NavLink to="/" className={linkStyles}>
                        Home
                    </NavLink>
                    <NavLink to="/settings" className={linkStyles}>
                        Settings
                    </NavLink>
                </div>
            </nav>

        </>
    );
}
