import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createMapboxAdapter,
  MapboxAdapterError,
} from "../server/src/maps/index.ts";

const DUMMY_TOKEN = "test-mapbox-token";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function createAdapter(fetchFn: typeof fetch, timeoutMs = 8000) {
  return createMapboxAdapter({
    token: DUMMY_TOKEN,
    fetchFn,
    timeoutMs,
  });
}

describe("Mapbox adapter", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("maps a mocked geocode success to Place[]", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [-52.7126, 47.5615] },
            properties: {
              name: "Signal Hill",
              full_address: "Signal Hill, NL, Canada",
            },
          },
        ],
      }),
    );
    const adapter = createAdapter(fetchFn);

    await expect(adapter.geocodePlace("Signal Hill")).resolves.toEqual([
      {
        name: "Signal Hill",
        longitude: -52.7126,
        latitude: 47.5615,
        fullAddress: "Signal Hill, NL, Canada",
      },
    ]);
    expect(fetchFn).toHaveBeenCalledOnce();
    const requested = new URL(String(fetchFn.mock.calls[0]?.[0]));
    expect(requested.pathname).toBe("/search/searchbox/v1/forward");
    expect(requested.searchParams.get("q")).toBe("Signal Hill");
    expect(requested.searchParams.get("limit")).toBe("5");
    expect(requested.searchParams.get("auto_complete")).toBe("false");
    expect(requested.searchParams.get("types")).toBeNull();
    expect(requested.searchParams.get("country")).toBeNull();
    expect(requested.searchParams.get("near")).toBe("Signal Hill");
    expect(requested.searchParams.get("proximity")).toBeNull();
    expect(requested.href).not.toContain("proximity=ip");
    expect(requested.href).not.toContain("/search/geocode/v6/forward");
  });

  it("sends proximity on a mocked geocode when a local point is provided", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [-52.7126, 47.5615] },
            properties: {
              name: "Signal Hill",
              full_address: "Signal Hill, Newfoundland and Labrador, Canada",
            },
          },
        ],
      }),
    );
    const adapter = createAdapter(fetchFn);

    await expect(
      adapter.geocodePlace("Signal Hill", {
        longitude: -52.7126,
        latitude: 47.5615,
      }),
    ).resolves.toEqual([
      {
        name: "Signal Hill",
        longitude: -52.7126,
        latitude: 47.5615,
        fullAddress: "Signal Hill, Newfoundland and Labrador, Canada",
      },
    ]);

    const requested = new URL(String(fetchFn.mock.calls[0]?.[0]));
    expect(requested.pathname).toBe("/search/searchbox/v1/forward");
    expect(requested.searchParams.get("limit")).toBe("5");
    expect(requested.searchParams.get("auto_complete")).toBe("false");
    expect(requested.searchParams.get("proximity")).toBe("-52.7126,47.5615");
    expect(requested.searchParams.get("near")).toBeNull();
    expect(requested.searchParams.get("country")).toBeNull();
  });

  it("maps Mapbox context fields from geocode", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [-52.7126, 47.5615] },
            properties: {
              name: "Signal Hill",
              mapbox_id: "poi.signal-hill",
              full_address: "Signal Hill, Newfoundland and Labrador, Canada",
              feature_type: "poi",
              context: {
                region: {
                  name: "Newfoundland and Labrador",
                  region_code: "NL",
                  region_code_full: "CA-NL",
                },
                country: { name: "Canada", country_code: "CA" },
                place: { id: "place.st-johns", name: "St. John's" },
                locality: { id: "locality.st-johns", name: "St. John's" },
                neighborhood: { name: "Battery" },
                district: { name: "St. John's" },
              },
            },
          },
        ],
      }),
    );
    const adapter = createAdapter(fetchFn);
    const places = await adapter.geocodePlace("Signal Hill");

    expect(places).toEqual([
      {
        name: "Signal Hill",
        longitude: -52.7126,
        latitude: 47.5615,
        mapboxId: "poi.signal-hill",
        fullAddress: "Signal Hill, Newfoundland and Labrador, Canada",
        featureType: "poi",
        regionName: "Newfoundland and Labrador",
        regionCode: "NL",
        regionCodeFull: "CA-NL",
        countryName: "Canada",
        countryCode: "CA",
        placeName: "St. John's",
        localityName: "St. John's",
        neighborhoodName: "Battery",
        districtName: "St. John's",
      },
    ]);
  });

  it("maps a place feature name into placeName when context.place is absent", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [-79.38, 43.65] },
            properties: {
              name: "Toronto",
              feature_type: "place",
              context: {
                region: { name: "Ontario" },
                country: { name: "Canada" },
              },
            },
          },
        ],
      }),
    );
    const adapter = createAdapter(fetchFn);

    await expect(adapter.geocodePlace("Toronto")).resolves.toEqual([
      {
        name: "Toronto",
        longitude: -79.38,
        latitude: 43.65,
        featureType: "place",
        placeName: "Toronto",
        regionName: "Ontario",
        countryName: "Canada",
      },
    ]);
  });

  it("maps a locality feature name into localityName when no place name is present", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [-46.65, 52.95] },
            properties: {
              name: "Harbour Locality",
              feature_type: "locality",
              context: {
                region: { name: "Coast Region" },
                country: { name: "Exampleland" },
              },
            },
          },
        ],
      }),
    );
    const adapter = createAdapter(fetchFn);

    await expect(adapter.geocodePlace("Harbour Locality")).resolves.toEqual([
      {
        name: "Harbour Locality",
        longitude: -46.65,
        latitude: 52.95,
        featureType: "locality",
        localityName: "Harbour Locality",
        regionName: "Coast Region",
        countryName: "Exampleland",
      },
    ]);
  });

  it("does not copy a locality feature name when a place name is present", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [-46.65, 52.95] },
            properties: {
              name: "Harbour Locality",
              feature_type: "locality",
              context: {
                place: { name: "Harbor City" },
                region: { name: "Coast Region" },
                country: { name: "Exampleland" },
              },
            },
          },
        ],
      }),
    );
    const adapter = createAdapter(fetchFn);

    await expect(adapter.geocodePlace("Harbour Locality")).resolves.toEqual([
      {
        name: "Harbour Locality",
        longitude: -46.65,
        latitude: 52.95,
        featureType: "locality",
        placeName: "Harbor City",
        regionName: "Coast Region",
        countryName: "Exampleland",
      },
    ]);
  });

  it("sends qualified near after the first comma when no trip point exists", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({ type: "FeatureCollection", features: [] }),
    );
    const adapter = createAdapter(fetchFn);

    await adapter.geocodePlace(
      "Manuels River, Conception Bay South, Newfoundland",
    );

    const requested = new URL(String(fetchFn.mock.calls[0]?.[0]));
    expect(requested.pathname).toBe("/search/searchbox/v1/forward");
    expect(requested.searchParams.get("q")).toBe(
      "Manuels River, Conception Bay South, Newfoundland",
    );
    expect(requested.searchParams.get("near")).toBe(
      "Conception Bay South, Newfoundland",
    );
    expect(requested.searchParams.get("near")).not.toBe("Manuels River");
    expect(requested.searchParams.get("proximity")).toBeNull();
    expect(requested.href).not.toContain("proximity=ip");
    expect(requested.searchParams.get("country")).toBeNull();
    expect(requested.searchParams.get("types")).toBeNull();
  });

  it("maps a mocked nearby search success to Place[]", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [-52.709, 47.567] },
            properties: {
              name: "The Rooms",
              place_formatted: "St. John's, NL, Canada",
            },
          },
        ],
      }),
    );
    const adapter = createAdapter(fetchFn);

    await expect(
      adapter.searchNearbyPlaces({
        query: "museum",
        longitude: -52.7126,
        latitude: 47.5615,
      }),
    ).resolves.toEqual([
      {
        name: "The Rooms",
        longitude: -52.709,
        latitude: 47.567,
        fullAddress: "St. John's, NL, Canada",
      },
    ]);

    const requested = String(fetchFn.mock.calls[0]?.[0]);
    expect(requested).toContain("/search/searchbox/v1/forward");
    expect(requested).toContain("proximity=-52.7126%2C47.5615");
    expect(requested).toContain("limit=5");
  });

  it("maps a mocked directions success to Route", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({
        code: "Ok",
        routes: [
          {
            distance: 1200.5,
            duration: 180.25,
            geometry: {
              type: "LineString",
              coordinates: [
                [-52.7126, 47.5615],
                [-52.709, 47.567],
              ],
            },
          },
        ],
      }),
    );
    const adapter = createAdapter(fetchFn);

    await expect(
      adapter.computeRoute([
        { longitude: -52.7126, latitude: 47.5615 },
        { longitude: -52.709, latitude: 47.567 },
      ]),
    ).resolves.toEqual({
      distanceMeters: 1200.5,
      durationSeconds: 180.25,
      geometry: [
        { longitude: -52.7126, latitude: 47.5615 },
        { longitude: -52.709, latitude: 47.567 },
      ],
    });

    const requested = String(fetchFn.mock.calls[0]?.[0]);
    expect(requested).toContain("/directions/v5/mapbox/driving/");
    expect(requested).toContain("geometries=geojson");
    expect(requested).toContain("overview=full");
  });

  it("maps valid directions legs onto Route", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({
        code: "Ok",
        routes: [
          {
            distance: 1800,
            duration: 240,
            geometry: {
              type: "LineString",
              coordinates: [
                [-52.7126, 47.5615],
                [-52.709, 47.567],
                [-52.7, 47.57],
              ],
            },
            legs: [
              { distance: 700, duration: 90, summary: "first hop", steps: [] },
              { distance: 1100, duration: 150, summary: "second hop", steps: [] },
            ],
          },
        ],
      }),
    );
    const adapter = createAdapter(fetchFn);

    await expect(
      adapter.computeRoute([
        { longitude: -52.7126, latitude: 47.5615 },
        { longitude: -52.709, latitude: 47.567 },
        { longitude: -52.7, latitude: 47.57 },
      ]),
    ).resolves.toEqual({
      distanceMeters: 1800,
      durationSeconds: 240,
      geometry: [
        { longitude: -52.7126, latitude: 47.5615 },
        { longitude: -52.709, latitude: 47.567 },
        { longitude: -52.7, latitude: 47.57 },
      ],
      legs: [
        { distanceMeters: 700, durationSeconds: 90 },
        { distanceMeters: 1100, durationSeconds: 150 },
      ],
    });
  });

  it("omits legs when the directions payload has none", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({
        code: "Ok",
        routes: [
          {
            distance: 1200.5,
            duration: 180.25,
            geometry: {
              type: "LineString",
              coordinates: [
                [-52.7126, 47.5615],
                [-52.709, 47.567],
              ],
            },
          },
        ],
      }),
    );
    const adapter = createAdapter(fetchFn);
    const route = await adapter.computeRoute([
      { longitude: -52.7126, latitude: 47.5615 },
      { longitude: -52.709, latitude: 47.567 },
    ]);

    expect(route).toEqual({
      distanceMeters: 1200.5,
      durationSeconds: 180.25,
      geometry: [
        { longitude: -52.7126, latitude: 47.5615 },
        { longitude: -52.709, latitude: 47.567 },
      ],
    });
    expect(route).not.toHaveProperty("legs");
  });

  it.each([
    {
      name: "a negative duration",
      legs: [{ distance: 700, duration: -1 }],
    },
    {
      name: "a NaN distance",
      legs: [{ distance: Number.NaN, duration: 90 }],
    },
    {
      name: "a missing duration",
      legs: [{ distance: 700 }],
    },
    {
      name: "a non-object entry",
      legs: ["bad-leg"],
    },
  ])("omits legs when Directions returns $name", async ({ legs }) => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({
        code: "Ok",
        routes: [
          {
            distance: 1200.5,
            duration: 180.25,
            geometry: {
              type: "LineString",
              coordinates: [
                [-52.7126, 47.5615],
                [-52.709, 47.567],
              ],
            },
            legs,
          },
        ],
      }),
    );
    const adapter = createAdapter(fetchFn);
    const route = await adapter.computeRoute([
      { longitude: -52.7126, latitude: 47.5615 },
      { longitude: -52.709, latitude: 47.567 },
    ]);

    expect(route).toEqual({
      distanceMeters: 1200.5,
      durationSeconds: 180.25,
      geometry: [
        { longitude: -52.7126, latitude: 47.5615 },
        { longitude: -52.709, latitude: 47.567 },
      ],
    });
    expect(route).not.toHaveProperty("legs");
  });

  it("throws MapboxAdapterError with mapbox_error on HTTP failure", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({ message: "Unauthorized" }, 401),
    );
    const adapter = createAdapter(fetchFn);

    try {
      await adapter.geocodePlace("Signal Hill");
      throw new Error("Expected geocodePlace to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(MapboxAdapterError);
      expect(error).toMatchObject({
        code: "mapbox_error",
        status: 401,
        message: "Mapbox request failed",
      });
    }
  });

  it("throws MapboxAdapterError with mapbox_error when Directions code is not Ok", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({ code: "NoRoute", routes: [] }),
    );
    const adapter = createAdapter(fetchFn);

    await expect(
      adapter.computeRoute([
        { longitude: -52.7126, latitude: 47.5615 },
        { longitude: -52.709, latitude: 47.567 },
      ]),
    ).rejects.toMatchObject({
      name: "MapboxAdapterError",
      code: "mapbox_error",
    });
  });

  it("throws MapboxAdapterError with timeout on abort", async () => {
    const fetchFn = vi.fn<typeof fetch>(async (_url, init) => {
      return await new Promise<Response>((_resolve, reject) => {
        const abort = () => {
          const error = new Error("Aborted");
          error.name = "AbortError";
          reject(error);
        };

        if (init?.signal?.aborted) {
          abort();
          return;
        }

        init?.signal?.addEventListener("abort", abort, { once: true });
      });
    });
    const adapter = createAdapter(fetchFn, 20);

    try {
      await adapter.geocodePlace("Signal Hill");
      throw new Error("Expected geocodePlace to time out");
    } catch (error) {
      expect(error).toBeInstanceOf(MapboxAdapterError);
      expect(error).toMatchObject({
        code: "timeout",
        message: "Mapbox request timed out",
      });
    }
  });

  it("throws MapboxAdapterError with timeout when the body stalls", async () => {
    const fetchFn = vi.fn<typeof fetch>(async (_url, init) => {
      const stream = new ReadableStream({
        start(controller) {
          const abort = () => {
            const error = new Error("The operation was aborted due to timeout");
            error.name = "TimeoutError";
            controller.error(error);
          };

          if (init?.signal?.aborted) {
            abort();
            return;
          }

          init?.signal?.addEventListener("abort", abort, { once: true });
          controller.enqueue(new TextEncoder().encode("{"));
        },
      });

      return new Response(stream, {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    const adapter = createAdapter(fetchFn, 20);

    try {
      await adapter.geocodePlace("Signal Hill");
      throw new Error("Expected geocodePlace to time out");
    } catch (error) {
      expect(error).toBeInstanceOf(MapboxAdapterError);
      expect(error).toMatchObject({
        code: "timeout",
        message: "Mapbox request timed out",
      });
    }
  });

  it("does not send permanent=true on geocode requests", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({ type: "FeatureCollection", features: [] }),
    );
    const adapter = createAdapter(fetchFn);

    await expect(adapter.geocodePlace("Signal Hill")).resolves.toEqual([]);

    const requested = String(fetchFn.mock.calls[0]?.[0]);
    expect(requested).not.toContain("permanent=true");
    expect(requested.includes("permanent=false") || !requested.includes("permanent=")).toBe(
      true,
    );
  });

  it("maps reverse geocoding from nested context and administrative features", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {
              feature_type: "address",
              name: "12 Dock Street",
              context: {
                place: { name: "Harbor City" },
                region: {
                  name: "Coast Region",
                  region_code: "CR",
                  region_code_full: "EX-CR",
                },
                country: { name: "Exampleland", country_code: "EX" },
              },
            },
          },
          {
            type: "Feature",
            properties: {
              feature_type: "place",
              name: "Harbor City",
            },
          },
        ],
      }),
    );
    const adapter = createAdapter(fetchFn);

    await expect(
      adapter.reverseGeocode({ longitude: 10.25, latitude: 20.5 }),
    ).resolves.toEqual({
      municipality: "Harbor City",
      regionName: "Coast Region",
      regionCode: "CR",
      regionCodeFull: "EX-CR",
      countryName: "Exampleland",
      countryCode: "EX",
    });
    const requested = new URL(String(fetchFn.mock.calls[0]?.[0]));
    expect(requested.pathname).toBe("/search/geocode/v6/reverse");
    expect(requested.searchParams.get("longitude")).toBe("10.25");
    expect(requested.searchParams.get("latitude")).toBe("20.5");
    expect(requested.searchParams.get("language")).toBe("en");
  });

  it("returns null when reverse geocoding has no administrative area", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({ type: "FeatureCollection", features: [] }),
    );
    const adapter = createAdapter(fetchFn);
    await expect(
      adapter.reverseGeocode({ longitude: 10.25, latitude: 20.5 }),
    ).resolves.toBeNull();
  });

  it("sends planning-area types only when requested", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({ type: "FeatureCollection", features: [] }),
    );
    const adapter = createAdapter(fetchFn);
    await adapter.geocodePlace("Harbor City", undefined, {
      types: "place,locality",
    });
    const requested = new URL(String(fetchFn.mock.calls[0]?.[0]));
    expect(requested.searchParams.get("types")).toBe("place,locality");
    expect(requested.searchParams.get("proximity")).toBeNull();
  });

  it("never calls the live Mapbox network", async () => {
    const globalFetch = vi.spyOn(globalThis, "fetch");
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({ type: "FeatureCollection", features: [] }),
    );
    const adapter = createAdapter(fetchFn);

    await adapter.geocodePlace("Signal Hill");

    expect(fetchFn).toHaveBeenCalledOnce();
    expect(globalFetch).not.toHaveBeenCalled();
    expect(String(fetchFn.mock.calls[0]?.[0])).toContain("https://api.mapbox.com");
  });
});
