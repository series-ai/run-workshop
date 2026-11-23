import { expect, it } from 'vitest'
import { routeView } from './routeView'

it('keeps the eye above each authored point and faces into the destination at the last stop', () => {
  const route: [number, number, number][] = [[0, 0, 0], [0, 2, 4], [6, 2, 4]]
  const first = routeView(route, 0)
  const last = routeView(route, 2)
  expect(first.position).toEqual([0, 1.6, 0])
  expect(first.target[2]).toBeGreaterThan(0)
  expect(last.position).toEqual([6, 3.6, 4])
  expect(last.target[0]).toBeGreaterThan(6)
})

it('uses an authored look target only at the destination', () => {
  const route: [number, number, number][] = [[0, 0, 0], [0, 2, 4], [6, 2, 4]]
  const destination: [number, number, number] = [7, 3.2, 6]
  expect(routeView(route, 0, destination)).toEqual(routeView(route, 0))
  expect(routeView(route, 2, destination).target).toEqual(destination)
})
