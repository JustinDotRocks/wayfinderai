import { useEffect, useRef, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import './TripMap.css'

const DEFAULT_CENTER: [number, number] = [-98.5795, 39.8283]
const DEFAULT_ZOOM = 3.5
const DEFAULT_STYLE = 'mapbox://styles/mapbox/streets-v12'
const ROUTE_SOURCE_ID = 'trip-route'
const ROUTE_LAYER_ID = 'trip-route-line'

export type CurrentLocation = {
  latitude: number
  longitude: number
}

export type RoutePoint = {
  longitude: number
  latitude: number
}

export type StopMarker = RoutePoint & {
  name: string
}

type TripMapProps = {
  currentLocation?: CurrentLocation | null
  simulatedPosition?: CurrentLocation | null
  routeGeometry?: RoutePoint[] | null
  stopMarkers?: StopMarker[] | null
}

type RouteLine = {
  type: 'Feature'
  properties: Record<string, never>
  geometry: {
    type: 'LineString'
    coordinates: [number, number][]
  }
}

function routeLine(routeGeometry: RoutePoint[]): RouteLine {
  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'LineString',
      coordinates: routeGeometry.map((point) => [
        point.longitude,
        point.latitude,
      ]),
    },
  }
}

function removeStopMarkers(markers: mapboxgl.Marker[]) {
  for (const marker of markers) {
    marker.remove()
  }
  markers.length = 0
}

function removeRouteLayer(map: mapboxgl.Map) {
  try {
    if (map.getLayer(ROUTE_LAYER_ID)) {
      map.removeLayer(ROUTE_LAYER_ID)
    }
  } catch {
    // Style or map may already be gone during StrictMode remounts.
  }
}

function removeRoute(map: mapboxgl.Map) {
  removeRouteLayer(map)
  try {
    if (map.getSource(ROUTE_SOURCE_ID)) {
      map.removeSource(ROUTE_SOURCE_ID)
    }
  } catch {
    // Style or map may already be gone during StrictMode remounts.
  }
}

function fitRoute(map: mapboxgl.Map, routeGeometry: RoutePoint[]) {
  let minLng = Infinity
  let minLat = Infinity
  let maxLng = -Infinity
  let maxLat = -Infinity

  for (const point of routeGeometry) {
    if (!Number.isFinite(point.longitude) || !Number.isFinite(point.latitude)) {
      continue
    }
    minLng = Math.min(minLng, point.longitude)
    minLat = Math.min(minLat, point.latitude)
    maxLng = Math.max(maxLng, point.longitude)
    maxLat = Math.max(maxLat, point.latitude)
  }

  if (
    Number.isFinite(minLng) &&
    Number.isFinite(minLat) &&
    Number.isFinite(maxLng) &&
    Number.isFinite(maxLat)
  ) {
    map.fitBounds(
      [
        [minLng, minLat],
        [maxLng, maxLat],
      ],
      { padding: 40 },
    )
    return
  }

  const first = routeGeometry[0]
  if (first) {
    map.setCenter([first.longitude, first.latitude])
  }
}

function drawRoute(
  map: mapboxgl.Map,
  routeGeometry: RoutePoint[],
  stopMarkers: StopMarker[],
  stopMarkerRef: { current: mapboxgl.Marker[] },
) {
  const line = routeLine(routeGeometry)
  const existing = map.getSource(ROUTE_SOURCE_ID) as
    | { setData: (data: RouteLine) => void }
    | undefined

  if (existing) {
    existing.setData(line)
  } else {
    map.addSource(ROUTE_SOURCE_ID, {
      type: 'geojson',
      data: line,
    })
  }

  if (!map.getLayer(ROUTE_LAYER_ID)) {
    map.addLayer({
      id: ROUTE_LAYER_ID,
      type: 'line',
      source: ROUTE_SOURCE_ID,
      paint: {
        'line-color': '#2563eb',
        'line-width': 4,
      },
    })
  }

  removeStopMarkers(stopMarkerRef.current)
  for (const stop of stopMarkers) {
    const marker = new mapboxgl.Marker()
      .setLngLat([stop.longitude, stop.latitude])
      .addTo(map)
    stopMarkerRef.current.push(marker)
  }

  fitRoute(map, routeGeometry)
}

