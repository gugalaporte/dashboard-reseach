import { describe, expect, it } from "vitest";
import { parseNavDate, pickFundReturn } from "../fund-quota";

describe("parseNavDate", () => {
  it("converte MM/DD/YYYY", () => {
    expect(parseNavDate("04/01/2026")).toBe("2026-04-01");
    expect(parseNavDate("12/7/2026")).toBe("2026-12-07");
    expect(parseNavDate("13/01/2026")).toBeNull();
    expect(parseNavDate("")).toBeNull();
  });
});

describe("pickFundReturn", () => {
  const rows = [
    { id: 1, valdate: "03/31/2026", share: "10" },
    { id: 2, valdate: "04/01/2026", share: "20" },
    { id: 3, valdate: "04/02/2026", share: "21" },
    { id: 9, valdate: "12/07/2026", share: "15" },
    { id: 4, valdate: "12/03/2026", share: "16" },
  ];

  it("usa a primeira data de abril e a mais recente", () => {
    const r = pickFundReturn(rows, "2026-04-01");
    expect(r?.start).toEqual({ date: "2026-04-01", share: 20 });
    expect(r?.latest).toEqual({ date: "2026-12-07", share: 15 });
    expect(r?.returnPct).toBeCloseTo(-25);
  });

  it("não usa o id para escolher a data mais recente", () => {
    // 12/03 tem id menor que 12/07, e 12/07 tem id maior: vale a data, não o id.
    expect(pickFundReturn(rows, "2026-04-01")?.latest.date).toBe("2026-12-07");
    const swapped = [
      { id: 50, valdate: "12/01/2026", share: "17" },
      { id: 10, valdate: "12/07/2026", share: "15" },
      { id: 2, valdate: "04/01/2026", share: "20" },
    ];
    expect(pickFundReturn(swapped, "2026-04-01")?.latest.date).toBe("2026-12-07");
  });

  it("em data repetida, vale o maior id", () => {
    const dup = [
      { id: 1, valdate: "04/01/2026", share: "20" },
      { id: 7, valdate: "04/01/2026", share: "22" },
      { id: 3, valdate: "04/08/2026", share: "11" },
    ];
    expect(pickFundReturn(dup, "2026-04-01")?.start.share).toBe(22);
  });

  it("devolve null sem pelo menos duas datas", () => {
    expect(pickFundReturn([{ id: 1, valdate: "04/01/2026", share: "20" }], "2026-04-01")).toBeNull();
    expect(pickFundReturn([], "2026-04-01")).toBeNull();
  });
});
