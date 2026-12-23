import { useEffect, useRef, useState } from 'react'
import {
  ConstraintsPanel,
  parseConstraints,
  type ConstraintView,
} from './ConstraintsPanel.tsx'
import './HistoryScreen.css'

type HistoryStop = {
  position: number
  kind: string
  queryText: string
}

type HistoryTrip = {
  id: string
  originalRequest: string
  stops: HistoryStop[]
  constraints: ConstraintView[]
}

type DetailView =
  | { kind: 'loading' }
  | { kind: 'trip'; trip: HistoryTrip }
  | { kind: 'missing' }

const HISTORY_REQUEST_FAILED = 'History request failed'

function errorMessageFromBody(body: unknown): string {
  if (
    body &&
    typeof body === 'object' &&
    'error' in body &&
    typeof body.error === 'string'
  ) {
    return body.error
  }
  return HISTORY_REQUEST_FAILED
}

async function errorMessageFromResponse(response: Response): Promise<string> {
  try {
    return errorMessageFromBody(await response.json())
  } catch {
    return HISTORY_REQUEST_FAILED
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

function parseStop(value: unknown): HistoryStop | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  if (!('position' in value) || typeof value.position !== 'number') {
    return null
  }
  if (!('kind' in value) || typeof value.kind !== 'string') {
    return null
  }
  if (!('queryText' in value) || typeof value.queryText !== 'string') {
    return null
  }
  return {
    position: value.position,
    kind: value.kind,
    queryText: value.queryText,
  }
}

function parseTrip(value: unknown): HistoryTrip | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  if (!('id' in value) || typeof value.id !== 'string') {
    return null
  }
  if (
    !('originalRequest' in value) ||
    typeof value.originalRequest !== 'string'
  ) {
    return null
  }
  if (!('stops' in value) || !Array.isArray(value.stops)) {
    return null
  }
  const stops: HistoryStop[] = []
  for (const stop of value.stops) {
    const parsed = parseStop(stop)
    if (parsed === null) {
      return null
    }
    stops.push(parsed)
  }
  stops.sort((left, right) => left.position - right.position)
  let constraints: ConstraintView[] = []
  if ('constraints' in value) {
    const parsedConstraints = parseConstraints(value.constraints)
    if (parsedConstraints === null) {
      return null
    }
    constraints = parsedConstraints
  }
  return {
    id: value.id,
    originalRequest: value.originalRequest,
    stops,
    constraints,
  }
}

function parseTripList(body: unknown): HistoryTrip[] | null {
  if (!body || typeof body !== 'object' || !('trips' in body)) {
    return null
  }
  if (!Array.isArray(body.trips)) {
    return null
  }
  const trips: HistoryTrip[] = []
  for (const trip of body.trips) {
    const parsed = parseTrip(trip)
    if (parsed === null) {
      return null
    }
    trips.push(parsed)
  }
  return trips
}

async function startSession(): Promise<string | null> {
  try {
    const response = await fetch('/api/session', {
      method: 'POST',
      credentials: 'include',
    })
    if (!response.ok) {
      return await errorMessageFromResponse(response)
    }
    const body: unknown = await response.json()
    if (!isSessionOk(body)) {
      return errorMessageFromBody(body)
    }
    return null
  } catch {
    return HISTORY_REQUEST_FAILED
  }
}

function StopList({ stops }: { stops: HistoryStop[] }) {
  return (
    <ol className="history-stops">
      {stops.map((stop) => (
        <li key={`${stop.position}-${stop.queryText}`}>
          {stop.kind}: {stop.queryText}
        </li>
      ))}
    </ol>
  )
}

