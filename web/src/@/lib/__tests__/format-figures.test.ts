/// <reference types="jest" />

import {
  directionOf,
  formatCount,
  formatDay,
  formatDayLong,
  formatDayYear,
  formatPercent,
  formatSigned,
  roundTo,
} from "../format-figures";

const MINUS = "\u2212";

describe("format-figures", () => {
  describe("rounding at the display boundary", () => {
    it("decides a direction from the figure as displayed, so a change shown as 0.00 is flat", () => {
      expect(directionOf(0.004, 2)).toBe("flat");
      expect(directionOf(-0.004, 2)).toBe("flat");
      expect(directionOf(0.005, 2)).toBe("up");
      expect(directionOf(-0.006, 2)).toBe("down");
      expect(directionOf(0.04, 1)).toBe("flat");
      expect(directionOf(0, 2)).toBe("flat");
    });

    it("rounds the way the text is written, and a rounded zero compares equal to zero", () => {
      expect(roundTo(1.236, 2)).toBe(1.24);
      expect(roundTo(-0.004, 2) === 0).toBe(true);
    });

    it("writes a signed figure with a true minus sign and never a signed zero", () => {
      expect(formatSigned(1.234)).toBe("+1.23");
      expect(formatSigned(-0.4)).toBe(`${MINUS}0.40`);
      expect(formatSigned(-0.004, 2)).toBe("0.00");
      expect(formatSigned(0.004, 2)).toBe("0.00");
      expect(formatSigned(0)).toBe("0.00");
      expect(formatSigned(-2.25, 1)).toMatch(new RegExp(`^${MINUS}2\\.[23]$`));
      expect(formatSigned(-1)).not.toContain("-");
    });
  });

  it("writes a percent and a count", () => {
    expect(formatPercent(12.345)).toBe("12.35%");
    expect(formatPercent(7, 1)).toBe("7.0%");
    expect(formatCount(1234)).toBe("1,234");
    expect(formatCount(1234567.6)).toBe("1,234,568");
  });

  describe("dates", () => {
    const originalTz = process.env.TZ;
    afterEach(() => {
      process.env.TZ = originalTz;
    });

    it("writes the three date forms", () => {
      expect(formatDay("2026-11-12")).toBe("12 Nov");
      expect(formatDayYear("2026-11-12")).toBe("12 Nov 2026");
      expect(formatDayLong("2026-11-12")).toBe("12 November 2026");
    });

    it("reads an ISO date as the calendar day it names, in any time zone", () => {
      for (const tz of ["Pacific/Kiritimati", "America/Los_Angeles", "Australia/Sydney", "UTC"]) {
        process.env.TZ = tz;
        expect(formatDay("2026-01-01")).toBe("1 Jan");
        expect(formatDayYear("2026-12-31")).toBe("31 Dec 2026");
        expect(formatDayLong("2026-11-12T23:30:00Z")).toBe("12 November 2026");
      }
    });

    it("returns an unreadable input as given", () => {
      for (const input of ["", "soon", "12/11/2026", "2026-13-01", "2026-00-10"]) {
        expect(formatDay(input)).toBe(input);
        expect(formatDayYear(input)).toBe(input);
        expect(formatDayLong(input)).toBe(input);
      }
    });
  });
});
