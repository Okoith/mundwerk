import type { ReactNode } from 'react';
import curry from '../assets/curry-teller.svg';
import { Logo } from './icons.tsx';

/** Frame for everything shown before someone gets into the app. */
export function WelcomeFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="h-dvh overflow-y-auto">
      <title>Mundwerk</title>
      <header className="relative overflow-hidden rounded-b-[28px] bg-oliv pt-[max(20px,env(safe-area-inset-top))] pb-6.5 text-creme">
        <img
          src={curry}
          alt=""
          className="absolute -top-20 left-[max(248px,calc(100%-142px))] size-67.5 max-w-none"
        />
        <div className="relative mx-auto max-w-md px-seite">
          <div className="flex items-center gap-2 font-serif text-[21px]">
            <Logo />
            Mundwerk
          </div>
          <h1 className="mt-8 max-w-52.5 text-[30px] leading-[1.08]">{title}</h1>
        </div>
      </header>
      <div className="mx-auto max-w-md px-seite pt-6 pb-[max(28px,env(safe-area-inset-bottom))]">{children}</div>
    </main>
  );
}
