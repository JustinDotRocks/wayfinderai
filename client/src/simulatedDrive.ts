export const OFF_ROUTE_THRESHOLD_METERS = 100
export const OFF_ROUTE_OFFSET_METERS = 500
export const STEP_INTERVAL_MS = 500

const EARTH_RADIUS_METERS = 6371000
const METERS_PER_DEGREE_LATITUDE = 111320

export type DrivePoint = {
  latitude: number
  longitude: number
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180
}

function haversineMeters(from: DrivePoint, to: DrivePoint): number {
  const fromLat = toRadians(from.latitude)
  const toLat = toRadians(to.latitude)
  const deltaLat = toRadians(to.latitude - from.latitude)
  const deltaLng = toRadians(to.longitude - from.longitude)
  const haversine =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(fromLat) * Math.cos(toLat) * Math.sin(deltaLng / 2) ** 2
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(haversine)))
}

export function nearestVertexIndex(
  point: DrivePoint,
  geometry: DrivePoint[],
): number {
  let nearestIndex = 0
  let nearestDistance = Infinity
  for (let index = 0; index < geometry.length; index += 1) {
    const vertex = geometry[index]
    if (!vertex) {
      continue
    }
    const distance = haversineMeters(point, vertex)
    if (distance < nearestDistance) {
      nearestDistance = distance
      nearestIndex = index
    }
  }
  return nearestIndex
}

export function distanceToRouteMeters(
  point: DrivePoint,
  geometry: DrivePoint[],
): number {
  if (geometry.length === 0) {
    return Infinity
  }
  const nearest = geometry[nearestVertexIndex(point, geometry)]
  if (!nearest) {
    return Infinity
  }
  return haversineMeters(point, nearest)
}

export function offsetPoint(point: DrivePoint, meters: number): DrivePoint {
  return {
    latitude: point.latitude + meters / METERS_PER_DEGREE_LATITUDE,
    longitude: point.longitude,
  }
}

export function stopIndices(
  geometry: DrivePoint[],
  places: DrivePoint[],
): number[] {
  return places.map((place) => nearestVertexIndex(place, geometry))
}

export function remainingPlaces<T extends DrivePoint>(
  currentIndex: number,
  indices: number[],
  places: T[],
): T[] {
  if (places.length === 0) {
    return []
  }
  const remaining: T[] = []
  for (let index = 0; index < places.length; index += 1) {
    const place = places[index]
    const stopIndex = indices[index]
    if (place === undefined || stopIndex === undefined) {
      continue
    }
    if (stopIndex > currentIndex) {
      remaining.push(place)
    }
  }
  const destination = places[places.length - 1]
  if (destination === undefined) {
    return remaining
  }
  if (remaining[remaining.length - 1] !== destination) {
    const existing = remaining.lastIndexOf(destination)
    if (existing >= 0) {
      remaining.splice(existing, 1)
    }
    remaining.push(destination)
  }
  if (remaining.length > 5) {
    return [...remaining.slice(0, 4), destination]
  }
  return remaining
}
