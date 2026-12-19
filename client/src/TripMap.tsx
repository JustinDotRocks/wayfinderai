import { useEffect, useRef } from 'react'
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import './TripMap.css'

const DEFAULT_CENTER: [number, number] = [-98.5795, 39.8283]
const DEFAULT_ZOOM = 3.5
const DEFAULT_STYLE = 'mapbox://styles/mapbox/streets-v12'

export function TripMap() {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const token = import.meta.env.VITE_MAPBOX_PUBLIC_TOKEN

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

    return () => {
      map.remove()
    }
  }, [token])

  if (!token) {
    return (
      <div className="trip-map trip-map-missing" role="status">
        Mapbox public token is missing.
      </div>
    )
  }

  return <div ref={containerRef} className="trip-map" />
}
