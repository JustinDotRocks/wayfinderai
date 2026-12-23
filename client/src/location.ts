export type LocationGranted = {
  status: 'granted'
  latitude: number
  longitude: number
}

export type LocationOff = {
  status: 'off'
}

export type LocationResult = LocationGranted | LocationOff

const LOCATION_OPTIONS: PositionOptions = {
  enableHighAccuracy: false,
  timeout: 10000,
  maximumAge: 0,
}

export function requestCurrentLocation(): Promise<LocationResult> {
  const geolocation = navigator.geolocation
  if (!geolocation) {
    return Promise.resolve({ status: 'off' })
  }

  return new Promise((resolve) => {
    try {
      geolocation.getCurrentPosition(
        (position) => {
          resolve({
            status: 'granted',
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          })
        },
        () => {
          resolve({ status: 'off' })
        },
        LOCATION_OPTIONS,
      )
    } catch {
      resolve({ status: 'off' })
    }
  })
}

export function watchCurrentLocation(
  onUpdate: (coords: { latitude: number; longitude: number }) => void,
): () => void {
  const geolocation = navigator.geolocation
  if (!geolocation || typeof geolocation.watchPosition !== 'function') {
    return () => {}
  }

  const watchId = geolocation.watchPosition(
    (position) => {
      const latitude = position.coords.latitude
      const longitude = position.coords.longitude
      if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
        onUpdate({ latitude, longitude })
      }
    },
    () => {
      // Temporary GPS glitches must not turn location off.
    },
    LOCATION_OPTIONS,
  )

  return () => {
    if (typeof geolocation.clearWatch === 'function') {
      geolocation.clearWatch(watchId)
    }
  }
}
