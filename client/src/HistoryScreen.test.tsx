import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HistoryScreen } from './HistoryScreen.tsx'

const MAPBOX_STYLE_ADDRESS = '123 Harbor Street, Harbor City'

const firstTrip = {
  id: '11111111-1111-4111-8111-111111111111',
  originalRequest: 'Coffee then a park',
  status: 'draft',
  objective: 'fastest',
  createdAt: '2026-12-22T12:00:00.000Z',
  updatedAt: '2026-12-22T12:00:00.000Z',
  stops: [
    {
      position: 0,
      kind: 'origin',
      queryText: 'my current location',
      category: null,
      plannedDurationMin: null,
    },
    {
      position: 1,
      kind: 'waypoint',
      queryText: 'a coffee shop',
      category: 'cafe',
      plannedDurationMin: 20,
    },
    {
      position: 2,
      kind: 'destination',
      queryText: 'the park',
      category: 'park',
      plannedDurationMin: null,
    },
  ],
}

const secondTrip = {
  id: '22222222-2222-4222-8222-222222222222',
  originalRequest: 'Lunch near the water',
  status: 'draft',
  objective: 'fastest',
  createdAt: '2026-12-21T12:00:00.000Z',
  updatedAt: '2026-12-21T12:00:00.000Z',
  stops: [
    {
      position: 0,
      kind: 'origin',
      queryText: 'the harbor',
      category: null,
      plannedDurationMin: null,
    },
    {
      position: 1,
      kind: 'destination',
      queryText: 'a lunch spot',
      category: 'restaurant',
      plannedDurationMin: null,
    },
  ],
}

const firstTripDetail = {
  ...firstTrip,
  feasible: true,
  constraints: [
    {
      type: 'arrival_deadline',
      strength: 'must',
      valueText: '17:00',
      status: 'not_verified',
    },
    {
      type: 'accessibility',
      strength: 'must',
      valueText: 'step-free entrance',
      status: 'not_verified',
    },
    {
      type: 'opening_hours',
      strength: 'prefer',
      valueText: 'weekday mornings',
      status: 'not_verified',
    },
  ],
}

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }
}

function emptyResponse(status: number) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      throw new SyntaxError('Unexpected end of JSON input')
    },
  }
}

