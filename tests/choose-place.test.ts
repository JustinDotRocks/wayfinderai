import { describe, expect, it } from "vitest";
import {
  choosePlace,
  type Place,
  type PlaceChoice,
} from "../server/src/maps/index.ts";
import { uniquePlaceLabels } from "../server/src/maps/choosePlace.ts";

const newfoundlandContext = {
  regionName: "Newfoundland and Labrador",
  regionCode: "NL",
  regionCodeFull: "CA-NL",
  countryName: "Canada",
  countryCode: "CA",
  placeName: "St. John's",
};

const californiaContext = {
  regionName: "California",
  regionCode: "CA",
  regionCodeFull: "US-CA",
  countryName: "United States",
  countryCode: "US",
};

const newYorkContext = {
  regionName: "New York",
  regionCode: "NY",
  regionCodeFull: "US-NY",
  countryName: "United States",
  countryCode: "US",
};

const conceptionBaySouthContext = {
  regionName: "Newfoundland and Labrador",
  regionCode: "NL",
  regionCodeFull: "CA-NL",
  countryName: "Canada",
  countryCode: "CA",
  placeName: "Conception Bay South",
};

const signalHillNl: Place = {
  name: "Signal Hill",
  longitude: -52.6814,
  latitude: 47.5707,
  fullAddress: "Signal Hill, St. John's, Newfoundland and Labrador, Canada",
  featureType: "poi",
  ...newfoundlandContext,
};

const signalHillCa: Place = {
  name: "Signal Hill",
  longitude: -118.167,
  latitude: 33.804,
  fullAddress: "Signal Hill, California, United States",
  featureType: "poi",
  ...californiaContext,
};

const signalHillNy: Place = {
  name: "Signal Hill",
  longitude: -73.99,
  latitude: 40.71,
  fullAddress: "Signal Hill, New York, United States",
  featureType: "poi",
  ...newYorkContext,
};

const downtownNamedCityNl: Place = {
  name: "Downtown St. John's",
  longitude: -52.711,
  latitude: 47.562,
  featureType: "neighborhood",
  ...newfoundlandContext,
};

