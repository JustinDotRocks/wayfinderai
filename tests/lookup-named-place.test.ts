import { describe, expect, it, vi } from "vitest";
import {
  lookupNamedPlace,
  type MapboxAdapter,
  type Place,
  type PlaceChoice,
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

const downtownNamedCityNl: Place = {
  name: "Downtown St. John's",
  longitude: -52.711,
  latitude: 47.562,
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

const manuelsRiver: Place = {
  name: "Manuels River",
  longitude: -52.951,
  latitude: 47.527,
  featureType: "poi",
  regionName: "Newfoundland and Labrador",
  regionCode: "NL",
  countryName: "Canada",
  countryCode: "CA",
  placeName: "Conception Bay South",
};

const manuelsRiverLinearPark: Place = {
  name: "Manuels River Linear Park",
  longitude: -52.946,
  latitude: 47.521,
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
    reverseGeocode: vi.fn(async () => null),
    computeRoute: vi.fn(async () => route),
  };
}

function resolvedPlace(result: PlaceChoice): Place {
  expect(result.status).toBe("resolved");
  if (result.status !== "resolved") {
    throw new Error("Expected a resolved place");
  }
  return result.place;
}

describe("lookupNamedPlace", () => {
  it("resolves downtown St. John's from one Search Box lookup of an exact name", async () => {
    const adapter = createMockAdapter(async () => [
      saintJohnsStreet,
      downtownNamedCityNl,
    ]);

    await expect(
      lookupNamedPlace(adapter, "downtown St. John's"),
    ).resolves.toMatchObject({
      status: "resolved",
      place: downtownNamedCityNl,
    });
    expect(adapter.geocodePlace).toHaveBeenCalledOnce();
    expect(adapter.geocodePlace).toHaveBeenCalledWith("downtown St. John's");
  });

  it("keeps caller proximity on the single named lookup", async () => {
    const adapter = createMockAdapter(async () => [downtownNamedCityNl]);

    await expect(
      lookupNamedPlace(adapter, "downtown St. John's, NL", gpsFix),
    ).resolves.toMatchObject({
      status: "resolved",
      place: downtownNamedCityNl,
    });
    expect(adapter.geocodePlace).toHaveBeenCalledOnce();
    expect(adapter.geocodePlace).toHaveBeenCalledWith("downtown St. John's, NL");
  });

  it("does not choose Signal Hill for a downtown query", async () => {
    const adapter = createMockAdapter(async () => [
      signalHillNl,
      downtownNamedCityNl,
    ]);

    await expect(
      lookupNamedPlace(adapter, "downtown St. John's, NL"),
    ).resolves.toMatchObject({
      status: "resolved",
      place: downtownNamedCityNl,
    });
    expect(adapter.geocodePlace).toHaveBeenCalledOnce();
  });

  it("returns clarification when a downtown lookup yields only Signal Hill", async () => {
    const adapter = createMockAdapter(async () => [signalHillNl]);

    const result = await lookupNamedPlace(adapter, "downtown St. John's, NL");
    expect(result.status).toBe("clarification");
    expect(adapter.geocodePlace).toHaveBeenCalledOnce();
  });

  it("still resolves Signal Hill, St. John's, NL to Signal Hill", async () => {
    const adapter = createMockAdapter(async () => [signalHillNl]);

    await expect(
      lookupNamedPlace(adapter, "Signal Hill, St. John's, NL"),
    ).resolves.toMatchObject({
      status: "resolved",
      place: signalHillNl,
    });
    expect(adapter.geocodePlace).toHaveBeenCalledOnce();
    expect(adapter.geocodePlace).toHaveBeenCalledWith(
      "Signal Hill, St. John's, NL",
    );
  });

  it("returns clarification when a compound-region component is the only unmatched qualifier", async () => {
    const adapter = createMockAdapter(async () => [signalHillNl]);

    const newfoundland = await lookupNamedPlace(
      adapter,
      "Signal Hill, Newfoundland",
    );
    const labrador = await lookupNamedPlace(adapter, "Signal Hill, Labrador");
    expect(newfoundland.status).toBe("clarification");
    expect(labrador.status).toBe("clarification");
  });

  it("resolves Signal Hill when the full compound region name matches", async () => {
    const adapter = createMockAdapter(async () => [signalHillNl]);

    await expect(
      lookupNamedPlace(adapter, "Signal Hill, Newfoundland and Labrador"),
    ).resolves.toMatchObject({
      status: "resolved",
      place: signalHillNl,
    });
  });

  it("does not choose Riverside Avenue for Manuels River", async () => {
    const adapter = createMockAdapter(async () => [
      riversideAvenue,
      manuelsRiver,
    ]);

    expect(
      resolvedPlace(
        await lookupNamedPlace(
          adapter,
          "Manuels River, Conception Bay South, Newfoundland and Labrador",
        ),
      ),
    ).toEqual(manuelsRiver);
    expect(adapter.geocodePlace).toHaveBeenCalledOnce();
  });

  it("returns clarification for a partial-only longer Manuels River name", async () => {
    const adapter = createMockAdapter(async () => [
      riversideAvenue,
      manuelsRiverLinearPark,
    ]);

    const result = await lookupNamedPlace(
      adapter,
      "Manuels River, Conception Bay South, Newfoundland and Labrador",
    );
    expect(result.status).toBe("clarification");
    if (result.status === "clarification") {
      expect(result.options.join(" ")).not.toContain("Riverside Avenue");
    }
  });

  it("does not choose Saint Johns Street or St. John's Airport for downtown St. John's", async () => {
    const adapter = createMockAdapter(async () => [
      saintJohnsStreet,
      stJohnsAirport,
      downtownNamedCityNl,
    ]);

    await expect(
      lookupNamedPlace(adapter, "downtown St. John's"),
    ).resolves.toMatchObject({
      status: "resolved",
      place: downtownNamedCityNl,
    });
  });

  it("returns clarification when Search Box has no matching place", async () => {
    const adapter = createMockAdapter(async () => [
      riversideAvenue,
      saintJohnsStreet,
    ]);

    const result = await lookupNamedPlace(
      adapter,
      "Manuels River, Conception Bay South, Newfoundland and Labrador",
    );
    expect(result.status).toBe("clarification");
  });

  it("resolves a bare downtown query to a local name that includes the active municipality", async () => {
    const downtownHarbor: Place = {
      name: "Downtown Harbor City",
      longitude: 10.2,
      latitude: 20.2,
      featureType: "neighborhood",
      placeName: "Harbor City",
      regionName: "Coast Region",
      countryName: "Exampleland",
    };
    const adapter = createMockAdapter(async () => [downtownHarbor]);

    await expect(
      lookupNamedPlace(adapter, "downtown", undefined, {
        reverse: {
          remaining: () => 8,
          lookup: async () => ({ status: "ok", area: null }),
        },
        activeArea: { municipality: "Harbor City" },
      }),
    ).resolves.toMatchObject({
      status: "resolved",
      place: downtownHarbor,
    });
  });

  it("reverse-verifies a qualified hit that omitted administrative metadata", async () => {
    const bareHill: Place = {
      name: "Signal Hill",
      longitude: -52.6814,
      latitude: 47.5707,
      featureType: "poi",
    };
    const adapter = createMockAdapter(async () => [bareHill]);
    adapter.reverseGeocode = vi.fn(async () => ({
      municipality: "St. John's",
      regionName: "Newfoundland and Labrador",
      regionCode: "NL",
      countryName: "Canada",
      countryCode: "CA",
    }));

    await expect(
      lookupNamedPlace(adapter, "Signal Hill, NL"),
    ).resolves.toMatchObject({
      status: "resolved",
      place: { name: "Signal Hill", regionCode: "NL" },
    });
    expect(adapter.reverseGeocode).toHaveBeenCalledOnce();
  });

  it("reverse-verifies a two-letter qualifier when only a country code is present", async () => {
    const countryOnlyHill: Place = {
      name: "Signal Hill",
      longitude: -52.6814,
      latitude: 47.5707,
      featureType: "poi",
      countryCode: "CA",
    };
    const adapter = createMockAdapter(async () => [countryOnlyHill]);
    adapter.reverseGeocode = vi.fn(async () => ({
      municipality: "St. John's",
      regionName: "Newfoundland and Labrador",
      regionCode: "NL",
      countryName: "Canada",
      countryCode: "CA",
    }));

    await expect(
      lookupNamedPlace(adapter, "Signal Hill, NL"),
    ).resolves.toMatchObject({
      status: "resolved",
      place: { name: "Signal Hill", regionCode: "NL" },
    });
    expect(adapter.reverseGeocode).toHaveBeenCalledOnce();
  });

  it("reverse-verifies a named region qualifier when regionName is omitted", async () => {
    const namelessRegionHill: Place = {
      name: "Signal Hill",
      longitude: -52.6814,
      latitude: 47.5707,
      featureType: "poi",
      placeName: "St. John's",
      countryName: "Canada",
    };
    const adapter = createMockAdapter(async () => [namelessRegionHill]);
    adapter.reverseGeocode = vi.fn(async () => ({
      municipality: "St. John's",
      regionName: "Newfoundland and Labrador",
      regionCode: "NL",
      countryName: "Canada",
      countryCode: "CA",
    }));

    await expect(
      lookupNamedPlace(adapter, "Signal Hill, Newfoundland and Labrador"),
    ).resolves.toMatchObject({
      status: "resolved",
      place: {
        name: "Signal Hill",
        regionName: "Newfoundland and Labrador",
      },
    });
    expect(adapter.reverseGeocode).toHaveBeenCalledOnce();
  });
});
