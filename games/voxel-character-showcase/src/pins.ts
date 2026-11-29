/**
 * jam-ready-assets pack versions per leaf ID.
 * Production builds resolve every GLB exclusively through these pins via
 * RundotGameAPI.assetLibrary.getPackBaseUrl(); local/dev builds resolve from
 * tools/run-voxel-characters/out/jam-stage/ or ~/dev/jam-ready-assets.
 */
export const PINS: Readonly<Record<string, string>> = {
  'run-cubix-core/3D/characters': '1364de184b2c',
  'run-cubix-core/3D/prototype-blocks': 'fa75d9abacc4',
  'run-cubix-heist/3D/characters': 'bedb0a839aaf',
  'run-cubix-heist/3D/heist': '6244e3ea7f3d',
  'run-cubix-industrial/3D/characters': 'ccd524075d27',
  'run-cubix-industrial/3D/industrial': '720a2069cd3b',
  'run-cubix-security/3D/characters': '9454936b47ec',
  'run-cubix-security/3D/security': 'c2f55bb45167',
  'run-cubix-creatures/3D/characters': 'a2874fef581a',
  'run-cubix-creatures/3D/creatures': '5399765ab968',
  'run-cubix-fantasy/3D/characters': 'edfd7be8401c',
  'run-cubix-fantasy/3D/fantasy': '8f869a247dd3',
  'run-cubix-caverns/3D/dungeon': '0afb0dc1a348',
  'run-cubix-apocalypse/3D/characters': 'ce03e929559a',
  'run-cubix-apocalypse/3D/post-apocalypse': 'e29f116adf18',
  'run-cubix-ww2/3D/misc': '58f0ae8fcc20',
  'run-cubix-medieval/3D/fantasy': 'ed56dc6de278',
}
