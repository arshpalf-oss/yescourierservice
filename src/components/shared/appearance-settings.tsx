"use client";

import { useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Check, Moon, RotateCcw, SlidersHorizontal, Sun, Volume2, X } from "lucide-react";
import { useAppearance } from "@/components/shared/appearance-provider";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function Toggle({ label, description, checked, onChange }: { label: string; description: string; checked: boolean; onChange: (checked: boolean) => void }) {
  const id = useId();
  return <div className="flex items-center justify-between gap-4 py-2">
    <div><p id={`${id}-label`} className="text-sm font-bold text-ink">{label}</p><p id={`${id}-description`} className="mt-1 text-xs leading-5 text-slate-500">{description}</p></div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={`${id}-label`}
      aria-describedby={`${id}-description`}
      onClick={() => onChange(!checked)}
      className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200", checked ? "bg-accent-600" : "bg-slate-300")}
    >
      <span className={cn("absolute left-0 top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-fluent", checked ? "translate-x-[22px]" : "translate-x-0.5")} />
    </button>
  </div>;
}

export function AppearanceSettings() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();
  const { preferences, hydrated, updatePreferences, resetPreferences, playSound } = useAppearance();

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setOpen(false); triggerRef.current?.focus(); }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => { document.removeEventListener("keydown", onKeyDown); document.removeEventListener("pointerdown", onPointerDown); };
  }, [open]);

  return <div ref={containerRef} className="appearance-settings fixed bottom-4 right-4 z-[80] sm:bottom-6 sm:right-6">
    {open && <section
      role="dialog"
      aria-label="Customize your YCS interface"
      data-no-sound
      className="absolute bottom-[calc(100%+0.75rem)] right-0 max-h-[calc(100vh-7rem)] w-[min(23rem,calc(100vw-2rem))] animate-popover overflow-y-auto rounded-3xl border border-slate-200 bg-white p-5 shadow-soft"
    >
      <div className="flex items-start justify-between gap-4">
        <div><p className="text-xs font-black uppercase tracking-[.16em] text-accent-600">Your workspace</p><h2 className="mt-1 text-lg font-black text-ink">Make YCS feel like yours</h2></div>
        <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-ink" aria-label="Close appearance settings"><X className="h-4 w-4" /></button>
      </div>

      <div className="mt-5 border-t pt-4"><p className="text-sm font-bold">Accent color</p><div role="group" className="mt-3 grid grid-cols-2 gap-2" aria-label="Accent color">
        {(["red", "blue"] as const).map((accent) => <button
          type="button"
          key={accent}
          aria-pressed={preferences.accent === accent}
          onClick={() => updatePreferences({ accent })}
          className={cn("flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-bold capitalize transition-all", preferences.accent === accent ? "border-accent-600 bg-accent-50 text-accent-800 ring-1 ring-accent-600" : "border-slate-200 text-slate-600 hover:border-slate-400 hover:bg-slate-50")}
        ><span className="h-4 w-4 rounded-full border border-black/10" style={{ backgroundColor: accent === "red" ? "#ed1c24" : "#31438c" }} />{accent === "red" ? "YCS red" : "YCS blue"}</button>)}
      </div></div>

      <div className="mt-4 border-t pt-4"><p className="text-sm font-bold">Admin header theme</p><div role="group" className="mt-3 grid grid-cols-2 gap-2" aria-label="Admin header theme">
        {(["dark", "light"] as const).map((headerTheme) => <button
          type="button"
          key={headerTheme}
          aria-pressed={preferences.headerTheme === headerTheme}
          onClick={() => updatePreferences({ headerTheme })}
          className={cn("flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-bold capitalize transition-all", preferences.headerTheme === headerTheme ? "border-accent-600 bg-accent-50 text-accent-800 ring-1 ring-accent-600" : "border-slate-200 text-slate-600 hover:border-slate-400 hover:bg-slate-50")}
        >{headerTheme === "dark" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}{headerTheme}</button>)}
      </div><p className="mt-2 text-xs leading-5 text-slate-500">Choose the dark operations header or a light header that matches the register pages.</p></div>

      <div className="mt-4 border-t pt-4"><p className="text-sm font-bold">Interface density</p><div role="group" aria-label="Interface density" className="mt-3 grid grid-cols-2 gap-2">
        {(["comfortable", "compact"] as const).map((density) => <button
          type="button"
          key={density}
          aria-pressed={preferences.density === density}
          onClick={() => updatePreferences({ density })}
          className={cn("min-h-10 rounded-xl border px-3 text-xs font-bold capitalize transition-all", preferences.density === density ? "border-accent-600 bg-accent-50 text-accent-800" : "border-slate-200 text-slate-600 hover:bg-slate-50")}
        >{density}</button>)}
      </div></div>

      <div className="mt-3 divide-y divide-slate-100 border-y">
        <Toggle label="Animations & transitions" description="Route fades, menu motion and hover movement." checked={preferences.motion} onChange={(motion) => updatePreferences({ motion })} />
        <Toggle label="Interface sound effects" description="Subtle taps and notification chimes. Off by default." checked={preferences.sound} onChange={(sound) => updatePreferences({ sound })} />
      </div>

      {preferences.sound && <div className="mt-4 animate-fade-in rounded-2xl bg-slate-50 p-4">
        <div className="flex items-center justify-between gap-3"><label htmlFor="ycs-sound-volume" className="flex items-center gap-2 text-xs font-bold"><Volume2 className="h-4 w-4 text-accent-600" />Sound volume</label><span className="text-xs font-mono text-slate-500">{Math.round(preferences.volume * 100)}%</span></div>
        <input id="ycs-sound-volume" type="range" min="0" max="100" step="5" value={Math.round(preferences.volume * 100)} onChange={(event) => updatePreferences({ volume: Number(event.target.value) / 100 })} className="mt-3 w-full accent-accent-600" />
        <Button type="button" variant="outline" size="sm" className="mt-3 w-full" disabled={preferences.volume === 0} onClick={() => playSound("test")}><Volume2 className="h-4 w-4" />Play test chime</Button>
      </div>}

      <div className="mt-5 flex items-center justify-between gap-3 border-t pt-4"><p className="flex items-center gap-1.5 text-[11px] leading-4 text-slate-500"><Check className="h-3.5 w-3.5 text-emerald-600" />{hydrated ? "Saved on this device" : "Loading preferences"}</p><Button type="button" variant="ghost" size="sm" onClick={resetPreferences}><RotateCcw className="h-3.5 w-3.5" />Reset</Button></div>
    </section>}
    <button
      ref={triggerRef}
      type="button"
      aria-label="Customize appearance"
      aria-expanded={open}
      aria-haspopup="dialog"
      onClick={() => setOpen((current) => !current)}
      className="ml-auto flex min-h-12 items-center gap-2 rounded-full border border-white/15 bg-ink px-4 text-sm font-bold text-white shadow-soft transition-all duration-200 ease-fluent hover:-translate-y-0.5 hover:bg-brand-800"
    ><SlidersHorizontal className="h-4 w-4 text-accent-500" /><span className="hidden sm:inline">Customize</span></button>
  </div>;
}
