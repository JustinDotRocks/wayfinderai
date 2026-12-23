import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PlanTripScreen } from './PlanTripScreen.tsx'
import { OFF_ROUTE_OFFSET_METERS } from './simulatedDrive.ts'

const FAKE_LATITUDE = 10.5
const FAKE_LONGITUDE = 20.25
const LIVE_LATITUDE = 10.51
const LIVE_LONGITUDE = 20.26
const WATCH_ID = 17

const mapState = vi.hoisted(() => ({
  markers: [] as Array<{ lngLat: [number, number] | null; className?: string }>,
  fitBoundsCalls: 0,
}))

vi.mock('mapbox-gl', () => {
  class Map {
    constructor(_options: { center: [number, number] }) {}

    setCenter() {}

    on() {}

    off() {}

    isStyleLoaded() {
      return true
    }

    addSource() {}

    getSource() {
      return { setData() {} }
    }

    removeSource() {}

    addLayer() {}

    getLayer() {
      return undefined
    }

    removeLayer() {}

    fitBounds() {
      mapState.fitBoundsCalls += 1
    }

    remove() {}
  }

  class Marker {
    lngLat: [number, number] | null = null
    className?: string

    constructor(options?: { className?: string }) {
      this.className = options?.className
    }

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

function geolocationPosition(
  latitude: number,
  longitude: number,
): GeolocationPosition {
  return {
    coords: {
      latitude,
      longitude,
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
  }
}

const watchState = {
  success: undefined as PositionCallback | undefined,
  error: undefined as PositionErrorCallback | undefined,
  clearWatch: vi.fn(),
}

function mockLiveGeolocation() {
  watchState.success = undefined
  watchState.error = undefined
  watchState.clearWatch = vi.fn()

  const getCurrentPosition = vi.fn((success: PositionCallback) => {
    success(geolocationPosition(FAKE_LATITUDE, FAKE_LONGITUDE))
  })
  const watchPosition = vi.fn(
    (success: PositionCallback, error?: PositionErrorCallback) => {
      watchState.success = success
      watchState.error = error
      return WATCH_ID
    },
  )

  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition,
      watchPosition,
      clearWatch: watchState.clearWatch,
    },
  })
}

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }
}

const plannedDraft = {
  status: 'planned',
  tripId: 'trip-1',
  origin: { name: 'Harbor Cafe', latitude: 10.5, longitude: 20.25 },
  destination: { name: 'River Park', latitude: 11.1, longitude: 21.2 },
  stops: [{ name: 'City Library', latitude: 10.7, longitude: 20.4 }],
  route: {
    geometry: [
      { longitude: 20.25, latitude: 10.5 },
      { longitude: 20.4, latitude: 10.7 },
      { longitude: 21.2, latitude: 11.1 },
    ],
    distanceMeters: 1200,
    durationSeconds: 180,
  },
}

const reroutedRoute = {
  geometry: [
    { longitude: 40.1, latitude: 30.1 },
    { longitude: 40.2, latitude: 30.2 },
    { longitude: 40.3, latitude: 30.3 },
  ],
  distanceMeters: 3400,
  durationSeconds: 360,
}

const offRouteLocation = {
  latitude: FAKE_LATITUDE + OFF_ROUTE_OFFSET_METERS / 111320,
  longitude: FAKE_LONGITUDE,
}

function currentLocationMarker() {
  return mapState.markers.find((marker) => marker.className !== 'simulated-marker')
}

