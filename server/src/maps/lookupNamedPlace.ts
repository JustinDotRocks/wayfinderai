import { choosePlace } from "./choosePlace.js";
import type { Coordinates, MapboxAdapter, PlaceChoice } from "./types.js";

export async function lookupNamedPlace(
  adapter: MapboxAdapter,
  queryText: string,
  proximity?: Coordinates,
): Promise<PlaceChoice> {
  const places = proximity
    ? await adapter.geocodePlace(queryText, proximity)
    : await adapter.geocodePlace(queryText);
  return choosePlace(queryText, places);
}
