import { useEffect, useMemo, useState } from 'react'
import { requestCurrentLocation } from './location.ts'
import {
  TripMap,
  type CurrentLocation,
  type RoutePoint,
  type StopMarker,
} from './TripMap.tsx'
import './PlanTripScreen.css'

type LocationView =
  | { kind: 'checking' }
  | { kind: 'on'; location: CurrentLocation }
  | { kind: 'off' }

type ClarificationView = {
  question: string
  options: string[]
}

type ResolvedPlace = {
  name: string
  longitude: number
  latitude: number
}

type DraftRoute = {
  geometry: RoutePoint[]
  distanceMeters: number
  durationSeconds: number
}

type DraftPlan = {
  origin: ResolvedPlace
  destination: ResolvedPlace
  stops: ResolvedPlace[]
  route: DraftRoute
}

const PLAN_REQUEST_FAILED = 'Plan request failed'

function statusText(locationView: LocationView): string {
  if (locationView.kind === 'checking') {
    return 'Checking location'
  }
  if (locationView.kind === 'on') {
    return 'Location is on'
  }
  return 'Location is off'
}

function errorMessageFromBody(body: unknown): string {
  if (
    body &&
    typeof body === 'object' &&
    'error' in body &&
    typeof body.error === 'string'
  ) {
    return body.error
  }
  return PLAN_REQUEST_FAILED
}

async function errorMessageFromResponse(response: Response): Promise<string> {
  try {
    return errorMessageFromBody(await response.json())
  } catch {
    return PLAN_REQUEST_FAILED
  }
}

function isSessionOk(body: unknown): boolean {
  return Boolean(
    body &&
      typeof body === 'object' &&
      'status' in body &&
      body.status === 'ok',
  )
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function parsePlace(value: unknown): ResolvedPlace | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  if (!('name' in value) || typeof value.name !== 'string') {
    return null
  }
  if (!('longitude' in value) || !isFiniteNumber(value.longitude)) {
    return null
  }
  if (!('latitude' in value) || !isFiniteNumber(value.latitude)) {
    return null
  }
  return {
    name: value.name,
    longitude: value.longitude,
    latitude: value.latitude,
  }
}

function parseRoute(value: unknown): DraftRoute | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  if (
    !('distanceMeters' in value) ||
    !isFiniteNumber(value.distanceMeters) ||
    value.distanceMeters < 0
  ) {
    return null
  }
  if (
    !('durationSeconds' in value) ||
    !isFiniteNumber(value.durationSeconds) ||
    value.durationSeconds < 0
  ) {
    return null
  }
  if (
    !('geometry' in value) ||
    !Array.isArray(value.geometry) ||
    value.geometry.length < 2
  ) {
    return null
  }

  const geometry: RoutePoint[] = []
  for (const point of value.geometry) {
    if (!point || typeof point !== 'object') {
      return null
    }
    if (!('longitude' in point) || !isFiniteNumber(point.longitude)) {
      return null
    }
    if (!('latitude' in point) || !isFiniteNumber(point.latitude)) {
      return null
    }
    geometry.push({
      longitude: point.longitude,
      latitude: point.latitude,
    })
  }

  return {
    geometry,
    distanceMeters: value.distanceMeters,
    durationSeconds: value.durationSeconds,
  }
}

function parsePlanSuccess(
  body: unknown,
):
  | { kind: 'clarification'; question: string; options: string[] }
  | { kind: 'draft'; draft: DraftPlan }
  | null {
  if (!body || typeof body !== 'object' || !('status' in body)) {
    return null
  }

  if (body.status === 'clarification') {
    if (!('clarification' in body) || !body.clarification) {
      return null
    }
    const clarification = body.clarification
    if (typeof clarification !== 'object') {
      return null
    }
    if (
      !('question' in clarification) ||
      typeof clarification.question !== 'string' ||
      !('options' in clarification) ||
      !isStringArray(clarification.options)
    ) {
      return null
    }
    return {
      kind: 'clarification',
      question: clarification.question,
      options: clarification.options,
    }
  }

  if (body.status === 'planned') {
    if (
      !('origin' in body) ||
      !('destination' in body) ||
      !('stops' in body) ||
      !Array.isArray(body.stops) ||
      !('route' in body)
    ) {
      return null
    }
    const origin = parsePlace(body.origin)
    const destination = parsePlace(body.destination)
    const route = parseRoute(body.route)
    if (origin === null || destination === null || route === null) {
      return null
    }
    const stops: ResolvedPlace[] = []
    for (const stop of body.stops) {
      const place = parsePlace(stop)
      if (place === null) {
        return null
      }
      stops.push(place)
    }
    return {
      kind: 'draft',
      draft: { origin, destination, stops, route },
    }
  }

  return null
}

