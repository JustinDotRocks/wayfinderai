import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PlanTripScreen } from './PlanTripScreen.tsx'

const FAKE_LATITUDE = 40.1
const FAKE_LONGITUDE = -70.2
const DEFAULT_CENTER: [number, number] = [-98.5795, 39.8283]

type MarkerRecord = {
  lngLat: [number, number] | null
}

const mapState = vi.hoisted(() => ({
  centers: [] as Array<[number, number]>,
  fitBoundsCalls: [] as unknown[],
  cameraOps: [] as Array<'center' | 'fitBounds'>,
  markers: [] as MarkerRecord[],
  sources: new Map<string, { data: unknown }>(),
  layers: new Set<string>(),
  routeCoordinates: [] as Array<[number, number]>,
  setDataCalls: 0,
  addSourceCalls: 0,
  styleLoaded: true,
}))

function coordinatesFromData(data: unknown): Array<[number, number]> {
  if (!data || typeof data !== 'object') {
    return []
  }
  const geometry =
    'geometry' in data && data.geometry && typeof data.geometry === 'object'
      ? data.geometry
      : data
  if (
    !geometry ||
    typeof geometry !== 'object' ||
    !('coordinates' in geometry) ||
    !Array.isArray(geometry.coordinates)
  ) {
    return []
  }
  return geometry.coordinates as Array<[number, number]>
}

vi.mock('mapbox-gl', () => {
  class Map {
    loadFired = false
    loadListeners: Array<() => void> = []

    constructor(options: { center: [number, number] }) {
      mapState.centers.push(options.center)
    }

    setCenter(center: [number, number]) {
      mapState.centers.push(center)
      mapState.cameraOps.push('center')
    }

    on(event: string, callback: () => void) {
      if (event !== 'load') {
        return
      }
      if (this.loadFired) {
        this.loadListeners.push(callback)
        return
      }
      this.loadFired = true
      callback()
    }

    off(event: string, callback: () => void) {
      if (event !== 'load') {
        return
      }
      this.loadListeners = this.loadListeners.filter(
        (listener) => listener !== callback,
      )
    }

    isStyleLoaded() {
      return mapState.styleLoaded
    }

    addSource(id: string, source: { data: unknown }) {
      if (id === 'trip-route' && mapState.sources.has(id)) {
        throw new Error('Source trip-route already exists')
      }
      mapState.addSourceCalls += 1
      mapState.sources.set(id, { data: source.data })
      if (id === 'trip-route') {
        mapState.routeCoordinates = coordinatesFromData(source.data)
      }
    }

    getSource(id: string) {
      const source = mapState.sources.get(id)
      if (!source) {
        return undefined
      }
      return {
        setData: (data: unknown) => {
          source.data = data
          if (id === 'trip-route') {
            mapState.setDataCalls += 1
            mapState.routeCoordinates = coordinatesFromData(data)
          }
        },
      }
    }

    removeSource(id: string) {
      mapState.sources.delete(id)
    }

    addLayer(layer: { id: string }) {
      mapState.layers.add(layer.id)
    }

    getLayer(id: string) {
      return mapState.layers.has(id) ? { id } : undefined
    }

    removeLayer(id: string) {
      mapState.layers.delete(id)
    }

    fitBounds(bounds: unknown) {
      mapState.fitBoundsCalls.push(bounds)
      mapState.cameraOps.push('fitBounds')
    }

    remove() {
      mapState.sources.clear()
      mapState.layers.clear()
    }
  }

  class Marker {
    lngLat: [number, number] | null = null

    setLngLat(lngLat: [number, number]) {
      this.lngLat = lngLat
      return this
    }

    addTo() {
      mapState.markers.push(this)
      return this
    }

    remove() {
      mapState.markers = mapState.markers.filter((marker) => marker !== this)
    }
  }

  return {
    default: {
      Map,
      Marker,
      accessToken: '',
    },
  }
})

function mockGeolocationSuccess() {
  const getCurrentPosition = vi.fn((success: PositionCallback) => {
    success({
      coords: {
        latitude: FAKE_LATITUDE,
        longitude: FAKE_LONGITUDE,
        accuracy: 1,
        altitude: null,
        altitudeAccuracy: null,
        heading: null,
        speed: null,
        toJSON() {
          return this
        },
      },
      timestamp: 0,
      toJSON() {
        return this
      },
    })
  })

  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition },
  })
}

