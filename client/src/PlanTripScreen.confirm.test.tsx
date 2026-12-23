import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PlanTripScreen } from './PlanTripScreen.tsx'

const mapState = vi.hoisted(() => ({
  centers: [] as Array<[number, number]>,
  markers: [] as Array<{ lngLat: [number, number] | null }>,
}))

vi.mock('mapbox-gl', () => {
  class Map {
    constructor(options: { center: [number, number] }) {
      mapState.centers.push(options.center)
    }

    setCenter(center: [number, number]) {
      mapState.centers.push(center)
    }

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

const secondDraft = {
  status: 'planned',
  tripId: 'trip-2',
  origin: { name: 'North Pier', latitude: 12.2, longitude: 30.1 },
  destination: { name: 'South Dock', latitude: 12.9, longitude: 30.8 },
  stops: [],
  route: {
    geometry: [
      { longitude: 30.1, latitude: 12.2 },
      { longitude: 30.8, latitude: 12.9 },
    ],
    distanceMeters: 2500,
    durationSeconds: 240,
  },
}

describe('Plan a trip confirm', () => {
  const fetchMock = vi.fn()
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    mapState.centers = []
    mapState.markers = []
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      return jsonResponse(200, plannedDraft)
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  async function renderAndWaitForLocationOff() {
    render(<PlanTripScreen />)
    await waitFor(() => {
      expect(screen.getByText('Location is off')).toBeInTheDocument()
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

  async function planDraft(requestText: string) {
    mockGeolocationDenied()
    await renderAndWaitForLocationOff()
    typeTripRequest(requestText)
    clickPlan()
    await screen.findByRole('list', { name: 'Draft stops' })
  }

  it('shows Confirm and Change when a draft is showing', async () => {
    await planDraft('A walk with one stop')

    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Change' })).toBeInTheDocument()
    expect(screen.queryByText('Trip confirmed')).not.toBeInTheDocument()
  })

  it('confirms the draft and shows Trip confirmed', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      if (url === '/api/trips/trip-1/confirm') {
        return jsonResponse(200, { id: 'trip-1', status: 'confirmed' })
      }
      return jsonResponse(200, plannedDraft)
    })

    await planDraft('A walk with one stop')
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))

    expect(await screen.findByText('Trip confirmed')).toBeInTheDocument()
    expect(screen.getByText('Trip confirmed')).toHaveAttribute('role', 'status')
    expect(
      screen.queryByRole('button', { name: 'Confirm' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Change' }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Draft stops' })).toBeInTheDocument()
    expect(screen.getByText('Distance: 1.2 km')).toBeInTheDocument()
    expect(screen.getByText('ETA: 3 min')).toBeInTheDocument()

    const confirmCall = fetchMock.mock.calls.find(
      (call) => call[0] === '/api/trips/trip-1/confirm',
    )
    expect(confirmCall).toBeDefined()
    expect(confirmCall?.[1]).toEqual(
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
      }),
    )
  })

  it('shows the confirm error and keeps the buttons after a 409', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      if (url === '/api/trips/trip-1/confirm') {
        return jsonResponse(409, { error: 'Trip cannot be confirmed' })
      }
      return jsonResponse(200, plannedDraft)
    })

    await planDraft('A walk with one stop')
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Trip cannot be confirmed',
    )
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Change' })).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Try again' }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText('Trip confirmed')).not.toBeInTheDocument()
  })

  it('clears the draft and keeps the request text when Change is pressed', async () => {
    await planDraft('A walk with one stop')
    fireEvent.click(screen.getByRole('button', { name: 'Change' }))

    expect(
      screen.queryByRole('list', { name: 'Draft stops' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Confirm' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Change' }),
    ).not.toBeInTheDocument()
    expect(screen.getByLabelText('Trip request')).toHaveValue(
      'A walk with one stop',
    )
    expect(screen.getByLabelText('Trip request')).toHaveFocus()
    expect(
      fetchMock.mock.calls.some((call) =>
        String(call[0]).includes('/confirm'),
      ),
    ).toBe(false)
  })

  it('ignores a stale confirm response after a newer draft is planned', async () => {
    let resolveConfirm: ((value: unknown) => void) | undefined
    let planCount = 0
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      if (url === '/api/trips/trip-1/confirm') {
        return await new Promise((resolve) => {
          resolveConfirm = resolve
        })
      }
      planCount += 1
      return jsonResponse(200, planCount === 1 ? plannedDraft : secondDraft)
    })

    await planDraft('A walk with one stop')
    typeTripRequest('A different walk')

    const confirmButton = screen.getByRole('button', { name: 'Confirm' })
    const planButton = screen.getByRole('button', { name: 'Plan' })
    confirmButton.click()
    planButton.click()

    await waitFor(() => {
      expect(screen.getByText('North Pier')).toBeInTheDocument()
    })

    resolveConfirm?.(jsonResponse(200, { id: 'trip-1', status: 'confirmed' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled()
    })
    expect(screen.queryByText('Trip confirmed')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Change' })).toBeInTheDocument()
    expect(screen.getByText('North Pier')).toBeInTheDocument()
  })

  it('sends only one confirm POST when Confirm is double-clicked', async () => {
    let resolveConfirm: ((value: unknown) => void) | undefined
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      if (url === '/api/trips/trip-1/confirm') {
        return await new Promise((resolve) => {
          resolveConfirm = resolve
        })
      }
      return jsonResponse(200, plannedDraft)
    })

    await planDraft('A walk with one stop')
    const confirmButton = screen.getByRole('button', { name: 'Confirm' })
    confirmButton.click()
    confirmButton.click()

    expect(
      fetchMock.mock.calls.filter(
        (call) => call[0] === '/api/trips/trip-1/confirm',
      ),
    ).toHaveLength(1)

    resolveConfirm?.(jsonResponse(200, { id: 'trip-1', status: 'confirmed' }))
    expect(await screen.findByText('Trip confirmed')).toBeInTheDocument()
  })
})