describe('Plan a trip live location', () => {
  const fetchMock = vi.fn()
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    mapState.markers = []
    mapState.fitBoundsCalls = 0
    mockLiveGeolocation()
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
      if (url === '/api/trips/trip-1/confirm') {
        return jsonResponse(200, { id: 'trip-1', status: 'confirmed' })
      }
      if (url === '/api/trips/trip-1/reroute') {
        return jsonResponse(200, { route: reroutedRoute })
      }
      return jsonResponse(200, plannedDraft)
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch
  })

  afterEach(() => {
    vi.useRealTimers()
    globalThis.fetch = originalFetch
  })

  async function renderWithLocationOn() {
    render(<PlanTripScreen />)
    await waitFor(() => {
      expect(screen.getByText('Location is on')).toBeInTheDocument()
    })
    await waitFor(() => {
      expect(watchState.success).toBeDefined()
    })
  }

  async function planDraft() {
    await renderWithLocationOn()
    fireEvent.change(screen.getByLabelText('Trip request'), {
      target: { value: 'A walk with one stop' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Plan' }))
    await screen.findByRole('list', { name: 'Draft stops' })
  }

  async function confirmDraft() {
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(await screen.findByText('Trip confirmed')).toBeInTheDocument()
  }

  function rerouteCalls() {
    return fetchMock.mock.calls.filter(
      (call) => call[0] === '/api/trips/trip-1/reroute',
    )
  }

  function planningAreaCalls() {
    return fetchMock.mock.calls.filter(
      (call) => call[0] === '/api/geo/planning-area',
    )
  }

  async function fireWatch(latitude: number, longitude: number) {
    await act(async () => {
      watchState.success?.(geolocationPosition(latitude, longitude))
    })
  }

  async function flushReroute() {
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
  }

  it('moves the pointer when a watchPosition success callback fires', async () => {
    await renderWithLocationOn()

    expect(currentLocationMarker()?.lngLat).toEqual([
      FAKE_LONGITUDE,
      FAKE_LATITUDE,
    ])

    await fireWatch(LIVE_LATITUDE, LIVE_LONGITUDE)

    expect(currentLocationMarker()?.lngLat).toEqual([
      LIVE_LONGITUDE,
      LIVE_LATITUDE,
    ])
    expect(screen.getByText('Location is on')).toBeInTheDocument()
  })

  it('keeps the first planning-area lookup after a watchPosition update', async () => {
    await renderWithLocationOn()
    await waitFor(() => {
      expect(planningAreaCalls()).toHaveLength(1)
    })

    const firstLookup = JSON.parse(String(planningAreaCalls()[0]?.[1]?.body)) as {
      currentLocation: { latitude: number; longitude: number }
    }
    expect(firstLookup.currentLocation).toEqual({
      latitude: FAKE_LATITUDE,
      longitude: FAKE_LONGITUDE,
    })

    await fireWatch(LIVE_LATITUDE, LIVE_LONGITUDE)

    expect(planningAreaCalls()).toHaveLength(1)
    const lookupAfterMove = JSON.parse(
      String(planningAreaCalls()[0]?.[1]?.body),
    ) as {
      currentLocation: { latitude: number; longitude: number }
    }
    expect(lookupAfterMove.currentLocation).toEqual({
      latitude: FAKE_LATITUDE,
      longitude: FAKE_LONGITUDE,
    })
  })

  it('does not refit the route camera on a live watchPosition update', async () => {
    await planDraft()

    expect(mapState.fitBoundsCalls).toBeGreaterThan(0)
    const fitBoundsAfterRoute = mapState.fitBoundsCalls

    await fireWatch(LIVE_LATITUDE, LIVE_LONGITUDE)

    expect(currentLocationMarker()?.lngLat).toEqual([
      LIVE_LONGITUDE,
      LIVE_LATITUDE,
    ])
    expect(mapState.fitBoundsCalls).toBe(fitBoundsAfterRoute)
  })

  it('leaves Location is on after a watch error callback', async () => {
    await renderWithLocationOn()

    await act(async () => {
      watchState.error?.({
        code: 2,
        message: 'unavailable',
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
      })
    })

    expect(screen.getByText('Location is on')).toBeInTheDocument()
    expect(screen.queryByText('Location is off')).not.toBeInTheDocument()
  })

  it('reroutes a confirmed trip from one off-route live update', async () => {
    await planDraft()
    await confirmDraft()

    await fireWatch(offRouteLocation.latitude, offRouteLocation.longitude)
    await flushReroute()

    expect(rerouteCalls()).toHaveLength(1)
    const rerouteBody = JSON.parse(String(rerouteCalls()[0]?.[1]?.body)) as {
      currentLocation: { latitude: number; longitude: number }
      remaining: Array<{ latitude: number; longitude: number }>
    }
    expect(rerouteBody.currentLocation.latitude).toBeCloseTo(
      offRouteLocation.latitude,
      10,
    )
    expect(rerouteBody.currentLocation.longitude).toBe(FAKE_LONGITUDE)
    expect(rerouteBody.remaining).toEqual([
      { latitude: 10.7, longitude: 20.4 },
      { latitude: 11.1, longitude: 21.2 },
    ])
    expect(screen.getByText('Distance: 3.4 km')).toBeInTheDocument()
    expect(screen.getByText('ETA: 6 min')).toBeInTheDocument()
    expect(
      screen.getByText('Rerouted from your current location'),
    ).toBeInTheDocument()
    expect(
      screen.queryByText('Rerouted from the simulated position'),
    ).not.toBeInTheDocument()
    expect(currentLocationMarker()?.lngLat).toEqual([
      FAKE_LONGITUDE,
      offRouteLocation.latitude,
    ])
    expect(screen.getByText('Location is on')).toBeInTheDocument()
  })

  it('does not reroute from live GPS before confirmation', async () => {
    await planDraft()

    await fireWatch(offRouteLocation.latitude, offRouteLocation.longitude)
    await flushReroute()

    expect(rerouteCalls()).toHaveLength(0)
    expect(screen.getByText('Distance: 1.2 km')).toBeInTheDocument()
    expect(
      screen.queryByText('Rerouted from your current location'),
    ).not.toBeInTheDocument()
  })

  it('does not reroute from live GPS while simulated drive is active', async () => {
    await planDraft()
    await confirmDraft()

    fireEvent.click(screen.getByRole('button', { name: 'Start simulated drive' }))
    expect(screen.getByText('Simulated drive: not real GPS')).toBeInTheDocument()

    await fireWatch(offRouteLocation.latitude, offRouteLocation.longitude)
    await flushReroute()

    expect(rerouteCalls()).toHaveLength(0)
    expect(screen.getByText('Distance: 1.2 km')).toBeInTheDocument()
    expect(
      screen.queryByText('Rerouted from your current location'),
    ).not.toBeInTheDocument()
    expect(screen.getByText('Simulated drive: not real GPS')).toBeInTheDocument()
  })

  it('does not send another live reroute within 10 seconds', async () => {
    await planDraft()
    await confirmDraft()
    vi.useFakeTimers()

    await fireWatch(offRouteLocation.latitude, offRouteLocation.longitude)
    await flushReroute()
    expect(rerouteCalls()).toHaveLength(1)

    await fireWatch(
      offRouteLocation.latitude + 0.0001,
      offRouteLocation.longitude,
    )
    await flushReroute()
    expect(rerouteCalls()).toHaveLength(1)

    await act(async () => {
      vi.advanceTimersByTime(10000)
    })
    await fireWatch(
      offRouteLocation.latitude + 0.0002,
      offRouteLocation.longitude,
    )
    await flushReroute()
    expect(rerouteCalls()).toHaveLength(2)
    expect(
      screen.getByText('Rerouted from your current location'),
    ).toBeInTheDocument()
  })

  it('shows a failed live reroute without Try again and keeps location on', async () => {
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
      if (url === '/api/trips/trip-1/confirm') {
        return jsonResponse(200, { id: 'trip-1', status: 'confirmed' })
      }
      if (url === '/api/trips/trip-1/reroute') {
        return jsonResponse(504, {
          error: 'The map service took too long. Please try again.',
          code: 'maps_timeout',
          retryable: true,
        })
      }
      return jsonResponse(200, plannedDraft)
    })

    await planDraft()
    await confirmDraft()

    await fireWatch(offRouteLocation.latitude, offRouteLocation.longitude)
    await flushReroute()

    expect(screen.getByRole('alert')).toHaveTextContent(
      'The map service took too long. Please try again.',
    )
    expect(
      screen.queryByRole('button', { name: 'Try again' }),
    ).not.toBeInTheDocument()
    expect(screen.getByText('Trip confirmed')).toBeInTheDocument()
    expect(screen.getByText('Distance: 1.2 km')).toBeInTheDocument()
    expect(screen.getByText('Location is on')).toBeInTheDocument()
    expect(
      screen.queryByText('Rerouted from your current location'),
    ).not.toBeInTheDocument()
  })

  it('calls clearWatch on unmount', async () => {
    const { unmount } = render(<PlanTripScreen />)
    await waitFor(() => {
      expect(screen.getByText('Location is on')).toBeInTheDocument()
    })
    await waitFor(() => {
      expect(watchState.success).toBeDefined()
    })

    unmount()

    expect(watchState.clearWatch).toHaveBeenCalledWith(WATCH_ID)
  })
})
