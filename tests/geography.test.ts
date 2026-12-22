import { describe, expect, it, vi } from "vitest";
import {
  createReverseLookupSession,
  namesMunicipality,
  relativePlaceMatch,
  type GeographicArea,
  type MapboxAdapter,
  type Place,
  type Route,
} from "../server/src/maps/index.ts";
import { qualifierStatus } from "../server/src/maps/choosePlace.ts";

const route: Route = {
  distanceMeters: 1000,
  durationSeconds: 120,
  geometry: [
    { longitude: 10, latitude: 20 },
    { longitude: 11, latitude: 21 },
  ],
};

function adapterWithReverse(
  reverseGeocode: MapboxAdapter["reverseGeocode"],
): MapboxAdapter {
  return {
    geocodePlace: vi.fn(async () => []),
    searchNearbyPlaces: vi.fn(async () => []),
    reverseGeocode: vi.fn(reverseGeocode),
    computeRoute: vi.fn(async () => route),
  };
}

describe("geography helpers", () => {
  it("treats a two-letter qualifier as missing when only a region name is present", () => {
    const place: Place = {
      name: "Harbor Museum",
      longitude: 10.1,
      latitude: 20.1,
      regionName: "Coast Region",
    };
    expect(qualifierStatus(place, "cr")).toBe("missing");
  });

  it("treats a named qualifier as missing when only a region code is present", () => {
    const place: Place = {
      name: "Harbor Museum",
      longitude: 10.1,
      latitude: 20.1,
      regionCode: "CR",
    };
    expect(qualifierStatus(place, "coast region")).toBe("missing");
  });

  it("treats disagreeing comparable codes as a conflict", () => {
    const place: Place = {
      name: "Harbor Museum",
      longitude: 10.1,
      latitude: 20.1,
      regionCode: "CR",
      countryCode: "EX",
    };
    expect(qualifierStatus(place, "zz")).toBe("conflict");
  });

  it("treats a two-letter qualifier as missing when only a country code is present", () => {
    const place: Place = {
      name: "Harbor Museum",
      longitude: 10.1,
      latitude: 20.1,
      countryCode: "EX",
    };
    expect(qualifierStatus(place, "cr")).toBe("missing");
  });

  it("treats a named qualifier as missing when regionName is absent", () => {
    const place: Place = {
      name: "Harbor Museum",
      longitude: 10.1,
      latitude: 20.1,
      placeName: "Harbor City",
      countryName: "Exampleland",
    };
    expect(qualifierStatus(place, "coast region")).toBe("missing");
  });

  it("locks complete municipality-name matching", () => {
    const yorkPlace: Place = {
      name: "York",
      longitude: -1.08,
      latitude: 53.96,
      featureType: "place",
    };
    const newYorkPlace: Place = {
      name: "New York",
      longitude: -74.0,
      latitude: 40.71,
      featureType: "place",
    };
    const portlandPlace: Place = {
      name: "Portland",
      longitude: -122.67,
      latitude: 45.52,
      featureType: "place",
    };
    const southPortlandPlace: Place = {
      name: "South Portland",
      longitude: -70.27,
      latitude: 43.64,
      featureType: "place",
    };

    expect(namesMunicipality("Downtown St. John's", "St. John's", [])).toBe(
      true,
    );
    expect(
      namesMunicipality("New York", "York", [newYorkPlace, yorkPlace]),
    ).toBe(false);
    expect(
      namesMunicipality("South Portland", "Portland", [
        southPortlandPlace,
        portlandPlace,
      ]),
    ).toBe(false);
  });

  it("matches a relative downtown name that includes the active municipality", () => {
    const downtown: Place = {
      name: "Downtown Harbor City",
      longitude: 10.2,
      latitude: 20.2,
      placeName: "Harbor City",
    };
    expect(relativePlaceMatch("downtown", downtown, "Harbor City")).toBe(true);
  });

  it("reuses a reverse cache hit without spending budget", async () => {
    const adapter = adapterWithReverse(async () => ({
      municipality: "Harbor City",
      regionName: "Coast Region",
      countryName: "Exampleland",
    }));
    const session = createReverseLookupSession(adapter, 1);
    const point = { longitude: 10.25, latitude: 20.5 };

    await expect(session.lookup(point)).resolves.toEqual({
      status: "ok",
      area: {
        municipality: "Harbor City",
        regionName: "Coast Region",
        countryName: "Exampleland",
      },
    });
    await expect(session.lookup(point)).resolves.toMatchObject({
      status: "ok",
    });
    expect(adapter.reverseGeocode).toHaveBeenCalledOnce();
    expect(session.remaining()).toBe(0);
  });

  it("reports budget exhaustion without treating it as an upstream failure", async () => {
    const adapter = adapterWithReverse(async () => ({
      municipality: "Harbor City",
    }));
    const session = createReverseLookupSession(adapter, 1);
    await session.lookup({ longitude: 1, latitude: 2 });
    await expect(
      session.lookup({ longitude: 3, latitude: 4 }),
    ).resolves.toEqual({ status: "exhausted" });
  });
});

export type { GeographicArea };
