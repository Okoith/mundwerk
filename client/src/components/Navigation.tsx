import { NavLink, useLocation } from 'react-router';
import { useShopping } from '../shopping/list.ts';
import { BasketIcon, HeartIcon, HomeIcon, MicrophoneIcon, SearchIcon } from './icons.tsx';

const items = [
  { to: '/', label: 'Start', Icon: HomeIcon },
  { to: '/suche', label: 'Suche', Icon: SearchIcon },
  { to: '/einkauf', label: 'Einkauf', Icon: BasketIcon },
  { to: '/gemerkt', label: 'Gemerkt', Icon: HeartIcon },
];

/** `onTop` is called for the page that is already open. Going there again would lose its search and filters. */
export function Navigation({ onTop }: { onTop(): void }) {
  const { pathname } = useLocation();
  const { open } = useShopping();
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
            onClick={(event) => {
              if (pathname !== to) return;
              event.preventDefault();
              onTop();
            }}
            aria-label={to === '/einkauf' && open > 0 ? `${label}, ${open} offen` : undefined}
            className={({ isActive }) =>
              `flex min-h-[54px] flex-col items-center justify-center gap-0.5 rounded-knopf ${isActive ? 'text-oliv' : 'text-braun-leise'}`
            }
          >
            <span className="relative">
              <Icon />
              {to === '/einkauf' && open > 0 && (
                <span className="absolute -top-1.5 -right-3 grid h-5.5 min-w-5.5 place-items-center rounded-full bg-oliv px-1 text-[13px] leading-none font-extrabold text-creme">
                  {open > 99 ? '99+' : open}
                </span>
              )}
            </span>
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
