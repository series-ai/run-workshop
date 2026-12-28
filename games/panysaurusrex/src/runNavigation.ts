import RundotGameAPI from '@series-inc/rundot-game-sdk/api';
import type { RunGameId, RunUsername } from './content';

export type NavigationResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly message: string };

export type RunNavigationSdk = Pick<typeof RundotGameAPI, 'navigateToGame' | 'navigateToRunPage'>;

declare global {
  interface Window {
    __PANY_RUN_SDK__?: RunNavigationSdk;
  }
}

function activeSdk(): RunNavigationSdk {
  if (typeof window !== 'undefined' && window.__PANY_RUN_SDK__) {
    return window.__PANY_RUN_SDK__;
  }
  return RundotGameAPI;
}

export async function openGameInRun(gameId: RunGameId, gameName: string): Promise<NavigationResult> {
  try {
    await activeSdk().navigateToGame(gameId);
    return { ok: true };
  } catch {
    return {
      ok: false,
      message: `Could not open ${gameName} right now. Open this hub inside the RUN app to launch games directly.`,
    };
  }
}

export async function openCreatorProfileInRun(username: RunUsername): Promise<NavigationResult> {
  try {
    await activeSdk().navigateToRunPage({ page: 'profile', username });
    return { ok: true };
  } catch {
    return {
      ok: false,
      message: `Could not open @${username}'s RUN profile right now. Open this hub inside the RUN app to view creator profiles.`,
    };
  }
}
