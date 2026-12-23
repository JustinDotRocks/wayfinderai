import { afterEach, describe, expect, it, vi } from 'vitest'
import { watchCurrentLocation } from './location.ts'

const originalGeolocation = navigator.geolocation

function position(latitude: number, longitude: number): GeolocationPosition {
  return {
    coords: {
      latitude,
      longitude,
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
  }
}

afterEach(() => {
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: originalGeolocation,
  })
})

describe('watchCurrentLocation', () => {
  it('returns a no-op cleanup when geolocation is missing', () => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: undefined,
    })

    const stop = watchCurrentLocation(() => {})
    expect(() => stop()).not.toThrow()
  })

  it('returns a no-op cleanup when watchPosition is missing', () => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition: vi.fn() },
    })

    const stop = watchCurrentLocation(() => {})
    expect(() => stop()).not.toThrow()
  })

  it('forwards finite latitude and longitude from a watch success', () => {
    let success: PositionCallback | undefined
    const watchPosition = vi.fn((onSuccess: PositionCallback) => {
      success = onSuccess
      return 11
    })
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: vi.fn(),
        watchPosition,
        clearWatch: vi.fn(),
      },
    })

    const onUpdate = vi.fn()
    watchCurrentLocation(onUpdate)
    success?.(position(10.5, 20.25))

    expect(watchPosition).toHaveBeenCalledWith(
      expect.any(Function),
      expect.any(Function),
      {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 0,
      },
    )
    expect(onUpdate).toHaveBeenCalledWith({
      latitude: 10.5,
      longitude: 20.25,
    })
  })

  it('ignores a watch error callback', () => {
    let error: PositionErrorCallback | undefined
    const watchPosition = vi.fn(
      (_onSuccess: PositionCallback, onError?: PositionErrorCallback) => {
        error = onError
        return 11
      },
    )
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: vi.fn(),
        watchPosition,
        clearWatch: vi.fn(),
      },
    })

    const onUpdate = vi.fn()
    watchCurrentLocation(onUpdate)
    error?.({
      code: 2,
      message: 'unavailable',
      PERMISSION_DENIED: 1,
      POSITION_UNAVAILABLE: 2,
      TIMEOUT: 3,
    })

    expect(onUpdate).not.toHaveBeenCalled()
  })

  it('clears the watch on cleanup', () => {
    const clearWatch = vi.fn()
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: vi.fn(),
        watchPosition: vi.fn(() => 11),
        clearWatch,
      },
    })

    const stop = watchCurrentLocation(() => {})
    stop()

    expect(clearWatch).toHaveBeenCalledWith(11)
  })
})
