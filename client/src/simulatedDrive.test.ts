import { describe, expect, it } from 'vitest'
import {
  OFF_ROUTE_OFFSET_METERS,
  OFF_ROUTE_THRESHOLD_METERS,
  STEP_INTERVAL_MS,
  distanceToRouteMeters,
  nearestVertexIndex,
  offsetPoint,
  remainingPlaces,
  stopIndices,
} from './simulatedDrive.ts'

const origin = { latitude: 10.5, longitude: 20.25 }
const stop = { latitude: 10.7, longitude: 20.4 }
const destination = { latitude: 11.1, longitude: 21.2 }
const geometry = [origin, stop, destination]

describe('simulated drive helpers', () => {
  it('exports the drive constants', () => {
    expect(OFF_ROUTE_THRESHOLD_METERS).toBe(100)
    expect(OFF_ROUTE_OFFSET_METERS).toBe(500)
    expect(STEP_INTERVAL_MS).toBe(500)
  })

  it('returns the haversine distance to the nearest geometry vertex', () => {
    expect(distanceToRouteMeters(origin, geometry)).toBe(0)
    expect(distanceToRouteMeters(stop, geometry)).toBe(0)

    const nearerToStop = { latitude: 10.69, longitude: 20.39 }
    const distanceToStop = distanceToRouteMeters(nearerToStop, [stop])
    expect(distanceToRouteMeters(nearerToStop, geometry)).toBeCloseTo(
      distanceToStop,
      6,
    )
    expect(distanceToRouteMeters(origin, [])).toBe(Infinity)
  })

  it('returns the nearest geometry vertex index', () => {
    expect(nearestVertexIndex(origin, geometry)).toBe(0)
    expect(nearestVertexIndex(stop, geometry)).toBe(1)
    expect(nearestVertexIndex(destination, geometry)).toBe(2)
  })

  it('offsets latitude by 500 meters and leaves longitude unchanged', () => {
    const offset = offsetPoint(origin, OFF_ROUTE_OFFSET_METERS)
    expect(offset.latitude).toBeCloseTo(origin.latitude + 500 / 111320, 10)
    expect(offset.longitude).toBe(origin.longitude)
  })

  it('maps each place to the nearest geometry vertex', () => {
    expect(stopIndices(geometry, [stop, destination])).toEqual([1, 2])
    expect(stopIndices(geometry, [origin, destination])).toEqual([0, 2])
  })

  it('keeps later places and always puts the destination last', () => {
    const places = [stop, destination]
    const indices = stopIndices(geometry, places)

    expect(remainingPlaces(0, indices, places)).toEqual([stop, destination])
    expect(remainingPlaces(1, indices, places)).toEqual([destination])
    expect(remainingPlaces(2, indices, places)).toEqual([destination])
  })

  it('caps remaining places at 5 and keeps the destination last', () => {
    const places = [
      { latitude: 10.6, longitude: 20.3 },
      { latitude: 10.7, longitude: 20.4 },
      { latitude: 10.8, longitude: 20.5 },
      { latitude: 10.9, longitude: 20.6 },
      { latitude: 11.0, longitude: 20.7 },
      { latitude: 11.05, longitude: 20.8 },
      destination,
    ]
    const indices = [1, 2, 3, 4, 5, 6, 7]

    expect(remainingPlaces(0, indices, places)).toEqual([
      places[0],
      places[1],
      places[2],
      places[3],
      destination,
    ])
  })
})
