import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PlanTripScreen } from './PlanTripScreen.tsx'

const FAKE_LATITUDE = 10.5
const FAKE_LONGITUDE = 20.25
const DEFAULT_CENTER: [number, number] = [-98.5795, 39.8283]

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

describe('Plan a trip location', () => {
  beforeEach(() => {
    mapState.centers = []
    mapState.markers = []
  })

  it('uses the current location when permission is granted', async () => {
    mockGeolocationSuccess()
    render(<PlanTripScreen />)

    await waitFor(() => {
      expect(screen.getByText('Location is on')).toBeInTheDocument()
    })

    expect(mapState.centers.at(-1)).toEqual([FAKE_LONGITUDE, FAKE_LATITUDE])
    expect(mapState.markers).toHaveLength(1)
    expect(mapState.markers[0]?.lngLat).toEqual([
      FAKE_LONGITUDE,
      FAKE_LATITUDE,
    ])
    expect(screen.getByLabelText('Starting address')).not.toBeVisible()
  })

  it('shows the starting address fallback when permission is denied', async () => {
    mockGeolocationDenied()
    render(<PlanTripScreen />)

    await waitFor(() => {
      expect(screen.getByText('Location is off')).toBeInTheDocument()
    })

    expect(screen.getByLabelText('Starting address')).toBeVisible()
    expect(mapState.centers.at(-1)).toEqual(DEFAULT_CENTER)
    expect(mapState.markers).toHaveLength(0)
    expect(screen.getByLabelText('City or town')).toHaveValue('')
  })
})
