import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ConstraintsPanel,
  parseConstraints,
  type ConstraintView,
} from './ConstraintsPanel.tsx'
import { requestCurrentLocation, watchCurrentLocation } from './location.ts'
import {
  OFF_ROUTE_OFFSET_METERS,
  OFF_ROUTE_THRESHOLD_METERS,
  STEP_INTERVAL_MS,
  distanceToRouteMeters,
  nearestVertexIndex,
  offsetPoint,
  remainingPlaces,
  stopIndices,
} from './simulatedDrive.ts'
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

type DraftRouteLeg = {
  distanceMeters: number
  durationSeconds: number
}

type DraftRoute = {
  geometry: RoutePoint[]
  distanceMeters: number
  durationSeconds: number
  legs?: DraftRouteLeg[]
}

type AlternativeView = {
  kind: string
  label: string
}

type DraftPlan = {
  tripId: string
  origin: ResolvedPlace
  destination: ResolvedPlace
  stops: ResolvedPlace[]
  route: DraftRoute
  constraints: ConstraintView[]
  explanation?: string
  feasible?: boolean
  alternatives: AlternativeView[]
}

type DisplayArea = {
  municipality: string | null
  region: string | null
  country: string | null
}

const PLAN_REQUEST_FAILED = 'Plan request failed'
const CONFIRM_TRIP_FAILED = 'Could not confirm the trip'
const REROUTE_TRIP_FAILED = 'Could not reroute the trip'
const LIVE_REROUTE_COOLDOWN_MS = 10000

type RerouteNotice = 'simulated' | 'live' | null

type PlanError = {
  message: string
  retryable: boolean
}

function planRequestFailed(retryable: boolean): PlanError {
  return { message: PLAN_REQUEST_FAILED, retryable }
}

function statusText(locationView: LocationView): string {
  if (locationView.kind === 'checking') {
    return 'Checking location'
  }
  if (locationView.kind === 'on') {
    return 'Location is on'
  }
  return 'Location is off'
}

function retryableFromBody(body: unknown): boolean {
  return Boolean(
    body &&
      typeof body === 'object' &&
      'retryable' in body &&
      body.retryable === true,
  )
}

function errorFromBody(body: unknown): PlanError {
  if (
    body &&
    typeof body === 'object' &&
    'error' in body &&
    typeof body.error === 'string'
  ) {
    return { message: body.error, retryable: retryableFromBody(body) }
  }
  return {
    message: PLAN_REQUEST_FAILED,
    retryable: retryableFromBody(body),
  }
}

async function errorFromResponse(response: Response): Promise<PlanError> {
  try {
    return errorFromBody(await response.json())
  } catch {
    return planRequestFailed(false)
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

function parseAlternatives(value: unknown): AlternativeView[] | null {
  if (!Array.isArray(value)) {
    return null
  }
  const alternatives: AlternativeView[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') {
      return null
    }
    if (
      !('kind' in item) ||
      typeof item.kind !== 'string' ||
      !('label' in item) ||
      typeof item.label !== 'string'
    ) {
      return null
    }
    alternatives.push({ kind: item.kind, label: item.label })
  }
  return alternatives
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

  const route: DraftRoute = {
    geometry,
    distanceMeters: value.distanceMeters,
    durationSeconds: value.durationSeconds,
  }
  if ('legs' in value) {
    const legs = parseRouteLegs(value.legs)
    if (legs) {
      route.legs = legs
    }
  }
  return route
}

function parseRouteLegs(value: unknown): DraftRouteLeg[] | null {
  if (!Array.isArray(value)) {
    return null
  }
  const legs: DraftRouteLeg[] = []
  for (const item of value) {
    if (
      !item ||
      typeof item !== 'object' ||
      !('distanceMeters' in item) ||
      !isFiniteNumber(item.distanceMeters) ||
      item.distanceMeters < 0 ||
      !('durationSeconds' in item) ||
      !isFiniteNumber(item.durationSeconds) ||
      item.durationSeconds < 0
    ) {
      return null
    }
    legs.push({
      distanceMeters: item.distanceMeters,
      durationSeconds: item.durationSeconds,
    })
  }
  return legs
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
      !('tripId' in body) ||
      typeof body.tripId !== 'string' ||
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
    let constraints: ConstraintView[] = []
    if ('constraints' in body) {
      const parsedConstraints = parseConstraints(body.constraints)
      if (parsedConstraints === null) {
        return null
      }
      constraints = parsedConstraints
    }
    let explanation: string | undefined
    if ('explanation' in body) {
      if (typeof body.explanation !== 'string') {
        return null
      }
      explanation = body.explanation
    }
    let feasible: boolean | undefined
    if ('feasible' in body) {
      if (typeof body.feasible !== 'boolean') {
        return null
      }
      feasible = body.feasible
    }
    let alternatives: AlternativeView[] = []
    if ('alternatives' in body) {
      const parsedAlternatives = parseAlternatives(body.alternatives)
      if (parsedAlternatives === null) {
        return null
      }
      alternatives = parsedAlternatives
    }
    return {
      kind: 'draft',
      draft: {
        tripId: body.tripId,
        origin,
        destination,
        stops,
        route,
        constraints,
        alternatives,
        ...(explanation !== undefined ? { explanation } : {}),
        ...(feasible !== undefined ? { feasible } : {}),
      },
    }
  }

  return null
}

