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
};

const newYorkContext = {
  regionName: "New York",
  regionCode: "NY",
  regionCodeFull: "US-NY",
  countryName: "United States",
  countryCode: "US",
  placeName: "Freeport",
};

const saintJohnsPlaceNy: Place = {
  name: "Saint Johns Place",
  longitude: -73.95,
  latitude: 40.67,
  fullAddress: "Saint Johns Place, Freeport, New York, United States",
  ...newYorkContext,
};

const stJohnsNl: Place = {
  name: "St. John's",
  longitude: -52.7126,
  latitude: 47.5615,
  fullAddress: "St. John's, Newfoundland and Labrador, Canada",
  ...newfoundlandContext,
  placeName: "St. John's",
};

const cornerBrookNl: Place = {
  name: "Corner Brook",
  longitude: -57.9526,
  latitude: 48.9500,
  fullAddress: "Corner Brook, Newfoundland and Labrador, Canada",
  ...newfoundlandContext,
  placeName: "Corner Brook",
};

const signalHillNl: Place = {
  name: "Signal Hill",
  longitude: -52.6814,
  latitude: 47.5707,
  fullAddress: "Signal Hill, St. John's, Newfoundland and Labrador, Canada",
  ...newfoundlandContext,
  placeName: "St. John's",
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

function queryKey(query: string): string {
  return query.trim().toLowerCase();
}

describe("lookupNamedPlace", () => {
  it("retries downtown St. John's, NL with country and locality proximity after US-only hits", async () => {
    const adapter = createMockAdapter(async (query, _proximity, country) => {
      const key = queryKey(query);
      if (key === "downtown st. john's, nl" && !country) {
        return [saintJohnsPlaceNy];
      }
      if (key === "st. john's, nl") {
        return [stJohnsNl];
      }
      if (key === "downtown st. john's, nl" && country === "CA") {
        return [stJohnsNl];
      }
      return [];
    });

    await expect(
      lookupNamedPlace(adapter, "downtown St. John's, NL"),
    ).resolves.toEqual(stJohnsNl);

    expect(adapter.geocodePlace).toHaveBeenNthCalledWith(
      1,
      "downtown St. John's, NL",
    );
    expect(adapter.geocodePlace).toHaveBeenNthCalledWith(2, "St. John's, NL");
    expect(adapter.geocodePlace).toHaveBeenNthCalledWith(
      3,
      "downtown St. John's, NL",
      { longitude: stJohnsNl.longitude, latitude: stJohnsNl.latitude },
      "CA",
    );
    for (const call of vi.mocked(adapter.geocodePlace).mock.calls) {
      expect(call.includes(undefined)).toBe(false);
    }
  });

  it("uses the same general retry path for downtown Corner Brook, NL", async () => {
    const adapter = createMockAdapter(async (query, _proximity, country) => {
      const key = queryKey(query);
      if (key === "downtown corner brook, nl" && !country) {
        return [saintJohnsPlaceNy];
      }
      if (key === "corner brook, nl") {
        return [cornerBrookNl];
      }
      if (key === "downtown corner brook, nl" && country === "CA") {
        return [cornerBrookNl];
      }
      return [];
    });

    await expect(
      lookupNamedPlace(adapter, "downtown Corner Brook, NL"),
    ).resolves.toEqual(cornerBrookNl);
    expect(adapter.geocodePlace).toHaveBeenNthCalledWith(2, "Corner Brook, NL");
    expect(adapter.geocodePlace).toHaveBeenNthCalledWith(
      3,
      "downtown Corner Brook, NL",
      { longitude: cornerBrookNl.longitude, latitude: cornerBrookNl.latitude },
      "CA",
    );
  });

  it("keeps caller proximity on the retry and still sends country", async () => {
    const adapter = createMockAdapter(async (query, _proximity, country) => {
      const key = queryKey(query);
      if (key === "downtown st. john's, nl" && !country) {
        return [saintJohnsPlaceNy];
      }
      if (key === "st. john's, nl") {
        return [stJohnsNl];
      }
      if (key === "downtown st. john's, nl" && country === "CA") {
        return [stJohnsNl];
      }
      return [];
    });

    await expect(
      lookupNamedPlace(adapter, "downtown St. John's, NL", gpsFix),
    ).resolves.toEqual(stJohnsNl);

    expect(adapter.geocodePlace).toHaveBeenNthCalledWith(
      1,
      "downtown St. John's, NL",
      gpsFix,
    );
    expect(adapter.geocodePlace).toHaveBeenNthCalledWith(
      2,
      "St. John's, NL",
      gpsFix,
    );
    expect(adapter.geocodePlace).toHaveBeenNthCalledWith(
      3,
      "downtown St. John's, NL",
      gpsFix,
      "CA",
    );
  });

  it("does not choose Signal Hill for a downtown query", async () => {
    const adapter = createMockAdapter(async (query, _proximity, country) => {
      const key = queryKey(query);
      if (key === "downtown st. john's, nl" && !country) {
        return [signalHillNl];
      }
      if (key === "st. john's, nl") {
        return [stJohnsNl];
      }
      if (key === "downtown st. john's, nl" && country === "CA") {
        return [signalHillNl, stJohnsNl];
      }
      return [];
    });

    await expect(
      lookupNamedPlace(adapter, "downtown St. John's, NL"),
    ).resolves.toEqual(stJohnsNl);
  });

  it("returns undefined when a downtown retry still yields only Signal Hill", async () => {
    const adapter = createMockAdapter(async (query, _proximity, country) => {
      const key = queryKey(query);
      if (key === "downtown st. john's, nl") {
        return [signalHillNl];
      }
      if (key === "st. john's, nl") {
        return [stJohnsNl];
      }
      return [];
    });

    await expect(
      lookupNamedPlace(adapter, "downtown St. John's, NL"),
    ).resolves.toBeUndefined();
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

  it("returns undefined when the retry still has no surviving candidate", async () => {
    const adapter = createMockAdapter(async (query, _proximity, country) => {
      const key = queryKey(query);
      if (key === "downtown st. john's, nl") {
        return [saintJohnsPlaceNy];
      }
      if (key === "st. john's, nl") {
        return [stJohnsNl];
      }
      if (country === "CA") {
        return [saintJohnsPlaceNy];
      }
      return [];
    });

    await expect(
      lookupNamedPlace(adapter, "downtown St. John's, NL"),
    ).resolves.toBeUndefined();
  });
});
