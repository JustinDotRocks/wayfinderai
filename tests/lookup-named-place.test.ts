import { describe, expect, it, vi } from "vitest";
import {
  lookupNamedPlace,
  type MapboxAdapter,
  type Place,
  type Route,
} from "../server/src/maps/index.ts";

const route: Route = {
  distanceMeters: 1200,
  durationSeconds: 180,
  geometry: [
    { longitude: -52.7126, latitude: 47.5615 },
    { longitude: -52.6814, latitude: 47.5707 },
  ],
};

const newfoundlandContext = {
  regionName: "Newfoundland and Labrador",
  regionCode: "NL",
  regionCodeFull: "CA-NL",
  countryName: "Canada",
  countryCode: "CA",
  placeName: "St. John's",
};

const stJohnsNl: Place = {
  name: "St. John's",
  longitude: -52.7126,
  latitude: 47.5615,
  fullAddress: "St. John's, Newfoundland and Labrador, Canada",
  featureType: "place",
  ...newfoundlandContext,
};

const downtownNeighborhoodNl: Place = {
  name: "Downtown",
  longitude: -52.712,
  latitude: 47.561,
  featureType: "neighborhood",
  ...newfoundlandContext,
};

const signalHillNl: Place = {
  name: "Signal Hill",
  longitude: -52.6814,
  latitude: 47.5707,
  fullAddress: "Signal Hill, St. John's, Newfoundland and Labrador, Canada",
  featureType: "poi",
  ...newfoundlandContext,
};

const manuelsRiverPoi: Place = {
  name: "Manuels River Hibernia Interpretation Centre",
  longitude: -52.948,
  latitude: 47.527,
  featureType: "poi",
  regionName: "Newfoundland and Labrador",
  regionCode: "NL",
  countryName: "Canada",
  countryCode: "CA",
  placeName: "Conception Bay South",
};

const riversideAvenue: Place = {
  name: "Riverside Avenue",
  longitude: -66.06,
  latitude: 45.96,
  featureType: "street",
  regionName: "New Brunswick",
  countryName: "Canada",
  countryCode: "CA",
};

const saintJohnsStreet: Place = {
  name: "Saint Johns Street",
  longitude: -52.7,
  latitude: 47.55,
  featureType: "street",
  ...newfoundlandContext,
};

const stJohnsAirport: Place = {
  name: "St. John's Airport",
  longitude: -52.7519,
  latitude: 47.6186,
  featureType: "poi",
  ...newfoundlandContext,
};

const gpsFix = { longitude: -52.7, latitude: 47.55 };

function createMockAdapter(
  geocodePlace: MapboxAdapter["geocodePlace"],
): MapboxAdapter {
  return {
    geocodePlace: vi.fn(geocodePlace),
    searchNearbyPlaces: vi.fn(async () => []),
    computeRoute: vi.fn(async () => route),
  };
}

describe("lookupNamedPlace", () => {
  it("resolves downtown St. John's from one Search Box lookup", async () => {
    const adapter = createMockAdapter(async () => [
      saintJohnsStreet,
      downtownNeighborhoodNl,
    ]);

    await expect(
      lookupNamedPlace(adapter, "downtown St. John's"),
    ).resolves.toEqual(downtownNeighborhoodNl);
    expect(adapter.geocodePlace).toHaveBeenCalledOnce();
    expect(adapter.geocodePlace).toHaveBeenCalledWith("downtown St. John's");
  });

  it("keeps caller proximity on the single named lookup", async () => {
    const adapter = createMockAdapter(async () => [stJohnsNl]);

    await expect(
      lookupNamedPlace(adapter, "downtown St. John's, NL", gpsFix),
    ).resolves.toEqual(stJohnsNl);
    expect(adapter.geocodePlace).toHaveBeenCalledOnce();
    expect(adapter.geocodePlace).toHaveBeenCalledWith(
      "downtown St. John's, NL",
      gpsFix,
    );
  });

  it("does not choose Signal Hill for a downtown query", async () => {
    const adapter = createMockAdapter(async () => [signalHillNl, stJohnsNl]);

    await expect(
      lookupNamedPlace(adapter, "downtown St. John's, NL"),
    ).resolves.toEqual(stJohnsNl);
    expect(adapter.geocodePlace).toHaveBeenCalledOnce();
  });

  it("returns undefined when a downtown lookup yields only Signal Hill", async () => {
    const adapter = createMockAdapter(async () => [signalHillNl]);

    await expect(
      lookupNamedPlace(adapter, "downtown St. John's, NL"),
    ).resolves.toBeUndefined();
    expect(adapter.geocodePlace).toHaveBeenCalledOnce();
  });

  it("still resolves Signal Hill, St. John's, NL to Signal Hill", async () => {
    const adapter = createMockAdapter(async () => [signalHillNl]);

    await expect(
      lookupNamedPlace(adapter, "Signal Hill, St. John's, NL"),
    ).resolves.toEqual(signalHillNl);
    expect(adapter.geocodePlace).toHaveBeenCalledOnce();
    expect(adapter.geocodePlace).toHaveBeenCalledWith(
      "Signal Hill, St. John's, NL",
    );
  });

  it("does not choose Riverside Avenue for Manuels River", async () => {
    const adapter = createMockAdapter(async () => [
      riversideAvenue,
      manuelsRiverPoi,
    ]);

    await expect(
      lookupNamedPlace(
        adapter,
        "Manuels River, Conception Bay South, Newfoundland",
      ),
    ).resolves.toEqual(manuelsRiverPoi);
    expect(adapter.geocodePlace).toHaveBeenCalledOnce();
  });

  it("does not choose Saint Johns Street or St. John's Airport for downtown St. John's", async () => {
    const adapter = createMockAdapter(async () => [
      saintJohnsStreet,
      stJohnsAirport,
      downtownNeighborhoodNl,
    ]);

    await expect(
      lookupNamedPlace(adapter, "downtown St. John's"),
    ).resolves.toEqual(downtownNeighborhoodNl);
  });

  it("returns undefined when Search Box has no matching place", async () => {
    const adapter = createMockAdapter(async () => [
      riversideAvenue,
      saintJohnsStreet,
    ]);

    await expect(
      lookupNamedPlace(
        adapter,
        "Manuels River, Conception Bay South, Newfoundland",
      ),
    ).resolves.toBeUndefined();
  });
});
