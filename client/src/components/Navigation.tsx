import { NavLink } from 'react-router';
import { BasketIcon, HeartIcon, HomeIcon, MicrophoneIcon, SearchIcon } from './icons.tsx';

const items = [
  { to: '/', label: 'Start', Icon: HomeIcon },
  { to: '/suche', label: 'Suche', Icon: SearchIcon },
  { to: '/einkauf', label: 'Einkauf', Icon: BasketIcon },
  { to: '/gemerkt', label: 'Gemerkt', Icon: HeartIcon },
];

export function Navigation() {
  return (
    <nav
      aria-label="Hauptmenü"
      className="flex-none border-t-2 border-linie bg-creme pt-2 pr-[max(8px,env(safe-area-inset-right))] pb-[max(12px,env(safe-area-inset-bottom))] pl-[max(8px,env(safe-area-inset-left))]"
    >
      <div className="mx-auto grid max-w-2xl grid-cols-5 text-[13px] font-bold">
        {items.map(({ to, label, Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `flex min-h-[54px] flex-col items-center justify-center gap-0.5 rounded-knopf ${isActive ? 'text-oliv' : 'text-braun-leise'}`
            }
          >
            <Icon />
            {label}
          </NavLink>
        ))}
        <NavLink
          to="/neu"
          className="flex min-h-[54px] flex-col items-center justify-center gap-0.5 rounded-knopf bg-kuerbis font-extrabold text-espresso"
        >
          <MicrophoneIcon />
          Neu
        </NavLink>
      </div>
    </nav>
  );
}
