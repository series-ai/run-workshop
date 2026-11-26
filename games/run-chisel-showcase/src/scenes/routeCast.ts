import type { ContextPackKey } from '@chisel/contracts/packs'
import type { AvatarPlacement } from './sceneLayouts'

/**
 * Curated living character cast for construction-kit route preview views.
 * Rendered only during eye-level route previews so overview/roofs draw-call budgets stay untouched.
 */
const ROUTE_CAST: Readonly<Partial<Record<`${ContextPackKey}/${string}`, readonly AvatarPlacement[]>>> = {
  'medieval/harrowgate': [
    // Gatehouse approach guards & torchbearer flanking the drawbridge road.
    { presetId: 'medieval_knight', position: [-1.45, 0.14, -22.4], rotationY: 2.85, clip: 'Sword_Idle', holdPhase: 0.25 },
    { presetId: 'medieval_squire', position: [1.55, 0.14, -21.8], rotationY: -2.65, clip: 'Idle_Torch_Loop', holdPhase: 0.4 },
    { presetId: 'medieval_guard', position: [5.4, 0.14, -23.2], rotationY: -2.1, clip: 'Sword_Idle', holdPhase: 0.6 },
    // Keep Solar banquet hall guests standing naturally beside the feast table & dais.
    { presetId: 'medieval_innkeeper', position: [-0.35, 2.86, 8.9], rotationY: 0.45, clip: 'Idle_Talking_Loop', holdPhase: 0.3, unarmed: true },
    { presetId: 'medieval_knight', position: [1.55, 2.86, 9.8], rotationY: -0.65, clip: 'Sword_Idle', holdPhase: 0.15 },
  ],
  'ww2/kestrel-head-front': [
    // Allied infantry advancing down the bombed French street.
    { presetId: 'ww2_rifleman', position: [-19.4, 0.24, -22.3], rotationY: 1.48, clip: 'Ranged_2H_Aiming', holdPhase: 0.35 },
    { presetId: 'ww2_officer', position: [-17.4, 0.24, -19.8], rotationY: 1.95, clip: 'Pistol_Idle_Loop', holdPhase: 0.2 },
    { presetId: 'ww2_sapper', position: [-11.8, 0.24, -21.4], rotationY: 1.52, clip: 'Walk_Loop', holdPhase: 0.55 },
  ],
  'ww2/alderwick-exchange': [
    // Checkpoint guards positioned cleanly behind the red-and-white barrier & beside the sandbags.
    { presetId: 'ww2_officer', position: [-30.6, 0.24, -1.1], rotationY: -1.42, clip: 'Pistol_Idle_Loop', holdPhase: 0.25 },
    { presetId: 'ww2_rifleman', position: [-30.4, 0.24, 1.25], rotationY: -1.78, clip: 'Ranged_2H_Aiming', holdPhase: 0.45 },
    { presetId: 'ww2_sapper', position: [-25.8, 0.24, -1.2], rotationY: -1.6, clip: 'Walk_Loop', holdPhase: 0.3 },
  ],
  'sim/kestrel_cross': [
    // Park jogger under the pergola and neighbors standing cleanly past the pergola posts.
    { presetId: 'sim_student', position: [13.0, 0.158, 14.0], rotationY: 0.12, clip: 'Jog_Fwd_Loop', holdPhase: 0.22 },
    { presetId: 'sim_executive', position: [12.15, 0.158, 12.6], rotationY: 0.85, clip: 'Idle_Talking_Loop', holdPhase: 0.4, unarmed: true },
    { presetId: 'sim_shopkeeper', position: [13.9, 0.158, 12.4], rotationY: -0.95, clip: 'Idle_Loop', holdPhase: 0.5, unarmed: true },
  ],
  'sim/halden_viaduct': [
    // Busy downtown sidewalk pedestrians & crossing worker.
    { presetId: 'sim_executive', position: [-14.2, 0.158, 15.1], rotationY: -1.52, clip: 'Walk_Formal_Loop', holdPhase: 0.3, unarmed: true },
    { presetId: 'sim_student', position: [-12.0, 0.158, 15.8], rotationY: -1.65, clip: 'Jog_Fwd_Loop', holdPhase: 0.55 },
    { presetId: 'sim_shopkeeper', position: [-15.8, 0.158, 16.5], rotationY: 2.85, clip: 'Idle_Loop', holdPhase: 0.18, unarmed: true },
    { presetId: 'sim_street_worker', position: [-10.4, 0.158, 13.0], rotationY: -0.25, clip: 'Walk_Loop', holdPhase: 0.42 },
  ],
  'sim/alder_exchange': [
    // Commuters crossing the zebra crosswalk and standing clearly on the foreground sidewalk.
    { presetId: 'sim_executive', position: [1.55, 0.158, 11.4], rotationY: 0.25, clip: 'Walk_Formal_Loop', holdPhase: 0.28, unarmed: true },
    { presetId: 'sim_student', position: [3.2, 0.158, 13.2], rotationY: -0.85, clip: 'Jog_Fwd_Loop', holdPhase: 0.6 },
    { presetId: 'sim_shopkeeper', position: [0.65, 0.158, 13.35], rotationY: 0.45, clip: 'Idle_Talking_Loop', holdPhase: 0.15, unarmed: true },
  ],
  'cyberpunk/mercy_line': [
    // Night-market cyber citizens & patrol beneath the glowing neon archway.
    { presetId: 'cyber_edgerunner', position: [-7.0, 0, 8.35], rotationY: -1.42, clip: 'Sword_Idle', holdPhase: 0.3 },
    { presetId: 'cyber_netrunner', position: [-5.2, 0, 7.35], rotationY: -1.8, clip: 'Jog_Fwd_Loop', holdPhase: 0.48 },
    { presetId: 'cyber_bench_technician', position: [-8.6, 0, 6.2], rotationY: 0.35, clip: 'Idle_Loop', holdPhase: 0.2 },
    { presetId: 'cyber_enforcer', position: [-6.1, 0, 9.75], rotationY: -2.15, clip: 'Pistol_Idle_Loop', holdPhase: 0.55 },
  ],
  'cyberpunk/floodline_interchange': [
    // Street ronin & edgerunner flanking the left neon noodle promenade (roadway kept clear for traffic).
    { presetId: 'cyber_ronin', position: [-4.2, 0, 15.2], rotationY: 0.65, clip: 'Sword_Idle', holdPhase: 0.25 },
    { presetId: 'cyber_edgerunner', position: [-4.15, 0, 12.2], rotationY: 0.35, clip: 'Sword_Idle', holdPhase: 0.6 },
  ],
  'monsters/skullgate-ossuary': [
    // Orc warlord, troll sentinel, prowling dire wolf & soaring ember wyvern over the Skull Portal.
    { presetId: 'monster_orc_warlord', position: [-2.15, 2.4, 13.4], rotationY: 0.28, clip: 'Sword_Idle', holdPhase: 0.35 },
    { presetId: 'monster_troll_brute', position: [2.25, 2.4, 13.4], rotationY: -0.32, clip: 'Sword_Idle', holdPhase: 0.5 },
    { presetId: 'monster_dire_wolf', position: [-3.8, 2.4, 17.6], rotationY: 0.55, clip: 'Run', holdPhase: 0.22 },
    { presetId: 'monster_ember_drake', position: [2.4, 7.4, 8.2], rotationY: -0.45, clip: 'Fly_Flap', holdPhase: 0.4 },
  ],
  'monsters/ash-king-colonnade': [
    // Lurking troll brute & giant spider inside the candlelit catacomb.
    { presetId: 'monster_troll_brute', position: [0.0, 0.16, 7.4], rotationY: 0.15, clip: 'Sword_Idle', holdPhase: 0.4 },
    { presetId: 'monster_giant_spider', position: [-2.6, 0.16, 10.6], rotationY: 0.95, clip: 'Attack', holdPhase: 0.3 },
  ],
}

