import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App.tsx';
import { watchForInstall } from './install.ts';
import { SessionProvider } from './session.tsx';
import { watchForUpdates } from './update.ts';
import './index.css';

watchForUpdates();
watchForInstall();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <App />
      </SessionProvider>
    </BrowserRouter>
  </StrictMode>,
);
