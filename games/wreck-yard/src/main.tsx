import './deterministicMath';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import RundotAPI from '@series-inc/rundot-game-sdk/api';
import App, { type CaptureSurface } from './App';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element not found');

// The SDK initializes when the module loads.
const sdkReady = Boolean(RundotAPI.context);

/** The host preloader stays up until the game's own loading screen has painted, so no blank frame shows between them. */
function hideHostLoadScreen() {
  if (!sdkReady) return;
  try {
    RundotAPI.preloader.hideLoadScreen();
  } catch {
    // Some hosts have no preloader.
  }
}

const capture: CaptureSurface = {
  sdkReady,
  isMock: sdkReady && RundotAPI.isMock(),
  system: sdkReady ? RundotAPI.system : null,
};

createRoot(rootElement).render(
  <StrictMode>
    <App capture={capture} onFirstPaint={hideHostLoadScreen} />
  </StrictMode>,
);
