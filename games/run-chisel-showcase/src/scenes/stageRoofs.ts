/**
 * The roof setting of a construction-kit layout. The overview and the route preview keep separate
 * settings. The overview starts with roofs off, so the interiors show from above. The route preview
 * starts with roofs on each time it opens, so houses, chapels and cavern ceilings close the view at
 * eye level. Leaving the route preview restores the overview setting.
 */
export type RoofView = 'overview' | 'route'
export type StageRoofs = Readonly<Record<RoofView, boolean>>

export type StageRoofsAction =
  | { type: 'select-layout' }
  | { type: 'open-route' }
  | { type: 'toggle'; view: RoofView }

export const INITIAL_ROOFS: StageRoofs = { overview: false, route: true }

export function stageRoofs(state: StageRoofs, action: StageRoofsAction): StageRoofs {
  switch (action.type) {
    case 'select-layout':
      return INITIAL_ROOFS
    case 'open-route':
      return { ...state, route: INITIAL_ROOFS.route }
    case 'toggle':
      return { ...state, [action.view]: !state[action.view] }
    default:
      throw new Error(`Unknown roof action ${JSON.stringify(action satisfies never)}.`)
  }
}