function mockGeolocationDenied() {
  const getCurrentPosition = vi.fn(
    (_success: PositionCallback, error?: PositionErrorCallback) => {
      error?.({
        code: 1,
        message: 'denied',
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
      })
    },
  )

  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition },
  })
}

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }
}

const routeGeometry = [
  { longitude: 20.25, latitude: 10.5 },
  { longitude: 20.4, latitude: 10.7 },
  { longitude: 21.2, latitude: 11.1 },
]

const plannedDraft = {
  status: 'planned',
  tripId: 'trip-1',
  origin: { name: 'Harbor Cafe', latitude: 10.5, longitude: 20.25 },
  destination: { name: 'River Park', latitude: 11.1, longitude: 21.2 },
  stops: [{ name: 'City Library', latitude: 10.7, longitude: 20.4 }],
  route: {
    geometry: routeGeometry,
    distanceMeters: 1200,
    durationSeconds: 180,
  },
}

const secondGeometry = [
  { longitude: 30.1, latitude: 12.2 },
  { longitude: 30.8, latitude: 12.9 },
]

const secondDraft = {
  status: 'planned',
  tripId: 'trip-2',
  origin: { name: 'North Pier', latitude: 12.2, longitude: 30.1 },
  destination: { name: 'South Dock', latitude: 12.9, longitude: 30.8 },
  stops: [],
  route: {
    geometry: secondGeometry,
    distanceMeters: 2500,
    durationSeconds: 240,
  },
}

const clarificationBody = {
  status: 'clarification',
  clarification: {
    question: 'Which neighborhood should I start in?',
    options: ['Downtown', 'The harbor'],
  },
}

const incompleteDraft = {
  ...plannedDraft,
  route: {
    distanceMeters: 1200,
    durationSeconds: 180,
  },
}

