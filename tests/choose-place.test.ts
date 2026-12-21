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
  ...newfoundlandContext,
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

  it("does not require Ontario for museum on Water Street", () => {
    expect(choosePlace("museum on Water Street", [museumWaterStreet])).toEqual(
      museumWaterStreet,
    );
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
});
