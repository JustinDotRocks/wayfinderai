import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PlanTripScreen } from './PlanTripScreen.tsx'

const FAKE_LATITUDE = 10.5
const FAKE_LONGITUDE = 20.25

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

function mockGeolocationSuccess() {
  const getCurrentPosition = vi.fn(
    (success: PositionCallback) => {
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
    },
  )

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

function nonJsonResponse(status: number) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      throw new SyntaxError('Unexpected token')
    },
  }
}

const plannedDraft = {
  status: 'planned',
  origin: { name: 'Harbor Cafe', latitude: 10.5, longitude: 20.25 },
  destination: { name: 'River Park', latitude: 11.1, longitude: 21.2 },
  stops: [
    { name: 'City Library', latitude: 10.7, longitude: 20.4 },
    { name: 'Market Hall', latitude: 10.9, longitude: 20.8 },
  ],
  route: {
    geometry: [
      { longitude: 20.25, latitude: 10.5 },
      { longitude: 20.4, latitude: 10.7 },
      { longitude: 20.8, latitude: 10.9 },
      { longitude: 21.2, latitude: 11.1 },
    ],
    distanceMeters: 1200,
    durationSeconds: 180,
  },
  tripId: 'trip-1',
  objective: 'day trip',
}

const emptyStopsDraft = {
  ...plannedDraft,
  stops: [],
}

const clarificationBody = {
  status: 'clarification',
  clarification: {
    question: 'Which neighborhood should I start in?',
    options: ['Downtown', 'The harbor'],
  },
}

