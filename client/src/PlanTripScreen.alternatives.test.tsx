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

const alternativeLabels = [
  'Leave 5 min earlier',
  'Drop grocery (saves about 15 min of visit time; drive time is not recalculated)',
  'Arrive by 4:05 pm instead',
]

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
  explanation:
    'Driving takes 3 min and stops add 15 min, 18 min in total. Arrival deadline (by 4 pm): not met.',
  feasible: false,
}

async function planTrip() {
  mockGeolocationDenied()
  render(<PlanTripScreen />)
  await waitFor(() => {
    expect(screen.getByText('Location is off')).toBeInTheDocument()
  })
  fireEvent.change(screen.getByLabelText('Trip request'), {
    target: { value: 'Grocery then the park' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Plan' }))
  await screen.findByText('ETA: 3 min')
}

describe('Plan a trip alternatives', () => {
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

  it('shows informational alternative labels when the list is not empty', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      return jsonResponse(200, {
        ...plannedDraft,
        alternatives: [
          { kind: 'depart_earlier', label: alternativeLabels[0] },
          { kind: 'drop_stop', label: alternativeLabels[1] },
          { kind: 'later_deadline', label: alternativeLabels[2] },
        ],
      })
    })

    await planTrip()

    const section = screen.getByRole('region', { name: 'Alternatives' })
    expect(section).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Alternatives' })).toBeInTheDocument()
    for (const label of alternativeLabels) {
      const item = screen.getByText(label)
      expect(item.tagName).toBe('LI')
      expect(item.closest('button')).toBeNull()
      expect(section).toContainElement(item)
    }
    expect(section.querySelectorAll('button')).toHaveLength(0)
  })

  it('hides the alternatives section when the list is empty', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      return jsonResponse(200, { ...plannedDraft, alternatives: [] })
    })

    await planTrip()

    expect(screen.queryByRole('region', { name: 'Alternatives' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Alternatives' })).toBeNull()
  })

  it('hides the alternatives section when alternatives are omitted', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      return jsonResponse(200, plannedDraft)
    })

    await planTrip()

    expect(screen.queryByRole('region', { name: 'Alternatives' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Alternatives' })).toBeNull()
  })
})
