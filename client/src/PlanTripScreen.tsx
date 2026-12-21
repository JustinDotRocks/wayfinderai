import { useEffect, useState } from 'react'
import { requestCurrentLocation } from './location.ts'
import { TripMap, type CurrentLocation } from './TripMap.tsx'
import './PlanTripScreen.css'

type LocationView =
  | { kind: 'checking' }
  | { kind: 'on'; location: CurrentLocation }
  | { kind: 'off' }

type ClarificationView = {
  question: string
  options: string[]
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

function placeName(value: unknown): string | null {
  if (!value || typeof value !== 'object' || !('name' in value)) {
    return null
  }
  return typeof value.name === 'string' ? value.name : null
}

function parsePlanSuccess(
  body: unknown,
):
  | { kind: 'clarification'; question: string; options: string[] }
  | { kind: 'draft'; names: string[] }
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
      !Array.isArray(body.stops)
    ) {
      return null
    }
    const originName = placeName(body.origin)
    const destinationName = placeName(body.destination)
    if (originName === null || destinationName === null) {
      return null
    }
    const stopNames: string[] = []
    for (const stop of body.stops) {
      const name = placeName(stop)
      if (name === null) {
        return null
      }
      stopNames.push(name)
    }
    return {
      kind: 'draft',
      names: [originName, ...stopNames, destinationName],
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
  const [draftNames, setDraftNames] = useState<string[] | null>(null)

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

  async function handlePlan() {
    setClarification(null)
    setDraftNames(null)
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
      setDraftNames(parsed.names)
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
      {draftNames ? (
        <ol className="draft-stops" aria-label="Draft stops">
          {draftNames.map((name, index) => (
            <li key={`${index}-${name}`}>{name}</li>
          ))}
        </ol>
      ) : null}
      <TripMap currentLocation={currentLocation} />
    </main>
  )
}
