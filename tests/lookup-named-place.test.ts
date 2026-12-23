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

const coastContext = {
  regionName: "Coast Region",
  countryName: "Exampleland",
  countryCode: "EX",
};

function streetHit(
  municipality: string,
  longitude: number,
  latitude: number,
  extras: Partial<Place> = {},
): Place {
  return {
    name: "12 Cedar Street",
    longitude,
    latitude,
    featureType: "address",
    placeName: municipality,
    ...coastContext,
    ...extras,
  };
}

function lookupContext(municipality?: string) {
  return {
    reverse: {
      remaining: () => 8,
      lookup: async () => ({ status: "ok" as const, area: null }),
    },
    ...(municipality
      ? {
          activeArea: {
            municipality,
            regionName: "Coast Region",
            countryName: "Exampleland",
            countryCode: "EX",
          },
        }
      : {}),
  };
}

describe("lookupNamedPlace same-name locality", () => {
  it("resolves the active-municipality street address among same-name hits", async () => {
    const local = streetHit("Harbor City", 10.1, 20.1);
    const adapter = createMockAdapter(async () => [
      local,
      streetHit("Mill Town", 11.1, 21.1),
      streetHit("Ridge Town", 12.1, 22.1),
    ]);

    await expect(
      lookupNamedPlace(
        adapter,
        "12 Cedar Street",
        undefined,
        lookupContext("Harbor City"),
      ),
    ).resolves.toMatchObject({ status: "resolved", place: local });
  });

  it("uses the same several-match rule for a second municipality", async () => {
    const local = streetHit("Mill Town", 11.1, 21.1);
    const adapter = createMockAdapter(async () => [
      streetHit("Harbor City", 10.1, 20.1),
      local,
      streetHit("Ridge Town", 12.1, 22.1),
    ]);

    await expect(
      lookupNamedPlace(
        adapter,
        "12 Cedar Street",
        undefined,
        lookupContext("Mill Town"),
      ),
    ).resolves.toMatchObject({ status: "resolved", place: local });
  });

  it("collapses two exact street matches that share a name and municipality", async () => {
    const first = streetHit("Harbor City", 10.1, 20.1, {
      neighborhoodName: "North End",
    });
    const adapter = createMockAdapter(async () => [
      first,
      streetHit("Harbor City", 10.2, 20.2, { neighborhoodName: "South End" }),
    ]);

    await expect(
      lookupNamedPlace(
        adapter,
        "12 Cedar Street",
        undefined,
        lookupContext("Harbor City"),
      ),
    ).resolves.toMatchObject({ status: "resolved", place: first });
  });

  it("still asks when several exact matches remain and no active municipality is available", async () => {
    const adapter = createMockAdapter(async () => [
      streetHit("Harbor City", 10.1, 20.1),
      streetHit("Mill Town", 11.1, 21.1),
    ]);

    const result = await lookupNamedPlace(adapter, "12 Cedar Street");
    expect(result.status).toBe("clarification");
    if (result.status === "clarification") {
      expect(result.question).toBe(
        'Which place did you mean for "12 Cedar Street"?',
      );
    }
  });

  it("asks with pre-filter matches when the sole survivor is outside the active municipality", async () => {
    const adapter = createMockAdapter(async () => [
      {
        name: "Lakeside",
        longitude: 30.1,
        latitude: 40.2,
        featureType: "place",
        placeName: "Lakeside",
        ...coastContext,
      },
      {
        name: "Lakeside",
        longitude: 11.1,
        latitude: 21.1,
        featureType: "poi",
        placeName: "Mill Town",
        ...coastContext,
      },
    ]);

    const result = await lookupNamedPlace(
      adapter,
      "Lakeside",
      undefined,
      lookupContext("Harbor City"),
    );
    expect(result.status).toBe("clarification");
    if (result.status === "clarification") {
      expect(result.question).toBe('Which place did you mean for "Lakeside"?');
      expect(result.options.join(" ")).toContain("Lakeside");
      expect(result.options.join(" ")).toContain("Mill Town");
      expect(result.options.length).toBeGreaterThan(0);
    }
  });

  it("asks with both exact hits when neither is in the active town", async () => {
    const adapter = createMockAdapter(async () => [
      streetHit("Mill Town", 11.1, 21.1),
      streetHit("Ridge Town", 12.1, 22.1),
    ]);

    const result = await lookupNamedPlace(
      adapter,
      "12 Cedar Street",
      undefined,
      lookupContext("Harbor City"),
    );
    expect(result.status).toBe("clarification");
    if (result.status === "clarification") {
      expect(result.question).toBe(
        'Which place did you mean for "12 Cedar Street"?',
      );
      expect(result.options.join(" ")).toContain("Mill Town");
      expect(result.options.join(" ")).toContain("Ridge Town");
    }
  });

  it("collapses reverse-filled street hits that share a name, city, and street address", async () => {
    const first: Place = {
      name: "12 Cedar Street",
      longitude: 11.1,
      latitude: 21.1,
      featureType: "address",
    };
    const adapter = createMockAdapter(async () => [
      first,
      {
        name: "12 Cedar Street",
        longitude: 12.1,
        latitude: 22.1,
        featureType: "address",
      },
    ]);
    adapter.reverseGeocode = vi.fn(async () => ({
      municipality: "Mill Town",
      regionName: "Coast Region",
      countryName: "Exampleland",
      countryCode: "EX",
    }));

    await expect(
      lookupNamedPlace(adapter, "12 Cedar Street", undefined, {
        reverse: {
          remaining: () => 8,
          lookup: async () => ({
            status: "ok" as const,
            area: {
              municipality: "Mill Town",
              regionName: "Coast Region",
              countryName: "Exampleland",
              countryCode: "EX",
            },
          }),
        },
        activeArea: {
          municipality: "Harbor City",
          regionName: "Coast Region",
          countryName: "Exampleland",
          countryCode: "EX",
        },
      }),
    ).resolves.toMatchObject({
      status: "resolved",
      place: { name: "12 Cedar Street", placeName: "Mill Town" },
    });
  });

  it("resolves one exact match in a neighboring town of the same region", async () => {
    const neighbor: Place = {
      name: "Harbor Museum",
      longitude: 11.1,
      latitude: 21.1,
      featureType: "poi",
      placeName: "Mill Town",
      ...coastContext,
    };
    const adapter = createMockAdapter(async () => [neighbor]);

    await expect(
      lookupNamedPlace(
        adapter,
        "Harbor Museum",
        undefined,
        lookupContext("Harbor City"),
      ),
    ).resolves.toMatchObject({ status: "resolved", place: neighbor });
  });

  it("asks to confirm one exact match in another region", async () => {
    const remote: Place = {
      name: "Harbor Museum",
      longitude: 50.1,
      latitude: 60.1,
      featureType: "poi",
      placeName: "Far Town",
      regionName: "Other Region",
      countryName: "Exampleland",
      countryCode: "EX",
    };
    const adapter = createMockAdapter(async () => [remote]);

    const result = await lookupNamedPlace(
      adapter,
      "Harbor Museum",
      undefined,
      lookupContext("Harbor City"),
    );
    expect(result.status).toBe("clarification");
    if (result.status === "clarification") {
      expect(result.question).toMatch(/^Please confirm the place/);
    }
  });

  it("resolves one exact match when the query names the candidate municipality", async () => {
    const namedTown: Place = {
      name: "Mill Town",
      longitude: 11.1,
      latitude: 21.1,
      featureType: "place",
      placeName: "Mill Town",
      ...coastContext,
    };
    const adapter = createMockAdapter(async () => [namedTown]);

    await expect(
      lookupNamedPlace(
        adapter,
        "Mill Town",
        undefined,
        lookupContext("Harbor City"),
      ),
    ).resolves.toMatchObject({ status: "resolved", place: namedTown });
  });
});

