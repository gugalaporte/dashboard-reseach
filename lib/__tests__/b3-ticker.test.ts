import { describe, expect, it } from "vitest";
import { isTrackedTicker } from "../b3-ticker";

describe("isTrackedTicker", () => {
  it("aceita B3, units e BDR", () => {
    for (const t of ["PETR4", "SAPR11", "AURA33", "ROXO34", "inbr32"]) {
      expect(isTrackedTicker(t)).toBe(true);
    }
  });

  it("aceita brasileiras listadas só no exterior", () => {
    for (const t of ["XP", "VTEX", "AFYA", "PAX"]) {
      expect(isTrackedTicker(t)).toBe(true);
    }
  });

  it("rejeita ADR e empresa estrangeira", () => {
    for (const t of ["VALE", "GGB", "GOOGL", "ARCO US", "PBR/A", "WALMEX*", "", null]) {
      expect(isTrackedTicker(t)).toBe(false);
    }
  });
});
