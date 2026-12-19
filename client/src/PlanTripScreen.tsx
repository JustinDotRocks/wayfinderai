import { useState } from 'react'
import { TripMap } from './TripMap.tsx'
import './PlanTripScreen.css'

export function PlanTripScreen() {
  const [request, setRequest] = useState('')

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
        Location not requested
      </p>
      <label htmlFor="starting-address" hidden>
        Starting address
      </label>
      <input id="starting-address" name="starting-address" type="text" hidden />
      <TripMap />
    </main>
  )
}
