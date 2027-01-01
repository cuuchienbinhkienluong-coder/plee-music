import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import './lib/appearance';
import App from './App.tsx';
import { handleGoogleRedirect } from './lib/googleAuth';
import { restoreCustomFont } from './lib/fonts';
import './lib/nativeBridge';
import './lib/discord';
import './lib/soundmods';
import { startPresence } from './lib/presence';
import { startYtm } from './lib/ytm';
import { startExtras } from './lib/extras';
import { openOnStartPage, startMore } from './lib/more';

openOnStartPage();

void handleGoogleRedirect();
void restoreCustomFont();
startPresence();
startYtm();
startExtras();
startMore();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