describe('History screen', () => {
  const fetchMock = vi.fn()
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    fetchMock.mockReset()
    globalThis.fetch = fetchMock as unknown as typeof fetch
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  function mockHistoryApi(trips: unknown[]) {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      if (url === '/api/trips' && (!init?.method || init.method === 'GET')) {
        return jsonResponse(200, { trips })
      }
      if (url === `/api/trips/${firstTrip.id}` && init?.method !== 'DELETE') {
        return jsonResponse(200, firstTripDetail)
      }
      if (
        (url === `/api/trips/${firstTrip.id}` || url === '/api/trips') &&
        init?.method === 'DELETE'
      ) {
        return emptyResponse(204)
      }
      return jsonResponse(404, { error: 'Trip not found' })
    })
  }

  async function renderHistory() {
    render(<HistoryScreen />)
    await waitFor(() => {
      expect(screen.queryByText('Loading history')).not.toBeInTheDocument()
    })
  }

  it('starts a session then lists trips with credentials included', async () => {
    mockHistoryApi([firstTrip])
    await renderHistory()

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/session')
    expect(fetchMock.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
      }),
    )
    const listCall = fetchMock.mock.calls.find((call) => call[0] === '/api/trips')
    expect(listCall?.[1]).toEqual(
      expect.objectContaining({
        credentials: 'include',
      }),
    )
  })

  it('shows original request and saved stop query text', async () => {
    mockHistoryApi([
      {
        ...firstTrip,
        constraints: firstTripDetail.constraints,
      },
    ])
    await renderHistory()

    expect(screen.getByRole('heading', { name: 'History' })).toBeInTheDocument()
    expect(screen.getByText('Coffee then a park')).toBeInTheDocument()
    expect(screen.getByText('origin: my current location')).toBeInTheDocument()
    expect(screen.getByText('waypoint: a coffee shop')).toBeInTheDocument()
    expect(screen.getByText('destination: the park')).toBeInTheDocument()
    expect(screen.queryByText(MAPBOX_STYLE_ADDRESS)).not.toBeInTheDocument()
    expect(screen.queryByText('Harbor Cafe')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: 'Constraints' }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText('17:00', { exact: false })).not.toBeInTheDocument()
  })

  it('opens a trip and shows that trip saved query text', async () => {
    mockHistoryApi([firstTrip])
    await renderHistory()

    fireEvent.click(screen.getByRole('button', { name: 'Open' }))

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          (call) => call[0] === `/api/trips/${firstTrip.id}`,
        ),
      ).toBe(true)
    })

    const detailCall = fetchMock.mock.calls.find(
      (call) => call[0] === `/api/trips/${firstTrip.id}`,
    )
    expect(detailCall?.[1]).toEqual(
      expect.objectContaining({
        credentials: 'include',
      }),
    )
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Back to list' }),
      ).toBeInTheDocument()
    })
    expect(
      screen.getByRole('button', { name: 'Delete this trip' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Open' }),
    ).not.toBeInTheDocument()
    expect(screen.getByText('Coffee then a park')).toBeInTheDocument()
    expect(screen.getByText('origin: my current location')).toBeInTheDocument()
    expect(screen.getByText('waypoint: a coffee shop')).toBeInTheDocument()
    expect(screen.getByText('destination: the park')).toBeInTheDocument()
    expect(screen.getByText('17:00', { exact: false })).toBeInTheDocument()
    expect(screen.queryByText(MAPBOX_STYLE_ADDRESS)).not.toBeInTheDocument()
  })

  it('shows the constraints panel under the stops on trip detail', async () => {
    mockHistoryApi([firstTrip])
    await renderHistory()

    expect(
      screen.queryByRole('heading', { name: 'Constraints' }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText('17:00', { exact: false })).not.toBeInTheDocument()
    expect(screen.queryByText('step-free entrance')).not.toBeInTheDocument()
    expect(screen.queryByText('weekday mornings')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Open' }))

    expect(
      await screen.findByRole('heading', { name: 'Constraints' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Constraints' })).toBeInTheDocument()
    expect(screen.getByText('17:00', { exact: false })).toBeInTheDocument()
    expect(screen.getByText(/Accessibility/)).toBeInTheDocument()
    expect(screen.getByText(/Opening hours/)).toBeInTheDocument()
    expect(screen.getAllByText('Not verified').length).toBeGreaterThan(0)
    expect(screen.queryByText('Met')).not.toBeInTheDocument()
  })

  it('fails the parse when trip detail constraints are invalid', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      if (url === '/api/trips' && (!init?.method || init.method === 'GET')) {
        return jsonResponse(200, { trips: [firstTrip] })
      }
      if (url === `/api/trips/${firstTrip.id}`) {
        return jsonResponse(200, {
          ...firstTripDetail,
          constraints: [{ type: 'accessibility' }],
        })
      }
      return jsonResponse(404, { error: 'Trip not found' })
    })

    await renderHistory()
    fireEvent.click(screen.getByRole('button', { name: 'Open' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'History request failed',
    )
    expect(
      screen.queryByRole('heading', { name: 'Constraints' }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open' })).toBeInTheDocument()
  })

  it('keeps the list view when a pending trip open resolves after Back', async () => {
    let resolveDetail: ((value: unknown) => void) | undefined
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/session') {
        return jsonResponse(200, { status: 'ok' })
      }
      if (url === '/api/trips' && (!init?.method || init.method === 'GET')) {
        return jsonResponse(200, { trips: [firstTrip] })
      }
      if (url === `/api/trips/${firstTrip.id}`) {
        return await new Promise((resolve) => {
          resolveDetail = resolve
        })
      }
      return jsonResponse(404, { error: 'Trip not found' })
    })

    await renderHistory()
    fireEvent.click(screen.getByRole('button', { name: 'Open' }))
    await screen.findByText('Loading trip')

    fireEvent.click(screen.getByRole('button', { name: 'Back to list' }))
    expect(screen.getByRole('button', { name: 'Open' })).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Back to list' }),
    ).not.toBeInTheDocument()

    await act(async () => {
      resolveDetail?.(jsonResponse(200, firstTripDetail))
    })

    expect(screen.getByRole('button', { name: 'Open' })).toBeInTheDocument()
    expect(screen.queryByText('Loading trip')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Back to list' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Delete this trip' }),
    ).not.toBeInTheDocument()
  })

  it('deletes one trip and removes it from the list', async () => {
    mockHistoryApi([firstTrip, secondTrip])
    await renderHistory()

    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]!)

    await waitFor(() => {
      expect(screen.queryByText('Coffee then a park')).not.toBeInTheDocument()
    })

    const deleteCall = fetchMock.mock.calls.find(
      (call) =>
        call[0] === `/api/trips/${firstTrip.id}` && call[1]?.method === 'DELETE',
    )
    expect(deleteCall?.[1]).toEqual(
      expect.objectContaining({
        method: 'DELETE',
        credentials: 'include',
      }),
    )
    expect(screen.getByText('Lunch near the water')).toBeInTheDocument()
  })

  it('deletes all trips and clears the list', async () => {
    mockHistoryApi([firstTrip, secondTrip])
    await renderHistory()

    fireEvent.click(screen.getByRole('button', { name: 'Delete all' }))

    await waitFor(() => {
      expect(screen.getByText('No saved trips')).toBeInTheDocument()
    })

    const deleteAllCall = fetchMock.mock.calls.find(
      (call) => call[0] === '/api/trips' && call[1]?.method === 'DELETE',
    )
    expect(deleteAllCall?.[1]).toEqual(
      expect.objectContaining({
        method: 'DELETE',
        credentials: 'include',
      }),
    )
    expect(screen.queryByText('Coffee then a park')).not.toBeInTheDocument()
    expect(screen.queryByText('Lunch near the water')).not.toBeInTheDocument()
  })

  it('shows the empty state when there are no saved trips', async () => {
    mockHistoryApi([])
    await renderHistory()

    expect(screen.getByText('No saved trips')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Delete all' }),
    ).not.toBeInTheDocument()
  })
})
