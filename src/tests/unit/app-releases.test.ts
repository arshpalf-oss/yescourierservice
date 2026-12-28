import { afterEach, describe, expect, it, vi } from "vitest";
import { AppReleaseVersion } from "@/models/extensions";
import { checkAppVersion, compareSemver, selectEligibleAppRelease } from "@/lib/domain/app-releases";

const release = (version: string, buildNumber: number, rolloutPercentage = 100, id = version) => ({ _id: id, version, buildNumber, channel: "stable", minimumVersion: "1.0.0", releaseNotes: "Test release notes", forced: false, rolloutPercentage, publishedAt: "2026-12-18T00:00:00.000Z" });

afterEach(() => vi.restoreAllMocks());

describe("app release version and rollout rules", () => {
  it("uses semantic-version precedence and ignores build metadata", () => {
    expect(compareSemver("1.2.0", "1.10.0")).toBeLessThan(0);
    expect(compareSemver("1.0.0", "1.0.0-rc.1")).toBeGreaterThan(0);
    expect(compareSemver("1.0.0-alpha.10", "1.0.0-alpha.2")).toBeGreaterThan(0);
    expect(compareSemver("1.0.0+build.2", "1.0.0+build.1")).toBe(0);
  });

  it("selects the highest eligible version rather than the largest build number", () => {
    const selected = selectEligibleAppRelease([release("1.9.0", 999), release("2.0.0", 2), release("3.0.0", 1, 0)]);
    expect(selected?.version).toBe("2.0.0");
  });

  it("is deterministic for a rollout id and excludes partial rollouts without one", () => {
    const records = [release("2.0.0", 2, 50, "64b000000000000000000002")];
    const first = selectEligibleAppRelease(records, "device:abc-12345");
    const second = selectEligibleAppRelease(records, "device:abc-12345");
    expect(first?._id).toBe(second?._id);
    expect(selectEligibleAppRelease(records)).toBeNull();
    expect(selectEligibleAppRelease([release("2.0.0", 2, 0)], "device:abc-12345")).toBeNull();
  });

  it("does not let a build-order query cap hide a higher semantic version", async () => {
    const records = [...Array.from({ length: 60 }, (_, index) => release(`1.0.${index + 1}`, 1000 - index)), release("2.0.0", 1)];
    const query = { select: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue(records) };
    const find = vi.spyOn(AppReleaseVersion, "find").mockReturnValue(query as never);
    const result = await checkAppVersion({ currentVersion: "1.0.0", channel: "stable" });
    expect(result.latest?.version).toBe("2.0.0");
    expect(result.updateAvailable).toBe(true);
    expect(find).toHaveBeenCalledWith({ active: true, channel: "stable", publishedAt: { $lte: expect.any(Date) } });
    expect(query.select).toHaveBeenCalledOnce();
    expect(query.lean).toHaveBeenCalledOnce();
  });
});