const downtownCityNl: Place = {
  name: "St. John's",
  longitude: -52.7126,
  latitude: 47.5615,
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

const manuelsRiver: Place = {
  name: "Manuels River",
  longitude: -52.951,
  latitude: 47.527,
  featureType: "poi",
  ...conceptionBaySouthContext,
};

const manuelsRiverLinearPark: Place = {
  name: "Manuels River Linear Park",
  longitude: -52.946,
  latitude: 47.521,
  featureType: "poi",
  ...conceptionBaySouthContext,
};

const riversideAvenue: Place = {
  name: "Riverside Avenue",
  longitude: -66.06,
  latitude: 45.96,
  featureType: "street",
  regionName: "New Brunswick",
  regionCode: "NB",
  countryName: "Canada",
  countryCode: "CA",
  placeName: "Conception Bay South",
};

const canadaCountryOnly: Place = {
  name: "Signal Hill",
  longitude: -52.6814,
  latitude: 47.5707,
  featureType: "poi",
  countryName: "Canada",
  countryCode: "CA",
};

const museumWaterStreet: Place = {
  name: "The Rooms",
  longitude: -52.709,
  latitude: 47.567,
  fullAddress: "9 Bonaventure Avenue, St. John's, Newfoundland and Labrador, Canada",
};

const downtownChicago: Place = {
  name: "Downtown Chicago",
  longitude: -87.6298,
  latitude: 41.8781,
  featureType: "neighborhood",
  regionName: "Illinois",
  regionCode: "IL",
  regionCodeFull: "US-IL",
  countryName: "United States",
  countryCode: "US",
  placeName: "Chicago",
};

const milleniumPark: Place = {
  name: "Millennium Park",
  longitude: -87.6226,
  latitude: 41.8826,
  featureType: "poi",
  regionName: "Illinois",
  regionCode: "IL",
  countryName: "United States",
  countryCode: "US",
  placeName: "Chicago",
};

const downtownChicagoCafe: Place = {
  name: "Downtown Chicago Cafe",
  longitude: -87.63,
  latitude: 41.88,
  featureType: "poi",
  regionName: "Illinois",
  regionCode: "IL",
  countryName: "United States",
  countryCode: "US",
  placeName: "Chicago",
};

const dockStreetAddress: Place = {
  name: "12 Dock Street",
  longitude: -52.708,
  latitude: 47.568,
  featureType: "address",
  ...newfoundlandContext,
};

const dockStreetAddressAbbr: Place = {
  name: "12 Dock St",
  longitude: -52.708,
  latitude: 47.568,
  featureType: "address",
  ...newfoundlandContext,
};

const otherDockStreetAddress: Place = {
  name: "14 Dock Street",
  longitude: -52.707,
  latitude: 47.568,
  featureType: "address",
  ...newfoundlandContext,
};

function resolvedPlace(result: PlaceChoice): Place {
  expect(result.status).toBe("resolved");
  if (result.status !== "resolved") {
    throw new Error("Expected a resolved place");
  }
  return result.place;
}

function clarificationOf(result: PlaceChoice) {
  expect(result.status).toBe("clarification");
  if (result.status !== "clarification") {
    throw new Error("Expected clarification");
  }
  expect(result.question.trim()).not.toBe("");
  expect(result.options.length).toBeGreaterThan(0);
  expect(result.options.every((option) => option.trim() !== "")).toBe(true);
  expect(JSON.stringify(result)).not.toMatch(/latitude|longitude/i);
  return result;
}

describe("choosePlace", () => {
  it("resolves one exact landmark match", () => {
    expect(resolvedPlace(choosePlace("Signal Hill", [signalHillNl]))).toEqual(
      signalHillNl,
    );
  });

  it("clarifies two same-name landmarks in different cities without using proximity", () => {
    const result = clarificationOf(
      choosePlace("Signal Hill", [signalHillCa, signalHillNl]),
    );
    expect(result.options.join(" ")).toContain("Signal Hill");
    expect(result.options.some((option) => option.includes("California"))).toBe(
      true,
    );
    expect(
      result.options.some((option) =>
        option.includes("Newfoundland and Labrador"),
      ),
    ).toBe(true);
  });

  it("matches NL to Mapbox region_code NL", () => {
    expect(
      resolvedPlace(choosePlace("Signal Hill, NL", [signalHillCa, signalHillNl])),
    ).toEqual(signalHillNl);
  });

  it("matches NL from region_code_full CA-NL", () => {
    const regionFullOnly: Place = {
      name: "Signal Hill",
      longitude: -52.6814,
      latitude: 47.5707,
      featureType: "poi",
      regionCodeFull: "CA-NL",
    };
    expect(
      resolvedPlace(choosePlace("Signal Hill, NL", [signalHillCa, regionFullOnly])),
    ).toEqual(regionFullOnly);
  });

  it("keeps the Newfoundland candidate for Signal Hill, N.L.", () => {
    expect(
      resolvedPlace(
        choosePlace("Signal Hill, N.L.", [signalHillCa, signalHillNl]),
      ),
    ).toEqual(signalHillNl);
  });

  it("does not keep a California candidate for Signal Hill, N.Y. when New York is present", () => {
    expect(
      resolvedPlace(
        choosePlace("Signal Hill, N.Y.", [signalHillCa, signalHillNy]),
      ),
    ).toEqual(signalHillNy);
  });

  it("clarifies when CA matches both a California region and a Canada country", () => {
    clarificationOf(
      choosePlace("Signal Hill, CA", [
        signalHillNl,
        canadaCountryOnly,
        signalHillCa,
      ]),
    );
  });

  it("matches CA to Canada country_code when no remaining candidate has region_code CA", () => {
    expect(
      resolvedPlace(
        choosePlace("Signal Hill, CA", [signalHillNy, canadaCountryOnly]),
      ),
    ).toEqual(canadaCountryOnly);
  });

  it("lets Signal Hill, California resolve from the typed region", () => {
    expect(
      resolvedPlace(
        choosePlace("Signal Hill, California", [signalHillNl, signalHillCa]),
      ),
    ).toEqual(signalHillCa);
  });

  it("normalizes St. John's, St Johns, and Saint Johns the same way", () => {
    const candidates = [downtownCityNl];
    expect(resolvedPlace(choosePlace("St. John's, NL", candidates))).toEqual(
      downtownCityNl,
    );
    expect(resolvedPlace(choosePlace("St Johns, NL", candidates))).toEqual(
      downtownCityNl,
    );
    expect(resolvedPlace(choosePlace("Saint Johns, NL", candidates))).toEqual(
      downtownCityNl,
    );
  });

  it("rejects The Rooms for museum on Water Street", () => {
    clarificationOf(choosePlace("museum on Water Street", [museumWaterStreet]));
  });

  it("keeps missing comparable metadata eligible for later reverse verification", async () => {
    const { qualifierStatus } = await import(
      "../server/src/maps/choosePlace.ts"
    );
    const namelessRegion: Place = {
      name: "Signal Hill",
      longitude: -118.167,
      latitude: 33.804,
      regionName: "California",
    };
    expect(qualifierStatus(namelessRegion, "ca")).toBe("missing");
  });

  it("drops a candidate with missing context when a required qualifier is present", () => {
    const namelessRegion: Place = {
      name: "Signal Hill",
      longitude: -118.167,
      latitude: 33.804,
      fullAddress: "Signal Hill, California, United States",
    };
    clarificationOf(choosePlace("Signal Hill, California", [namelessRegion]));
  });

  it("does not match NL from a fullAddress expansion when region_code is missing", () => {
    const addressOnly: Place = {
      name: "Signal Hill",
      longitude: -52.6814,
      latitude: 47.5707,
      fullAddress: "Signal Hill, St. John's, Newfoundland and Labrador, Canada",
    };
    clarificationOf(choosePlace("Signal Hill, NL", [addressOnly]));
  });

  it("does not accept a partial-only longer Manuels River name and rejects Riverside Avenue", () => {
    const result = clarificationOf(
      choosePlace(
        "Manuels River, Conception Bay South, Newfoundland and Labrador",
        [riversideAvenue, manuelsRiverLinearPark],
      ),
    );
    expect(result.options).toContain(
      "Manuels River Linear Park, Conception Bay South, Newfoundland and Labrador",
    );
    expect(result.options.join(" ")).not.toContain("Riverside Avenue");
  });

  it("uses an exact Manuels River match even when a partial longer name is also returned", () => {
    expect(
      resolvedPlace(
        choosePlace(
          "Manuels River, Conception Bay South, Newfoundland and Labrador",
          [riversideAvenue, manuelsRiverLinearPark, manuelsRiver],
        ),
      ),
    ).toEqual(manuelsRiver);
  });

  it("matches a neighborhood named Downtown for a bare downtown query", () => {
    expect(resolvedPlace(choosePlace("downtown", [downtownNeighborhoodNl]))).toEqual(
      downtownNeighborhoodNl,
    );
  });

  it("does not match Saint Johns Street, St. John's Airport, or Signal Hill for downtown St. John's", () => {
    clarificationOf(choosePlace("downtown St. John's", [saintJohnsStreet]));
    clarificationOf(choosePlace("downtown St. John's", [stJohnsAirport]));
    clarificationOf(choosePlace("downtown St. John's", [signalHillNl]));
    clarificationOf(choosePlace("downtown St. John's", [downtownCityNl]));
    clarificationOf(choosePlace("downtown St. John's", [downtownNeighborhoodNl]));
  });

  it("matches a hit named Downtown St. John's", () => {
    expect(
      resolvedPlace(choosePlace("downtown St. John's", [downtownNamedCityNl])),
    ).toEqual(downtownNamedCityNl);
  });

  it("clarifies a requested area whose only hit is a business containing that area", () => {
    const result = clarificationOf(
      choosePlace("Downtown Chicago", [downtownChicagoCafe]),
    );
    expect(result.options.join(" ")).toContain("Downtown Chicago Cafe");
  });

  it("clarifies a requested landmark whose only hit is a differently named related attraction", () => {
    clarificationOf(choosePlace("Cloud Gate", [milleniumPark]));
  });

  it("resolves a downtown neighborhood query in a city other than St. John's", () => {
    expect(
      resolvedPlace(choosePlace("Downtown Chicago, Illinois", [downtownChicago])),
    ).toEqual(downtownChicago);
  });

  it("matches a comma region segment from districtName", () => {
    const districtOnly: Place = {
      name: "Manuels River",
      longitude: -52.948,
      latitude: 47.527,
      featureType: "poi",
      districtName: "Conception Bay South",
      regionName: "Newfoundland and Labrador",
    };
    expect(
      resolvedPlace(
        choosePlace(
          "Manuels River, Conception Bay South, Newfoundland and Labrador",
          [districtOnly],
        ),
      ),
    ).toEqual(districtOnly);
  });

  it("does not match region words from place_formatted stored as fullAddress", () => {
    const formattedOnly: Place = {
      name: "Manuels River",
      longitude: -52.948,
      latitude: 47.527,
      featureType: "poi",
      fullAddress: "Conception Bay South, Newfoundland and Labrador, Canada",
    };
    clarificationOf(
      choosePlace(
        "Manuels River, Conception Bay South, Newfoundland and Labrador",
        [formattedOnly],
      ),
    );
  });

  it("matches abbreviated and expanded street suffixes in both directions", () => {
    expect(
      resolvedPlace(
        choosePlace("12 Dock St, St. John's, NL", [dockStreetAddress]),
      ),
    ).toEqual(dockStreetAddress);
    expect(
      resolvedPlace(
        choosePlace("12 Dock Street, St. John's, NL", [dockStreetAddressAbbr]),
      ),
    ).toEqual(dockStreetAddressAbbr);

    const suffixPairs: Array<[string, string]> = [
      ["Rd", "Road"],
      ["Ave", "Avenue"],
      ["Blvd", "Boulevard"],
      ["Dr", "Drive"],
      ["Ln", "Lane"],
      ["Hwy", "Highway"],
    ];
    for (const [abbreviated, expanded] of suffixPairs) {
      const expandedHit: Place = {
        name: `12 Dock ${expanded}`,
        longitude: -52.708,
        latitude: 47.568,
        featureType: "address",
        ...newfoundlandContext,
      };
      const abbreviatedHit: Place = {
        ...expandedHit,
        name: `12 Dock ${abbreviated}`,
      };
      expect(
        resolvedPlace(
          choosePlace(`12 Dock ${abbreviated}, St. John's, NL`, [expandedHit]),
        ),
      ).toEqual(expandedHit);
      expect(
        resolvedPlace(
          choosePlace(`12 Dock ${expanded}, St. John's, NL`, [abbreviatedHit]),
        ),
      ).toEqual(abbreviatedHit);
    }
  });

  it("rejects a street address with a different house number", () => {
    clarificationOf(
      choosePlace("12 Dock St, St. John's, NL", [otherDockStreetAddress]),
    );
  });

  it("does not let a hit borrow a sibling's region metadata", () => {
    const missingRegion: Place = {
      name: "Manuels River",
      longitude: -52.951,
      latitude: 47.527,
      featureType: "poi",
      countryName: "Canada",
      placeName: "Conception Bay South",
    };
    const siblingWithRegion: Place = {
      name: "Manuels",
      longitude: -52.944,
      latitude: 47.521,
      featureType: "neighborhood",
      ...conceptionBaySouthContext,
    };
    clarificationOf(
      choosePlace(
        "Manuels River, Conception Bay South, Newfoundland and Labrador",
        [missingRegion, siblingWithRegion],
      ),
    );
  });

  it("collapses two hits that share a Mapbox feature id", () => {
    const first: Place = { ...signalHillNl, mapboxId: "poi.signal-hill" };
    const duplicate: Place = {
      ...signalHillNl,
      name: "Signal Hill",
      mapboxId: "poi.signal-hill",
      longitude: -52.68,
      latitude: 47.57,
    };
    expect(resolvedPlace(choosePlace("Signal Hill", [first, duplicate]))).toEqual(
      first,
    );
  });

  it("collapses overlapping same-municipality landmark hits even when Mapbox ids differ", () => {
    const first: Place = { ...signalHillNl, mapboxId: "poi.one" };
    const overlapping: Place = {
      ...signalHillNl,
      name: "SIGNAL HILL",
      mapboxId: "poi.two",
      longitude: -52.6815,
      latitude: 47.5708,
    };
    expect(
      resolvedPlace(choosePlace("Signal Hill", [first, overlapping])),
    ).toEqual(first);
  });

  it("collapses two hits with no feature id when name, municipality, and region match", () => {
    const duplicate: Place = { ...signalHillNl };
    expect(
      resolvedPlace(choosePlace("Signal Hill", [signalHillNl, duplicate])),
    ).toEqual(signalHillNl);

    const nearby: Place = {
      ...signalHillNl,
      longitude: -52.6815,
    };
    expect(
      resolvedPlace(choosePlace("Signal Hill", [signalHillNl, nearby])),
    ).toEqual(signalHillNl);
  });

  it("collapses a mixed-id pair for the same landmark in one municipality", () => {
    const withId: Place = { ...signalHillNl, mapboxId: "poi.signal-hill" };
    const withoutId: Place = { ...signalHillNl };
    expect(
      resolvedPlace(choosePlace("Signal Hill", [withId, withoutId])),
    ).toEqual(withId);
  });

  it("keeps same-name hits in different municipalities separate", () => {
    const millTownHill: Place = {
      ...signalHillNl,
      placeName: "Conception Bay South",
      longitude: -52.95,
      latitude: 47.52,
      mapboxId: "poi.signal-hill-cbs",
    };
    const result = clarificationOf(
      choosePlace("Signal Hill", [
        { ...signalHillNl, mapboxId: "poi.signal-hill-stjohns" },
        millTownHill,
      ]),
    );
    expect(result.options).toHaveLength(2);
    expect(result.options.some((option) => option.includes("St. John's"))).toBe(
      true,
    );
    expect(
      result.options.some((option) => option.includes("Conception Bay South")),
    ).toBe(true);
  });

  it("does not treat clarification labels that differ only by capitalization as distinct options", () => {
    const titled: Place = {
      name: "Signal Hill",
      longitude: -52.6814,
      latitude: 47.5707,
      featureType: "poi",
      mapboxId: "poi.one",
    };
    const shouted: Place = {
      ...titled,
      name: "SIGNAL HILL",
      mapboxId: "poi.two",
    };
    expect(uniquePlaceLabels([titled, shouted])).toBeUndefined();
    const result = clarificationOf(choosePlace("Signal Hill", [titled, shouted]));
    expect(result.question.toLowerCase()).toContain("specific");
    expect(result.options).toEqual(["I will type the place name"]);
  });

  it("does not treat 12-14 Main St as 1214 Main Street", () => {
    const concatenated: Place = {
      name: "1214 Main Street",
      longitude: -52.7,
      latitude: 47.56,
      featureType: "address",
      ...newfoundlandContext,
    };
    clarificationOf(choosePlace("12-14 Main St", [concatenated]));
  });

  it("does not treat 2-123 Main St as 2123 Main Street", () => {
    const concatenated: Place = {
      name: "2123 Main Street",
      longitude: -52.7,
      latitude: 47.56,
      featureType: "address",
      ...newfoundlandContext,
    };
    clarificationOf(choosePlace("2-123 Main St", [concatenated]));
  });

  it("still matches a ranged house number after street suffix folding", () => {
    const ranged: Place = {
      name: "12-14 Main Street",
      longitude: -52.7,
      latitude: 47.56,
      featureType: "address",
      ...newfoundlandContext,
    };
    expect(resolvedPlace(choosePlace("12-14 Main St", [ranged]))).toEqual(ranged);
  });

  it("does not accept South Portland for Central Cafe, Portland, Maine", () => {
    const southPortland: Place = {
      name: "Central Cafe",
      longitude: -70.29,
      latitude: 43.64,
      featureType: "poi",
      regionName: "Maine",
      regionCode: "ME",
      regionCodeFull: "US-ME",
      countryName: "United States",
      countryCode: "US",
      placeName: "South Portland",
    };
    clarificationOf(
      choosePlace("Central Cafe, Portland, Maine", [southPortland]),
    );
  });

  it("does not accept New York for Central Cafe, York", () => {
    const newYorkCafe: Place = {
      name: "Central Cafe",
      longitude: -73.99,
      latitude: 40.71,
      featureType: "poi",
      regionName: "New York",
      regionCode: "NY",
      regionCodeFull: "US-NY",
      countryName: "United States",
      countryCode: "US",
      placeName: "New York",
    };
    clarificationOf(choosePlace("Central Cafe, York", [newYorkCafe]));
  });

  it("does not accept a compound-region component as geographic identity", () => {
    clarificationOf(choosePlace("Signal Hill, Newfoundland", [signalHillNl]));
    clarificationOf(choosePlace("Signal Hill, Labrador", [signalHillNl]));
  });

  it("matches the full compound region name", () => {
    expect(
      resolvedPlace(
        choosePlace("Signal Hill, Newfoundland and Labrador", [signalHillNl]),
      ),
    ).toEqual(signalHillNl);
  });

  it("accepts a compound-region component when another structured field matches it", () => {
    const newfoundlandLocality: Place = {
      ...signalHillNl,
      localityName: "Newfoundland",
    };
    expect(
      resolvedPlace(
        choosePlace("Signal Hill, Newfoundland", [newfoundlandLocality]),
      ),
    ).toEqual(newfoundlandLocality);
  });

  it("distinguishes same-name businesses in the same city with neighborhood or address", () => {
    const waterStreet: Place = {
      name: "Central Cafe",
      longitude: -52.708,
      latitude: 47.568,
      featureType: "poi",
      neighborhoodName: "Downtown",
      fullAddress: "12 Water Street, St. John's, Newfoundland and Labrador, Canada",
      mapboxId: "poi.central-cafe-water",
      ...newfoundlandContext,
    };
    const duckworth: Place = {
      name: "Central Cafe",
      longitude: -52.71,
      latitude: 47.567,
      featureType: "poi",
      neighborhoodName: "Georgestown",
      fullAddress: "40 Duckworth Street, St. John's, Newfoundland and Labrador, Canada",
      mapboxId: "poi.central-cafe-duckworth",
      ...newfoundlandContext,
    };
    const result = clarificationOf(choosePlace("Central Cafe", [waterStreet, duckworth]));
    expect(result.options).toHaveLength(2);
    expect(result.options.some((option) => option.includes("Downtown"))).toBe(true);
    expect(result.options.some((option) => option.includes("Georgestown"))).toBe(
      true,
    );
    expect(JSON.stringify(result)).not.toMatch(/poi\.central-cafe|mapbox/i);
  });

  it("does not treat 12-14 Main Street as 1214 Main Street when featureType is poi", () => {
    const concatenated: Place = {
      name: "1214 Main Street",
      longitude: -52.7,
      latitude: 47.56,
      featureType: "poi",
      ...newfoundlandContext,
    };
    clarificationOf(choosePlace("12-14 Main Street", [concatenated]));
  });

  it("does not treat 12-14 Main Street as 1214 Main Street when featureType is missing", () => {
    const concatenated: Place = {
      name: "1214 Main Street",
      longitude: -52.7,
      latitude: 47.56,
      ...newfoundlandContext,
    };
    clarificationOf(choosePlace("12-14 Main Street", [concatenated]));
  });

  it("does not treat 2/123 Main Street as 2123 Main Street when featureType is poi or missing", () => {
    const poiHit: Place = {
      name: "2123 Main Street",
      longitude: -52.7,
      latitude: 47.56,
      featureType: "poi",
      ...newfoundlandContext,
    };
    const untypedHit: Place = {
      name: "2123 Main Street",
      longitude: -52.71,
      latitude: 47.561,
      ...newfoundlandContext,
    };
    clarificationOf(choosePlace("2/123 Main Street", [poiHit]));
    clarificationOf(choosePlace("2/123 Main Street", [untypedHit]));
  });

  it("still matches abbreviated ranged addresses when featureType is missing", () => {
    const ranged: Place = {
      name: "12-14 Main Street",
      longitude: -52.7,
      latitude: 47.56,
      ...newfoundlandContext,
    };
    expect(resolvedPlace(choosePlace("12-14 Main St", [ranged]))).toEqual(ranged);
  });

  it("does not accept New York for Central Cafe, New", () => {
    const newYorkCafe: Place = {
      name: "Central Cafe",
      longitude: -73.99,
      latitude: 40.71,
      featureType: "poi",
      regionName: "New York",
      regionCode: "NY",
      regionCodeFull: "US-NY",
      countryName: "United States",
      countryCode: "US",
      placeName: "New York",
    };
    clarificationOf(choosePlace("Central Cafe, New", [newYorkCafe]));
  });

  it("matches a full regionCodeFull such as US-ME and CA-NL", () => {
    const maineCafe: Place = {
      name: "Central Cafe",
      longitude: -70.25,
      latitude: 43.66,
      featureType: "poi",
      regionCodeFull: "US-ME",
    };
    const newfoundlandHill: Place = {
      name: "Signal Hill",
      longitude: -52.6814,
      latitude: 47.5707,
      featureType: "poi",
      regionCodeFull: "CA-NL",
    };
    expect(resolvedPlace(choosePlace("Central Cafe, US-ME", [maineCafe]))).toEqual(
      maineCafe,
    );
    expect(
      resolvedPlace(choosePlace("Signal Hill, CA-NL", [newfoundlandHill])),
    ).toEqual(newfoundlandHill);
  });

  it("collapses a locality-only same-name pair with no street address in one municipality", () => {
    const eastLocality: Place = {
      name: "Central Cafe",
      longitude: -52.708,
      latitude: 47.568,
      featureType: "poi",
      localityName: "Quidi Vidi",
      mapboxId: "poi.central-cafe-quidi",
      ...newfoundlandContext,
    };
    const westLocality: Place = {
      name: "Central Cafe",
      longitude: -52.71,
      latitude: 47.567,
      featureType: "poi",
      localityName: "Georgestown",
      mapboxId: "poi.central-cafe-georgetown",
      ...newfoundlandContext,
    };
    expect(
      resolvedPlace(choosePlace("Central Cafe", [eastLocality, westLocality])),
    ).toEqual(eastLocality);
  });

  it("collapses indistinguishable same-name results with no street address", () => {
    const left: Place = {
      name: "Central Cafe",
      longitude: -52.708,
      latitude: 47.568,
      featureType: "poi",
      mapboxId: "poi.one",
      ...newfoundlandContext,
    };
    const right: Place = {
      name: "Central Cafe",
      longitude: -52.71,
      latitude: 47.567,
      featureType: "poi",
      mapboxId: "poi.two",
      ...newfoundlandContext,
    };
    expect(resolvedPlace(choosePlace("Central Cafe", [left, right]))).toEqual(
      left,
    );
  });

  it("keeps same-name businesses with different street addresses as two clarification options", () => {
    const waterStreet: Place = {
      name: "Central Cafe",
      longitude: -52.708,
      latitude: 47.568,
      featureType: "poi",
      fullAddress: "12 Water Street, St. John's, Newfoundland and Labrador, Canada",
      mapboxId: "poi.central-cafe-water",
      ...newfoundlandContext,
    };
    const duckworth: Place = {
      name: "Central Cafe",
      longitude: -52.71,
      latitude: 47.567,
      featureType: "poi",
      fullAddress: "40 Duckworth Street, St. John's, Newfoundland and Labrador, Canada",
      mapboxId: "poi.central-cafe-duckworth",
      ...newfoundlandContext,
    };
    const result = clarificationOf(
      choosePlace("Central Cafe", [waterStreet, duckworth]),
    );
    expect(result.options).toHaveLength(2);
    expect(result.options.some((option) => option.includes("12 Water Street"))).toBe(
      true,
    );
    expect(
      result.options.some((option) => option.includes("40 Duckworth Street")),
    ).toBe(true);
  });

  it("keeps digit-leading same-name POIs with different street addresses separate", () => {
    const waterStreet: Place = {
      name: "7-Eleven",
      longitude: -52.708,
      latitude: 47.568,
      featureType: "poi",
      fullAddress: "12 Water Street, St. John's, Newfoundland and Labrador, Canada",
      mapboxId: "poi.seven-eleven-water",
      ...newfoundlandContext,
    };
    const duckworth: Place = {
      name: "7-Eleven",
      longitude: -52.71,
      latitude: 47.567,
      featureType: "poi",
      fullAddress: "40 Duckworth Street, St. John's, Newfoundland and Labrador, Canada",
      mapboxId: "poi.seven-eleven-duckworth",
      ...newfoundlandContext,
    };
    const result = clarificationOf(
      choosePlace("7-Eleven", [waterStreet, duckworth]),
    );
    expect(result.options).toHaveLength(2);
    expect(result.options.some((option) => option.includes("12 Water Street"))).toBe(
      true,
    );
    expect(
      result.options.some((option) => option.includes("40 Duckworth Street")),
    ).toBe(true);
  });

  it("collapses mixed landmark, street, and addressed POI hits for the same place in one municipality", () => {
    const landmark: Place = {
      name: "Signal Hill",
      longitude: -52.6814,
      latitude: 47.5707,
      featureType: "poi",
      fullAddress: "Signal Hill, St. John's, Newfoundland and Labrador, Canada",
      mapboxId: "poi.signal-hill-landmark",
      ...newfoundlandContext,
    };
    const street: Place = {
      name: "Signal Hill",
      longitude: -52.6816,
      latitude: 47.5709,
      featureType: "street",
      fullAddress: "Signal Hill, St. John's, Newfoundland and Labrador, Canada",
      mapboxId: "street.signal-hill",
      ...newfoundlandContext,
    };
    const addressed: Place = {
      name: "Signal Hill",
      longitude: -52.6815,
      latitude: 47.5708,
      featureType: "poi",
      fullAddress:
        "230 Signal Hill Road, St. John's, Newfoundland and Labrador, Canada",
      mapboxId: "poi.signal-hill-address",
      ...newfoundlandContext,
    };
    expect(
      resolvedPlace(choosePlace("Signal Hill", [landmark, street, addressed])),
    ).toEqual(landmark);
  });

  it("asks for two Central Cafe branches when an unaddressed hit is mixed with two numbered addresses", () => {
    const unaddressed: Place = {
      name: "Central Cafe",
      longitude: -52.709,
      latitude: 47.568,
      featureType: "poi",
      fullAddress: "Central Cafe, St. John's, Newfoundland and Labrador, Canada",
      mapboxId: "poi.central-cafe-plain",
      ...newfoundlandContext,
    };
    const waterStreet: Place = {
      name: "Central Cafe",
      longitude: -52.708,
      latitude: 47.568,
      featureType: "poi",
      fullAddress: "12 Water Street, St. John's, Newfoundland and Labrador, Canada",
      mapboxId: "poi.central-cafe-water",
      ...newfoundlandContext,
    };
    const duckworth: Place = {
      name: "Central Cafe",
      longitude: -52.71,
      latitude: 47.567,
      featureType: "poi",
      fullAddress: "40 Duckworth Street, St. John's, Newfoundland and Labrador, Canada",
      mapboxId: "poi.central-cafe-duckworth",
      ...newfoundlandContext,
    };

    for (const hits of [
      [unaddressed, waterStreet, duckworth],
      [waterStreet, duckworth, unaddressed],
    ]) {
      const result = clarificationOf(choosePlace("Central Cafe", hits));
      expect(result.options).toHaveLength(2);
      expect(
        result.options.some((option) => option.includes("12 Water Street")),
      ).toBe(true);
      expect(
        result.options.some((option) => option.includes("40 Duckworth Street")),
      ).toBe(true);
    }
  });

  it("keeps untyped same-name hits with different numbered full addresses separate", () => {
    const waterStreet: Place = {
      name: "Central Cafe",
      longitude: -52.708,
      latitude: 47.568,
      fullAddress: "12 Water Street, St. John's, Newfoundland and Labrador, Canada",
      mapboxId: "poi.central-cafe-water",
      ...newfoundlandContext,
    };
    const duckworth: Place = {
      name: "Central Cafe",
      longitude: -52.71,
      latitude: 47.567,
      fullAddress: "40 Duckworth Street, St. John's, Newfoundland and Labrador, Canada",
      mapboxId: "poi.central-cafe-duckworth",
      ...newfoundlandContext,
    };
    const result = clarificationOf(
      choosePlace("Central Cafe", [waterStreet, duckworth]),
    );
    expect(result.options).toHaveLength(2);
    expect(result.options.some((option) => option.includes("12 Water Street"))).toBe(
      true,
    );
    expect(
      result.options.some((option) => option.includes("40 Duckworth Street")),
    ).toBe(true);
  });

  it("treats a leading the as optional in both directions", () => {
    const harborMall: Place = {
      name: "Harbor Mall",
      longitude: 10.2,
      latitude: 20.2,
      featureType: "poi",
      placeName: "Harbor City",
    };
    const theHarborMall: Place = {
      ...harborMall,
      name: "The Harbor Mall",
    };
    expect(resolvedPlace(choosePlace("the Harbor Mall", [harborMall]))).toEqual(
      harborMall,
    );
    expect(resolvedPlace(choosePlace("Harbor Mall", [theHarborMall]))).toEqual(
      theHarborMall,
    );
    expect(
      resolvedPlace(
        choosePlace("the Harbor Mall, Harbor City", [
          { ...harborMall, placeName: "Harbor City" },
        ]),
      ),
    ).toEqual({ ...harborMall, placeName: "Harbor City" });
  });

  it("still matches names that start with The with or without the", () => {
    const theRooms: Place = {
      name: "The Rooms",
      longitude: 10.2,
      latitude: 20.2,
      featureType: "poi",
    };
    const rooms: Place = { ...theRooms, name: "Rooms" };
    const theBattery: Place = {
      name: "The Battery",
      longitude: 10.3,
      latitude: 20.3,
      featureType: "poi",
    };
    const battery: Place = { ...theBattery, name: "Battery" };
    expect(resolvedPlace(choosePlace("The Rooms", [theRooms]))).toEqual(theRooms);
    expect(resolvedPlace(choosePlace("Rooms", [theRooms]))).toEqual(theRooms);
    expect(resolvedPlace(choosePlace("The Rooms", [rooms]))).toEqual(rooms);
    expect(resolvedPlace(choosePlace("The Battery", [theBattery]))).toEqual(
      theBattery,
    );
    expect(resolvedPlace(choosePlace("Battery", [theBattery]))).toEqual(
      theBattery,
    );
    expect(resolvedPlace(choosePlace("The Battery", [battery]))).toEqual(battery);
  });

  it("does not match a bare the query", () => {
    const theRooms: Place = {
      name: "The Rooms",
      longitude: 10.2,
      latitude: 20.2,
      featureType: "poi",
    };
    clarificationOf(choosePlace("the", [theRooms]));
    clarificationOf(choosePlace("The", [{ ...theRooms, name: "The" }]));
  });

  it("keeps street identity matching for 12 Dock St unchanged", () => {
    expect(
      resolvedPlace(
        choosePlace("12 Dock St, St. John's, NL", [dockStreetAddress]),
      ),
    ).toEqual(dockStreetAddress);
    clarificationOf(
      choosePlace("the 12 Dock St, St. John's, NL", [dockStreetAddress]),
    );
  });
});