export function TripMap({
  currentLocation = null,
  simulatedPosition = null,
  routeGeometry = null,
  stopMarkers = null,
}: TripMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<mapboxgl.Map | null>(null)
  const markerRef = useRef<mapboxgl.Marker | null>(null)
  const simulatedMarkerRef = useRef<mapboxgl.Marker | null>(null)
  const stopMarkerRef = useRef<mapboxgl.Marker[]>([])
  const routeShownRef = useRef(false)
  const mapLoadedRef = useRef(false)
  const [mapEpoch, setMapEpoch] = useState(0)
  const token = import.meta.env.VITE_MAPBOX_PUBLIC_TOKEN
  const latitude = currentLocation?.latitude
  const longitude = currentLocation?.longitude
  const simulatedLatitude = simulatedPosition?.latitude
  const simulatedLongitude = simulatedPosition?.longitude
  const latitudeRef = useRef(latitude)
  const longitudeRef = useRef(longitude)
  latitudeRef.current = latitude
  longitudeRef.current = longitude

  useEffect(() => {
    if (!token || !containerRef.current) {
      return
    }

    mapboxgl.accessToken = token
    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: DEFAULT_STYLE,
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
    })
    mapRef.current = map
    mapLoadedRef.current = map.isStyleLoaded()
    const markLoaded = () => {
      mapLoadedRef.current = true
    }
    map.on('load', markLoaded)
    setMapEpoch((value) => value + 1)

    return () => {
      map.off('load', markLoaded)
      removeStopMarkers(stopMarkerRef.current)
      markerRef.current?.remove()
      markerRef.current = null
      simulatedMarkerRef.current?.remove()
      simulatedMarkerRef.current = null
      routeShownRef.current = false
      mapLoadedRef.current = false
      removeRoute(map)
      map.remove()
      mapRef.current = null
    }
  }, [token])

  useEffect(() => {
    const map = mapRef.current
    if (!map) {
      return
    }

    if (latitude === undefined || longitude === undefined) {
      markerRef.current?.remove()
      markerRef.current = null
      if (!routeShownRef.current) {
        map.setCenter(DEFAULT_CENTER)
      }
      return
    }

    const lngLat: [number, number] = [longitude, latitude]
    if (!routeShownRef.current) {
      map.setCenter(lngLat)
    }
    if (markerRef.current) {
      markerRef.current.setLngLat(lngLat)
      return
    }

    markerRef.current = new mapboxgl.Marker().setLngLat(lngLat).addTo(map)
  }, [latitude, longitude, token, mapEpoch])

  useEffect(() => {
    const map = mapRef.current
    if (!map) {
      return
    }

    if (simulatedLatitude === undefined || simulatedLongitude === undefined) {
      simulatedMarkerRef.current?.remove()
      simulatedMarkerRef.current = null
      return
    }

    const lngLat: [number, number] = [simulatedLongitude, simulatedLatitude]
    if (simulatedMarkerRef.current) {
      simulatedMarkerRef.current.setLngLat(lngLat)
      return
    }

    simulatedMarkerRef.current = new mapboxgl.Marker({
      className: 'simulated-marker',
    })
      .setLngLat(lngLat)
      .addTo(map)
  }, [simulatedLatitude, simulatedLongitude, token, mapEpoch])

  useEffect(() => {
    const map = mapRef.current
    if (!map) {
      return
    }

    const applyRoute = () => {
      if (!routeGeometry || routeGeometry.length === 0) {
        removeRoute(map)
        removeStopMarkers(stopMarkerRef.current)
        routeShownRef.current = false
        const currentLatitude = latitudeRef.current
        const currentLongitude = longitudeRef.current
        if (currentLatitude === undefined || currentLongitude === undefined) {
          map.setCenter(DEFAULT_CENTER)
        } else {
          map.setCenter([currentLongitude, currentLatitude])
        }
        return
      }

      drawRoute(map, routeGeometry, stopMarkers ?? [], stopMarkerRef)
      routeShownRef.current = true
    }

    if (map.isStyleLoaded() || mapLoadedRef.current) {
      applyRoute()
      return
    }

    const onLoad = () => {
      mapLoadedRef.current = true
      applyRoute()
    }
    map.on('load', onLoad)
    return () => {
      map.off('load', onLoad)
    }
  }, [routeGeometry, stopMarkers, token, mapEpoch])

  if (!token) {
    return (
      <div className="trip-map trip-map-missing" role="status">
        Mapbox public token is missing.
      </div>
    )
  }

  return <div ref={containerRef} className="trip-map" />
}
