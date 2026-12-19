import { useEffect, useRef } from 'react'
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import './TripMap.css'

const DEFAULT_CENTER: [number, number] = [-98.5795, 39.8283]
const DEFAULT_ZOOM = 3.5
const DEFAULT_STYLE = 'mapbox://styles/mapbox/streets-v12'

export type CurrentLocation = {
  latitude: number
  longitude: number
}

type TripMapProps = {
  currentLocation?: CurrentLocation | null
}

export function TripMap({ currentLocation = null }: TripMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<mapboxgl.Map | null>(null)
  const markerRef = useRef<mapboxgl.Marker | null>(null)
  const token = import.meta.env.VITE_MAPBOX_PUBLIC_TOKEN
  const latitude = currentLocation?.latitude
  const longitude = currentLocation?.longitude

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

    return () => {
      markerRef.current?.remove()
      markerRef.current = null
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
      map.setCenter(DEFAULT_CENTER)
      return
    }

    const lngLat: [number, number] = [longitude, latitude]
    map.setCenter(lngLat)
    if (markerRef.current) {
      markerRef.current.setLngLat(lngLat)
      return
    }

    markerRef.current = new mapboxgl.Marker().setLngLat(lngLat).addTo(map)
  }, [latitude, longitude, token])

  if (!token) {
    return (
      <div className="trip-map trip-map-missing" role="status">
        Mapbox public token is missing.
      </div>
    )
  }

  return <div ref={containerRef} className="trip-map" />
}
