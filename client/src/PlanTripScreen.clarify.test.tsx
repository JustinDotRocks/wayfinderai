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
  tripId: 'trip-1',
  objective: 'day trip',
}

const clarificationBody = {
  status: 'clarification',
  clarification: {
    question: 'Which neighborhood should I start in?',
    options: ['Downtown', 'The harbor'],
  },
}

const secondClarificationBody = {
  status: 'clarification',
  clarification: {
    question: 'Which harbor spot should I use?',
    options: ['North pier', 'South pier'],
  },
}

describe('Plan a trip clarification options', () => {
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

  function planRequestBodies() {
    return fetchMock.mock.calls
      .filter((call) => call[0] === '/api/trips/plan')
      .map(
        (call) =>
          JSON.parse(String(call[1]?.body)) as Record<string, unknown>,
      )
  }

  async function planUntilClarification(tripRequest = 'Something fun today') {
    mockGeolocationDenied()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      return jsonResponse(200, clarificationBody)
    })

    await renderAndWaitForLocationOff()
    typeTripRequest(tripRequest)
    clickPlan()

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Downtown' }),
      ).toBeInTheDocument()
    })
  }

  it('renders clarification options as buttons with the option text', async () => {
    await planUntilClarification()

    expect(
      screen.getByText('Which neighborhood should I start in?'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Downtown' })).toHaveTextContent(
      'Downtown',
    )
    expect(screen.getByRole('button', { name: 'The harbor' })).toHaveTextContent(
      'The harbor',
    )
    expect(screen.getByRole('list')).toBeInTheDocument()
  })

  it('sends the typed request plus the chosen answer and leaves the textarea unchanged', async () => {
    await planUntilClarification('  Something fun today  ')

    fireEvent.click(screen.getByRole('button', { name: 'Downtown' }))

    await waitFor(() => {
      expect(planRequestBodies()).toHaveLength(2)
    })
    expect(planRequestBodies()[1]?.tripRequest).toBe(
      'Something fun today\nClarification answer: Downtown',
    )
    expect(screen.getByLabelText('Trip request')).toHaveValue(
      '  Something fun today  ',
    )
  })

  it('sends both answer lines on a second clarification round', async () => {
    mockGeolocationDenied()
    let planCalls = 0
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      planCalls += 1
      if (planCalls === 1) {
        return jsonResponse(200, clarificationBody)
      }
      return jsonResponse(200, secondClarificationBody)
    })

    await renderAndWaitForLocationOff()
    typeTripRequest('Something fun today')
    clickPlan()

    fireEvent.click(await screen.findByRole('button', { name: 'Downtown' }))
    fireEvent.click(await screen.findByRole('button', { name: 'North pier' }))

    await waitFor(() => {
      expect(planRequestBodies()).toHaveLength(3)
    })
    expect(planRequestBodies()[2]?.tripRequest).toBe(
      'Something fun today\nClarification answer: Downtown\nClarification answer: North pier',
    )
  })

  it('sends only the trimmed textarea text when Plan is pressed again', async () => {
    mockGeolocationDenied()
    let planCalls = 0
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      planCalls += 1
      if (planCalls === 1) {
        return jsonResponse(200, clarificationBody)
      }
      if (planCalls === 2) {
        return jsonResponse(200, secondClarificationBody)
      }
      return jsonResponse(200, plannedDraft)
    })

    await renderAndWaitForLocationOff()
    typeTripRequest('  Something fun today  ')
    clickPlan()

    fireEvent.click(await screen.findByRole('button', { name: 'Downtown' }))
    await screen.findByRole('button', { name: 'North pier' })
    clickPlan()

    await waitFor(() => {
      expect(planRequestBodies()).toHaveLength(3)
    })
    expect(planRequestBodies()[2]?.tripRequest).toBe('Something fun today')
  })

  it('renders the draft after an answer returns a planned response', async () => {
    mockGeolocationDenied()
    let planCalls = 0
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      planCalls += 1
      if (planCalls === 1) {
        return jsonResponse(200, clarificationBody)
      }
      return jsonResponse(200, plannedDraft)
    })

    await renderAndWaitForLocationOff()
    typeTripRequest('Something fun today')
    clickPlan()

    fireEvent.click(await screen.findByRole('button', { name: 'Downtown' }))

    const stopList = await screen.findByRole('list', { name: 'Draft stops' })
    expect(stopList).toBeInTheDocument()
    expect(screen.getByText('Harbor Cafe')).toBeInTheDocument()
    expect(
      screen.queryByText('Which neighborhood should I start in?'),
    ).not.toBeInTheDocument()
  })

  it('disables option buttons while a plan request is in flight', async () => {
    mockGeolocationDenied()
    let planCalls = 0
    let resolveHeldPlan: ((value: unknown) => void) | undefined
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      planCalls += 1
      if (planCalls === 1) {
        return jsonResponse(200, clarificationBody)
      }
      return new Promise((resolve) => {
        resolveHeldPlan = resolve
      })
    })

    await renderAndWaitForLocationOff()
    typeTripRequest('Something fun today')
    clickPlan()

    fireEvent.click(await screen.findByRole('button', { name: 'Downtown' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Downtown' })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'The harbor' })).toBeDisabled()
    })

    resolveHeldPlan?.(jsonResponse(200, plannedDraft))
    await screen.findByRole('list', { name: 'Draft stops' })
  })

  it('shows Trip request is too long and does not send an over-length answer', async () => {
    const longRequest = 'x'.repeat(2000)
    await planUntilClarification(longRequest)

    fireEvent.click(screen.getByRole('button', { name: 'Downtown' }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Trip request is too long',
      )
    })
    expect(planRequestBodies()).toHaveLength(1)
    expect(
      screen.queryByRole('button', { name: 'Try again' }),
    ).not.toBeInTheDocument()
  })

  it('replaces a failed clarification choice instead of appending the next option', async () => {
    mockGeolocationDenied()
    let planCalls = 0
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      planCalls += 1
      if (planCalls === 1) {
        return jsonResponse(200, clarificationBody)
      }
      if (planCalls === 2) {
        return jsonResponse(502, {
          error: 'The planner is unavailable right now. Please try again.',
          retryable: true,
        })
      }
      return jsonResponse(200, plannedDraft)
    })

    await renderAndWaitForLocationOff()
    typeTripRequest('Something fun today')
    clickPlan()

    fireEvent.click(await screen.findByRole('button', { name: 'Downtown' }))
    await screen.findByRole('button', { name: 'Try again' })
    fireEvent.click(screen.getByRole('button', { name: 'The harbor' }))

    await waitFor(() => {
      expect(planRequestBodies()).toHaveLength(3)
    })
    expect(planRequestBodies()[2]?.tripRequest).toBe(
      'Something fun today\nClarification answer: The harbor',
    )
  })

  it('does not keep a rejected over-length option when a shorter option fits', async () => {
    const tripRequest = 'x'.repeat(1970)
    const longOption = 'A very long neighborhood name that overflows'
    mockGeolocationDenied()
    let planCalls = 0
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      planCalls += 1
      if (planCalls === 1) {
        return jsonResponse(200, {
          status: 'clarification',
          clarification: {
            question: 'Which neighborhood should I start in?',
            options: [longOption, 'A'],
          },
        })
      }
      return jsonResponse(200, plannedDraft)
    })

    await renderAndWaitForLocationOff()
    typeTripRequest(tripRequest)
    clickPlan()

    fireEvent.click(await screen.findByRole('button', { name: longOption }))
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Trip request is too long',
      )
    })
    fireEvent.click(screen.getByRole('button', { name: 'A' }))

    await waitFor(() => {
      expect(planRequestBodies()).toHaveLength(2)
    })
    expect(planRequestBodies()[1]?.tripRequest).toBe(
      `${tripRequest}\nClarification answer: A`,
    )
  })

  it('retries the attempted clarification answer when Try again is clicked', async () => {
    mockGeolocationDenied()
    let planCalls = 0
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      planCalls += 1
      if (planCalls === 1) {
        return jsonResponse(200, clarificationBody)
      }
      return jsonResponse(502, {
        error: 'The planner is unavailable right now. Please try again.',
        retryable: true,
      })
    })

    await renderAndWaitForLocationOff()
    typeTripRequest('Something fun today')
    clickPlan()

    fireEvent.click(await screen.findByRole('button', { name: 'Downtown' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))

    await waitFor(() => {
      expect(planRequestBodies()).toHaveLength(3)
    })
    expect(planRequestBodies()[2]?.tripRequest).toBe(
      'Something fun today\nClarification answer: Downtown',
    )
  })
})
