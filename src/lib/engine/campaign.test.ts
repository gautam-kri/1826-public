import { describe, expect, it } from "vitest";

import { campaignDays, fitCampaign, CAMPAIGN_MAX_MINUTES } from "@/lib/engine/campaign";

describe("campaignDays", () => {
  it("runs on the chosen weekdays between the dates", () => {
    // 1 July 2025 is a Tuesday.
    expect(campaignDays("2025-07-01", "2025-07-31", [1, 2, 3, 4, 5, 6, 7])).toHaveLength(31);
    expect(campaignDays("2025-07-01", "2025-07-07", [6, 7])).toEqual(["2025-07-05", "2025-07-06"]);
  });

  it("stops at the cap without an end, and at the last day of 1826", () => {
    expect(campaignDays("2025-07-01", null, [1, 2, 3, 4, 5, 6, 7], 10)).toHaveLength(10);
    expect(campaignDays("2030-01-04", "2030-12-31", [1, 2, 3, 4, 5, 6, 7])).toEqual(["2030-01-04", "2030-01-05", "2030-01-06"]);
    expect(campaignDays("2025-07-01", "2025-07-31", [])).toEqual([]);
  });
});

describe("fitCampaign", () => {
  it("says whether the work left fits and what finishing would take", () => {
    const fit = fitCampaign(1500, 30, 30);
    expect(fit.neededSessions).toBe(50);
    expect(fit.fits).toBe(false);
    expect(fit.finishMinutes).toBe(50);
    expect(fit.coverage).toBeCloseTo(0.6, 5);
    expect(fitCampaign(600, 30, 30).fits).toBe(true);
  });

  it("refuses to finish in sessions longer than the cap, and trusts an unknown amount", () => {
    expect(fitCampaign(30 * (CAMPAIGN_MAX_MINUTES + 30), 30, 60).finishMinutes).toBeNull();
    expect(fitCampaign(null, 30, 30)).toEqual({ neededSessions: null, fits: true, finishMinutes: null, coverage: 1 });
  });
});
