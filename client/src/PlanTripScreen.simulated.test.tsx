import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PlanTripScreen } from './PlanTripScreen.tsx'
import {
  OFF_ROUTE_OFFSET_METERS,
  STEP_INTERVAL_MS,
} from './simulatedDrive.ts'

type MarkerRecord = {
  lngLat: [number, number] | null
  className?: string
}

const mapState = vi.hoisted(() => ({
  markers: [] as MarkerRecord[],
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

    fitBounds() {}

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

function simulatedMarker() {
  return mapState.markers.find((marker) => marker.className === 'simulated-marker')
}

describe('Plan a trip simulated drive', () => {
  const fetchMock = vi.fn()
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    mapState.markers = []
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      if (url === '/api/trips/trip-1/confirm') {
        return jsonResponse(200, { id: 'trip-1', status: 'confirmed' })
      }
      return jsonResponse(200, plannedDraft)
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch
  })

  afterEach(() => {
    vi.useRealTimers()
    globalThis.fetch = originalFetch
  })

  async function planDraft() {
    mockGeolocationDenied()
    render(<PlanTripScreen />)
    await waitFor(() => {
      expect(screen.getByText('Location is off')).toBeInTheDocument()
    })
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

  async function advanceDrive() {
    await act(async () => {
      vi.advanceTimersByTime(STEP_INTERVAL_MS)
    })
  }

  it('shows Start simulated drive only after the trip is confirmed', async () => {
    await planDraft()

    expect(
      screen.queryByRole('button', { name: 'Start simulated drive' }),
    ).not.toBeInTheDocument()

    await confirmDraft()

    expect(
      screen.getByRole('button', { name: 'Start simulated drive' }),
    ).toBeInTheDocument()
  })

  it('keeps the simulated drive label visible while the drive is running', async () => {
    await planDraft()
    await confirmDraft()
    vi.useFakeTimers()

    fireEvent.click(screen.getByRole('button', { name: 'Start simulated drive' }))

    expect(screen.getByText('Simulated drive: not real GPS')).toBeInTheDocument()
    await advanceDrive()
    expect(screen.getByText('Simulated drive: not real GPS')).toBeInTheDocument()
  })

  it('advances the simulated position one vertex after each step', async () => {
    await planDraft()
    await confirmDraft()
    vi.useFakeTimers()

    fireEvent.click(screen.getByRole('button', { name: 'Start simulated drive' }))

    expect(simulatedMarker()?.lngLat).toEqual([20.25, 10.5])
    await advanceDrive()
    expect(simulatedMarker()?.lngLat).toEqual([20.4, 10.7])
  })

  it('reroutes once from the simulated off-route position and applies the new route', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      if (url === '/api/trips/trip-1/confirm') {
        return jsonResponse(200, { id: 'trip-1', status: 'confirmed' })
      }
      if (url === '/api/trips/trip-1/reroute') {
        return jsonResponse(200, { route: reroutedRoute })
      }
      return jsonResponse(200, plannedDraft)
    })

    await planDraft()
    await confirmDraft()
    vi.useFakeTimers()

    fireEvent.click(screen.getByRole('button', { name: 'Start simulated drive' }))
    fireEvent.click(
      screen.getByRole('button', { name: 'Simulate going off route' }),
    )

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(rerouteCalls()).toHaveLength(1)
    const rerouteBody = JSON.parse(String(rerouteCalls()[0]?.[1]?.body)) as {
      currentLocation: { latitude: number; longitude: number }
      remaining: Array<{ latitude: number; longitude: number }>
    }
    expect(rerouteBody.currentLocation.latitude).toBeCloseTo(
      10.5 + OFF_ROUTE_OFFSET_METERS / 111320,
      10,
    )
    expect(rerouteBody.currentLocation.longitude).toBe(20.25)
    expect(rerouteBody.remaining).toEqual([
      { latitude: 10.7, longitude: 20.4 },
      { latitude: 11.1, longitude: 21.2 },
    ])
    expect(screen.getByText('Distance: 3.4 km')).toBeInTheDocument()
    expect(
      screen.getByText('Rerouted from the simulated position'),
    ).toBeInTheDocument()
    expect(simulatedMarker()?.lngLat).toEqual([40.1, 30.1])
    expect(screen.getByText('Simulated drive: not real GPS')).toBeInTheDocument()

    await advanceDrive()
    expect(simulatedMarker()?.lngLat).toEqual([40.2, 30.2])
  })

  it('shows Simulated drive finished after the last vertex and stops', async () => {
    await planDraft()
    await confirmDraft()
    vi.useFakeTimers()

    fireEvent.click(screen.getByRole('button', { name: 'Start simulated drive' }))
    await advanceDrive()
    await advanceDrive()
    expect(simulatedMarker()?.lngLat).toEqual([21.2, 11.1])

    await advanceDrive()

    expect(screen.getByText('Simulated drive finished')).toBeInTheDocument()
    expect(
      screen.queryByText('Simulated drive: not real GPS'),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Start simulated drive' }),
    ).toBeInTheDocument()
    expect(simulatedMarker()).toBeUndefined()
  })

  it('shows a failed reroute without Try again and keeps the confirmed trip', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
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
    vi.useFakeTimers()

    fireEvent.click(screen.getByRole('button', { name: 'Start simulated drive' }))
    fireEvent.click(
      screen.getByRole('button', { name: 'Simulate going off route' }),
    )

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(screen.getByRole('alert')).toHaveTextContent(
      'The map service took too long. Please try again.',
    )
    expect(
      screen.queryByRole('button', { name: 'Try again' }),
    ).not.toBeInTheDocument()
    expect(screen.getByText('Trip confirmed')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Start simulated drive' }),
    ).toBeInTheDocument()
  })

  it('disables Simulate going off route while a reroute is in flight', async () => {
    let resolveReroute: ((value: unknown) => void) | undefined
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      if (url === '/api/trips/trip-1/confirm') {
        return jsonResponse(200, { id: 'trip-1', status: 'confirmed' })
      }
      if (url === '/api/trips/trip-1/reroute') {
        return await new Promise((resolve) => {
          resolveReroute = resolve
        })
      }
      return jsonResponse(200, plannedDraft)
    })

    await planDraft()
    await confirmDraft()
    vi.useFakeTimers()

    fireEvent.click(screen.getByRole('button', { name: 'Start simulated drive' }))
    const offRoute = screen.getByRole('button', {
      name: 'Simulate going off route',
    })
    fireEvent.click(offRoute)

    await act(async () => {
      await Promise.resolve()
    })

    expect(offRoute).toBeDisabled()
    fireEvent.click(offRoute)
    expect(rerouteCalls()).toHaveLength(1)

    resolveReroute?.(jsonResponse(200, { route: reroutedRoute }))
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
  })

  it('ignores a late reroute response after Stop', async () => {
    let resolveReroute: ((value: unknown) => void) | undefined
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      if (url === '/api/trips/trip-1/confirm') {
        return jsonResponse(200, { id: 'trip-1', status: 'confirmed' })
      }
      if (url === '/api/trips/trip-1/reroute') {
        return await new Promise((resolve) => {
          resolveReroute = resolve
        })
      }
      return jsonResponse(200, plannedDraft)
    })

    await planDraft()
    await confirmDraft()
    vi.useFakeTimers()

    fireEvent.click(screen.getByRole('button', { name: 'Start simulated drive' }))
    fireEvent.click(
      screen.getByRole('button', { name: 'Simulate going off route' }),
    )

    await act(async () => {
      await Promise.resolve()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    resolveReroute?.(jsonResponse(200, { route: reroutedRoute }))

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(screen.getByText('Distance: 1.2 km')).toBeInTheDocument()
    expect(
      screen.queryByText('Rerouted from the simulated position'),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Start simulated drive' }),
    ).toBeInTheDocument()

    await advanceDrive()
    expect(simulatedMarker()).toBeUndefined()
    expect(
      screen.queryByText('Simulated drive: not real GPS'),
    ).not.toBeInTheDocument()
  })
})
