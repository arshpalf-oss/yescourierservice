export type AccentChoice = "red" | "blue";
export type DensityChoice = "comfortable" | "compact";
export type SoundKind = "tap" | "success" | "error" | "test";

export interface AppearancePreferences {
  accent: AccentChoice;
  density: DensityChoice;
  motion: boolean;
  sound: boolean;
  volume: number;
}

export const APPEARANCE_STORAGE_KEY = "ycs-appearance-v1";
export const DEFAULT_APPEARANCE: AppearancePreferences = {
  accent: "red",
  density: "comfortable",
  motion: true,
  sound: false,
  volume: 0.35,
};

export function parseAppearancePreferences(raw: string | null): AppearancePreferences {
  if (!raw) return { ...DEFAULT_APPEARANCE };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { ...DEFAULT_APPEARANCE };
    const value = parsed as Record<string, unknown>;
    const volume = typeof value.volume === "number" && Number.isFinite(value.volume)
      ? Math.round(Math.min(1, Math.max(0, value.volume)) * 100) / 100
      : DEFAULT_APPEARANCE.volume;
    return {
      accent: value.accent === "blue" ? "blue" : "red",
      density: value.density === "compact" ? "compact" : "comfortable",
      motion: typeof value.motion === "boolean" ? value.motion : DEFAULT_APPEARANCE.motion,
      sound: typeof value.sound === "boolean" ? value.sound : DEFAULT_APPEARANCE.sound,
      volume,
    };
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}
