import { describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE, parseAppearancePreferences } from "@/lib/appearance";

describe("appearance preferences", () => {
  it("uses safe defaults when storage is empty or malformed", () => {
    expect(parseAppearancePreferences(null)).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearancePreferences("not-json")).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearancePreferences("[]")).toEqual(DEFAULT_APPEARANCE);
  });

  it("retains supported choices and ignores invalid values", () => {
    expect(parseAppearancePreferences(JSON.stringify({ accent: "blue", density: "compact", headerTheme: "light", navigationSort: "alpha", navigationCollapsed: true, motion: false, sound: true, volume: 0.6 }))).toEqual({
      accent: "blue", density: "compact", headerTheme: "light", navigationSort: "alpha", navigationCollapsed: true, motion: false, sound: true, volume: 0.6,
    });
    expect(parseAppearancePreferences(JSON.stringify({ accent: "green", density: "dense", headerTheme: "blue", navigationSort: "random", navigationCollapsed: "yes", motion: "yes", sound: 1, volume: "loud" }))).toEqual(DEFAULT_APPEARANCE);
  });

  it("keeps older saved settings compatible with the new shell preferences", () => {
    expect(parseAppearancePreferences(JSON.stringify({ accent: "blue" }))).toMatchObject({
      accent: "blue", headerTheme: "dark", navigationSort: "workflow", navigationCollapsed: false,
    });
  });

  it("clamps and rounds volume to a finite percentage", () => {
    expect(parseAppearancePreferences(JSON.stringify({ volume: 4 })).volume).toBe(1);
    expect(parseAppearancePreferences(JSON.stringify({ volume: -2 })).volume).toBe(0);
    expect(parseAppearancePreferences(JSON.stringify({ volume: 0.356 })).volume).toBe(0.36);
    expect(parseAppearancePreferences(JSON.stringify({ volume: Number.NaN })).volume).toBe(DEFAULT_APPEARANCE.volume);
  });
});