export function HistoryScreen() {
  const [trips, setTrips] = useState<HistoryTrip[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [detail, setDetail] = useState<DetailView | null>(null)
  const [busy, setBusy] = useState(false)
  const detailRequestId = useRef(0)

  useEffect(() => {
    return () => {
      detailRequestId.current += 1
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    async function loadTrips() {
      setLoading(true)
      setError(null)
      const sessionError = await startSession()
      if (cancelled) {
        return
      }
      if (sessionError) {
        setError(sessionError)
        setLoading(false)
        return
      }

      try {
        const response = await fetch('/api/trips', {
          credentials: 'include',
        })
        if (cancelled) {
          return
        }
        if (!response.ok) {
          setError(await errorMessageFromResponse(response))
          setLoading(false)
          return
        }
        const body: unknown = await response.json()
        if (cancelled) {
          return
        }
        const parsed = parseTripList(body)
        if (parsed === null) {
          setError(HISTORY_REQUEST_FAILED)
          setLoading(false)
          return
        }
        setTrips(parsed)
        setLoading(false)
      } catch {
        if (!cancelled) {
          setError(HISTORY_REQUEST_FAILED)
          setLoading(false)
        }
      }
    }

    void loadTrips()
    return () => {
      cancelled = true
    }
  }, [])

  function closeDetail() {
    detailRequestId.current += 1
    setDetail(null)
  }

  async function openTrip(id: string) {
    const requestId = detailRequestId.current + 1
    detailRequestId.current = requestId
    setError(null)
    setDetail({ kind: 'loading' })
    try {
      const response = await fetch(`/api/trips/${id}`, {
        credentials: 'include',
      })
      if (detailRequestId.current !== requestId) {
        return
      }
      if (response.status === 404) {
        setDetail({ kind: 'missing' })
        return
      }
      if (!response.ok) {
        const message = await errorMessageFromResponse(response)
        if (detailRequestId.current !== requestId) {
          return
        }
        setError(message)
        setDetail(null)
        return
      }
      const body: unknown = await response.json()
      if (detailRequestId.current !== requestId) {
        return
      }
      const parsed = parseTrip(body)
      if (parsed === null) {
        setError(HISTORY_REQUEST_FAILED)
        setDetail(null)
        return
      }
      setDetail({ kind: 'trip', trip: parsed })
    } catch {
      if (detailRequestId.current !== requestId) {
        return
      }
      setError(HISTORY_REQUEST_FAILED)
      setDetail(null)
    }
  }

  async function deleteTrip(id: string) {
    setBusy(true)
    setError(null)
    try {
      const response = await fetch(`/api/trips/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      if (response.status !== 204) {
        setError(
          response.ok
            ? HISTORY_REQUEST_FAILED
            : await errorMessageFromResponse(response),
        )
        return
      }
      setTrips((current) => current.filter((trip) => trip.id !== id))
      closeDetail()
    } catch {
      setError(HISTORY_REQUEST_FAILED)
    } finally {
      setBusy(false)
    }
  }

  async function deleteAllTrips() {
    setBusy(true)
    setError(null)
    try {
      const response = await fetch('/api/trips', {
        method: 'DELETE',
        credentials: 'include',
      })
      if (response.status !== 204) {
        setError(
          response.ok
            ? HISTORY_REQUEST_FAILED
            : await errorMessageFromResponse(response),
        )
        return
      }
      setTrips([])
      closeDetail()
    } catch {
      setError(HISTORY_REQUEST_FAILED)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="history">
      <h1>History</h1>
      {error ? (
        <p className="history-error" role="alert">
          {error}
        </p>
      ) : null}
      {detail ? (
        <section className="history-detail history-card">
          {detail.kind === 'loading' ? <p>Loading trip</p> : null}
          {detail.kind === 'missing' ? <p>Trip not found</p> : null}
          {detail.kind === 'trip' ? (
            <>
              <p className="history-request">{detail.trip.originalRequest}</p>
              <StopList stops={detail.trip.stops} />
              <ConstraintsPanel constraints={detail.trip.constraints} />
              <button
                type="button"
                className="btn btn-destructive"
                onClick={() => void deleteTrip(detail.trip.id)}
                disabled={busy}
              >
                Delete this trip
              </button>
            </>
          ) : null}
          <button type="button" className="btn btn-secondary" onClick={closeDetail}>
            Back to list
          </button>
        </section>
      ) : (
        <>
          {loading ? <p>Loading history</p> : null}
          {!loading && trips.length === 0 && !error ? (
            <p>No saved trips</p>
          ) : null}
          {!loading && trips.length > 0 ? (
            <>
              <ul className="history-list">
                {trips.map((trip) => (
                  <li key={trip.id} className="history-card">
                    <p className="history-request">{trip.originalRequest}</p>
                    <StopList stops={trip.stops} />
                    <div className="history-actions">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => void openTrip(trip.id)}
                        disabled={busy}
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        className="btn btn-destructive"
                        onClick={() => void deleteTrip(trip.id)}
                        disabled={busy}
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="btn btn-destructive"
                onClick={() => void deleteAllTrips()}
                disabled={busy}
              >
                Delete all
              </button>
            </>
          ) : null}
        </>
      )}
    </main>
  )
}
