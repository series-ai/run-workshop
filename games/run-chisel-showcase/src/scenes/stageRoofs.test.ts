import { describe, expect, it } from 'vitest'
import { INITIAL_ROOFS, stageRoofs } from './stageRoofs'

describe('stageRoofs', () => {
  it('starts with roofs off in the overview and on in the route preview', () => {
    expect(INITIAL_ROOFS).toEqual({ overview: false, route: true })
  })

  it('turns the route roofs on each time the route preview opens and keeps the overview setting', () => {
    const overviewOn = stageRoofs(INITIAL_ROOFS, { type: 'toggle', view: 'overview' })
    const routeOff = stageRoofs(overviewOn, { type: 'toggle', view: 'route' })
    expect(routeOff).toEqual({ overview: true, route: false })
    expect(stageRoofs(routeOff, { type: 'open-route' })).toEqual({ overview: true, route: true })
  })

  it('resets both settings when a layout is selected', () => {
    expect(stageRoofs({ overview: true, route: false }, { type: 'select-layout' })).toBe(INITIAL_ROOFS)
  })
})
