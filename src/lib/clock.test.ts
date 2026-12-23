import { describe, expect, it } from "vitest";

import { now, onDemoDay } from "@/lib/clock";
import { formatInTimeZone } from "date-fns-tz";

const TZ = "Africa/Nairobi";
const local = (d: Date) => formatInTimeZone(d, TZ, "yyyy-MM-dd HH:mm:ss");

describe("the demo's clock", () => {
  it("keeps the time of day and moves only the date", () => {
    expect(local(onDemoDay(new Date("2031-03-09T07:15:30Z"), "2025-07-24", TZ))).toBe("2025-07-24 10:15:30");
    // 22:30 UTC is already the next day there: still the demo's day, not the one after.
    expect(local(onDemoDay(new Date("2031-03-09T22:30:00Z"), "2025-07-24", TZ))).toBe("2025-07-24 01:30:00");
    expect(local(onDemoDay(new Date("2020-02-29T20:59:59Z"), "2025-07-24", TZ))).toBe("2025-07-24 23:59:59");
  });

  it("is the real clock everywhere else", () => {
    expect(Math.abs(now().getTime() - Date.now())).toBeLessThan(1000);
  });
});