function parseDisplayArea(body: unknown): DisplayArea | null {
  if (!body || typeof body !== 'object' || !('status' in body)) {
    return null
  }
  if (body.status !== 'resolved' || !('planningArea' in body)) {
    return null
  }
  const planningArea = body.planningArea
  if (!planningArea || typeof planningArea !== 'object') {
    return null
  }
  const municipality =
    'municipality' in planningArea &&
    (typeof planningArea.municipality === 'string' ||
      planningArea.municipality === null)
      ? planningArea.municipality
      : null
  const region =
    'region' in planningArea &&
    (typeof planningArea.region === 'string' || planningArea.region === null)
      ? planningArea.region
      : null
  const country =
    'country' in planningArea &&
    (typeof planningArea.country === 'string' || planningArea.country === null)
      ? planningArea.country
      : null
  return { municipality, region, country }
}

function hasKnownGpsLabels(area: DisplayArea | null): area is DisplayArea {
  if (!area) {
    return false
  }
  return [area.municipality, area.region, area.country].some(
    (part) => Boolean(part && part.trim() !== ''),
  )
}

function displayAreaText(area: DisplayArea | null, failed: boolean): string {
  if (failed) {
    return 'Planning area could not be detected'
  }
  if (!area) {
    return ''
  }
  return [area.municipality, area.region, area.country]
    .filter((part): part is string => Boolean(part && part.trim() !== ''))
    .join(', ')
}

const TRIP_REQUEST_MAX_LENGTH = 2000

function tripRequestWithAnswers(
  trimmedRequest: string,
  answers: string[],
): string {
  return [
    trimmedRequest,
    ...answers.map((answer) => `Clarification answer: ${answer}`),
  ].join('\n')
}

