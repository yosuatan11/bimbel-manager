import { describe, it, expect } from "vitest";
import {
  allocateFee,
  qualifiesForMakeup,
  cycleState,
  overlaps,
  jakartaDate,
} from "../packages/domain/src/index";
describe("Fee allocation", () => {
  it("allocates 30% group and 70% private", () => {
    expect(allocateFee(800000, 8, 30, 0)).toBe(30000);
    expect(allocateFee(1200000, 12, 70, 0)).toBe(70000);
  });
  it("preserves total rounded allocation across indivisible amounts", () => {
    for (const total of [8, 12, 17])
      for (const price of [100001, 799999, 1000001]) {
        const slots = Array.from({ length: total }, (_, i) =>
          allocateFee(price, total, 33, i),
        );
        expect(slots.reduce((a, b) => a + b, 0)).toBe(Math.round(price * 0.33));
        expect(Math.max(...slots) - Math.min(...slots)).toBeLessThanOrEqual(1);
      }
  });
  it("rejects invalid slot and percentage", () => {
    expect(() => allocateFee(100, 8, 101, 0)).toThrow();
    expect(() => allocateFee(100, 8, 30, 8)).toThrow();
    expect(() => allocateFee(100, 0, 30, 0)).toThrow();
  });
});
describe("Makeup entitlement", () => {
  const startsAt = new Date("2026-09-20T10:00:00Z");
  const base = { startsAt, minNoticeHours: 3, maxMakeups: 2, granted: 0 };
  it("accepts exact notice boundary", () =>
    expect(
      qualifiesForMakeup({
        ...base,
        notifiedAt: new Date("2026-09-20T07:00:00Z"),
      }),
    ).toBe(true));
  it("rejects late, missing notice, and exhausted quota", () => {
    expect(
      qualifiesForMakeup({
        ...base,
        notifiedAt: new Date("2026-09-20T07:00:01Z"),
      }),
    ).toBe(false);
    expect(qualifiesForMakeup({ ...base, notifiedAt: null })).toBe(false);
    expect(
      qualifiesForMakeup({
        ...base,
        granted: 2,
        notifiedAt: new Date("2026-09-20T06:00:00Z"),
      }),
    ).toBe(false);
  });
  it("keeps exhausted cycles open while replacement remains", () => {
    expect(cycleState(8, 8, 1, true)).toBe("Menunggu pengganti");
    expect(cycleState(8, 8, 0, true)).toBe("Selesai");
  });
});
it("converts operational time to UTC and supports adjacent sessions", () => {
  expect(jakartaDate("2026-09-20T15:00").toISOString()).toBe(
    "2026-09-20T08:00:00.000Z",
  );
  expect(
    overlaps(
      { startsAt: new Date(0), endsAt: new Date(10) },
      { startsAt: new Date(10), endsAt: new Date(20) },
    ),
  ).toBe(false);
});
