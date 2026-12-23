import { describe, expect, it } from "vitest";
import {
  checkArrivalDeadline,
  parseArrivalDeadline,
} from "../server/src/constraints/index.ts";

const DEPART_AT_3PM = new Date(2026, 11, 20, 15, 0, 0);

describe("arrival deadline checker", () => {
  it("parses before 4:30 pm", () => {
    expect(parseArrivalDeadline("before 4:30 pm")).toEqual({
      hour: 16,
      minute: 30,
      bound: "before",
    });
  });

  it("parses arrive by 4pm", () => {
    expect(parseArrivalDeadline("arrive by 4pm")).toEqual({
      hour: 16,
      minute: 0,
      bound: "by",
    });
  });

  it("parses 24-hour 16:00", () => {
    expect(parseArrivalDeadline("16:00")).toEqual({
      hour: 16,
      minute: 0,
      bound: "by",
    });
  });

  it("parses 24-hour before 09:00", () => {
    expect(parseArrivalDeadline("before 09:00")).toEqual({
      hour: 9,
      minute: 0,
      bound: "before",
    });
  });

  it("returns met when the route arrives in time", () => {
    expect(
      checkArrivalDeadline({
        valueText: "arrive by 4pm",
        departAt: DEPART_AT_3PM,
        durationSeconds: 2700,
      }),
    ).toBe("met");
  });

  it("returns not_met when the route arrives late", () => {
    expect(
      checkArrivalDeadline({
        valueText: "arrive by 4pm",
        departAt: DEPART_AT_3PM,
        durationSeconds: 5400,
      }),
    ).toBe("not_met");
  });

  it("returns not_verified for unparsed text", () => {
    expect(
      checkArrivalDeadline({
        valueText: "sometime later",
        departAt: DEPART_AT_3PM,
        durationSeconds: 2700,
      }),
    ).toBe("not_verified");
  });

  it("returns met when arrival is exactly at a by deadline", () => {
    expect(
      checkArrivalDeadline({
        valueText: "arrive by 4pm",
        departAt: new Date(2026, 11, 20, 15, 30, 0),
        durationSeconds: 1800,
      }),
    ).toBe("met");
  });

  it("returns not_met when arrival is exactly at a before deadline", () => {
    expect(
      checkArrivalDeadline({
        valueText: "before 4:30 pm",
        departAt: new Date(2026, 11, 20, 16, 0, 0),
        durationSeconds: 1800,
      }),
    ).toBe("not_met");
  });

  it("returns not_verified for an invalid duration", () => {
    expect(
      checkArrivalDeadline({
        valueText: "arrive by 4pm",
        departAt: DEPART_AT_3PM,
        durationSeconds: Number.NaN,
      }),
    ).toBe("not_verified");

    expect(
      checkArrivalDeadline({
        valueText: "arrive by 4pm",
        departAt: DEPART_AT_3PM,
        durationSeconds: -1,
      }),
    ).toBe("not_verified");
  });

  it("returns not_verified for an ambiguous time without am/pm", () => {
    expect(parseArrivalDeadline("arrive by 4")).toBeNull();
    expect(
      checkArrivalDeadline({
        valueText: "arrive by 4",
        departAt: DEPART_AT_3PM,
        durationSeconds: 2700,
      }),
    ).toBe("not_verified");
  });

  it("returns not_verified for 9:00 without am/pm", () => {
    expect(parseArrivalDeadline("9:00")).toBeNull();
    expect(
      checkArrivalDeadline({
        valueText: "9:00",
        departAt: DEPART_AT_3PM,
        durationSeconds: 2700,
      }),
    ).toBe("not_verified");
  });
});
