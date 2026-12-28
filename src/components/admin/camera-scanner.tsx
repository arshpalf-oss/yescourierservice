"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Flashlight, FlashlightOff, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ScannerControls { stop: () => void }
type ScannerReader = {
  decodeFromConstraints: (
    constraints: MediaStreamConstraints,
    video: HTMLVideoElement,
    callback: (result: { getText: () => string } | undefined) => void,
  ) => Promise<ScannerControls>;
};
type TorchCapabilities = MediaTrackCapabilities & { torch?: boolean };
type TorchConstraints = MediaTrackConstraintSet & { torch?: boolean };

/**
 * Camera input only: authorization and idempotency remain in the scan-session API.
 * In continuous mode the decoder stays alive while the caller serializes submissions.
 */
export function CameraScanner({ onResult, label = "Scan with camera", className = "", continuous = false, disabled = false }: {
  onResult: (code: string) => void | Promise<void>; label?: string; className?: string; continuous?: boolean; disabled?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<ScannerControls | null>(null);
  const decodingRef = useRef(false);
  const mountedRef = useRef(true);
  const generationRef = useRef(0);
  const onResultRef = useRef(onResult);
  const continuousRef = useRef(continuous);
  const lastCodeRef = useRef({ code: "", at: 0 });
  const [active, setActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [scanCount, setScanCount] = useState(0);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  onResultRef.current = onResult;
  continuousRef.current = continuous;

  const stopStream = useCallback(() => {
    const video = videoRef.current;
    const stream = video?.srcObject as MediaStream | null;
    stream?.getTracks().forEach((track) => track.stop());
    if (video) video.srcObject = null;
    setTorchSupported(false); setTorchOn(false);
  }, []);

  const stop = useCallback(() => {
    generationRef.current += 1;
    decodingRef.current = false;
    controlsRef.current?.stop();
    controlsRef.current = null;
    stopStream();
    if (mountedRef.current) { setActive(false); setStarting(false); }
  }, [stopStream]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; stop(); };
  }, [stop]);
  useEffect(() => { if (disabled && active) stop(); }, [disabled, active, stop]);

  function detectTorch() {
    const track = (videoRef.current?.srcObject as MediaStream | null)?.getVideoTracks()[0];
    if (!track) { setTorchSupported(false); return; }
    const capabilities = track.getCapabilities() as TorchCapabilities;
    const settings = track.getSettings() as MediaTrackSettings & { torch?: boolean };
    // Do not render or request torch on devices which do not explicitly expose it.
    setTorchSupported(capabilities.torch === true);
    setTorchOn(settings.torch === true);
  }

  async function toggleTorch() {
    const track = (videoRef.current?.srcObject as MediaStream | null)?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torchOn } as TorchConstraints] });
      setTorchOn(!torchOn); setError("");
    } catch { setError("The camera supports torch, but this browser could not change it. Scanning can continue without torch."); }
  }

  async function start() {
    stop();
    const generation = generationRef.current;
    decodingRef.current = false;
    lastCodeRef.current = { code: "", at: 0 };
    setError(""); setStarting(true); setScanCount(0);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera access requires a secure HTTPS context and a browser with camera support.");
      if (!videoRef.current) throw new Error("Camera preview is unavailable");
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      if (!mountedRef.current || generation !== generationRef.current || !videoRef.current) return;
      const reader = new BrowserMultiFormatReader() as unknown as ScannerReader;
      const controls = await reader.decodeFromConstraints(
        { video: { facingMode: { ideal: "environment" } }, audio: false },
        videoRef.current,
        (result) => {
          if (!mountedRef.current || generation !== generationRef.current || decodingRef.current || !result) return;
          const code = result.getText().trim();
          if (!code) return;
          const now = Date.now();
          // A stationary barcode can produce many decoder callbacks. Continuous
          // mode suppresses only the immediate repeat; the workbench also keeps
          // a per-camera-run set so a code is never submitted twice accidentally.
          if (continuousRef.current && lastCodeRef.current.code === code && now - lastCodeRef.current.at < 1200) return;
          lastCodeRef.current = { code, at: now };
          decodingRef.current = true;
          setScanCount((count) => count + 1);
          if (!continuousRef.current) {
            controlsRef.current?.stop(); controlsRef.current = null; stopStream(); setActive(false);
          }
          void Promise.resolve(onResultRef.current(code)).catch((reason: unknown) => {
            if (mountedRef.current && generation === generationRef.current) setError(reason instanceof Error ? reason.message : "The scanned item could not be submitted");
          }).finally(() => {
            if (!mountedRef.current || generation !== generationRef.current) return;
            decodingRef.current = false;
            if (!continuousRef.current) stop();
          });
        },
      );
      // A decode or a newer start/stop can finish before this promise resolves.
      if (!mountedRef.current || generation !== generationRef.current || (!continuousRef.current && decodingRef.current)) controls.stop();
      else {
        controlsRef.current = controls;
        setActive(true); setStarting(false); detectTorch();
      }
    } catch (reason) {
      if (!mountedRef.current || generation !== generationRef.current) return;
      setError(reason instanceof Error ? reason.message : "Camera could not be started");
      stop();
    } finally {
      if (mountedRef.current && generation === generationRef.current) setStarting(false);
    }
  }

  return <div className={className}>
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" size="sm" onClick={active ? stop : start} loading={starting} disabled={disabled}>
        {active ? <CameraOff className="h-4 w-4" /> : <Camera className="h-4 w-4" />}{active ? "Stop camera" : label}
      </Button>
      {active && torchSupported && <Button type="button" variant="outline" size="sm" onClick={() => void toggleTorch()} aria-pressed={torchOn}>
        {torchOn ? <FlashlightOff className="h-4 w-4" /> : <Flashlight className="h-4 w-4" />}{torchOn ? "Torch off" : "Torch on"}
      </Button>}
    </div>
    <div className={active ? "relative mt-3 overflow-hidden rounded-2xl bg-ink" : "hidden"}>
      <video ref={videoRef} className="aspect-video w-full object-cover" muted playsInline aria-label="Live barcode camera preview" />
      <p className="absolute inset-x-0 bottom-0 bg-ink/75 p-2 text-center text-xs text-white">{continuous ? "Continuous scanning · keep the camera pointed at the next code" : "Point the camera at a YCS QR code or barcode"}</p>
    </div>
    {active && continuous && <p role="status" className="mt-2 text-xs font-semibold text-brand-700">Camera remains on · {scanCount} code{scanCount === 1 ? "" : "s"} detected. Pause or end the session to stop submissions.</p>}
    {error && <p role="alert" className="mt-2 max-w-md text-xs leading-5 text-red-700">{error} You can still type or paste the code.</p>}
    {starting && !active && <p className="mt-2 flex items-center gap-2 text-xs text-slate-500"><LoaderCircle className="h-3 w-3 animate-spin" />Requesting camera permission…</p>}
  </div>;
}
