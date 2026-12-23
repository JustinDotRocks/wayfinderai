import { describe, expect, it, vi } from "vitest";
import {
  MapboxAdapterError,
  PlaceClarificationError,
  type MapboxAdapter,
  type Place,
  type Route,
} from "../server/src/maps/index.ts";
import {
  createToolRegistry,
  ToolRegistryError,
} from "../server/src/tools/index.ts";

const signalHill: Place = {
  name: "Signal Hill",
  longitude: -52.6814,
  latitude: 47.5707,
};

const harbourview: Place = {
  name: "Harbourview Hotel",
  longitude: -52.7081,
  latitude: 47.5615,
};

const grocery: Place = {
  name: "Grocery",
  longitude: -52.71,
  latitude: 47.56,
};

const route: Route = {
  distanceMeters: 1200,
  durationSeconds: 180,
  geometry: [
    { longitude: -52.7126, latitude: 47.5615 },
    { longitude: -52.6814, latitude: 47.5707 },
  ],
};

const gpsFix = { longitude: -52.7126, latitude: 47.5615 };

const signalHillCa: Place = {
  name: "Signal Hill",
  longitude: -118.167,
  latitude: 33.804,
  fullAddress: "Signal Hill, California, United States",
  regionName: "California",
  regionCode: "CA",
  countryName: "United States",
  countryCode: "US",
};

const signalHillNl: Place = {
  name: "Signal Hill",
  longitude: -52.6814,
  latitude: 47.5707,
  fullAddress: "Signal Hill, St. John's, Newfoundland and Labrador, Canada",
  regionName: "Newfoundland and Labrador",
  regionCode: "NL",
  regionCodeFull: "CA-NL",
  countryName: "Canada",
  countryCode: "CA",
  placeName: "St. John's",
};

const saintJohnsPlaceNy: Place = {
  name: "Saint Johns Place",
  longitude: -73.95,
  latitude: 40.67,
  regionName: "New York",
  regionCode: "NY",
  countryName: "United States",
  countryCode: "US",
};

const downtownNamedCityNl: Place = {
  name: "Downtown St. John's",
  longitude: -52.711,
  latitude: 47.562,
  featureType: "neighborhood",
  regionName: "Newfoundland and Labrador",
  regionCode: "NL",
  countryName: "Canada",
  countryCode: "CA",
  placeName: "St. John's",
};

function geocodeFirstArgs(adapter: MapboxAdapter): string[] {
  return vi.mocked(adapter.geocodePlace).mock.calls.map((call) =>
    String(call[0] ?? "")
      .trim()
      .toLowerCase(),
  );
}

function createMockAdapter(
  overrides: Partial<MapboxAdapter> = {},
): MapboxAdapter {
  return {
    geocodePlace: vi.fn(async () => [signalHill]),
    searchNearbyPlaces: vi.fn(async () => [grocery]),
    reverseGeocode: vi.fn(async () => null),
    computeRoute: vi.fn(async () => route),
    ...overrides,
  };
}

