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

describe('Plan a trip constraints', () => {
  const fetchMock = vi.fn()
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    mapState.centers = []
    mapState.markers = []
    fetchMock.mockReset()
    globalThis.fetch = fetchMock as unknown as typeof fetch
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  function mockPlan(body: unknown) {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      return jsonResponse(200, body)
    })
  }

  async function renderAndPlan() {
    mockGeolocationDenied()
    render(<PlanTripScreen />)
    await waitFor(() => {
      expect(screen.getByText('Location is off')).toBeInTheDocument()
    })
    fireEvent.change(screen.getByLabelText('Trip request'), {
      target: { value: 'Coffee then the park' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Plan' }))
  }

  it('shows Not verified for an accessibility constraint on the preview', async () => {
    mockPlan({
      ...plannedDraft,
      constraints: [
        {
          type: 'accessibility',
          strength: 'must',
          valueText: 'step-free entrance',
          status: 'not_verified',
        },
      ],
    })
    await renderAndPlan()

    expect(
      await screen.findByRole('heading', { name: 'Constraints' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Constraints' })).toBeInTheDocument()
    expect(screen.getByText(/Accessibility/)).toBeInTheDocument()
    expect(screen.getByText('Not verified')).toBeInTheDocument()
    expect(screen.queryByText('Met')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument()
  })

  it('shows Not verified for an opening hours constraint on the preview', async () => {
    mockPlan({
      ...plannedDraft,
      constraints: [
        {
          type: 'opening_hours',
          strength: 'prefer',
          valueText: 'weekday mornings',
          status: 'not_verified',
        },
      ],
    })
    await renderAndPlan()

    expect(
      await screen.findByRole('heading', { name: 'Constraints' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/Opening hours/)).toBeInTheDocument()
    expect(screen.getByText('Not verified')).toBeInTheDocument()
    expect(screen.queryByText('Met')).not.toBeInTheDocument()
  })

  it('fails the plan when constraints are invalid', async () => {
    mockPlan({
      ...plannedDraft,
      constraints: [{ type: 'accessibility', strength: 'must' }],
    })
    await renderAndPlan()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Plan request failed',
    )
    expect(
      screen.queryByRole('list', { name: 'Draft stops' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: 'Constraints' }),
    ).not.toBeInTheDocument()
  })

  it('shows the draft and no Constraints heading when constraints are missing', async () => {
    mockPlan(plannedDraft)
    await renderAndPlan()

    expect(
      await screen.findByRole('list', { name: 'Draft stops' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: 'Constraints' }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument()
  })
})
