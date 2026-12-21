import { choosePlace } from "./choosePlace.js";
import type { Coordinates, MapboxAdapter, Place } from "./types.js";

export async function lookupNamedPlace(
  adapter: MapboxAdapter,
  queryText: string,
  proximity?: Coordinates,
): Promise<Place | undefined> {
  const places = proximity
    ? await adapter.geocodePlace(queryText, proximity)
    : await adapter.geocodePlace(queryText);
  return choosePlace(queryText, places, proximity);
}
