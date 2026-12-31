import type { StartPassword } from '../api.ts';
import { CopyButton } from './CopyButton.tsx';

/** Shown exactly once, the server only keeps a hash. */
export function StartPasswordCard({ user, startPassword }: StartPassword) {
  return (
    <div className="rounded-karte bg-salbei p-4.5 text-oliv-dunkel">
      <h2 className="text-xl leading-tight wrap-anywhere">Startpasswort für {user.name}</h2>
      <p className="my-4 rounded-knopf bg-creme px-2 py-4 text-center text-[22px] font-extrabold tracking-wide text-braun select-all">
        {startPassword}
      </p>
      <CopyButton
        text={startPassword}
        label="Startpasswort kopieren"
        fallback="Kopieren geht hier nicht. Tippe lange auf das Passwort und kopiere es selbst."
      />
      <p className="mt-4">
        Gib es jetzt weiter, es wird nur dieses eine Mal gezeigt. Beim ersten Login wird es durch ein eigenes
        ersetzt.
      </p>
    </div>
  );
}
