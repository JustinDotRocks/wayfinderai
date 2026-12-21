import { describe, expect, it } from "vitest";
import { choosePlace, type Place } from "../server/src/maps/index.ts";

const stJohnsProximity = { longitude: -52.7126, latitude: 47.5615 };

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
  ...newfoundlandContext,
};

const signalHillCa: Place = {
  name: "Signal Hill",
  longitude: -118.167,
  latitude: 33.804,
  fullAddress: "Signal Hill, California, United States",
  ...californiaContext,
};

const signalHillNy: Place = {
  name: "Signal Hill",
  longitude: -73.99,
  latitude: 40.71,
  fullAddress: "Signal Hill, New York, United States",
  ...newYorkContext,
};

const saintJohnsPlaceNy: Place = {
  name: "Saint Johns Place",
  longitude: -73.95,
  latitude: 40.67,
  fullAddress: "Saint Johns Place, New York, United States",
  ...newYorkContext,
};

const downtownStJohnsNl: Place = {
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

const downtownNamedCityNl: Place = {
  name: "Downtown St. John's",
  longitude: -52.711,
  latitude: 47.562,
  featureType: "neighborhood",
  ...newfoundlandContext,
};

const downtownPoi: Place = {
  name: "Downtown",
  longitude: -52.71,
  latitude: 47.56,
  featureType: "poi",
  ...newfoundlandContext,
};

const downtownStreet: Place = {
  name: "Downtown",
  longitude: -52.709,
  latitude: 47.559,
  featureType: "street",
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

const signalHillPoi: Place = {
  ...signalHillNl,
  featureType: "poi",
};

const distantDowntown: Place = {
  name: "Downtown",
  longitude: -84.55,
  latitude: 43.0,
  featureType: "neighborhood",
  regionName: "Michigan",
  regionCode: "MI",
  regionCodeFull: "US-MI",
  countryName: "United States",
  countryCode: "US",
  placeName: "St. Johns",
};

const manuelsRiverPoi: Place = {
  name: "Manuels River Hibernia Interpretation Centre",
  longitude: -52.948,
  latitude: 47.527,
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
  fullAddress: "Signal Hill, Canada",
  countryName: "Canada",
  countryCode: "CA",
};

const museumWaterStreet: Place = {
  name: "The Rooms",
  longitude: -52.709,
  latitude: 47.567,
  fullAddress: "9 Bonaventure Avenue, St. John's, Newfoundland and Labrador, Canada",
};

const newYorkCityProximity = { longitude: -74.006, latitude: 40.7128 };

const downtownAlbanyNy: Place = {
  name: "Downtown",
  longitude: -73.7562,
  latitude: 42.6526,
  featureType: "neighborhood",
  regionName: "New York",
  regionCode: "NY",
  regionCodeFull: "US-NY",
  countryName: "United States",
  countryCode: "US",
  placeName: "Albany",
};

const downtownWhitePlainsNy: Place = {
  name: "Downtown",
  longitude: -73.7629,
  latitude: 41.034,
  featureType: "neighborhood",
  regionName: "New York",
  regionCode: "NY",
  regionCodeFull: "US-NY",
  countryName: "United States",
  countryCode: "US",
  placeName: "White Plains",
};

const newYorkCityPlace: Place = {
  name: "New York",
  longitude: -74.006,
  latitude: 40.7128,
  featureType: "place",
  regionName: "New York",
  regionCode: "NY",
  regionCodeFull: "US-NY",
  countryName: "United States",
  countryCode: "US",
  placeName: "New York",
};

const downtownNewYorkNeighborhood: Place = {
  name: "Downtown",
  longitude: -74.009,
  latitude: 40.713,
  featureType: "neighborhood",
  regionName: "New York",
  regionCode: "NY",
  regionCodeFull: "US-NY",
  countryName: "United States",
  countryCode: "US",
  placeName: "New York",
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

describe("choosePlace", () => {
  it("chooses Newfoundland Signal Hill when St. John's proximity is set", () => {
    expect(
      choosePlace("Signal Hill", [signalHillCa, signalHillNl], stJohnsProximity),
    ).toEqual(signalHillNl);
  });

  it("chooses the Newfoundland candidate for downtown St. John's, NL", () => {
    expect(
      choosePlace("downtown St. John's, NL", [
        saintJohnsPlaceNy,
        downtownStJohnsNl,
      ]),
    ).toEqual(downtownStJohnsNl);
  });

  it("keeps a Newfoundland and Labrador candidate for downtown St. John's, NL", () => {
    expect(
      choosePlace("downtown St. John's, NL", [downtownStJohnsNl]),
    ).toEqual(downtownStJohnsNl);
  });

  it("matches NL to Mapbox region_code NL", () => {
    expect(choosePlace("Signal Hill, NL", [signalHillCa, signalHillNl])).toEqual(
      signalHillNl,
    );
  });

  it("matches NL from region_code_full CA-NL", () => {
    const regionFullOnly: Place = {
      name: "Signal Hill",
      longitude: -52.6814,
      latitude: 47.5707,
      regionCodeFull: "CA-NL",
    };
    expect(choosePlace("Signal Hill, NL", [signalHillCa, regionFullOnly])).toEqual(
      regionFullOnly,
    );
  });

  it("keeps the Newfoundland candidate for Signal Hill, N.L.", () => {
    expect(
      choosePlace("Signal Hill, N.L.", [signalHillCa, signalHillNl]),
    ).toEqual(signalHillNl);
  });

  it("does not keep a California candidate for Signal Hill, N.Y. when New York is present", () => {
    expect(
      choosePlace("Signal Hill, N.Y.", [signalHillCa, signalHillNy]),
    ).toEqual(signalHillNy);
  });

  it("matches CA to California region_code before Canada country_code", () => {
    expect(
      choosePlace("Signal Hill, CA", [
        signalHillNl,
        canadaCountryOnly,
        signalHillCa,
      ]),
    ).toEqual(signalHillCa);
  });

  it("matches CA to Canada country_code when no remaining candidate has region_code CA", () => {
    expect(choosePlace("Signal Hill, CA", [signalHillNy, canadaCountryOnly])).toEqual(
      canadaCountryOnly,
    );
  });

  it("lets Signal Hill, California beat St. John's proximity", () => {
    expect(
      choosePlace(
        "Signal Hill, California",
        [signalHillNl, signalHillCa],
        stJohnsProximity,
      ),
    ).toEqual(signalHillCa);
  });

  it("returns no place for tied distant candidates without proximity", () => {
    expect(choosePlace("Signal Hill", [signalHillCa, signalHillNl])).toBeUndefined();
  });

  it("normalizes St. John's, St Johns, and Saint Johns the same way", () => {
    const candidates = [saintJohnsPlaceNy, downtownStJohnsNl];
    expect(choosePlace("St. John's, NL", candidates)).toEqual(downtownStJohnsNl);
    expect(choosePlace("St Johns, NL", candidates)).toEqual(downtownStJohnsNl);
    expect(choosePlace("Saint Johns, NL", candidates)).toEqual(downtownStJohnsNl);
  });

  it("rejects The Rooms for museum on Water Street", () => {
    expect(choosePlace("museum on Water Street", [museumWaterStreet])).toBeUndefined();
  });

  it("drops a candidate with missing context when a required qualifier is present", () => {
    const namelessRegion: Place = {
      name: "Signal Hill",
      longitude: -118.167,
      latitude: 33.804,
      fullAddress: "Signal Hill, California, United States",
    };
    expect(choosePlace("Signal Hill, California", [namelessRegion])).toBeUndefined();
  });

  it("does not match NL from a fullAddress expansion when region_code is missing", () => {
    const addressOnly: Place = {
      name: "Signal Hill",
      longitude: -52.6814,
      latitude: 47.5707,
      fullAddress: "Signal Hill, St. John's, Newfoundland and Labrador, Canada",
    };
    expect(choosePlace("Signal Hill, NL", [addressOnly])).toBeUndefined();
  });

  it("matches a longer Manuels River POI and rejects Riverside Avenue", () => {
    expect(
      choosePlace("Manuels River, Conception Bay South, Newfoundland", [
        riversideAvenue,
        manuelsRiverPoi,
      ]),
    ).toEqual(manuelsRiverPoi);
    expect(
      choosePlace("Manuels River, Conception Bay South, Newfoundland", [
        riversideAvenue,
      ]),
    ).toBeUndefined();
  });

  it("matches a geographic Downtown result for a bare downtown query", () => {
    expect(choosePlace("downtown", [downtownNeighborhoodNl])).toEqual(
      downtownNeighborhoodNl,
    );
    expect(choosePlace("downtown, Newfoundland", [downtownNeighborhoodNl])).toEqual(
      downtownNeighborhoodNl,
    );
  });

  it("does not match a POI or street named Downtown for a bare downtown query", () => {
    expect(choosePlace("downtown", [downtownPoi])).toBeUndefined();
    expect(choosePlace("downtown", [downtownStreet])).toBeUndefined();
  });

  it("does not match Saint Johns Street for downtown St. John's", () => {
    expect(choosePlace("downtown St. John's", [saintJohnsStreet])).toBeUndefined();
  });

  it("matches a geographic downtown neighborhood, Downtown St. John's, or the city", () => {
    expect(choosePlace("downtown St. John's", [downtownNeighborhoodNl])).toEqual(
      downtownNeighborhoodNl,
    );
    expect(choosePlace("downtown St. John's", [downtownNamedCityNl])).toEqual(
      downtownNamedCityNl,
    );
    expect(choosePlace("downtown St. John's", [downtownStJohnsNl])).toEqual(
      downtownStJohnsNl,
    );
  });

  it("rejects St. John's Airport for downtown St. John's", () => {
    expect(choosePlace("downtown St. John's", [stJohnsAirport])).toBeUndefined();
    expect(
      choosePlace("downtown St. John's", [stJohnsAirport, downtownNeighborhoodNl]),
    ).toEqual(downtownNeighborhoodNl);
  });

  it("does not choose Signal Hill for downtown St. John's", () => {
    expect(choosePlace("downtown St. John's", [signalHillPoi])).toBeUndefined();
    expect(
      choosePlace("downtown St. John's", [signalHillPoi, downtownStJohnsNl]),
    ).toEqual(downtownStJohnsNl);
  });

  it("still resolves a Signal Hill query to Signal Hill", () => {
    expect(choosePlace("Signal Hill", [signalHillPoi])).toEqual(signalHillPoi);
  });

  it("prefers a downtown neighborhood over a generic city in the same area", () => {
    expect(
      choosePlace(
        "downtown St. John's",
        [downtownStJohnsNl, downtownNeighborhoodNl],
        stJohnsProximity,
      ),
    ).toEqual(downtownNeighborhoodNl);
    expect(
      choosePlace("downtown St. John's", [
        downtownNeighborhoodNl,
        downtownStJohnsNl,
      ]),
    ).toEqual(downtownNeighborhoodNl);
  });

  it("chooses a nearby generic city over a distant downtown when proximity is at the city", () => {
    expect(
      choosePlace(
        "downtown St. John's",
        [distantDowntown, downtownStJohnsNl],
        stJohnsProximity,
      ),
    ).toEqual(downtownStJohnsNl);
  });

  it("does not resolve a nearby city and a distant downtown without proximity", () => {
    expect(
      choosePlace("downtown St. John's", [distantDowntown, downtownStJohnsNl]),
    ).toBeUndefined();
  });

  it("does not resolve geographically distant downtown candidates without proximity", () => {
    expect(
      choosePlace("downtown St. John's", [
        distantDowntown,
        downtownNeighborhoodNl,
      ]),
    ).toBeUndefined();
  });

  it("matches a comma region segment from districtName", () => {
    const districtOnly: Place = {
      name: "Manuels River Hibernia Interpretation Centre",
      longitude: -52.948,
      latitude: 47.527,
      featureType: "poi",
      districtName: "Conception Bay South",
      regionName: "Newfoundland and Labrador",
    };
    expect(
      choosePlace("Manuels River, Conception Bay South, Newfoundland", [
        districtOnly,
      ]),
    ).toEqual(districtOnly);
  });

  it("does not match region words from place_formatted stored as fullAddress", () => {
    const formattedOnly: Place = {
      name: "Manuels River Hibernia Interpretation Centre",
      longitude: -52.948,
      latitude: 47.527,
      featureType: "poi",
      fullAddress: "Conception Bay South, Newfoundland and Labrador, Canada",
    };
    expect(
      choosePlace("Manuels River, Conception Bay South, Newfoundland", [
        formattedOnly,
      ]),
    ).toBeUndefined();
  });

  it("does not match Downtown in Albany for downtown New York", () => {
    expect(choosePlace("downtown New York", [downtownAlbanyNy])).toBeUndefined();
  });

  it("does not let Downtown in White Plains beat a valid New York City result", () => {
    expect(
      choosePlace(
        "downtown New York",
        [downtownWhitePlainsNy, newYorkCityPlace],
        newYorkCityProximity,
      ),
    ).toEqual(newYorkCityPlace);
  });

  it("matches a Downtown neighborhood with matching city context", () => {
    expect(
      choosePlace("downtown New York", [downtownNewYorkNeighborhood]),
    ).toEqual(downtownNewYorkNeighborhood);
    expect(choosePlace("downtown St. John's", [downtownNeighborhoodNl])).toEqual(
      downtownNeighborhoodNl,
    );
  });

  it("matches abbreviated and expanded street suffixes in both directions", () => {
    expect(
      choosePlace("12 Dock St, St. John's, NL", [dockStreetAddress]),
    ).toEqual(dockStreetAddress);
    expect(
      choosePlace("12 Dock Street, St. John's, NL", [dockStreetAddressAbbr]),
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
        choosePlace(`12 Dock ${abbreviated}, St. John's, NL`, [expandedHit]),
      ).toEqual(expandedHit);
      expect(
        choosePlace(`12 Dock ${expanded}, St. John's, NL`, [abbreviatedHit]),
      ).toEqual(abbreviatedHit);
    }
  });

  it("rejects a street address with a different house number", () => {
    expect(
      choosePlace("12 Dock St, St. John's, NL", [otherDockStreetAddress]),
    ).toBeUndefined();
  });

  it("matches a live downtown St. John's POI and still rejects unrelated POIs", () => {
    const downtownStJohnsPoi: Place = {
      name: "Downtown St. John's",
      longitude: -52.7089,
      latitude: 47.5645,
      featureType: "poi",
      placeName: "St. John's",
      regionName: "Newfoundland and Labrador",
      countryName: "Canada",
    };
    const homeInDowntown: Place = {
      name: "Home in downtown St. John's",
      longitude: -52.7178,
      latitude: 47.5644,
      featureType: "poi",
      placeName: "St. John's",
    };
    expect(
      choosePlace(
        "downtown St. John's",
        [downtownStJohnsPoi, homeInDowntown, stJohnsAirport, saintJohnsStreet],
        { longitude: -52.95125969, latitude: 47.52715367 },
      ),
    ).toEqual(downtownStJohnsPoi);
    expect(choosePlace("downtown St. John's", [homeInDowntown])).toBeUndefined();
    expect(choosePlace("downtown St. John's", [stJohnsAirport])).toBeUndefined();
  });

  it("keeps an exact Manuels River POI when region is missing but a sibling place id corroborates Newfoundland", () => {
    const liveManuelsRiver: Place = {
      name: "Manuels River",
      longitude: -52.95125969,
      latitude: 47.52715367,
      featureType: "poi",
      fullAddress: "Conception Bay South, A1W 4L7, Canada",
      countryName: "Canada",
      placeName: "Conception Bay South",
      placeId: "dXJuOm1ieHBsYzorWWdu",
      neighborhoodName: "Chamberlains",
    };
    const liveLinearPark: Place = {
      name: "Manuels River Linear Park",
      longitude: -52.94625,
      latitude: 47.520722222222,
      featureType: "poi",
      fullAddress: "Conception Bay South, Newfoundland and Labrador, Canada",
      countryName: "Canada",
      regionName: "Newfoundland and Labrador",
      placeName: "Conception Bay South",
    };
    const liveManuelsNeighborhood: Place = {
      name: "Manuels",
      longitude: -52.94453,
      latitude: 47.520916,
      featureType: "neighborhood",
      countryName: "Canada",
      regionName: "Newfoundland and Labrador",
      regionCode: "NL",
      regionCodeFull: "CA-NL",
      placeName: "Conception Bay South",
      placeId: "dXJuOm1ieHBsYzorWWdu",
    };
    expect(
      choosePlace("Manuels River, Conception Bay South, Newfoundland", [
        liveManuelsRiver,
        liveLinearPark,
        liveManuelsNeighborhood,
      ]),
    ).toEqual(liveManuelsRiver);
    expect(
      choosePlace("Manuels River, Conception Bay South, Newfoundland", [
        liveManuelsRiver,
        liveLinearPark,
      ]),
    ).toEqual(liveLinearPark);
    expect(
      choosePlace("Manuels River, Conception Bay South, Newfoundland", [
        {
          ...liveManuelsRiver,
          regionName: "New Brunswick",
          regionCode: "NB",
        },
        liveLinearPark,
        liveManuelsNeighborhood,
      ]),
    ).toEqual(liveLinearPark);
  });

  it("does not resolve a lone distant bare downtown candidate when GPS is in another city", () => {
    const vancouverDowntown: Place = {
      name: "Downtown",
      longitude: -123.117424,
      latitude: 49.284267,
      featureType: "neighborhood",
      placeName: "Vancouver",
      regionName: "British Columbia",
      countryName: "Canada",
    };
    const downtownComics: Place = {
      name: "Downtown Comics",
      longitude: -52.70211869,
      latitude: 47.56912311,
      featureType: "poi",
      placeName: "St. John's",
    };
    expect(
      choosePlace("downtown", [downtownComics, vancouverDowntown], stJohnsProximity),
    ).toBeUndefined();
    expect(choosePlace("downtown", [vancouverDowntown], stJohnsProximity)).toBeUndefined();
  });

  it("matches a nearby Downtown St. John's POI for a bare downtown query with GPS", () => {
    const downtownStJohnsPoi: Place = {
      name: "Downtown St. John's",
      longitude: -52.7089,
      latitude: 47.5645,
      featureType: "poi",
      placeName: "St. John's",
      regionName: "Newfoundland and Labrador",
    };
    expect(
      choosePlace("downtown", [downtownStJohnsPoi], stJohnsProximity),
    ).toEqual(downtownStJohnsPoi);
    expect(choosePlace("downtown", [downtownPoi], stJohnsProximity)).toBeUndefined();
  });
});