describe('Plan a trip request', () => {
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

  function planCallBody() {
    const planCall = fetchMock.mock.calls.find(
      (call) => call[0] === '/api/trips/plan',
    )
    expect(planCall).toBeDefined()
    return JSON.parse(String(planCall?.[1]?.body)) as Record<string, unknown>
  }

  it('starts a session and sends the starting address when location is off', async () => {
    mockGeolocationDenied()

    await renderAndWaitForLocation('off')
    typeTripRequest('  Coffee then a park  ')
    fireEvent.change(screen.getByLabelText('Starting address'), {
      target: { value: '12 Dock Street' },
    })
    clickPlan()

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some((call) => call[0] === '/api/trips/plan'),
      ).toBe(true)
    })

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/session')
    expect(fetchMock.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
      }),
    )
    const planCall = fetchMock.mock.calls.find(
      (call) => call[0] === '/api/trips/plan',
    )
    expect(planCall?.[1]).toEqual(
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
      }),
    )

    const body = planCallBody()
    expect(body).toEqual({
      tripRequest: 'Coffee then a park',
      startingAddress: '12 Dock Street',
      locationOn: false,
    })
    expect(body).not.toHaveProperty('currentLocation')
  })

  it('sends the granted GPS fix when location is on', async () => {
    mockGeolocationSuccess()

    await renderAndWaitForLocation('on')
    typeTripRequest('Lunch near the water')
    clickPlan()

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some((call) => call[0] === '/api/trips/plan'),
      ).toBe(true)
    })

    const body = planCallBody()
    expect(body).toEqual({
      tripRequest: 'Lunch near the water',
      locationOn: true,
      currentLocation: {
        latitude: FAKE_LATITUDE,
        longitude: FAKE_LONGITUDE,
      },
    })
    expect(body).not.toHaveProperty('startingAddress')
    expect(Object.keys(body).sort()).toEqual(
      ['currentLocation', 'locationOn', 'tripRequest'].sort(),
    )
  })

  it('shows clarification question and options as text', async () => {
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

    await waitFor(() => {
      expect(
        screen.getByText('Which neighborhood should I start in?'),
      ).toBeInTheDocument()
    })

    expect(screen.getByText('Downtown')).toBeInTheDocument()
    expect(screen.getByText('The harbor')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Downtown' })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'The harbor' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('list')).toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('list', { name: 'Draft stops' }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText('Harbor Cafe')).not.toBeInTheDocument()
  })

  it('shows draft stops in origin, waypoint, destination order', async () => {
    mockGeolocationDenied()

    await renderAndWaitForLocation('off')
    typeTripRequest('A walk with two stops')
    clickPlan()

    const stopList = await screen.findByRole('list', { name: 'Draft stops' })
    const rows = stopList.querySelectorAll('li')
    expect([...rows].map((row) => row.textContent)).toEqual([
      'Harbor Cafe',
      'City Library',
      'Market Hall',
      'River Park',
    ])
    expect(screen.queryByText('10.5')).not.toBeInTheDocument()
    expect(screen.queryByText('20.25')).not.toBeInTheDocument()
    expect(
      screen.queryByText('Which neighborhood should I start in?'),
    ).not.toBeInTheDocument()
    expect(screen.queryByText('Invented Place')).not.toBeInTheDocument()
  })

  it('shows origin and destination when the draft has no waypoints', async () => {
    mockGeolocationDenied()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      return jsonResponse(200, emptyStopsDraft)
    })

    await renderAndWaitForLocation('off')
    typeTripRequest('Go to the park')
    clickPlan()

    const stopList = await screen.findByRole('list', { name: 'Draft stops' })
    const rows = stopList.querySelectorAll('li')
    expect([...rows].map((row) => row.textContent)).toEqual([
      'Harbor Cafe',
      'River Park',
    ])
  })

  it('shows a session error and does not call plan', async () => {
    mockGeolocationDenied()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(401, { error: 'Session required' })
      }
      return jsonResponse(200, plannedDraft)
    })

    await renderAndWaitForLocation('off')
    typeTripRequest('Coffee then a park')
    clickPlan()

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Session required')
    })

    expect(
      fetchMock.mock.calls.every((call) => call[0] === '/api/session'),
    ).toBe(true)
    expect(
      screen.queryByRole('list', { name: 'Draft stops' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText('Which neighborhood should I start in?'),
    ).not.toBeInTheDocument()
    expect(screen.queryByText('Harbor Cafe')).not.toBeInTheDocument()
  })

  it('shows a plan error and no draft or clarification', async () => {
    mockGeolocationDenied()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      return jsonResponse(400, { error: 'Invalid plan request' })
    })

    await renderAndWaitForLocation('off')
    typeTripRequest('Coffee then a park')
    clickPlan()

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Invalid plan request')
    })

    expect(
      screen.queryByRole('list', { name: 'Draft stops' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText('Which neighborhood should I start in?'),
    ).not.toBeInTheDocument()
    expect(screen.queryByText('Harbor Cafe')).not.toBeInTheDocument()
  })

  it('clears a previous draft when the trip request is empty', async () => {
    mockGeolocationDenied()

    await renderAndWaitForLocation('off')
    typeTripRequest('A walk with two stops')
    clickPlan()

    await screen.findByRole('list', { name: 'Draft stops' })
    const callsAfterDraft = fetchMock.mock.calls.length

    typeTripRequest('   ')
    clickPlan()

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Trip request is required',
      )
    })
    expect(
      screen.queryByRole('list', { name: 'Draft stops' }),
    ).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.length).toBe(callsAfterDraft)
  })

  it('shows Plan request failed when a session or plan body is not JSON', async () => {
    mockGeolocationDenied()
    fetchMock.mockImplementation(async () => nonJsonResponse(502))

    await renderAndWaitForLocation('off')
    typeTripRequest('Coffee then a park')
    clickPlan()

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Plan request failed')
    })
    expect(
      fetchMock.mock.calls.every((call) => call[0] === '/api/session'),
    ).toBe(true)
    expect(
      screen.queryByRole('list', { name: 'Draft stops' }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText('Harbor Cafe')).not.toBeInTheDocument()

    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      return nonJsonResponse(502)
    })
    clickPlan()

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Plan request failed')
    })
    expect(
      screen.queryByRole('list', { name: 'Draft stops' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText('Which neighborhood should I start in?'),
    ).not.toBeInTheDocument()
    expect(screen.queryByText('Harbor Cafe')).not.toBeInTheDocument()
  })

  it('creates a session on load before requesting the GPS planning area', async () => {
    mockGeolocationSuccess()
    render(<PlanTripScreen />)

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some((call) => call[0] === '/api/geo/planning-area'),
      ).toBe(true)
    })

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/session')
    expect(screen.getByLabelText('City or town')).toHaveValue('Harbor City')
    expect(screen.getByLabelText('Province or region')).toHaveValue(
      'Coast Region',
    )
  })

  it('does not submit GPS-derived labels as a manual planning area', async () => {
    mockGeolocationSuccess()
    await renderAndWaitForLocation('on')
    await waitFor(() => {
      expect(screen.getByLabelText('City or town')).toHaveValue('Harbor City')
    })
    typeTripRequest('Lunch near the water')
    clickPlan()

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some((call) => call[0] === '/api/trips/plan'),
      ).toBe(true)
    })
    expect(planCallBody()).not.toHaveProperty('planningArea')
  })

  it('sends a city-only manual planning area and ignores a later GPS fill', async () => {
    mockGeolocationSuccess()
    render(<PlanTripScreen />)
    fireEvent.change(screen.getByLabelText('City or town'), {
      target: { value: 'Lakeside' },
    })
    await renderWaitForLocationOn()
    typeTripRequest('A market visit')
    clickPlan()

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some((call) => call[0] === '/api/trips/plan'),
      ).toBe(true)
    })
    expect(planCallBody().planningArea).toEqual({ municipality: 'Lakeside' })
    expect(screen.getByLabelText('City or town')).toHaveValue('Lakeside')
  })

  it('keeps Plan available when automatic planning-area display fails', async () => {
    mockGeolocationSuccess()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      if (url === '/api/geo/planning-area') {
        return jsonResponse(502, { error: 'Planning area request failed' })
      }
      return jsonResponse(200, plannedDraft)
    })

    await renderAndWaitForLocation('on')
    expect(
      await screen.findByText('Planning area could not be detected'),
    ).toBeInTheDocument()
    typeTripRequest('Lunch near the water')
    expect(screen.getByRole('button', { name: 'Plan' })).toBeEnabled()
  })

  it('restores automatic GPS labels after the manual planning area is cleared', async () => {
    mockGeolocationSuccess()
    await renderAndWaitForLocation('on')
    await waitFor(() => {
      expect(screen.getByLabelText('City or town')).toHaveValue('Harbor City')
    })
    fireEvent.change(screen.getByLabelText('City or town'), {
      target: { value: 'Lakeside' },
    })
    fireEvent.change(screen.getByLabelText('City or town'), {
      target: { value: '' },
    })
    fireEvent.change(screen.getByLabelText('Province or region'), {
      target: { value: '' },
    })
    await waitFor(() => {
      expect(screen.getByLabelText('City or town')).toHaveValue('Harbor City')
    })
  })

  it('retries GPS labels after a manual planning area is cleared', async () => {
    mockGeolocationSuccess()
    let planningAreaCalls = 0
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      if (url === '/api/geo/planning-area') {
        planningAreaCalls += 1
        if (planningAreaCalls === 1) {
          return jsonResponse(502, { error: 'Planning area request failed' })
        }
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
    expect(
      await screen.findByText('Planning area could not be detected'),
    ).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('City or town'), {
      target: { value: 'Lakeside' },
    })
    fireEvent.change(screen.getByLabelText('City or town'), {
      target: { value: '' },
    })
    fireEvent.change(screen.getByLabelText('Province or region'), {
      target: { value: '' },
    })

    await waitFor(() => {
      expect(planningAreaCalls).toBe(2)
    })
    await waitFor(() => {
      expect(screen.getByLabelText('City or town')).toHaveValue('Harbor City')
    })
    typeTripRequest('Lunch near the water')
    clickPlan()
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some((call) => call[0] === '/api/trips/plan'),
      ).toBe(true)
    })
    expect(planCallBody()).not.toHaveProperty('planningArea')
    expect(screen.getByRole('button', { name: 'Plan' })).toBeEnabled()
  })
})

async function renderWaitForLocationOn() {
  await waitFor(() => {
    expect(screen.getByText('Location is on')).toBeInTheDocument()
  })
}
