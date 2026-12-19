import { useEffect, useState } from 'react'
import { requestCurrentLocation } from './location.ts'
import { TripMap, type CurrentLocation } from './TripMap.tsx'
import './PlanTripScreen.css'

type LocationView =
  | { kind: 'checking' }
  | { kind: 'on'; location: CurrentLocation }
  | { kind: 'off' }

function statusText(locationView: LocationView): string {
  if (locationView.kind === 'checking') {
    return 'Checking location'
  }
  if (locationView.kind === 'on') {
    return 'Location is on'
  }
  return 'Location is off'
}

export function PlanTripScreen() {
  const [request, setRequest] = useState('')
  const [startingAddress, setStartingAddress] = useState('')
  const [locationView, setLocationView] = useState<LocationView>({
    kind: 'checking',
  })

  useEffect(() => {
    let cancelled = false

    requestCurrentLocation().then((result) => {
      if (cancelled) {
        return
      }
      if (result.status === 'granted') {
        setLocationView({
          kind: 'on',
          location: {
            latitude: result.latitude,
            longitude: result.longitude,
          },
        })
        return
      }
      setLocationView({ kind: 'off' })
    })

    return () => {
      cancelled = true
    }
  }, [])

  const showStartingAddress = locationView.kind === 'off'
  const currentLocation =
    locationView.kind === 'on' ? locationView.location : null

  return (
    <main className="plan-trip">
      <h1>Plan a trip</h1>
      <label htmlFor="trip-request">Trip request</label>
      <textarea
        id="trip-request"
        name="trip-request"
        rows={4}
        value={request}
        onChange={(event) => setRequest(event.target.value)}
      />
      <p className="location-status" role="status">
        {statusText(locationView)}
      </p>
      <label htmlFor="starting-address" hidden={!showStartingAddress}>
        Starting address
      </label>
      <input
        id="starting-address"
        name="starting-address"
        type="text"
        hidden={!showStartingAddress}
        value={startingAddress}
        onChange={(event) => setStartingAddress(event.target.value)}
      />
      <TripMap currentLocation={currentLocation} />
    </main>
  )
}
