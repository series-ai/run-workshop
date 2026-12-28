import type { ContextPackKey } from '@chisel/contracts/packs'
import { stageRouteLightsFor, type RoutePointLightSpec } from '@chisel/contracts/stageAtmosphere'
import type { AvatarPlacement } from './sceneLayouts'

/**
 * Curated living character cast for construction-kit route preview views.
 * Rendered only during eye-level route previews so overview/roofs draw-call budgets stay untouched.
 */
const ROUTE_CAST: Readonly<Partial<Record<`${ContextPackKey}/${string}`, readonly AvatarPlacement[]>>> = {
  'medieval/harrowgate': [
    // Gatehouse approach guards, halberdier, ranger & torchbearer flanking the cobbled causeway.
    { presetId: 'medieval_knight', position: [-2.15, 0.14, -21.4], rotationY: 2.65, clip: 'Sword_Idle', holdPhase: 0.25 },
    { presetId: 'medieval_halberdier', position: [-2.85, 0.14, -23.4], rotationY: 2.35, clip: 'Sword_Idle', holdPhase: 0.45 },
    { presetId: 'medieval_squire', position: [2.25, 0.14, -20.8], rotationY: -2.45, clip: 'Idle_Torch_Loop', holdPhase: 0.4 },
    { presetId: 'medieval_ranger', position: [2.85, 0.14, -23.1], rotationY: -2.35, clip: 'Idle_Loop', holdPhase: 0.6 },
    // Keep Solar royal court standing naturally beside the feast table & dais.
    { presetId: 'medieval_king', position: [-0.35, 2.86, 8.9], rotationY: 0.35, clip: 'Idle_Loop', holdPhase: 0.3 },
    { presetId: 'medieval_queen', position: [0.85, 2.86, 9.2], rotationY: -0.35, clip: 'Idle_Loop', holdPhase: 0.5 },
    { presetId: 'medieval_wizard', position: [1.95, 2.86, 10.1], rotationY: -0.85, clip: 'Idle_Loop', holdPhase: 0.15 },
  ],
  'ww2/kestrel-head-front': [
    // Allied squad advancing down the bombed French street (rifleman, officer, paratrooper, medic, radioman).
    { presetId: 'ww2_rifleman', position: [-19.4, 0.24, -22.3], rotationY: 1.48, clip: 'Ranged_2H_Aiming', holdPhase: 0.35 },
    { presetId: 'ww2_officer', position: [-17.4, 0.24, -19.8], rotationY: 1.95, clip: 'Pistol_Idle_Loop', holdPhase: 0.2 },
    { presetId: 'ww2_paratrooper', position: [-15.2, 0.24, -22.4], rotationY: 1.38, clip: 'Pistol_Idle_Loop', holdPhase: 0.5 },
    { presetId: 'ww2_medic', position: [-13.6, 0.24, -19.9], rotationY: 1.72, clip: 'Idle_Loop', holdPhase: 0.4 },
    { presetId: 'ww2_radioman', position: [-11.8, 0.24, -21.4], rotationY: 1.52, clip: 'Idle_Loop', holdPhase: 0.55 },
    // Coastal trench MG post crew overlooking the misty battleship channel at route end.
    { presetId: 'ww2_rifleman', position: [-16.35, 1.14, 3.85], rotationY: 0.22, clip: 'Ranged_2H_Aiming', holdPhase: 0.28 },
    { presetId: 'ww2_commando', position: [-13.65, 1.14, 4.15], rotationY: -0.28, clip: 'Pistol_Idle_Loop', holdPhase: 0.42 },
  ],
  'ww2/alderwick-exchange': [
    // Checkpoint & rail hub garrison (officer, Commonwealth tommy, British commando, field nurse, resistance partisan).
    { presetId: 'ww2_officer', position: [-30.6, 0.24, -1.1], rotationY: -1.42, clip: 'Pistol_Idle_Loop', holdPhase: 0.25 },
    { presetId: 'ww2_tommy', position: [-30.4, 0.24, 1.25], rotationY: -1.78, clip: 'Ranged_2H_Aiming', holdPhase: 0.45 },
    { presetId: 'ww2_commando', position: [-27.8, 0.24, -1.45], rotationY: -1.55, clip: 'Pistol_Idle_Loop', holdPhase: 0.35 },
    { presetId: 'ww2_field_nurse', position: [-26.1, 0.24, 1.15], rotationY: -1.85, clip: 'Idle_Loop', holdPhase: 0.2 },
    { presetId: 'ww2_resistance', position: [-25.2, 0.24, -1.2], rotationY: -1.6, clip: 'Pistol_Idle_Loop', holdPhase: 0.3 },
    // Market square / church patrol visible at route end.
    { presetId: 'ww2_paratrooper', position: [25.6, 0.24, 4.2], rotationY: -0.95, clip: 'Pistol_Idle_Loop', holdPhase: 0.35 },
    { presetId: 'ww2_medic', position: [27.2, 0.24, 5.4], rotationY: -1.45, clip: 'Idle_Loop', holdPhase: 0.5 },
  ],
  'ww2/terncombe-strand': [
    // Coastal battery garrison along the misty beach approach and cliff casemate.
    { presetId: 'ww2_tommy', position: [7.6, 1.14, -9.4], rotationY: 0.35, clip: 'Ranged_2H_Aiming', holdPhase: 0.32 },
    { presetId: 'ww2_officer', position: [10.4, 1.14, -9.8], rotationY: -0.35, clip: 'Pistol_Idle_Loop', holdPhase: 0.25 },
    { presetId: 'ww2_sapper', position: [20.1, 0.24, -1.6], rotationY: 0.18, clip: 'Walk_Loop', holdPhase: 0.35 },
    { presetId: 'ww2_radioman', position: [22.1, 0.24, -0.8], rotationY: -0.22, clip: 'Idle_Loop', holdPhase: 0.48 },
  ],
  'ww2/bramley-parcel-yard': [
    // Autumn field camp & orchard supply depot crew (field nurse, officer, medic, rifleman).
    { presetId: 'ww2_officer', position: [10.4, 0.24, 8.8], rotationY: 0.48, clip: 'Pistol_Idle_Loop', holdPhase: 0.22 },
    { presetId: 'ww2_field_nurse', position: [13.2, 0.24, 5.6], rotationY: -0.65, clip: 'Idle_Loop', holdPhase: 0.35 },
    { presetId: 'ww2_medic', position: [10.8, 0.24, 4.2], rotationY: 0.28, clip: 'Idle_Loop', holdPhase: 0.5 },
    // Command barn war-room briefing at route end.
    { presetId: 'ww2_officer', position: [-12.6, 0.24, -0.5], rotationY: 1.4, clip: 'Idle_Loop', holdPhase: 0.25 },
    { presetId: 'ww2_radioman', position: [-11.4, 0.24, 0.85], rotationY: 2.2, clip: 'Idle_Loop', holdPhase: 0.42 },
  ],
  'ww2/ashfold-mail-field': [
    // Forward airstrip pilots and ground crew near the dispersal and briefing billet.
    { presetId: 'ww2_pilot', position: [-10.9, 0.24, -2.6], rotationY: -0.5, clip: 'Pistol_Idle_Loop', holdPhase: 0.25 },
    { presetId: 'ww2_radioman', position: [-13.1, 0.24, -1.8], rotationY: 0.65, clip: 'Idle_Loop', holdPhase: 0.4 },
    { presetId: 'ww2_pilot', position: [-5.1, 1.14, 11.4], rotationY: -2.4, clip: 'Idle_Loop', holdPhase: 0.3 },
  ],
  'ww2/ordnance-proving-ground': [
    // 1.80 m reference crew positioned at exact apron surface Y = 0.260 m, clear of lugs & with bright sky/apron hand contrast.
    { presetId: 'ww2_officer', position: [-17.2, 0.26, 0.4], rotationY: 0.65, clip: 'Pistol_Idle_Loop', holdPhase: 0.25 },
    { presetId: 'ww2_tommy', position: [6.6, 0.26, 1.4], rotationY: -0.35, clip: 'Idle_Loop', holdPhase: 0.35 },
    { presetId: 'ww2_pilot', position: [10.2, 0.26, 0.2], rotationY: -0.45, clip: 'Idle_Loop', holdPhase: 0.3 },
    { presetId: 'ww2_radioman', position: [-9.6, 0.26, 0.8], rotationY: 0.55, clip: 'Idle_Loop', holdPhase: 0.45 },
    { presetId: 'ww2_medic', position: [-10.4, 0.26, -19.1], rotationY: 0.12, clip: 'Idle_Loop', holdPhase: 0.3 },
    { presetId: 'ww2_paratrooper', position: [1.7, 0.26, -19.1], rotationY: -0.12, clip: 'Idle_Loop', holdPhase: 0.4 },
  ],
  'sim/bellwater_cut': [
    // Repair quay morning: builder heading out, barista by the red parasol table, gardener tending flowers.
    { presetId: 'sim_builder', position: [-21.6, 0.158, 1.4], rotationY: 2.75, clip: 'Idle_Loop', holdPhase: 0.25 },
    { presetId: 'sim_barista', position: [-23.4, 0.158, 3.6], rotationY: 2.35, clip: 'Idle_Talking_Loop', holdPhase: 0.4 },
    { presetId: 'sim_gardener', position: [-21.5, 0.158, 5.1], rotationY: -2.45, clip: 'Idle_Loop', holdPhase: 0.55 },
    // Quayside Café plaza at route end: welcoming barista, strolling businesswoman & courier.
    { presetId: 'sim_barista', position: [22.9, 0.158, -8.65], rotationY: 0.12, clip: 'Idle_Talking_Loop', holdPhase: 0.3 },
    { presetId: 'sim_businesswoman', position: [21.65, 0.158, -7.85], rotationY: 0.65, clip: 'Walk_Formal_Loop', holdPhase: 0.2 },
    { presetId: 'sim_courier', position: [23.85, 0.158, -7.55], rotationY: -0.52, clip: 'Idle_Loop', holdPhase: 0.45 },
  ],
  'sim/lantern_steps': [
    // Florist shop & sunlit zebra crosswalk at route start.
    { presetId: 'sim_gardener', position: [-0.25, 0.158, -16.6], rotationY: 2.7, clip: 'Idle_Loop', holdPhase: 0.32 },
    { presetId: 'sim_courier', position: [-1.85, 0.158, -11.4], rotationY: 1.55, clip: 'Jog_Fwd_Loop', holdPhase: 0.25 },
    { presetId: 'sim_student', position: [0.65, 0.158, -10.8], rotationY: -1.45, clip: 'Walk_Loop', holdPhase: 0.45 },
    // Elevated footbridge pedestrians heading into the downtown market arcade at route end.
    { presetId: 'sim_businesswoman', position: [9.4, 1.07, 1.28], rotationY: -1.65, clip: 'Walk_Formal_Loop', holdPhase: 0.28 },
    { presetId: 'sim_student', position: [10.6, 1.07, 0.72], rotationY: -1.35, clip: 'Idle_Loop', holdPhase: 0.5 },
  ],
  'sim/kestrel_cross': [
    // Park jogger, courier, gardener, barista & neighbors standing cleanly past the pergola posts.
    { presetId: 'sim_student', position: [13.0, 0.158, 14.0], rotationY: 0.12, clip: 'Jog_Fwd_Loop', holdPhase: 0.22 },
    { presetId: 'sim_gardener', position: [12.15, 0.158, 12.6], rotationY: 0.85, clip: 'Idle_Loop', holdPhase: 0.4 },
    { presetId: 'sim_barista', position: [13.9, 0.158, 12.4], rotationY: -0.95, clip: 'Idle_Loop', holdPhase: 0.5 },
    { presetId: 'sim_courier', position: [11.2, 0.158, 13.8], rotationY: 0.45, clip: 'Jog_Fwd_Loop', holdPhase: 0.35 },
    // Bright studio office team at route end.
    { presetId: 'sim_businesswoman', position: [7.05, 0.158, -9.4], rotationY: 0.55, clip: 'Idle_Talking_Loop', holdPhase: 0.3 },
    { presetId: 'sim_courier', position: [9.35, 0.158, -9.35], rotationY: -0.65, clip: 'Idle_Loop', holdPhase: 0.45 },
  ],
  'sim/halden_viaduct': [
    // Busy downtown sidewalk: director, police officer, chef & site builder.
    { presetId: 'sim_businesswoman', position: [-14.2, 0.158, 15.1], rotationY: -1.52, clip: 'Walk_Formal_Loop', holdPhase: 0.3 },
    { presetId: 'sim_police', position: [-12.0, 0.158, 15.8], rotationY: -1.65, clip: 'Idle_Lantern_Loop', holdPhase: 0.55 },
    { presetId: 'sim_chef', position: [-15.8, 0.158, 16.5], rotationY: 2.85, clip: 'Idle_Lantern_Loop', holdPhase: 0.18 },
    { presetId: 'sim_builder', position: [-10.4, 0.158, 13.0], rotationY: -0.25, clip: 'Idle_Loop', holdPhase: 0.42 },
    // Viaduct overlook terrace commuters & coffee cart barista framing the HOTEL skyline at route end.
    { presetId: 'sim_student', position: [-12.6, 3.116, -13.4], rotationY: 2.45, clip: 'Idle_Loop', holdPhase: 0.35 },
    { presetId: 'sim_courier', position: [-6.6, 3.116, -13.6], rotationY: -2.55, clip: 'Walk_Loop', holdPhase: 0.25 },
    { presetId: 'sim_barista', position: [-14.2, 3.116, -14.4], rotationY: 2.15, clip: 'Idle_Talking_Loop', holdPhase: 0.4 },
  ],
  'sim/alder_exchange': [
    // Commuters & civic crew crossing the zebra crosswalk and foreground sidewalk.
    { presetId: 'sim_doctor', position: [1.55, 0.158, 11.4], rotationY: 0.25, clip: 'Idle_Loop', holdPhase: 0.28 },
    { presetId: 'sim_firefighter', position: [3.2, 0.158, 13.2], rotationY: -0.85, clip: 'Idle_Shield_Loop', holdPhase: 0.6 },
    { presetId: 'sim_detective', position: [0.65, 0.158, 13.35], rotationY: 0.45, clip: 'Idle_Lantern_Loop', holdPhase: 0.15 },
    { presetId: 'sim_paramedic', position: [2.4, 0.158, 12.1], rotationY: -0.4, clip: 'Idle_Loop', holdPhase: 0.35 },
    // Lit station concourse commuters checking the departure boards & lockers at route end.
    { presetId: 'sim_businesswoman', position: [2.45, 0.158, -10.2], rotationY: -0.45, clip: 'Idle_Loop', holdPhase: 0.3 },
    { presetId: 'sim_courier', position: [-1.15, 0.158, -10.1], rotationY: 0.55, clip: 'Idle_Talking_Loop', holdPhase: 0.4 },
    { presetId: 'sim_barista', position: [3.65, 0.158, -10.6], rotationY: -0.95, clip: 'Idle_Loop', holdPhase: 0.5 },
  ],
  'sim/marrow_interchange': [
    // Bustling Food Street plaza: chef running the hotdog cart, diners & downtown walkers.
    { presetId: 'sim_chef', position: [-14.2, 0.158, 2.35], rotationY: -1.45, clip: 'Idle_Talking_Loop', holdPhase: 0.28 },
    { presetId: 'sim_student', position: [-15.55, 0.158, 0.95], rotationY: 0.85, clip: 'Idle_Loop', holdPhase: 0.42 },
    { presetId: 'sim_businesswoman', position: [-12.6, 0.158, -0.2], rotationY: -1.85, clip: 'Walk_Formal_Loop', holdPhase: 0.35 },
    { presetId: 'sim_courier', position: [-17.4, 0.158, -0.85], rotationY: 1.55, clip: 'Jog_Fwd_Loop', holdPhase: 0.2 },
    { presetId: 'sim_police', position: [-10.8, 0.158, 2.8], rotationY: -1.65, clip: 'Idle_Loop', holdPhase: 0.5 },
  ],
  'cyberpunk/mercy_line': [
    // Night-market cyber citizens, samurai, synth idol, rigger, vendor, ripperdoc & heavy patrol beneath the glowing archway.
    { presetId: 'cyber_street_samurai', position: [-6.8, 0, 8.25], rotationY: -1.42, clip: 'Idle_Shield_Loop', holdPhase: 0.3 },
    { presetId: 'cyber_synth_idol', position: [-5.1, 0, 7.35], rotationY: -1.8, clip: 'Dance_Loop', holdPhase: 0.48 },
    { presetId: 'cyber_drone_rigger', position: [-8.55, 0, 7.12], rotationY: 0.55, clip: 'Idle_Loop', holdPhase: 0.2 },
    { presetId: 'cyber_street_vendor', position: [-9.65, 0, 5.25], rotationY: 0.15, clip: 'Idle_Talking_Loop', holdPhase: 0.35 },
    { presetId: 'cyber_heavy_trooper', position: [-5.8, 0, 9.65], rotationY: -2.15, clip: 'Idle_Shield_Loop', holdPhase: 0.55 },
    { presetId: 'cyber_ripperdoc', position: [-7.65, 0, 8.95], rotationY: -1.15, clip: 'Idle_FoldArms_Loop', holdPhase: 0.4 },
    // Clinic medbay attendant at upper deck route end.
    { presetId: 'cyber_neon_hacker', position: [-12.75, 5.72, 9.65], rotationY: -2.15, clip: 'Idle_Loop', holdPhase: 0.25 },
  ],
  'cyberpunk/floodline_interchange': [
    // Techwear merc, diner patron, streetwalker, bounty hunter & cat-screen idol framed cleanly along the neon noodle promenade.
    { presetId: 'cyber_street_vendor', position: [-4.12, 0, 17.5], rotationY: -1.35, clip: 'Idle_Talking_Loop', holdPhase: 0.25 },
    { presetId: 'cyber_synth_idol', position: [-4.22, 0, 15.65], rotationY: 0.72, clip: 'Dance_Loop', holdPhase: 0.4 },
    { presetId: 'cyber_neon_hacker', position: [-2.05, 0, 16.5], rotationY: 2.95, clip: 'Walk_Loop', holdPhase: 0.32 },
    { presetId: 'cyber_bio_mechanic', position: [-4.32, 0, 13.5], rotationY: 0.58, clip: 'Pistol_Idle_Loop', holdPhase: 0.25 },
    { presetId: 'cyber_corp_exec', position: [-4.45, 0, 11.4], rotationY: 0.42, clip: 'Walk_Formal_Loop', holdPhase: 0.35 },
    { presetId: 'cyber_bounty_hunter', position: [-4.15, 0, 9.2], rotationY: 0.32, clip: 'Pistol_Idle_Loop', holdPhase: 0.6 },
    // Highway bridge patrol framing the FLOODLINE portal at route end.
    { presetId: 'cyber_heavy_trooper', position: [-3.5, 2.8, -6.8], rotationY: 0.4, clip: 'Idle_Shield_Loop', holdPhase: 0.35 },
    { presetId: 'cyber_corp_sec', position: [3.2, 2.8, -7.4], rotationY: -0.5, clip: 'Ranged_2H_Aiming', holdPhase: 0.25 },
  ],
  'cyberpunk/kettle_row': [
    // Foreground vending-machine shopper + alley walkers, heavy soldier & breather punk framing the stepped neon corridor.
    { presetId: 'cyber_drone_rigger', position: [-6.15, 0, 2.55], rotationY: 2.95, clip: 'Idle_Loop', holdPhase: 0.35 },
    { presetId: 'cyber_corp_sec', position: [1.8, 0, 3.6], rotationY: 1.5, clip: 'Ranged_2H_Aiming', holdPhase: 0.3 },
    { presetId: 'cyber_ripperdoc', position: [-0.8, 0, 4.9], rotationY: 1.85, clip: 'Idle_FoldArms_Loop', holdPhase: 0.45 },
    { presetId: 'cyber_street_vendor', position: [3.2, 0, 4.7], rotationY: 2.3, clip: 'Idle_Talking_Loop', holdPhase: 0.25 },
  ],
  'cyberpunk/kettle_court': [
    // Commuters inside the Floodline monorail tram at route start.
    { presetId: 'cyber_street_samurai', position: [-2.05, 0.37, 20.5], rotationY: 1.35, clip: 'Idle_FoldArms_Loop', holdPhase: 0.3 },
    { presetId: 'cyber_neon_hacker', position: [-0.35, 0.37, 19.72], rotationY: 2.65, clip: 'Idle_Loop', holdPhase: 0.55 },
    // Plaza hero gazing up at the turquoise holo-dragon + cyber-cat idol & drone runner around the cyber taxi & ramen stall.
    { presetId: 'cyber_corp_exec', position: [-3.55, 0, 11.45], rotationY: -2.9, clip: 'Idle_Lantern_Loop', holdPhase: 0.25 },
    { presetId: 'cyber_synth_idol', position: [-2.55, 0, 10.2], rotationY: -0.65, clip: 'Dance_Loop', holdPhase: 0.35 },
    { presetId: 'cyber_drone_rigger', position: [0.35, 0, 10.6], rotationY: -1.8, clip: 'Walk_Loop', holdPhase: 0.4 },
  ],
  'cyberpunk/mercy_line_open': [
    // Foreground boulevard duo, night-market ramen vendor & patron, northern cryo-clinic ripperdoc & patient, med-van attendant.
    { presetId: 'cyber_neon_hacker', position: [-4.9, 0, 14.8], rotationY: 1.35, clip: 'Idle_TalkingPhone_Loop', unarmed: true },
    { presetId: 'cyber_street_samurai', position: [4.9, 0, 15.2], rotationY: -1.45, clip: 'Idle_FoldArms_Loop', unarmed: true },
    { presetId: 'cyber_street_vendor', position: [-16.5, 0, -5.77], rotationY: 3.14, clip: 'Shopkeeper_Serve', unarmed: true },
    { presetId: 'cyber_corp_exec', position: [-16.5, 0, -7.9], rotationY: 0, clip: 'Idle_Loop', unarmed: true },
    { presetId: 'cyber_ripperdoc', position: [-5.3, 0, -27.6], rotationY: 0, clip: 'Idle_Talking_Loop', unarmed: true },
    { presetId: 'cyber_bio_mechanic', position: [-5.3, 0, -26.0], rotationY: 3.14, clip: 'Idle_Loop', unarmed: true },
    { presetId: 'cyber_transit_worker', position: [20.2, 0, -5.6], rotationY: 1.95, clip: 'Idle_Loop', unarmed: true },
  ],
  'cyberpunk/kettle_row_open': [
    // Lantern-alley regulars, northern noodle bar shopkeeper & samurai patron, food-truck customer, and transit commuter.
    { presetId: 'cyber_drone_rigger', position: [-2.55, 0, 5.2], rotationY: 1.57, clip: 'Idle_Loop', unarmed: true },
    { presetId: 'cyber_neon_hacker', position: [2.55, 0, 6.8], rotationY: -1.57, clip: 'Idle_TalkingPhone_Loop', unarmed: true },
    { presetId: 'cyber_street_vendor', position: [6.0, 0, -27.82], rotationY: 0, clip: 'Shopkeeper_Idle_Loop', unarmed: true },
    { presetId: 'cyber_street_samurai', position: [6.0, 0, -25.1], rotationY: 3.14, clip: 'Idle_FoldArms_Loop', unarmed: true },
    { presetId: 'cyber_nomad', position: [-27.4, 0, 5.5], rotationY: -0.15, clip: 'Idle_Loop', unarmed: true },
    { presetId: 'cyber_corp_exec', position: [27.6, 0, -7.23], rotationY: 3.14, clip: 'Idle_TalkingPhone_Loop', unarmed: true },
  ],
  'cyberpunk/spillway_dispatch_open': [
    // Loading-dock crew, under-viaduct mechanic, open dispatch-bay technician, and cargo inspector.
    { presetId: 'cyber_transit_worker', position: [-14.5, 0, 19.3], rotationY: 1.57, clip: 'Idle_Talking_Loop', unarmed: true },
    { presetId: 'cyber_nomad', position: [-13.4, 0, 19.3], rotationY: -1.57, clip: 'Idle_Loop', unarmed: true },
    { presetId: 'cyber_bio_mechanic', position: [-6.5, 0, 9.2], rotationY: 3.14, clip: 'Idle_FoldArms_Loop', unarmed: true },
    { presetId: 'cyber_bench_technician', position: [22.4, 0.123, -19.28], rotationY: 3.14, clip: 'Idle_Loop', unarmed: true },
    { presetId: 'cyber_drone_rigger', position: [7.8, 0, -8.69], rotationY: -0.89, clip: 'Idle_TalkingPhone_Loop', unarmed: true },
  ],
  'cyberpunk/kettle_court_open': [
    // Southern noodle-bar hawker & diner, food-court server & patron, plus synth-idol & fan beneath the holo dragon.
    { presetId: 'cyber_street_vendor', position: [-9.0, 0, 29.18], rotationY: 3.14, clip: 'Shopkeeper_Beckon', unarmed: true },
    { presetId: 'cyber_corp_exec', position: [-9.0, 0, 26.5], rotationY: 0, clip: 'Idle_Loop', unarmed: true },
    { presetId: 'cyber_street_vendor', position: [-11.6, 0, -3.77], rotationY: 3.14, clip: 'Shopkeeper_Serve', unarmed: true },
    { presetId: 'cyber_neon_hacker', position: [-11.6, 0, -5.88], rotationY: 0, clip: 'Idle_Talking_Loop', unarmed: true },
    { presetId: 'cyber_synth_idol', position: [3.8, 0, 2.0], rotationY: -1.25, clip: 'Dance_Loop', unarmed: true },
    { presetId: 'cyber_drone_rigger', position: [5.0, 0, 2.0], rotationY: -1.57, clip: 'Idle_Loop', unarmed: true },
  ],
  'cyberpunk/floodline_interchange_open': [
    // Curbside HUMAN FOOD ramen patrons, expressway security, east portal marshal, staged checkpoint inspection, north patrol, west tech.
    { presetId: 'cyber_neon_hacker', position: [-20.5, 0, 8.6], rotationY: 0, clip: 'Idle_TalkingPhone_Loop', unarmed: true },
    { presetId: 'cyber_corp_sec', position: [-14.0, 0, 9.15], rotationY: 2.4, clip: 'Idle_FoldArms_Loop' },
    { presetId: 'cyber_transit_worker', position: [24.9, 0, 9.1], rotationY: 2.5, clip: 'Idle_Loop', unarmed: true },
    { presetId: 'cyber_heavy_trooper', position: [-9.1, 0, 14.0], rotationY: 1.57, clip: 'Idle_Loop' },
    { presetId: 'cyber_nomad', position: [-7.5, 0, 14.0], rotationY: -1.57, clip: 'HandsUp_Idle_Loop', unarmed: true },
    { presetId: 'cyber_corp_sec', position: [5.1, 0, -23.3], rotationY: -1.4, clip: 'Idle_Loop' },
    { presetId: 'cyber_bench_technician', position: [-24.8, 0, -9.15], rotationY: 0.7, clip: 'Idle_Loop', unarmed: true },
  ],
  'cyberpunk/quay_aid_post_open': [
    // Taxi caller, aid-post clinic medics, open cryo triage intake team, waterfront tram attendant, and east-dock operator.
    { presetId: 'cyber_corp_exec', position: [-5.25, 0, 4.0], rotationY: -0.4, clip: 'Idle_TalkingPhone_Loop', unarmed: true },
    { presetId: 'cyber_ripperdoc', position: [-5.92, 0, -8.55], rotationY: -1.83, clip: 'Idle_Talking_Loop', unarmed: true },
    { presetId: 'cyber_bio_mechanic', position: [-7.25, 0, -8.95], rotationY: 1.3, clip: 'Idle_Loop', unarmed: true },
    { presetId: 'cyber_ripperdoc', position: [-7.74, 0, -14.15], rotationY: 1.15, clip: 'Idle_Talking_Loop', unarmed: true },
    { presetId: 'cyber_nomad', position: [-6.25, 0, -13.48], rotationY: -1.99, clip: 'Idle_Loop', unarmed: true },
    { presetId: 'cyber_transit_worker', position: [-10.0, 0, 21.25], rotationY: 0, clip: 'Idle_Loop', unarmed: true },
    { presetId: 'cyber_drone_rigger', position: [21.25, 0, -6.26], rotationY: 2.05, clip: 'Idle_FoldArms_Loop', unarmed: true },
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

export type RoutePointLight = RoutePointLightSpec

export function routeCastFor(context: ContextPackKey, layoutId?: string): readonly AvatarPlacement[] {
  if (!layoutId) return []
  return ROUTE_CAST[`${context}/${layoutId}`] ?? []
}

export function routeLightsFor(context: ContextPackKey, layoutId?: string): readonly RoutePointLight[] {
  return stageRouteLightsFor(context, layoutId)
}