function planRequestBody(
  tripRequest: string,
  locationView: LocationView,
  startingAddress: string,
) {
  if (locationView.kind === 'on') {
    return {
      tripRequest,
      locationOn: true as const,
      currentLocation: {
        latitude: locationView.location.latitude,
        longitude: locationView.location.longitude,
      },
    }
  }
  return {
    tripRequest,
    startingAddress,
    locationOn: false as const,
  }
}

function formatDistance(distanceMeters: number): string {
  return `${(distanceMeters / 1000).toFixed(1)} km`
}

function formatEta(durationSeconds: number): string {
  if (durationSeconds === 0) {
    return '0 min'
  }
  return `${Math.max(1, Math.round(durationSeconds / 60))} min`
}

function draftStopMarkers(draft: DraftPlan): StopMarker[] {
  return [draft.origin, ...draft.stops, draft.destination].map((place) => ({
    name: place.name,
    longitude: place.longitude,
    latitude: place.latitude,
  }))
}

export function PlanTripScreen() {
  const [request, setRequest] = useState('')
  const [startingAddress, setStartingAddress] = useState('')
  const [locationView, setLocationView] = useState<LocationView>({
    kind: 'checking',
  })
  const [planning, setPlanning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [clarification, setClarification] = useState<ClarificationView | null>(
    null,
  )
  const [draft, setDraft] = useState<DraftPlan | null>(null)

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
  const planDisabled = locationView.kind === 'checking' || planning
  const stopMarkers = useMemo(
    () => (draft ? draftStopMarkers(draft) : null),
    [draft],
  )
  const draftNames = draft
    ? [
        draft.origin.name,
        ...draft.stops.map((stop) => stop.name),
        draft.destination.name,
      ]
    : null

  async function handlePlan() {
    setClarification(null)
    setDraft(null)
    setError(null)

    const tripRequest = request.trim()
    if (tripRequest === '') {
      setError('Trip request is required')
      return
    }

    setPlanning(true)
    try {
      let sessionResponse: Response
      try {
        sessionResponse = await fetch('/api/session', {
          method: 'POST',
          credentials: 'include',
        })
      } catch {
        setError(PLAN_REQUEST_FAILED)
        return
      }

      if (!sessionResponse.ok) {
        setError(await errorMessageFromResponse(sessionResponse))
        return
      }

      let sessionBody: unknown
      try {
        sessionBody = await sessionResponse.json()
      } catch {
        setError(PLAN_REQUEST_FAILED)
        return
      }
      if (!isSessionOk(sessionBody)) {
        setError(errorMessageFromBody(sessionBody))
        return
      }

      let planResponse: Response
      try {
        planResponse = await fetch('/api/trips/plan', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            planRequestBody(tripRequest, locationView, startingAddress),
          ),
        })
      } catch {
        setError(PLAN_REQUEST_FAILED)
        return
      }

      if (!planResponse.ok) {
        setError(await errorMessageFromResponse(planResponse))
        return
      }

      let planBody: unknown
      try {
        planBody = await planResponse.json()
      } catch {
        setError(PLAN_REQUEST_FAILED)
        return
      }

      const parsed = parsePlanSuccess(planBody)
      if (!parsed) {
        setError(PLAN_REQUEST_FAILED)
        return
      }
      if (parsed.kind === 'clarification') {
        setClarification({
          question: parsed.question,
          options: parsed.options,
        })
        return
      }
      setDraft(parsed.draft)
    } finally {
      setPlanning(false)
    }
  }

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
      <button type="button" onClick={handlePlan} disabled={planDisabled}>
        Plan
      </button>
      {error ? (
        <p className="plan-error" role="alert">
          {error}
        </p>
      ) : null}
      {clarification ? (
        <section className="plan-clarification">
          <p>{clarification.question}</p>
          <ul>
            {clarification.options.map((option, index) => (
              <li key={`${index}-${option}`}>{option}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {draft && draftNames ? (
        <>
          <ol className="draft-stops" aria-label="Draft stops">
            {draftNames.map((name, index) => (
              <li key={`${index}-${name}`}>{name}</li>
            ))}
          </ol>
          <p className="draft-distance">
            Distance: {formatDistance(draft.route.distanceMeters)}
          </p>
          <p className="draft-eta">
            ETA: {formatEta(draft.route.durationSeconds)}
          </p>
        </>
      ) : null}
      <TripMap
        currentLocation={currentLocation}
        routeGeometry={draft?.route.geometry ?? null}
        stopMarkers={stopMarkers}
      />
    </main>
  )
}
