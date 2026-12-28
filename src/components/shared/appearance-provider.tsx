"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  APPEARANCE_STORAGE_KEY,
  DEFAULT_APPEARANCE,
  parseAppearancePreferences,
} from "@/lib/appearance";
import type { AppearancePreferences, SoundKind } from "@/lib/appearance";

interface AppearanceContextValue {
  preferences: AppearancePreferences;
  hydrated: boolean;
  updatePreferences: (patch: Partial<AppearancePreferences>) => void;
  resetPreferences: () => void;
  playSound: (kind: SoundKind) => void;
}

const AppearanceContext = createContext<AppearanceContextValue | null>(null);

const SOUND_NOTES: Record<SoundKind, readonly { frequency: number; offset: number; duration: number; type: OscillatorType }[]> = {
  tap: [{ frequency: 340, offset: 0, duration: 0.045, type: "sine" }],
  success: [
    { frequency: 520, offset: 0, duration: 0.09, type: "sine" },
    { frequency: 780, offset: 0.07, duration: 0.12, type: "sine" },
  ],
  error: [
    { frequency: 240, offset: 0, duration: 0.12, type: "triangle" },
    { frequency: 180, offset: 0.09, duration: 0.16, type: "triangle" },
  ],
  test: [
    { frequency: 440, offset: 0, duration: 0.08, type: "sine" },
    { frequency: 660, offset: 0.07, duration: 0.08, type: "sine" },
    { frequency: 880, offset: 0.14, duration: 0.12, type: "sine" },
  ],
};

export function useAppearance() {
  const context = useContext(AppearanceContext);
  if (!context) throw new Error("useAppearance must be used inside AppearanceProvider");
  return context;
}

export function AppearanceProvider({ children }: { children: React.ReactNode }) {
  const [preferences, setPreferences] = useState<AppearancePreferences>({ ...DEFAULT_APPEARANCE });
  const [hydrated, setHydrated] = useState(false);
  const preferencesRef = useRef(preferences);
  const audioContextRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    let stored = { ...DEFAULT_APPEARANCE };
    try { stored = parseAppearancePreferences(window.localStorage.getItem(APPEARANCE_STORAGE_KEY)); }
    catch { /* Storage can be denied by browser privacy settings. */ }
    preferencesRef.current = stored;
    setPreferences(stored);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const root = document.documentElement;
    root.dataset.accent = preferences.accent;
    root.dataset.density = preferences.density;
    root.dataset.headerTheme = preferences.headerTheme;
    root.dataset.motion = preferences.motion ? "full" : "reduced";
    try {
      window.localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(preferences));
    } catch {
      // The controls still work when storage is unavailable (for example, strict privacy mode).
    }
  }, [hydrated, preferences]);

  const updatePreferences = useCallback((patch: Partial<AppearancePreferences>) => {
    setPreferences((current) => {
      const next = { ...current, ...patch };
      preferencesRef.current = next;
      return next;
    });
  }, []);

  const resetPreferences = useCallback(() => {
    const next = { ...DEFAULT_APPEARANCE };
    preferencesRef.current = next;
    setPreferences(next);
  }, []);

  const playSound = useCallback((kind: SoundKind) => {
    const current = preferencesRef.current;
    if (!current.sound || current.volume <= 0 || typeof window === "undefined") return;
    const AudioContextConstructor = window.AudioContext ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextConstructor) return;

    let context = audioContextRef.current;
    try {
      if (!context || context.state === "closed") {
        context = new AudioContextConstructor();
        audioContextRef.current = context;
      }
    } catch {
      audioContextRef.current = null;
      return;
    }
    const emit = () => {
      if (context.state === "closed") return;
      const now = context.currentTime + 0.01;
      for (const note of SOUND_NOTES[kind]) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const start = now + note.offset;
        const end = start + note.duration;
        const peak = Math.max(0.0001, current.volume * (kind === "tap" ? 0.035 : 0.08));
        oscillator.type = note.type;
        oscillator.frequency.setValueAtTime(note.frequency, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(peak, start + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, end);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
        oscillator.start(start);
        oscillator.stop(end + 0.02);
      }
    };

    if (context.state === "suspended") void context.resume().then(emit).catch(() => undefined);
    else emit();
  }, []);

  useEffect(() => {
    if (!preferences.sound) return;
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || !(event.target instanceof Element)) return;
      const control = event.target.closest("button, a");
      if (!control || control.closest("[data-no-sound]") || control.hasAttribute("disabled") || control.getAttribute("aria-disabled") === "true") return;
      playSound("tap");
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [playSound, preferences.sound]);

  useEffect(() => () => {
    const context = audioContextRef.current;
    audioContextRef.current = null;
    if (context && context.state !== "closed") void context.close().catch(() => undefined);
  }, []);

  const value = useMemo<AppearanceContextValue>(() => ({
    preferences,
    hydrated,
    updatePreferences,
    resetPreferences,
    playSound,
  }), [hydrated, playSound, preferences, resetPreferences, updatePreferences]);

  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}