describe("lookupNamedPlace optional the and fallback confirmation", () => {
  const harborMall: Place = {
    name: "Harbor Mall",
    longitude: 10.2,
    latitude: 20.2,
    featureType: "poi",
    placeName: "Harbor City",
    ...coastContext,
  };
  const theHarborMall: Place = {
    ...harborMall,
    name: "The Harbor Mall",
  };
  const observationDeck: Place = {
    name: "Harbor Observation Deck",
    longitude: 10.2,
    latitude: 20.2,
    featureType: "poi",
    placeName: "Harbor City",
    ...coastContext,
  };

  it("resolves the Harbor Mall to Harbor Mall in the active area", async () => {
    const adapter = createMockAdapter(async () => [harborMall]);
    await expect(
      lookupNamedPlace(
        adapter,
        "the Harbor Mall",
        undefined,
        lookupContext("Harbor City"),
      ),
    ).resolves.toMatchObject({ status: "resolved", place: harborMall });
  });

  it("resolves Harbor Mall to The Harbor Mall in the active area", async () => {
    const adapter = createMockAdapter(async () => [theHarborMall]);
    await expect(
      lookupNamedPlace(
        adapter,
        "Harbor Mall",
        undefined,
        lookupContext("Harbor City"),
      ),
    ).resolves.toMatchObject({ status: "resolved", place: theHarborMall });
  });

  it("resolves The Rooms and Rooms, and The Battery and Battery", async () => {
    const theRooms: Place = {
      name: "The Rooms",
      longitude: 10.2,
      latitude: 20.2,
      featureType: "poi",
      placeName: "Harbor City",
      ...coastContext,
    };
    const rooms: Place = { ...theRooms, name: "Rooms", longitude: 10.3 };
    const theBattery: Place = {
      name: "The Battery",
      longitude: 10.4,
      latitude: 20.4,
      featureType: "poi",
      placeName: "Harbor City",
      ...coastContext,
    };
    const battery: Place = { ...theBattery, name: "Battery", longitude: 10.5 };

    await expect(
      lookupNamedPlace(
        createMockAdapter(async () => [theRooms]),
        "Rooms",
        undefined,
        lookupContext("Harbor City"),
      ),
    ).resolves.toMatchObject({ status: "resolved", place: theRooms });
    await expect(
      lookupNamedPlace(
        createMockAdapter(async () => [rooms]),
        "The Rooms",
        undefined,
        lookupContext("Harbor City"),
      ),
    ).resolves.toMatchObject({ status: "resolved", place: rooms });
    await expect(
      lookupNamedPlace(
        createMockAdapter(async () => [theBattery]),
        "Battery",
        undefined,
        lookupContext("Harbor City"),
      ),
    ).resolves.toMatchObject({ status: "resolved", place: theBattery });
    await expect(
      lookupNamedPlace(
        createMockAdapter(async () => [battery]),
        "The Battery",
        undefined,
        lookupContext("Harbor City"),
      ),
    ).resolves.toMatchObject({ status: "resolved", place: battery });
  });

  it("does not match bare the or offer unrelated Mapbox hits", async () => {
    const theRooms: Place = {
      name: "The Rooms",
      longitude: 10.2,
      latitude: 20.2,
      featureType: "poi",
      placeName: "Harbor City",
      ...coastContext,
    };
    const adapter = createMockAdapter(async () => [theRooms, observationDeck]);
    const result = await lookupNamedPlace(
      adapter,
      "the",
      undefined,
      lookupContext("Harbor City"),
    );
    expect(result.status).toBe("clarification");
    if (result.status === "clarification") {
      expect(result.options).toEqual(["I will type the place name"]);
      expect(result.options.join(" ")).not.toContain("The Rooms");
      expect(result.options.join(" ")).not.toContain("Harbor Observation Deck");
    }
  });

  it("offers a verified in-area shorthand hit as confirmation without resolving", async () => {
    const adapter = createMockAdapter(async () => [observationDeck]);
    const result = await lookupNamedPlace(
      adapter,
      "North Lookout",
      undefined,
      lookupContext("Harbor City"),
    );
    expect(result.status).toBe("clarification");
    if (result.status === "clarification") {
      expect(result.question).toMatch(/^Please confirm the place/);
      expect(result.options.join(" ")).toContain("Harbor Observation Deck");
      expect(result.options).toContain("I will type the place name");
    }
    expect(adapter.geocodePlace).toHaveBeenCalledTimes(2);
    expect(adapter.geocodePlace).toHaveBeenNthCalledWith(1, "North Lookout");
    expect(adapter.geocodePlace).toHaveBeenNthCalledWith(
      2,
      "North Lookout, Harbor City, Coast Region",
    );
  });

  it("never exceeds the reverse budget while offering fallback hits", async () => {
    const hits: Place[] = Array.from({ length: 9 }, (_, index) => ({
      name: `Harbor Annex ${index + 1}`,
      longitude: 10.2 + index * 0.01,
      latitude: 20.2 + index * 0.01,
      featureType: "poi",
    }));
    const adapter = createMockAdapter(async () => hits);
    adapter.reverseGeocode = vi.fn(async () => ({
      municipality: "Harbor City",
      regionName: "Coast Region",
      countryName: "Exampleland",
      countryCode: "EX",
    }));

    const result = await lookupNamedPlace(adapter, "North Lookout, Coast Region");
    expect(result.status).toBe("clarification");
    expect(adapter.reverseGeocode).toHaveBeenCalledTimes(8);
    expect(adapter.geocodePlace).toHaveBeenCalledOnce();
  });

  it("omits a distant out-of-area hit from fallback options", async () => {
    const distant: Place = {
      name: "Far Town",
      longitude: 50.1,
      latitude: 60.1,
      featureType: "place",
      placeName: "Far Town",
      regionName: "Other Region",
      countryName: "Exampleland",
      countryCode: "EX",
    };
    const adapter = createMockAdapter(async () => [observationDeck, distant]);
    const result = await lookupNamedPlace(
      adapter,
      "North Lookout",
      undefined,
      lookupContext("Harbor City"),
    );
    expect(result.status).toBe("clarification");
    if (result.status === "clarification") {
      expect(result.options.join(" ")).toContain("Harbor Observation Deck");
      expect(result.options.join(" ")).not.toContain("Far Town");
      expect(result.options).toContain("I will type the place name");
    }
  });

  it("omits a conflicting-region fallback hit for a qualified query with no active area", async () => {
    const localHit: Place = {
      name: "Harbor Observation Deck",
      longitude: 10.2,
      latitude: 20.2,
      featureType: "poi",
      placeName: "Harbor City",
      ...coastContext,
    };
    const conflictHit: Place = {
      name: "Ridge Observation Deck",
      longitude: 50.1,
      latitude: 60.1,
      featureType: "poi",
      placeName: "Far Town",
      regionName: "Other Region",
      countryName: "Exampleland",
      countryCode: "EX",
    };
    const adapter = createMockAdapter(async () => [localHit, conflictHit]);
    const result = await lookupNamedPlace(
      adapter,
      "North Lookout, Coast Region",
    );
    expect(result.status).toBe("clarification");
    if (result.status === "clarification") {
      expect(result.options.join(" ")).toContain("Harbor Observation Deck");
      expect(result.options.join(" ")).not.toContain("Ridge Observation Deck");
      expect(result.options).toContain("I will type the place name");
    }
  });

  it("collapses fallback hits with the same name, city, and no street address", async () => {
    const left: Place = {
      name: "Harbor Observation Deck",
      longitude: 10.2,
      latitude: 20.2,
      featureType: "poi",
      mapboxId: "poi.one",
      placeName: "Harbor City",
      ...coastContext,
    };
    const right: Place = {
      ...left,
      longitude: 10.3,
      latitude: 20.3,
      mapboxId: "poi.two",
    };
    const adapter = createMockAdapter(async () => [left, right]);
    const result = await lookupNamedPlace(
      adapter,
      "North Lookout",
      undefined,
      lookupContext("Harbor City"),
    );
    expect(result.status).toBe("clarification");
    if (result.status === "clarification") {
      expect(result.question).toMatch(/^Please confirm the place/);
      expect(result.options.join(" ")).toContain("Harbor Observation Deck");
      expect(result.options).toContain("I will type the place name");
    }
  });

  it("falls back to a typed name when no fallback hit verifies", async () => {
    const unverified: Place = {
      name: "Harbor Observation Deck",
      longitude: 10.2,
      latitude: 20.2,
      featureType: "poi",
    };
    const adapter = createMockAdapter(async () => [unverified]);
    adapter.reverseGeocode = vi.fn(async () => null);
    const result = await lookupNamedPlace(
      adapter,
      "North Lookout, Coast Region",
    );
    expect(result.status).toBe("clarification");
    if (result.status === "clarification") {
      expect(result.options).toEqual(["I will type the place name"]);
    }
  });
});