function planRequestBody(
  tripRequest: string,
  locationView: LocationView,
  startingAddress: string,
  planningArea:
    | {
        municipality: string
        region?: string
      }
    | undefined,
) {
  const body =
    locationView.kind === 'on'
      ? {
          tripRequest,
          locationOn: true as const,
          currentLocation: {
            latitude: locationView.location.latitude,
            longitude: locationView.location.longitude,
          },
        }
      : {
          tripRequest,
          startingAddress,
          locationOn: false as const,
        }
  if (planningArea) {
    return { ...body, planningArea }
  }
  return body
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

function confirmErrorFromBody(body: unknown): PlanError {
  if (
    body &&
    typeof body === 'object' &&
    'error' in body &&
    typeof body.error === 'string'
  ) {
    return { message: body.error, retryable: false }
  }
  return { message: CONFIRM_TRIP_FAILED, retryable: false }
}

async function confirmErrorFromResponse(response: Response): Promise<PlanError> {
  try {
    return confirmErrorFromBody(await response.json())
  } catch {
    return { message: CONFIRM_TRIP_FAILED, retryable: false }
  }
}

function rerouteErrorFromBody(body: unknown): PlanError {
  if (
    body &&
    typeof body === 'object' &&
    'error' in body &&
    typeof body.error === 'string'
  ) {
    return { message: body.error, retryable: false }
  }
  return { message: REROUTE_TRIP_FAILED, retryable: false }
}

async function rerouteErrorFromResponse(response: Response): Promise<PlanError> {
  try {
    return rerouteErrorFromBody(await response.json())
  } catch {
    return { message: REROUTE_TRIP_FAILED, retryable: false }
  }
}

function drivePlaces(draft: DraftPlan): ResolvedPlace[] {
  return [...draft.stops, draft.destination]
}

function vertexPosition(point: RoutePoint): CurrentLocation {
  return { latitude: point.latitude, longitude: point.longitude }
}

async function createSession(): Promise<boolean> {
  try {
    const sessionResponse = await fetch('/api/session', {
      method: 'POST',
      credentials: 'include',
    })
    if (!sessionResponse.ok) {
      return false
    }
    const sessionBody: unknown = await sessionResponse.json()
    return isSessionOk(sessionBody)
  } catch {
    return false
  }
}

export function PlanTripScreen() {
  const [request, setRequest] = useState('')
  const [startingAddress, setStartingAddress] = useState('')
  const [locationView, setLocationView] = useState<LocationView>({
    kind: 'checking',
  })
  const [planning, setPlanning] = useState(false)
  const [error, setError] = useState<PlanError | null>(null)
  const [clarification, setClarification] = useState<ClarificationView | null>(
    null,
  )
  const [clarificationAnswers, setClarificationAnswers] = useState<string[]>([])
  const [pendingAnswer, setPendingAnswer] = useState<string | null>(null)
  const [draft, setDraft] = useState<DraftPlan | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [driving, setDriving] = useState(false)
  const [simulatedPosition, setSimulatedPosition] =
    useState<CurrentLocation | null>(null)
  const [driveFinished, setDriveFinished] = useState(false)
  const [reroutedNotice, setReroutedNotice] = useState<RerouteNotice>(null)
  const [rerouting, setRerouting] = useState(false)
  const currentDraftIdRef = useRef<string | null>(null)
  const confirmingRef = useRef(false)
  const driveRunIdRef = useRef(0)
  const reroutingRef = useRef(false)
  const drivingRef = useRef(false)
  const driveTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const currentIndexRef = useRef(0)
  const simulatedPositionRef = useRef<CurrentLocation | null>(null)
  const draftRef = useRef<DraftPlan | null>(null)
  const stopIndicesRef = useRef<number[]>([])
  const confirmedRef = useRef(false)
  const lastLiveRerouteAtRef = useRef<number | null>(null)
  const firstGrantedLocationRef = useRef<CurrentLocation | null>(null)
  const liveLocationUpdateRef = useRef<(coords: CurrentLocation) => void>(
    () => {},
  )
  const [city, setCity] = useState('')
  const [region, setRegion] = useState('')
  const [userChangedArea, setUserChangedArea] = useState(false)
  const [gpsArea, setGpsArea] = useState<DisplayArea | null>(null)
  const [gpsAreaFailed, setGpsAreaFailed] = useState(false)
  const [sessionReady, setSessionReady] = useState(false)
  const [gpsDisplayRequestId, setGpsDisplayRequestId] = useState(0)
  const userChangedAreaRef = useRef(false)
  const gpsLookupStartedRef = useRef(false)

  useEffect(() => {
    draftRef.current = draft
  }, [draft])

  useEffect(() => {
    confirmedRef.current = confirmed
  }, [confirmed])

  useEffect(() => {
    return () => {
      driveRunIdRef.current += 1
      if (driveTimerRef.current !== null) {
        clearInterval(driveTimerRef.current)
        driveTimerRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    createSession().then((ok) => {
      if (!cancelled && ok) {
        setSessionReady(true)
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    requestCurrentLocation().then((result) => {
      if (cancelled) {
        return
      }
      if (result.status === 'granted') {
        const location = {
          latitude: result.latitude,
          longitude: result.longitude,
        }
        firstGrantedLocationRef.current = location
        setLocationView({
          kind: 'on',
          location,
        })
        return
      }
      setLocationView({ kind: 'off' })
    })

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (
      locationView.kind !== 'on' ||
      !sessionReady ||
      userChangedAreaRef.current ||
      gpsLookupStartedRef.current
    ) {
      return
    }
    gpsLookupStartedRef.current = true
    let cancelled = false
    const firstFix = firstGrantedLocationRef.current
    if (!firstFix) {
      gpsLookupStartedRef.current = false
      return
    }
    fetch('/api/geo/planning-area', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        currentLocation: {
          latitude: firstFix.latitude,
          longitude: firstFix.longitude,
        },
      }),
    })
      .then(async (response) => {
        if (cancelled || userChangedAreaRef.current) {
          return
        }
        if (!response.ok) {
          setGpsAreaFailed(true)
          return
        }
        const body: unknown = await response.json()
        if (cancelled || userChangedAreaRef.current) {
          return
        }
        const parsed = parseDisplayArea(body)
        if (!parsed) {
          setGpsAreaFailed(true)
          return
        }
        setGpsArea(parsed)
        setGpsAreaFailed(false)
        setCity(parsed.municipality ?? '')
        setRegion(parsed.region ?? '')
      })
      .catch(() => {
        if (!cancelled && !userChangedAreaRef.current) {
          setGpsAreaFailed(true)
        }
      })
    return () => {
      cancelled = true
    }
  }, [locationView.kind, sessionReady, gpsDisplayRequestId])

  useEffect(() => {
    if (locationView.kind !== 'on') {
      return
    }
    return watchCurrentLocation((coords) => {
      liveLocationUpdateRef.current(coords)
    })
  }, [locationView.kind])

  const showStartingAddress = locationView.kind === 'off'
  const currentLocation =
    locationView.kind === 'on' ? locationView.location : null
  const planDisabled =
    locationView.kind === 'checking' || planning || confirming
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
  const areaStatus = userChangedArea
    ? city.trim() !== ''
      ? 'Using the planning area you entered'
      : 'Planning area cleared'
    : displayAreaText(gpsArea, gpsAreaFailed)

  function markManualArea(nextCity: string, nextRegion: string) {
    userChangedAreaRef.current = true
    setUserChangedArea(true)
    setCity(nextCity)
    setRegion(nextRegion)
    if (nextCity.trim() === '' && nextRegion.trim() === '') {
      userChangedAreaRef.current = false
      setUserChangedArea(false)
      if (hasKnownGpsLabels(gpsArea)) {
        setCity(gpsArea.municipality ?? '')
        setRegion(gpsArea.region ?? '')
        setGpsAreaFailed(false)
        return
      }
      if (locationView.kind === 'on' && sessionReady) {
        gpsLookupStartedRef.current = false
        setGpsAreaFailed(false)
        setGpsDisplayRequestId((current) => current + 1)
      }
    }
  }

  function clearDriveTimer() {
    if (driveTimerRef.current !== null) {
      clearInterval(driveTimerRef.current)
      driveTimerRef.current = null
    }
  }

  function clearDriveUi() {
    clearDriveTimer()
    drivingRef.current = false
    reroutingRef.current = false
    simulatedPositionRef.current = null
    setDriving(false)
    setSimulatedPosition(null)
    setRerouting(false)
  }

  function stopSimulatedDrive() {
    driveRunIdRef.current += 1
    clearDriveUi()
    setDriveFinished(false)
    setReroutedNotice(null)
  }

  function finishSimulatedDrive() {
    clearDriveUi()
    setDriveFinished(true)
    setReroutedNotice(null)
  }

  function startDriveTimer() {
    clearDriveTimer()
    driveTimerRef.current = setInterval(() => {
      tickSimulatedDrive()
    }, STEP_INTERVAL_MS)
  }

  function applySimulatedPosition(position: CurrentLocation) {
    simulatedPositionRef.current = position
    setSimulatedPosition(position)
  }

  function checkOffRoute() {
    const currentDraft = draftRef.current
    const position = simulatedPositionRef.current
    if (!drivingRef.current || !currentDraft || !position) {
      return
    }
    if (
      distanceToRouteMeters(position, currentDraft.route.geometry) >
      OFF_ROUTE_THRESHOLD_METERS
    ) {
      void rerouteFromSimulatedPosition()
    }
  }

  function tickSimulatedDrive() {
    if (!drivingRef.current || reroutingRef.current) {
      return
    }
    const currentDraft = draftRef.current
    if (!currentDraft) {
      return
    }
    const geometry = currentDraft.route.geometry
    if (currentIndexRef.current >= geometry.length - 1) {
      finishSimulatedDrive()
      return
    }
    const nextIndex = currentIndexRef.current + 1
    const vertex = geometry[nextIndex]
    if (!vertex) {
      finishSimulatedDrive()
      return
    }
    currentIndexRef.current = nextIndex
    applySimulatedPosition(vertexPosition(vertex))
    checkOffRoute()
  }

  async function rerouteFromSimulatedPosition() {
    if (reroutingRef.current) {
      return
    }
    const currentDraft = draftRef.current
    const position = simulatedPositionRef.current
    if (!currentDraft || !position) {
      return
    }

    clearDriveTimer()
    reroutingRef.current = true
    setRerouting(true)
    const runId = driveRunIdRef.current
    const remaining = remainingPlaces(
      currentIndexRef.current,
      stopIndicesRef.current,
      drivePlaces(currentDraft),
    ).map((place) => ({
      latitude: place.latitude,
      longitude: place.longitude,
    }))

    try {
      let rerouteResponse: Response
      try {
        rerouteResponse = await fetch(
          `/api/trips/${currentDraft.tripId}/reroute`,
          {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              currentLocation: {
                latitude: position.latitude,
                longitude: position.longitude,
              },
              remaining,
            }),
          },
        )
      } catch {
        if (driveRunIdRef.current !== runId) {
          return
        }
        setError({ message: REROUTE_TRIP_FAILED, retryable: false })
        clearDriveUi()
        setDriveFinished(false)
        setReroutedNotice(null)
        return
      }

      if (driveRunIdRef.current !== runId) {
        return
      }

      if (!rerouteResponse.ok) {
        const rerouteError = await rerouteErrorFromResponse(rerouteResponse)
        if (driveRunIdRef.current !== runId) {
          return
        }
        setError(rerouteError)
        clearDriveUi()
        setDriveFinished(false)
        setReroutedNotice(null)
        return
      }

      let rerouteBody: unknown
      try {
        rerouteBody = await rerouteResponse.json()
      } catch {
        if (driveRunIdRef.current !== runId) {
          return
        }
        setError({ message: REROUTE_TRIP_FAILED, retryable: false })
        clearDriveUi()
        setDriveFinished(false)
        setReroutedNotice(null)
        return
      }

      if (driveRunIdRef.current !== runId) {
        return
      }

      const route =
        rerouteBody &&
        typeof rerouteBody === 'object' &&
        'route' in rerouteBody
          ? parseRoute(rerouteBody.route)
          : null
      const firstVertex = route?.geometry[0]
      if (!route || !firstVertex) {
        setError({ message: REROUTE_TRIP_FAILED, retryable: false })
        clearDriveUi()
        setDriveFinished(false)
        setReroutedNotice(null)
        return
      }

      const nextDraft = { ...currentDraft, route }
      draftRef.current = nextDraft
      setDraft(nextDraft)
      stopIndicesRef.current = stopIndices(route.geometry, drivePlaces(nextDraft))
      currentIndexRef.current = 0
      applySimulatedPosition(vertexPosition(firstVertex))
      setReroutedNotice('simulated')
      reroutingRef.current = false
      setRerouting(false)
      startDriveTimer()
    } finally {
      if (driveRunIdRef.current === runId) {
        reroutingRef.current = false
        setRerouting(false)
      }
    }
  }

  function startSimulatedDrive() {
    const currentDraft = draftRef.current
    if (!confirmed || !currentDraft) {
      return
    }
    const firstVertex = currentDraft.route.geometry[0]
    if (!firstVertex) {
      return
    }
    driveRunIdRef.current += 1
    clearDriveTimer()
    stopIndicesRef.current = stopIndices(
      currentDraft.route.geometry,
      drivePlaces(currentDraft),
    )
    currentIndexRef.current = 0
    drivingRef.current = true
    reroutingRef.current = false
    setDriving(true)
    setDriveFinished(false)
    setReroutedNotice(null)
    setRerouting(false)
    setError(null)
    applySimulatedPosition(vertexPosition(firstVertex))
    startDriveTimer()
  }

  function simulateGoingOffRoute() {
    if (reroutingRef.current) {
      return
    }
    const position = simulatedPositionRef.current
    if (!drivingRef.current || !position) {
      return
    }
    applySimulatedPosition(offsetPoint(position, OFF_ROUTE_OFFSET_METERS))
    checkOffRoute()
  }

  async function rerouteFromLiveLocation(coords: CurrentLocation) {
    if (reroutingRef.current) {
      return
    }
    const currentDraft = draftRef.current
    if (!currentDraft) {
      return
    }

    reroutingRef.current = true
    setRerouting(true)
    lastLiveRerouteAtRef.current = Date.now()
    const runId = driveRunIdRef.current
    const geometry = currentDraft.route.geometry
    const remaining = remainingPlaces(
      nearestVertexIndex(coords, geometry),
      stopIndices(geometry, drivePlaces(currentDraft)),
      drivePlaces(currentDraft),
    ).map((place) => ({
      latitude: place.latitude,
      longitude: place.longitude,
    }))

    try {
      let rerouteResponse: Response
      try {
        rerouteResponse = await fetch(
          `/api/trips/${currentDraft.tripId}/reroute`,
          {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              currentLocation: {
                latitude: coords.latitude,
                longitude: coords.longitude,
              },
              remaining,
            }),
          },
        )
      } catch {
        if (driveRunIdRef.current !== runId) {
          return
        }
        setError({ message: REROUTE_TRIP_FAILED, retryable: false })
        return
      }

      if (driveRunIdRef.current !== runId) {
        return
      }

      if (!rerouteResponse.ok) {
        const rerouteError = await rerouteErrorFromResponse(rerouteResponse)
        if (driveRunIdRef.current !== runId) {
          return
        }
        setError(rerouteError)
        return
      }

      let rerouteBody: unknown
      try {
        rerouteBody = await rerouteResponse.json()
      } catch {
        if (driveRunIdRef.current !== runId) {
          return
        }
        setError({ message: REROUTE_TRIP_FAILED, retryable: false })
        return
      }

      if (driveRunIdRef.current !== runId) {
        return
      }

      const route =
        rerouteBody &&
        typeof rerouteBody === 'object' &&
        'route' in rerouteBody
          ? parseRoute(rerouteBody.route)
          : null
      if (!route) {
        setError({ message: REROUTE_TRIP_FAILED, retryable: false })
        return
      }

      const nextDraft = { ...currentDraft, route }
      draftRef.current = nextDraft
      setDraft(nextDraft)
      setError(null)
      setReroutedNotice('live')
    } finally {
      if (driveRunIdRef.current === runId) {
        reroutingRef.current = false
        setRerouting(false)
      }
    }
  }

  function handleLiveLocationUpdate(coords: CurrentLocation) {
    setLocationView({ kind: 'on', location: coords })
    const currentDraft = draftRef.current
    if (
      !confirmedRef.current ||
      !currentDraft?.route ||
      drivingRef.current ||
      reroutingRef.current
    ) {
      return
    }
    if (
      distanceToRouteMeters(coords, currentDraft.route.geometry) <=
      OFF_ROUTE_THRESHOLD_METERS
    ) {
      return
    }
    if (
      lastLiveRerouteAtRef.current !== null &&
      Date.now() - lastLiveRerouteAtRef.current < LIVE_REROUTE_COOLDOWN_MS
    ) {
      return
    }
    void rerouteFromLiveLocation(coords)
  }

  liveLocationUpdateRef.current = handleLiveLocationUpdate

  function updateDraft(next: DraftPlan | null) {
    if ((next?.tripId ?? null) !== currentDraftIdRef.current) {
      driveRunIdRef.current += 1
      lastLiveRerouteAtRef.current = null
      clearDriveUi()
      setDriveFinished(false)
      setReroutedNotice(null)
    }
    currentDraftIdRef.current = next?.tripId ?? null
    draftRef.current = next
    setDraft(next)
  }

  async function sendPlan(answers: string[], pendingOption: string | null) {
    updateDraft(null)
    confirmedRef.current = false
    setConfirmed(false)
    setError(null)

    const trimmedRequest = request.trim()
    if (trimmedRequest === '') {
      setError({ message: 'Trip request is required', retryable: false })
      return
    }

    const tripRequest = tripRequestWithAnswers(trimmedRequest, answers)
    if (tripRequest.length > TRIP_REQUEST_MAX_LENGTH) {
      setError({ message: 'Trip request is too long', retryable: false })
      return
    }

    setPendingAnswer(pendingOption)
    setPlanning(true)
    try {
      if (!sessionReady) {
        let sessionResponse: Response
        try {
          sessionResponse = await fetch('/api/session', {
            method: 'POST',
            credentials: 'include',
          })
        } catch {
          setError(planRequestFailed(true))
          return
        }

        if (!sessionResponse.ok) {
          setError(await errorFromResponse(sessionResponse))
          return
        }

        let sessionBody: unknown
        try {
          sessionBody = await sessionResponse.json()
        } catch {
          setError(planRequestFailed(false))
          return
        }
        if (!isSessionOk(sessionBody)) {
          setError(errorFromBody(sessionBody))
          return
        }
        setSessionReady(true)
      }

      const municipality = city.trim()
      const regionValue = region.trim()
      const planningArea =
        userChangedArea && municipality !== ''
          ? {
              municipality,
              ...(regionValue !== '' ? { region: regionValue } : {}),
            }
          : undefined

      let planResponse: Response
      try {
        planResponse = await fetch('/api/trips/plan', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            planRequestBody(
              tripRequest,
              locationView,
              startingAddress,
              planningArea,
            ),
          ),
        })
      } catch {
        setError(planRequestFailed(true))
        return
      }

      if (!planResponse.ok) {
        setError(await errorFromResponse(planResponse))
        return
      }

      let planBody: unknown
      try {
        planBody = await planResponse.json()
      } catch {
        setError(planRequestFailed(false))
        return
      }

      const parsed = parsePlanSuccess(planBody)
      if (!parsed) {
        setError(planRequestFailed(false))
        return
      }
      if (parsed.kind === 'clarification') {
        setClarificationAnswers(answers)
        setPendingAnswer(null)
        setClarification({
          question: parsed.question,
          options: parsed.options,
        })
        return
      }
      setClarification(null)
      setClarificationAnswers([])
      setPendingAnswer(null)
      updateDraft(parsed.draft)
    } finally {
      setPlanning(false)
    }
  }

  function handlePlan() {
    setClarificationAnswers([])
    setPendingAnswer(null)
    void sendPlan([], null)
  }

  function answerClarification(option: string) {
    const next = [...clarificationAnswers, option]
    void sendPlan(next, option)
  }

  async function confirmDraft() {
    if (!draft || confirmingRef.current) {
      return
    }
    const tripId = draft.tripId
    confirmingRef.current = true
    setConfirming(true)
    setError(null)
    try {
      let confirmResponse: Response
      try {
        confirmResponse = await fetch(`/api/trips/${tripId}/confirm`, {
          method: 'POST',
          credentials: 'include',
        })
      } catch {
        if (currentDraftIdRef.current !== tripId) {
          return
        }
        setError({ message: CONFIRM_TRIP_FAILED, retryable: false })
        return
      }

      if (!confirmResponse.ok) {
        const confirmError = await confirmErrorFromResponse(confirmResponse)
        if (currentDraftIdRef.current !== tripId) {
          return
        }
        setError(confirmError)
        return
      }

      if (currentDraftIdRef.current !== tripId) {
        return
      }
      confirmedRef.current = true
      setConfirmed(true)
    } finally {
      confirmingRef.current = false
      setConfirming(false)
    }
  }

  function changeDraft() {
    updateDraft(null)
    confirmedRef.current = false
    setConfirmed(false)
    setError(null)
    const requestField = document.getElementById('trip-request')
    if (requestField instanceof HTMLTextAreaElement) {
      requestField.focus()
    }
  }

  return (
    <main className="plan-trip">
      <div className="plan-trip-panel">
        <h1>Plan a trip</h1>
        <div className="plan-card plan-form">
          <label htmlFor="trip-request">Trip request</label>
          <textarea
            id="trip-request"
            name="trip-request"
            rows={4}
            value={request}
            onChange={(event) => setRequest(event.target.value)}
          />
          <p
            className={`location-status location-status-${locationView.kind}`}
            role="status"
          >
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
          <label htmlFor="planning-area-city">City or town</label>
          <input
            id="planning-area-city"
            name="planning-area-city"
            type="text"
            value={city}
            onChange={(event) => markManualArea(event.target.value, region)}
          />
          <label htmlFor="planning-area-region">Province or region</label>
          <input
            id="planning-area-region"
            name="planning-area-region"
            type="text"
            value={region}
            onChange={(event) => markManualArea(city, event.target.value)}
          />
          {areaStatus ? (
            <p className="planning-area-status" role="status">
              {areaStatus}
            </p>
          ) : null}
          <button
            type="button"
            className="btn btn-primary"
            onClick={handlePlan}
            disabled={planDisabled}
          >
            Plan
          </button>
          {error ? (
            <p className="plan-error" role="alert">
              {error.message}
            </p>
          ) : null}
          {error?.retryable && !planning ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                void sendPlan(
                  pendingAnswer !== null
                    ? [...clarificationAnswers, pendingAnswer]
                    : clarificationAnswers,
                  pendingAnswer,
                )
              }}
            >
              Try again
            </button>
          ) : null}
        </div>
        {clarification ? (
          <section className="plan-clarification plan-card">
            <p>{clarification.question}</p>
            <ul>
              {clarification.options.map((option, index) => (
                <li key={`${index}-${option}`}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={planning}
                    onClick={() => answerClarification(option)}
                  >
                    {option}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {draft && draftNames ? (
          <div className="plan-card plan-draft">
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
            {typeof draft.explanation === 'string' && draft.explanation !== '' ? (
              <p className="draft-explanation">{draft.explanation}</p>
            ) : null}
            {draft.feasible === false ? (
              <p className="plan-error" role="alert">
                This trip cannot meet a must constraint.
              </p>
            ) : null}
            {draft.route.legs &&
            draft.route.legs.length > 0 &&
            draft.route.legs.length === draftNames.length - 1 ? (
              <ul className="draft-legs" aria-label="Leg times">
                {draft.route.legs.map((leg, index) => (
                  <li key={index}>
                    {index + 1} to {index + 2}: {formatEta(leg.durationSeconds)}
                  </li>
                ))}
              </ul>
            ) : null}
            <ConstraintsPanel constraints={draft.constraints} />
            {draft.alternatives.length > 0 ? (
              <section aria-label="Alternatives">
                <h2>Alternatives</h2>
                <ul>
                  {draft.alternatives.map((alternative, index) => (
                    <li key={`${index}-${alternative.kind}`}>
                      {alternative.label}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {confirmed ? (
              <>
                <p className="trip-confirmed" role="status">
                  Trip confirmed
                </p>
                {driving ? (
                  <>
                    <p className="simulated-drive-status">
                      Simulated drive: not real GPS
                    </p>
                    <div className="plan-actions">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={stopSimulatedDrive}
                      >
                        Stop
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={simulateGoingOffRoute}
                        disabled={rerouting}
                      >
                        Simulate going off route
                      </button>
                    </div>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={startSimulatedDrive}
                  >
                    Start simulated drive
                  </button>
                )}
                {driveFinished ? <p>Simulated drive finished</p> : null}
                {reroutedNotice === 'simulated' ? (
                  <p>Rerouted from the simulated position</p>
                ) : null}
                {reroutedNotice === 'live' ? (
                  <p>Rerouted from your current location</p>
                ) : null}
              </>
            ) : (
              <div className="plan-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    void confirmDraft()
                  }}
                  disabled={confirming}
                >
                  Confirm
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={changeDraft}
                  disabled={confirming}
                >
                  Change
                </button>
              </div>
            )}
          </div>
        ) : null}
      </div>
      <div className="plan-trip-map">
        <TripMap
          currentLocation={currentLocation}
          simulatedPosition={simulatedPosition}
          routeGeometry={draft?.route.geometry ?? null}
          stopMarkers={stopMarkers}
        />
      </div>
    </main>
  )
}
