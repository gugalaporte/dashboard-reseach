import { describe, expect, it } from "vitest";
import { shiftIsoDate } from "../iso-date";

describe("shiftIsoDate", () => {
  it("subtrai dias em UTC", () => {
    expect(shiftIsoDate("2026-04-01", -14)).toBe("2026-03-18");
    expect(shiftIsoDate("2026-04-01", -30)).toBe("2026-03-02");
  });

  it("soma dias e cruza mês", () => {
    expect(shiftIsoDate("2026-12-01", 14)).toBe("2026-12-15");
  });
});
