import { useState } from 'react';
import { isInstalled, useInstall } from '../install.ts';
import { Button, ButtonLink } from './Button.tsx';
import { CrossIcon } from './icons.tsx';

const HIDDEN = 'mundwerk:installieren-weg';

function isHidden(): boolean {
  try {
    return localStorage.getItem(HIDDEN) !== null;
  } catch {
    return false;
  }
}

/** For the start page in the browser. Whoever closes it does not see it again on this device. */
export function InstallCard() {
  const { install, isDone } = useInstall();
  const [isClosed, setClosed] = useState(isHidden);
  if (isInstalled || isClosed || isDone) return null;

  function close() {
    setClosed(true);
    try {
      localStorage.setItem(HIDDEN, 'ja');
    } catch {
      // Then it is back after the next start.
    }
  }

  return (
    <section aria-label="Mundwerk als App" className="relative mb-6 rounded-karte bg-creme p-4.5 shadow-karte">
      <h2 className="mb-1.5 pr-9 text-xl leading-tight">Mundwerk als App</h2>
      <p className="mb-3">Leg Mundwerk auf deinen Home-Bildschirm. Dann öffnet es sich wie jede andere App.</p>
      {install ? <Button onClick={install}>Installieren</Button> : <ButtonLink to="/konto/installieren">So geht es</ButtonLink>}
      <button type="button" aria-label="Hinweis ausblenden" onClick={close} className="absolute top-1.5 right-1.5 grid size-11 cursor-pointer place-items-center text-braun-leise">
        <CrossIcon size={18} />
      </button>
    </section>
  );
}