describe("tool registry", () => {
  it("rejects an unknown tool without calling the adapter", async () => {
    const adapter = createMockAdapter();
    const registry = createToolRegistry(adapter);

    await expect(
      registry.run("deleteEverything", { queryText: "Signal Hill" }),
    ).rejects.toMatchObject({
      name: "ToolRegistryError",
      code: "unknown_tool",
    });
    expect(adapter.geocodePlace).not.toHaveBeenCalled();
    expect(adapter.searchNearbyPlaces).not.toHaveBeenCalled();
    expect(adapter.computeRoute).not.toHaveBeenCalled();
  });

  it("rejects empty query text for each tool", async () => {
    const adapter = createMockAdapter();
    const registry = createToolRegistry(adapter);

    await expect(
      registry.run("geocodePlace", { queryText: "   " }),
    ).rejects.toMatchObject({ code: "invalid_arguments" });
    await expect(
      registry.run("searchNearbyPlaces", {
        queryText: "",
        nearQueryText: "Harbourview Hotel",
      }),
    ).rejects.toMatchObject({ code: "invalid_arguments" });
    await expect(
      registry.run("searchNearbyPlaces", {
        queryText: "grocery",
        nearQueryText: "  ",
      }),
    ).rejects.toMatchObject({ code: "invalid_arguments" });
    await expect(
      registry.run("computeRoute", { queryTexts: ["Signal Hill", ""] }),
    ).rejects.toMatchObject({ code: "invalid_arguments" });
    await expect(
      registry.run("computeRoute", { queryTexts: ["Signal Hill"] }),
    ).rejects.toMatchObject({ code: "invalid_arguments" });

    expect(adapter.geocodePlace).not.toHaveBeenCalled();
    expect(adapter.searchNearbyPlaces).not.toHaveBeenCalled();
    expect(adapter.computeRoute).not.toHaveBeenCalled();
  });

  it("returns adapter Place[] from mocked geocodePlace", async () => {
    const places = [signalHill];
    const adapter = createMockAdapter({
      geocodePlace: vi.fn(async () => places),
    });
    const registry = createToolRegistry(adapter);

    await expect(
      registry.run("geocodePlace", { queryText: "  Signal Hill  " }),
    ).resolves.toBe(places);
    expect(adapter.geocodePlace).toHaveBeenCalledWith("Signal Hill");
  });

  it("geocodes nearQueryText, then searches nearby and returns Place[]", async () => {
    const nearby = [grocery];
    const adapter = createMockAdapter({
      geocodePlace: vi.fn(async () => [harbourview]),
      searchNearbyPlaces: vi.fn(async () => nearby),
    });
    const registry = createToolRegistry(adapter);

    await expect(
      registry.run("searchNearbyPlaces", {
        queryText: "a grocery store",
        nearQueryText: "Harbourview Hotel",
      }),
    ).resolves.toBe(nearby);

    expect(adapter.geocodePlace).toHaveBeenCalledWith("Harbourview Hotel");
    expect(adapter.searchNearbyPlaces).toHaveBeenCalledWith({
      query: "a grocery store",
      longitude: harbourview.longitude,
      latitude: harbourview.latitude,
    });
  });

  it("geocodes named places and returns the adapter Route", async () => {
    const adapter = createMockAdapter({
      geocodePlace: vi.fn(async (query: string) => {
        if (query === "Harbourview Hotel") {
          return [harbourview];
        }
        return [signalHill];
      }),
      computeRoute: vi.fn(async () => route),
    });
    const registry = createToolRegistry(adapter);

    await expect(
      registry.run("computeRoute", {
        queryTexts: ["Harbourview Hotel", "Signal Hill"],
      }),
    ).resolves.toBe(route);

    expect(adapter.geocodePlace).toHaveBeenCalledWith("Harbourview Hotel");
    expect(adapter.geocodePlace).toHaveBeenCalledWith("Signal Hill");
    expect(adapter.computeRoute).toHaveBeenCalledWith([
      {
        longitude: harbourview.longitude,
        latitude: harbourview.latitude,
      },
      { longitude: signalHill.longitude, latitude: signalHill.latitude },
    ]);
  });

  it("does not send current location to geocodePlace", async () => {
    const adapter = createMockAdapter({
      geocodePlace: vi.fn(async () => [signalHill]),
      computeRoute: vi.fn(async () => route),
    });
    const registry = createToolRegistry(adapter);

    await expect(
      registry.run("geocodePlace", { queryText: "Current Location" }),
    ).rejects.toMatchObject({ code: "invalid_arguments" });
    expect(adapter.geocodePlace).not.toHaveBeenCalled();

    await expect(
      registry.run(
        "computeRoute",
        { queryTexts: ["current location", "Signal Hill"] },
        { currentLocation: gpsFix },
      ),
    ).resolves.toBe(route);

    expect(adapter.geocodePlace).toHaveBeenCalledTimes(1);
    expect(adapter.geocodePlace).toHaveBeenCalledWith("Signal Hill");
    expect(geocodeFirstArgs(adapter)).not.toContain("current location");
    expect(adapter.computeRoute).toHaveBeenCalledWith([
      gpsFix,
      { longitude: signalHill.longitude, latitude: signalHill.latitude },
    ]);
  });

  it("rejects extra argument keys, including coordinates", async () => {
    const adapter = createMockAdapter();
    const registry = createToolRegistry(adapter);

    await expect(
      registry.run("geocodePlace", {
        queryText: "Signal Hill",
        longitude: -52.68,
        latitude: 47.57,
      }),
    ).rejects.toMatchObject({ code: "invalid_arguments" });
    await expect(
      registry.run("searchNearbyPlaces", {
        queryText: "grocery",
        nearQueryText: "Harbourview Hotel",
        longitude: -52.7,
        latitude: 47.56,
      }),
    ).rejects.toMatchObject({ code: "invalid_arguments" });
    await expect(
      registry.run("computeRoute", {
        queryTexts: ["Harbourview Hotel", "Signal Hill"],
        points: [gpsFix, gpsFix],
      }),
    ).rejects.toMatchObject({ code: "invalid_arguments" });

    expect(adapter.geocodePlace).not.toHaveBeenCalled();
    expect(adapter.searchNearbyPlaces).not.toHaveBeenCalled();
    expect(adapter.computeRoute).not.toHaveBeenCalled();
  });

  it("rejects current location without a GPS fix", async () => {
    const adapter = createMockAdapter();
    const registry = createToolRegistry(adapter);

    await expect(
      registry.run("computeRoute", {
        queryTexts: ["current location", "Signal Hill"],
      }),
    ).rejects.toMatchObject({ code: "missing_location" });
    await expect(
      registry.run("searchNearbyPlaces", {
        queryText: "grocery",
        nearQueryText: "current location",
      }),
    ).rejects.toMatchObject({ code: "missing_location" });

    expect(adapter.geocodePlace).not.toHaveBeenCalled();
    expect(adapter.searchNearbyPlaces).not.toHaveBeenCalled();
    expect(adapter.computeRoute).not.toHaveBeenCalled();
  });

  it("asks for clarification on a named lookup miss without calling nearby search or directions", async () => {
    const adapter = createMockAdapter({
      geocodePlace: vi.fn(async () => []),
    });
    const registry = createToolRegistry(adapter);

    await expect(
      registry.run("searchNearbyPlaces", {
        queryText: "grocery",
        nearQueryText: "Nowhereville",
      }),
    ).rejects.toBeInstanceOf(PlaceClarificationError);
    await expect(
      registry.run("computeRoute", {
        queryTexts: ["Nowhereville", "Signal Hill"],
      }),
    ).rejects.toBeInstanceOf(PlaceClarificationError);

    expect(adapter.searchNearbyPlaces).not.toHaveBeenCalled();
    expect(adapter.computeRoute).not.toHaveBeenCalled();
  });

  it("uses the GPS fix for nearby search around current location", async () => {
    const adapter = createMockAdapter();
    const registry = createToolRegistry(adapter);

    await expect(
      registry.run(
        "searchNearbyPlaces",
        { queryText: "grocery", nearQueryText: "Current Location" },
        { currentLocation: gpsFix },
      ),
    ).resolves.toEqual([grocery]);

    expect(adapter.geocodePlace).not.toHaveBeenCalled();
    expect(adapter.searchNearbyPlaces).toHaveBeenCalledWith({
      query: "grocery",
      longitude: gpsFix.longitude,
      latitude: gpsFix.latitude,
    });
  });

  it("routes with already resolved places and does not geocode those queries", async () => {
    const adapter = createMockAdapter({
      geocodePlace: vi.fn(async () => [signalHill]),
      computeRoute: vi.fn(async () => route),
    });
    const registry = createToolRegistry(adapter);
    const groceryFix = {
      longitude: grocery.longitude,
      latitude: grocery.latitude,
    };

    await expect(
      registry.run(
        "computeRoute",
        {
          queryTexts: [
            "downtown",
            "a grocery store near Harbourview Hotel",
            "Signal Hill",
          ],
        },
        {
          resolvedPlaces: {
            downtown: { longitude: -52.71, latitude: 47.56 },
            "a grocery store near Harbourview Hotel": groceryFix,
            "Signal Hill": {
              longitude: signalHill.longitude,
              latitude: signalHill.latitude,
            },
          },
        },
      ),
    ).resolves.toBe(route);

    expect(adapter.geocodePlace).not.toHaveBeenCalled();
    expect(adapter.computeRoute).toHaveBeenCalledWith([
      { longitude: -52.71, latitude: 47.56 },
      groceryFix,
      { longitude: signalHill.longitude, latitude: signalHill.latitude },
    ]);
  });

  it("lets MapboxAdapterError propagate", async () => {
    const adapterError = new MapboxAdapterError(
      "mapbox_error",
      "Mapbox request failed",
      500,
    );
    const adapter = createMockAdapter({
      geocodePlace: vi.fn(async () => {
        throw adapterError;
      }),
    });
    const registry = createToolRegistry(adapter);

    await expect(
      registry.run("geocodePlace", { queryText: "Signal Hill" }),
    ).rejects.toBe(adapterError);
  });

  it("throws ToolRegistryError instances", async () => {
    const registry = createToolRegistry(createMockAdapter());

    await expect(registry.run("nope", {})).rejects.toBeInstanceOf(
      ToolRegistryError,
    );
  });

  it("calls geocodePlace with one argument when proximity is unset", async () => {
    const adapter = createMockAdapter();
    const registry = createToolRegistry(adapter);

    await registry.run("geocodePlace", { queryText: "Signal Hill" });

    expect(adapter.geocodePlace).toHaveBeenCalledWith("Signal Hill");
    expect(vi.mocked(adapter.geocodePlace).mock.calls[0]).toHaveLength(1);
  });

  it("sends GPS proximity as the second geocode argument", async () => {
    const adapter = createMockAdapter();
    const registry = createToolRegistry(adapter);

    await registry.run(
      "geocodePlace",
      { queryText: "Signal Hill" },
      { currentLocation: gpsFix, proximity: gpsFix },
    );

    expect(adapter.geocodePlace).toHaveBeenCalledWith("Signal Hill", gpsFix);
  });

  it("returns cached coordinates from placeCache without calling Mapbox", async () => {
    const adapter = createMockAdapter();
    const registry = createToolRegistry(adapter);
    const placeCache = {
      "harbourview hotel": harbourview,
    };

    await expect(
      registry.run(
        "searchNearbyPlaces",
        { queryText: "grocery", nearQueryText: "Harbourview Hotel" },
        { placeCache },
      ),
    ).resolves.toEqual([grocery]);

    expect(adapter.geocodePlace).not.toHaveBeenCalled();
    expect(adapter.searchNearbyPlaces).toHaveBeenCalledWith({
      query: "grocery",
      longitude: harbourview.longitude,
      latitude: harbourview.latitude,
    });
  });

  it("clarifies a placeCache miss with two same-name landmarks and does not search nearby", async () => {
    const adapter = createMockAdapter({
      geocodePlace: vi.fn(async () => [signalHillCa, signalHillNl]),
    });
    const registry = createToolRegistry(adapter);
    const placeCache: Record<string, Place> = {};

    await expect(
      registry.run(
        "searchNearbyPlaces",
        { queryText: "grocery", nearQueryText: "Signal Hill" },
        { proximity: gpsFix, placeCache },
      ),
    ).rejects.toBeInstanceOf(PlaceClarificationError);

    expect(adapter.geocodePlace).toHaveBeenCalledWith("Signal Hill", gpsFix);
    expect(placeCache["signal hill"]).toBeUndefined();
    expect(adapter.searchNearbyPlaces).not.toHaveBeenCalled();
  });

  it("resolves a unique exact nearby anchor and still takes the first nearby hit", async () => {
    const nearby = [grocery, harbourview];
    const adapter = createMockAdapter({
      geocodePlace: vi.fn(async () => [signalHillNl]),
      searchNearbyPlaces: vi.fn(async () => nearby),
    });
    const registry = createToolRegistry(adapter);
    const placeCache: Record<string, Place> = {};

    await expect(
      registry.run(
        "searchNearbyPlaces",
        { queryText: "grocery", nearQueryText: "Signal Hill" },
        { proximity: gpsFix, placeCache },
      ),
    ).resolves.toBe(nearby);

    expect(placeCache["signal hill"]).toEqual(signalHillNl);
    expect(adapter.searchNearbyPlaces).toHaveBeenCalledWith({
      query: "grocery",
      longitude: signalHillNl.longitude,
      latitude: signalHillNl.latitude,
    });
  });

  it("clarifies computeRoute fallback when two same-name landmarks remain", async () => {
    const adapter = createMockAdapter({
      geocodePlace: vi.fn(async (query: string) => {
        if (query === "Harbourview Hotel") {
          return [harbourview];
        }
        return [signalHillCa, signalHillNl];
      }),
    });
    const registry = createToolRegistry(adapter);

    await expect(
      registry.run(
        "computeRoute",
        { queryTexts: ["Harbourview Hotel", "Signal Hill"] },
        { proximity: gpsFix },
      ),
    ).rejects.toBeInstanceOf(PlaceClarificationError);

    expect(adapter.computeRoute).not.toHaveBeenCalled();
  });

  it("throws place_not_found when resolvedPlaces is set and a query is missing", async () => {
    const adapter = createMockAdapter();
    const registry = createToolRegistry(adapter);

    await expect(
      registry.run(
        "computeRoute",
        { queryTexts: ["Harbourview Hotel", "Signal Hill"] },
        {
          resolvedPlaces: {
            "Harbourview Hotel": {
              longitude: harbourview.longitude,
              latitude: harbourview.latitude,
            },
          },
          placeCache: {
            "signal hill": signalHill,
          },
        },
      ),
    ).rejects.toMatchObject({ code: "place_not_found" });

    expect(adapter.geocodePlace).not.toHaveBeenCalled();
    expect(adapter.computeRoute).not.toHaveBeenCalled();
  });

  it("resolves a downtown coordinate fallback from one named lookup and caches the original query", async () => {
    const adapter = createMockAdapter({
      geocodePlace: vi.fn(async (query: string) => {
        const key = query.trim().toLowerCase();
        if (key === "downtown st. john's, nl") {
          return [saintJohnsPlaceNy, downtownNamedCityNl];
        }
        return [signalHillNl];
      }),
    });
    const registry = createToolRegistry(adapter);
    const placeCache: Record<string, Place> = {};

    await expect(
      registry.run(
        "computeRoute",
        {
          queryTexts: ["downtown St. John's, NL", "Signal Hill, St. John's, NL"],
        },
        { placeCache },
      ),
    ).resolves.toBe(route);

    expect(placeCache["downtown st. john's, nl"]).toEqual(downtownNamedCityNl);
    expect(adapter.geocodePlace).toHaveBeenCalledTimes(2);
    expect(adapter.geocodePlace).toHaveBeenNthCalledWith(
      1,
      "downtown St. John's, NL",
    );
    expect(adapter.geocodePlace).toHaveBeenNthCalledWith(
      2,
      "Signal Hill, St. John's, NL",
    );

    vi.mocked(adapter.geocodePlace).mockClear();
    await registry.run(
      "searchNearbyPlaces",
      { queryText: "grocery", nearQueryText: "downtown St. John's, NL" },
      { placeCache },
    );
    expect(adapter.geocodePlace).not.toHaveBeenCalled();
  });

  it("skips a nearby hit in another municipality even when Mapbox ranked it first", async () => {
    const localGrocery: Place = {
      name: "Harbor Grocery",
      longitude: 10.21,
      latitude: 20.21,
      placeName: "Harbor City",
      regionName: "Coast Region",
      countryName: "Exampleland",
    };
    const distantGrocery: Place = {
      name: "Hill Grocery",
      longitude: 40.21,
      latitude: 50.21,
      placeName: "Hill City",
      regionName: "Coast Region",
      countryName: "Exampleland",
    };
    const adapter = createMockAdapter({
      geocodePlace: vi.fn(async () => [
        {
          name: "Harbor Hotel",
          longitude: 10.2,
          latitude: 20.2,
          placeName: "Harbor City",
          regionName: "Coast Region",
          countryName: "Exampleland",
        },
      ]),
      searchNearbyPlaces: vi.fn(async () => [distantGrocery, localGrocery]),
      reverseGeocode: vi.fn(async () => ({
        municipality: "Harbor City",
        regionName: "Coast Region",
        countryName: "Exampleland",
      })),
    });
    const registry = createToolRegistry(adapter);
    const reverse = {
      remaining: () => 8,
      lookup: async () => ({
        status: "ok" as const,
        area: {
          municipality: "Harbor City",
          regionName: "Coast Region",
          countryName: "Exampleland",
        },
      }),
    };

    await expect(
      registry.run(
        "searchNearbyPlaces",
        { queryText: "grocery", nearQueryText: "Harbor Hotel" },
        {
          reverse,
          activeArea: { municipality: "Harbor City" },
        },
      ),
    ).resolves.toEqual([localGrocery]);
  });
});
