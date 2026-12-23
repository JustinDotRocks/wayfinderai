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

describe('Plan a trip failures', () => {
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
      return jsonResponse(200, { status: 'planned' })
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

  function planRequestBodies() {
    return fetchMock.mock.calls
      .filter((call) => call[0] === '/api/trips/plan')
      .map(
        (call) =>
          JSON.parse(String(call[1]?.body)) as Record<string, unknown>,
      )
  }

  it('shows a retryable plan error and Try again', async () => {
    mockGeolocationDenied()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      return jsonResponse(504, {
        error: 'The planner took too long. Please try again.',
        code: 'model_timeout',
        retryable: true,
      })
    })

    await renderAndWaitForLocationOff()
    typeTripRequest('Coffee then a park')
    clickPlan()

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'The planner took too long. Please try again.',
      )
    })
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveAttribute(
      'type',
      'button',
    )
    expect(screen.getByLabelText('Trip request')).toHaveValue(
      'Coffee then a park',
    )
  })

  it('resends the same request text when Try again is clicked', async () => {
    mockGeolocationDenied()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      return jsonResponse(502, {
        error: 'The planner is unavailable right now. Please try again.',
        code: 'model_unavailable',
        retryable: true,
      })
    })

    await renderAndWaitForLocationOff()
    typeTripRequest('Lunch near the water')
    clickPlan()

    const tryAgain = await screen.findByRole('button', { name: 'Try again' })
    fireEvent.click(tryAgain)

    await waitFor(() => {
      expect(planRequestBodies()).toHaveLength(2)
    })
    expect(planRequestBodies()).toEqual([
      {
        tripRequest: 'Lunch near the water',
        startingAddress: '',
        locationOn: false,
      },
      {
        tripRequest: 'Lunch near the water',
        startingAddress: '',
        locationOn: false,
      },
    ])
    expect(screen.getByLabelText('Trip request')).toHaveValue(
      'Lunch near the water',
    )
  })

  it('hides Try again for a non-retryable error', async () => {
    mockGeolocationDenied()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      return jsonResponse(422, {
        error: 'We could not find one of those places. Try a more specific name.',
        code: 'place_not_found',
        retryable: false,
      })
    })

    await renderAndWaitForLocationOff()
    typeTripRequest('Drive to the mystery cafe')
    clickPlan()

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'We could not find one of those places. Try a more specific name.',
      )
    })
    expect(
      screen.queryByRole('button', { name: 'Try again' }),
    ).not.toBeInTheDocument()
  })

  it('shows Try again when the plan fetch is rejected', async () => {
    mockGeolocationDenied()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      throw new TypeError('Failed to fetch')
    })

    await renderAndWaitForLocationOff()
    typeTripRequest('A walk with two stops')
    clickPlan()

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Plan request failed')
    })
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(screen.getByLabelText('Trip request')).toHaveValue(
      'A walk with two stops',
    )
  })
})