export interface RoutePointLight {
  position: readonly [number, number, number]
  color: string
  intensity: number
  distance: number
}

/** Local colored practical PointLights placed on desktop hero routes for true normal-shaded bounce. */
const ROUTE_LIGHTS: Readonly<Partial<Record<`${ContextPackKey}/${string}`, readonly RoutePointLight[]>>> = {
  'cyberpunk/mercy_line': [
    { position: [-8.6, 2.3, 6.2], color: '#ffaa44', intensity: 4.5, distance: 11 },
    { position: [-8.0, 2.4, 8.2], color: '#38f6ff', intensity: 7.5, distance: 13 },
    { position: [-5.4, 2.2, 9.6], color: '#ff4ad8', intensity: 7.0, distance: 13 },
    { position: [-4.0, 2.2, 7.6], color: '#44e8ff', intensity: 6.5, distance: 13 },
  ],
  'cyberpunk/floodline_interchange': [
    { position: [0.5, 4.8, 4.5], color: '#4ef6ff', intensity: 22, distance: 22 },
    { position: [2.2, 3.2, 13.5], color: '#ff4ad8', intensity: 12, distance: 16 },
    { position: [-4.2, 2.2, 14.8], color: '#ffaa48', intensity: 8, distance: 14 },
  ],
  'monsters/skullgate-ossuary': [
    { position: [-2.6, 3.6, 19.4], color: '#ff8828', intensity: 16, distance: 14 },
    { position: [2.6, 3.6, 19.4], color: '#ff8828', intensity: 16, distance: 14 },
    { position: [0, 5.2, 10.6], color: '#ff621c', intensity: 18, distance: 18 },
    { position: [0, 3.4, 7.2], color: '#38e880', intensity: 11, distance: 14 },
  ],
  'monsters/ash-king-colonnade': [
    // Entry catacomb practicals (stop 1/4)
    { position: [1.1, 1.4, 7.0], color: '#ffaa42', intensity: 8, distance: 12 },
    { position: [-3.0, 2.4, 11.2], color: '#42d896', intensity: 7, distance: 14 },
    // Grand Vaulted Hall practicals (neutral/warm foreground contrast + even luminous emerald mid/back hall)
    { position: [0.0, 2.9, -9.6], color: '#54ff8e', intensity: 23, distance: 22 },
    { position: [-2.4, 6.2, -9.0], color: '#50f88e', intensity: 14, distance: 24 },
    { position: [2.4, 6.2, -9.0], color: '#50f88e', intensity: 14, distance: 24 },
    { position: [0.0, 3.6, -5.8], color: '#8ae8b8', intensity: 10, distance: 14 },
    { position: [0.0, 6.6, -2.2], color: '#ff9634', intensity: 12, distance: 14 },
    { position: [0.0, 7.0, -7.1], color: '#ff9836', intensity: 13, distance: 14 },
  ],
  'medieval/harrowgate': [
    { position: [-2.0, 4.8, 10.0], color: '#ffb852', intensity: 10, distance: 13 },
    { position: [1.8, 4.8, 10.0], color: '#ffb852', intensity: 10, distance: 13 },
    { position: [-1.0, 3.7, 9.7], color: '#ff9b3c', intensity: 5.5, distance: 9 },
  ],
  'ww2/alderwick-exchange': [
    { position: [-29.4, 1.9, -3.2], color: '#ff7a22', intensity: 18, distance: 14 },
  ],
}

export function routeCastFor(context: ContextPackKey, layoutId?: string): readonly AvatarPlacement[] {
  if (!layoutId) return []
  return ROUTE_CAST[`${context}/${layoutId}`] ?? []
}

export function routeLightsFor(context: ContextPackKey, layoutId?: string): readonly RoutePointLight[] {
  if (!layoutId) return []
  return ROUTE_LIGHTS[`${context}/${layoutId}`] ?? []
}