const retryGpsFix = { longitude: 10.1, latitude: 20.1 };

const downtownVancouver: Place = {
  name: "Downtown",
  longitude: 50.1,
  latitude: 60.1,
  featureType: "neighborhood",
  placeName: "Vancouver",
  regionName: "Pacific Region",
  countryName: "Exampleland",
  countryCode: "EX",
};

const downtownHarbor: Place = {
  name: "Downtown",
  longitude: 10.2,
  latitude: 20.2,
  featureType: "neighborhood",
  placeName: "Harbor City",
  ...coastContext,
};

const downtownHarborCity: Place = {
  name: "Downtown Harbor City",
  longitude: 10.25,
  latitude: 20.25,
  featureType: "neighborhood",
  placeName: "Harbor City",
  ...coastContext,
};

function retryAdapter(
  geocodePlace: MapboxAdapter["geocodePlace"],
): MapboxAdapter {
  return createMockAdapter(geocodePlace);
}

describe("lookupNamedPlace active-area retry", () => {
  it("retries downtown with the active municipality and resolves the local hit", async () => {
    const adapter = retryAdapter(async (query: string) => {
      if (query === "downtown") {
        return [downtownVancouver];
      }
      if (query === "downtown, Harbor City, Coast Region") {
        return [downtownHarbor];
      }
      return [];
    });

    await expect(
      lookupNamedPlace(
        adapter,
        "downtown",
        retryGpsFix,
        lookupContext("Harbor City"),
      ),
    ).resolves.toMatchObject({
      status: "resolved",
      place: downtownHarbor,
    });
    expect(adapter.geocodePlace).toHaveBeenCalledTimes(2);
    expect(adapter.geocodePlace).toHaveBeenNthCalledWith(
      1,
      "downtown",
      retryGpsFix,
    );
    expect(adapter.geocodePlace).toHaveBeenNthCalledWith(
      2,
      "downtown, Harbor City, Coast Region",
      retryGpsFix,
    );
  });

  it("asks between distinct local retry hits instead of the distant first-pass place", async () => {
    const adapter = retryAdapter(async (query: string) => {
      if (query === "downtown") {
        return [downtownVancouver];
      }
      if (query === "downtown, Harbor City, Coast Region") {
        return [downtownHarbor, downtownHarborCity];
      }
      return [];
    });

    const result = await lookupNamedPlace(
      adapter,
      "downtown",
      retryGpsFix,
      lookupContext("Harbor City"),
    );
    expect(result.status).toBe("clarification");
    if (result.status === "clarification") {
      expect(result.question).toBe('Which place did you mean for "downtown"?');
      expect(result.options.join(" ")).toContain("Downtown");
      expect(result.options.join(" ")).toContain("Downtown Harbor City");
      expect(result.options.join(" ")).not.toContain("Vancouver");
    }
    expect(adapter.geocodePlace).toHaveBeenCalledTimes(2);
  });

  it("keeps the first-pass clarification when the retry finds no local hits", async () => {
    const adapter = retryAdapter(async (query: string) => {
      if (query === "downtown, Harbor City, Coast Region") {
        return [downtownVancouver];
      }
      return [downtownVancouver];
    });

    const firstPassOnly = await lookupNamedPlace(
      retryAdapter(async () => [downtownVancouver]),
      "downtown",
      retryGpsFix,
      lookupContext("Harbor City"),
    );
    const result = await lookupNamedPlace(
      adapter,
      "downtown",
      retryGpsFix,
      lookupContext("Harbor City"),
    );
    expect(firstPassOnly.status).toBe("clarification");
    expect(result).toEqual(firstPassOnly);
    expect(adapter.geocodePlace).toHaveBeenCalledTimes(2);
    expect(adapter.geocodePlace).toHaveBeenNthCalledWith(
      2,
      "downtown, Harbor City, Coast Region",
      retryGpsFix,
    );
  });

  it("does not retry a qualified query or a first-pass local resolve", async () => {
    const qualifiedAdapter = retryAdapter(async () => [downtownVancouver]);
    await lookupNamedPlace(
      qualifiedAdapter,
      "Downtown, Vancouver",
      retryGpsFix,
      lookupContext("Harbor City"),
    );
    expect(qualifiedAdapter.geocodePlace).toHaveBeenCalledOnce();
    expect(qualifiedAdapter.geocodePlace).toHaveBeenCalledWith(
      "Downtown, Vancouver",
    );

    const localAdapter = retryAdapter(async () => [downtownHarbor]);
    await expect(
      lookupNamedPlace(
        localAdapter,
        "downtown",
        retryGpsFix,
        lookupContext("Harbor City"),
      ),
    ).resolves.toMatchObject({
      status: "resolved",
      place: downtownHarbor,
    });
    expect(localAdapter.geocodePlace).toHaveBeenCalledOnce();
    expect(localAdapter.geocodePlace).toHaveBeenCalledWith(
      "downtown",
      retryGpsFix,
    );
  });

  it("does not retry when the first call already found two local branches", async () => {
    const northBranch: Place = {
      name: "Harbor Cafe",
      longitude: 10.2,
      latitude: 20.2,
      featureType: "poi",
      fullAddress: "10 North Street, Harbor City, Coast Region, Exampleland",
      neighborhoodName: "North End",
      placeName: "Harbor City",
      ...coastContext,
    };
    const southBranch: Place = {
      name: "Harbor Cafe",
      longitude: 10.4,
      latitude: 20.4,
      featureType: "poi",
      fullAddress: "20 South Street, Harbor City, Coast Region, Exampleland",
      neighborhoodName: "South End",
      placeName: "Harbor City",
      ...coastContext,
    };
    const adapter = retryAdapter(async () => [northBranch, southBranch]);

    const result = await lookupNamedPlace(
      adapter,
      "Harbor Cafe",
      retryGpsFix,
      lookupContext("Harbor City"),
    );
    expect(result.status).toBe("clarification");
    if (result.status === "clarification") {
      expect(result.question).toBe(
        'Which place did you mean for "Harbor Cafe"?',
      );
      expect(result.options.join(" ")).toContain("North End");
      expect(result.options.join(" ")).toContain("South End");
    }
    expect(adapter.geocodePlace).toHaveBeenCalledOnce();
  });

  it("retries from existingPlaces without geocoding the original query again", async () => {
    const adapter = retryAdapter(async (query: string) => {
      if (query === "downtown, Harbor City, Coast Region") {
        return [downtownHarborCity];
      }
      return [downtownVancouver];
    });

    await expect(
      lookupNamedPlace(adapter, "downtown", retryGpsFix, {
        ...lookupContext("Harbor City"),
        existingPlaces: [downtownVancouver],
      }),
    ).resolves.toMatchObject({
      status: "resolved",
      place: downtownHarborCity,
    });
    expect(adapter.geocodePlace).toHaveBeenCalledOnce();
    expect(adapter.geocodePlace).toHaveBeenCalledWith(
      "downtown, Harbor City, Coast Region",
      retryGpsFix,
    );
    expect(adapter.geocodePlace).not.toHaveBeenCalledWith(
      "downtown",
      retryGpsFix,
    );
  });

  it("does not retry when the query already names the active municipality", async () => {
    const adapter = retryAdapter(async () => [downtownVancouver]);

    const result = await lookupNamedPlace(
      adapter,
      "downtown Harbor City",
      retryGpsFix,
      lookupContext("Harbor City"),
    );
    expect(result.status).toBe("clarification");
    expect(adapter.geocodePlace).toHaveBeenCalledOnce();
    expect(adapter.geocodePlace).toHaveBeenCalledWith(
      "downtown Harbor City",
      retryGpsFix,
    );
  });

  it("retries with only the municipality when regionName is absent", async () => {
    const adapter = retryAdapter(async (query: string) => {
      if (query === "downtown, Harbor City") {
        return [downtownHarbor];
      }
      return [downtownVancouver];
    });

    await expect(
      lookupNamedPlace(adapter, "downtown", retryGpsFix, {
        reverse: {
          remaining: () => 8,
          lookup: async () => ({ status: "ok" as const, area: null }),
        },
        activeArea: { municipality: "Harbor City" },
      }),
    ).resolves.toMatchObject({
      status: "resolved",
      place: downtownHarbor,
    });
    expect(adapter.geocodePlace).toHaveBeenNthCalledWith(
      2,
      "downtown, Harbor City",
      retryGpsFix,
    );
  });

  it("rejects a retry hit outside the active municipality, including an administrative feature", async () => {
    const millTownDowntown: Place = {
      name: "Downtown",
      longitude: 11.1,
      latitude: 21.1,
      featureType: "neighborhood",
      placeName: "Mill Town",
      ...coastContext,
    };
    const millTownAdmin: Place = {
      name: "Downtown",
      longitude: 11.2,
      latitude: 21.2,
      featureType: "place",
      placeName: "Mill Town",
      ...coastContext,
    };
    const neighborAdapter = retryAdapter(async (query: string) => {
      if (query === "downtown, Harbor City, Coast Region") {
        return [millTownDowntown];
      }
      return [downtownVancouver];
    });
    const adminAdapter = retryAdapter(async (query: string) => {
      if (query === "downtown, Harbor City, Coast Region") {
        return [millTownAdmin];
      }
      return [downtownVancouver];
    });

    const neighbor = await lookupNamedPlace(
      neighborAdapter,
      "downtown",
      retryGpsFix,
      lookupContext("Harbor City"),
    );
    const admin = await lookupNamedPlace(
      adminAdapter,
      "downtown",
      retryGpsFix,
      lookupContext("Harbor City"),
    );
    expect(neighbor.status).toBe("clarification");
    expect(admin.status).toBe("clarification");
    if (neighbor.status === "clarification") {
      expect(neighbor.question).toMatch(/^Please confirm the place/);
      expect(neighbor.options.join(" ")).toContain("Vancouver");
      expect(neighbor.options.join(" ")).not.toContain("Mill Town");
    }
    if (admin.status === "clarification") {
      expect(admin.question).toMatch(/^Please confirm the place/);
      expect(admin.options.join(" ")).toContain("Vancouver");
    }
    expect(neighborAdapter.geocodePlace).toHaveBeenCalledTimes(2);
    expect(adminAdapter.geocodePlace).toHaveBeenCalledTimes(2);
  });

  it("rejects a retry hit in the active municipality that is not regionally compatible", async () => {
    const otherRegionDowntown: Place = {
      name: "Downtown",
      longitude: 10.2,
      latitude: 20.2,
      featureType: "neighborhood",
      placeName: "Harbor City",
      regionName: "Other Region",
      countryName: "Exampleland",
      countryCode: "EX",
    };
    const adapter = retryAdapter(async (query: string) => {
      if (query === "downtown, Harbor City, Coast Region") {
        return [otherRegionDowntown];
      }
      return [downtownVancouver];
    });

    const result = await lookupNamedPlace(
      adapter,
      "downtown",
      retryGpsFix,
      lookupContext("Harbor City"),
    );
    expect(result.status).toBe("clarification");
    if (result.status === "clarification") {
      expect(result.question).toMatch(/^Please confirm the place/);
      expect(result.options.join(" ")).toContain("Vancouver");
      expect(result.options.join(" ")).not.toContain("Other Region");
    }
    expect(adapter.geocodePlace).toHaveBeenCalledTimes(2);
  });
});
