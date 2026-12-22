import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'

vi.mock('mapbox-gl', () => {
  class Map {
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
    setLngLat() {
      return this
    }
    addTo() {
      return this
    }
    remove() {}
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
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition: (
        _success: PositionCallback,
        error?: PositionErrorCallback,
      ) => {
        error?.({
          code: 1,
          message: 'denied',
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3,
        })
      },
    },
  })
}

describe('App navigation', () => {
  const fetchMock = vi.fn()
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    mockGeolocationDenied()
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/session') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ status: 'ok' }),
        }
      }
      if (url === '/api/trips') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ trips: [] }),
        }
      }
      return {
        ok: false,
        status: 404,
        json: async () => ({ error: 'Not found' }),
      }
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it('switches between Plan a trip and History', async () => {
    render(<App />)

    expect(
      screen.getByRole('heading', { name: 'Plan a trip' }),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'History' }))

    expect(
      await screen.findByRole('heading', { name: 'History' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: 'Plan a trip' }),
    ).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Plan a trip' }))

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Plan a trip' }),
      ).toBeInTheDocument()
    })
    expect(
      screen.queryByRole('heading', { name: 'History' }),
    ).not.toBeInTheDocument()
  })
})