describe('Plan a trip route', () => {
  const fetchMock = vi.fn()
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    mapState.centers = []
    mapState.fitBoundsCalls = []
    mapState.cameraOps = []
    mapState.markers = []
    mapState.sources = new Map()
    mapState.layers = new Set()
    mapState.routeCoordinates = []
    mapState.setDataCalls = 0
    mapState.addSourceCalls = 0
    mapState.styleLoaded = true
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      if (url === '/api/geo/planning-area') {
        return jsonResponse(200, {
          status: 'resolved',
          planningArea: {
            municipality: 'Harbor City',
            region: 'Coast Region',
            country: 'Exampleland',
          },
        })
      }
      return jsonResponse(200, plannedDraft)
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  async function renderAndWaitForLocation(status: 'on' | 'off') {
    render(<PlanTripScreen />)
    await waitFor(() => {
      expect(
        screen.getByText(status === 'on' ? 'Location is on' : 'Location is off'),
      ).toBeInTheDocument()
    })
  }

  function typeTripRequest(value: string) {
    fireEvent.change(screen.getByLabelText('Trip request'), {
      target: { value },
    })
  }

  function clickPlan() {
    fireEvent.click(screen.getByRole('button', { name: 'Plan' }))
  }

  it('draws the mocked plan route and stop markers', async () => {
    mockGeolocationDenied()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      if (url === '/api/geo/planning-area') {
        return jsonResponse(200, {
          status: 'resolved',
          planningArea: {
            municipality: 'Harbor City',
            region: 'Coast Region',
            country: 'Exampleland',
          },
        })
      }
      return jsonResponse(200, plannedDraft)
    })

    await renderAndWaitForLocation('off')
    typeTripRequest('A walk with one stop')
    clickPlan()

    await screen.findByRole('list', { name: 'Draft stops' })

    expect(mapState.sources.has('trip-route')).toBe(true)
    expect(mapState.routeCoordinates).toEqual([
      [20.25, 10.5],
      [20.4, 10.7],
      [21.2, 11.1],
    ])
    expect(mapState.markers.map((marker) => marker.lngLat)).toEqual([
      [20.25, 10.5],
      [20.4, 10.7],
      [21.2, 11.1],
    ])
    expect(mapState.fitBoundsCalls.length).toBeGreaterThan(0)
    expect(mapState.cameraOps.at(-1)).toBe('fitBounds')
    expect(mapState.centers[0]).toEqual(DEFAULT_CENTER)
  })

  it('shows distance and ETA from the mocked plan response', async () => {
    mockGeolocationDenied()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      if (url === '/api/geo/planning-area') {
        return jsonResponse(200, {
          status: 'resolved',
          planningArea: {
            municipality: 'Harbor City',
            region: 'Coast Region',
            country: 'Exampleland',
          },
        })
      }
      return jsonResponse(200, plannedDraft)
    })

    await renderAndWaitForLocation('off')
    typeTripRequest('A walk with one stop')
    clickPlan()

    expect(await screen.findByText('Distance: 1.2 km')).toBeInTheDocument()
    expect(screen.getByText('ETA: 3 min')).toBeInTheDocument()
    expect(screen.getByText('Harbor Cafe')).toBeInTheDocument()
    expect(screen.getByText('City Library')).toBeInTheDocument()
    expect(screen.getByText('River Park')).toBeInTheDocument()
    expect(screen.queryByText('10.5')).not.toBeInTheDocument()
    expect(screen.queryByText('20.25')).not.toBeInTheDocument()
    expect(screen.queryByText('20.4')).not.toBeInTheDocument()
    expect(screen.queryByText('21.2')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('list', { name: 'Leg times' }),
    ).not.toBeInTheDocument()
  })

  it('shows per-leg drive times for a 3-stop planned route', async () => {
    mockGeolocationDenied()
    const plannedWithLegs = {
      ...plannedDraft,
      route: {
        ...plannedDraft.route,
        legs: [
          { distanceMeters: 400, durationSeconds: 60 },
          { distanceMeters: 800, durationSeconds: 120 },
        ],
      },
    }
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      if (url === '/api/geo/planning-area') {
        return jsonResponse(200, {
          status: 'resolved',
          planningArea: {
            municipality: 'Harbor City',
            region: 'Coast Region',
            country: 'Exampleland',
          },
        })
      }
      return jsonResponse(200, plannedWithLegs)
    })

    await renderAndWaitForLocation('off')
    typeTripRequest('A walk with one stop')
    clickPlan()

    expect(await screen.findByText('Distance: 1.2 km')).toBeInTheDocument()
    expect(screen.getByText('ETA: 3 min')).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Leg times' })).toBeInTheDocument()
    expect(screen.getByText('1 to 2: 1 min')).toBeInTheDocument()
    expect(screen.getByText('2 to 3: 2 min')).toBeInTheDocument()
  })

  it('keeps the current location marker when a route is drawn', async () => {
    mockGeolocationSuccess()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      if (url === '/api/geo/planning-area') {
        return jsonResponse(200, {
          status: 'resolved',
          planningArea: {
            municipality: 'Harbor City',
            region: 'Coast Region',
            country: 'Exampleland',
          },
        })
      }
      return jsonResponse(200, plannedDraft)
    })

    await renderAndWaitForLocation('on')
    typeTripRequest('Lunch near the water')
    clickPlan()

    await screen.findByRole('list', { name: 'Draft stops' })

    expect(
      mapState.markers.some(
        (marker) =>
          marker.lngLat?.[0] === FAKE_LONGITUDE &&
          marker.lngLat?.[1] === FAKE_LATITUDE,
      ),
    ).toBe(true)
    expect(mapState.sources.has('trip-route')).toBe(true)
    expect(mapState.routeCoordinates).toEqual([
      [20.25, 10.5],
      [20.4, 10.7],
      [21.2, 11.1],
    ])
  })

  it('draws no route for a clarification response', async () => {
    mockGeolocationDenied()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      return jsonResponse(200, clarificationBody)
    })

    await renderAndWaitForLocation('off')
    typeTripRequest('Something fun today')
    clickPlan()

    expect(
      await screen.findByText('Which neighborhood should I start in?'),
    ).toBeInTheDocument()
    expect(mapState.sources.has('trip-route')).toBe(false)
    expect(mapState.addSourceCalls).toBe(0)
  })

  it('draws no route when the planned body is missing geometry', async () => {
    mockGeolocationDenied()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      return jsonResponse(200, incompleteDraft)
    })

    await renderAndWaitForLocation('off')
    typeTripRequest('A walk with one stop')
    clickPlan()

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Plan request failed')
    })
    expect(mapState.sources.has('trip-route')).toBe(false)
    expect(mapState.addSourceCalls).toBe(0)
    expect(
      screen.queryByRole('list', { name: 'Draft stops' }),
    ).not.toBeInTheDocument()
  })

  it('updates the existing route source on a second planned response', async () => {
    mockGeolocationDenied()
    let planCount = 0
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      planCount += 1
      return jsonResponse(200, planCount === 1 ? plannedDraft : secondDraft)
    })

    await renderAndWaitForLocation('off')
    typeTripRequest('A walk with one stop')
    clickPlan()
    await screen.findByRole('list', { name: 'Draft stops' })
    expect(mapState.routeCoordinates).toEqual([
      [20.25, 10.5],
      [20.4, 10.7],
      [21.2, 11.1],
    ])

    typeTripRequest('A different walk')
    clickPlan()

    await waitFor(() => {
      expect(screen.getByText('North Pier')).toBeInTheDocument()
    })

    expect(mapState.sources.has('trip-route')).toBe(true)
    expect(
      mapState.setDataCalls > 0 || mapState.addSourceCalls >= 2,
    ).toBe(true)
    expect(mapState.routeCoordinates).toEqual([
      [30.1, 12.2],
      [30.8, 12.9],
    ])
    expect(mapState.markers.map((marker) => marker.lngLat)).toEqual([
      [30.1, 12.2],
      [30.8, 12.9],
    ])
  })

  it('replaces the route after style loading becomes false', async () => {
    mockGeolocationDenied()
    let resolveSecondPlan: ((value: unknown) => void) | undefined
    let planCount = 0
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      planCount += 1
      if (planCount === 1) {
        return jsonResponse(200, plannedDraft)
      }
      return await new Promise((resolve) => {
        resolveSecondPlan = resolve
      })
    })

    await renderAndWaitForLocation('off')
    typeTripRequest('A walk with one stop')
    clickPlan()
    await screen.findByRole('list', { name: 'Draft stops' })
    expect(mapState.sources.has('trip-route')).toBe(true)

    mapState.styleLoaded = false
    typeTripRequest('A different walk')
    clickPlan()

    await waitFor(() => {
      expect(mapState.sources.has('trip-route')).toBe(false)
      expect(mapState.layers.has('trip-route-line')).toBe(false)
      expect(mapState.markers).toHaveLength(0)
    })
    expect(
      screen.queryByRole('list', { name: 'Draft stops' }),
    ).not.toBeInTheDocument()

    resolveSecondPlan?.(jsonResponse(200, secondDraft))

    await waitFor(() => {
      expect(screen.getByText('North Pier')).toBeInTheDocument()
    })
    expect(mapState.sources.has('trip-route')).toBe(true)
    expect(mapState.layers.has('trip-route-line')).toBe(true)
    expect(mapState.routeCoordinates).toEqual([
      [30.1, 12.2],
      [30.8, 12.9],
    ])
    expect(mapState.markers.map((marker) => marker.lngLat)).toEqual([
      [30.1, 12.2],
      [30.8, 12.9],
    ])
  })

  it('clears the route when a later response is not a usable plan', async () => {
    mockGeolocationDenied()
    let planCount = 0
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      planCount += 1
      return jsonResponse(
        200,
        planCount === 1 ? plannedDraft : clarificationBody,
      )
    })

    await renderAndWaitForLocation('off')
    typeTripRequest('A walk with one stop')
    clickPlan()
    await screen.findByRole('list', { name: 'Draft stops' })
    expect(mapState.sources.has('trip-route')).toBe(true)
    expect(mapState.layers.has('trip-route-line')).toBe(true)

    mapState.styleLoaded = false
    typeTripRequest('Something fun today')
    clickPlan()

    expect(
      await screen.findByText('Which neighborhood should I start in?'),
    ).toBeInTheDocument()
    expect(mapState.sources.has('trip-route')).toBe(false)
    expect(mapState.layers.has('trip-route-line')).toBe(false)
    expect(mapState.markers).toHaveLength(0)
    expect(
      screen.queryByRole('list', { name: 'Draft stops' }),
    ).not.toBeInTheDocument()
  })
})
