"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CameraOff, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ScannerControls { stop: () => void }
type ScannerReader = {
  decodeFromConstraints: (
    constraints: MediaStreamConstraints,
    video: HTMLVideoElement,
    callback: (result: { getText: () => string } | undefined) => void,
  ) => Promise<ScannerControls>;
};

export function CameraScanner({ onResult, label = "Scan with camera", className = "" }: { onResult: (code: string) => void; label?: string; className?: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<ScannerControls | null>(null);
  const decodingRef = useRef(false);
  const mountedRef = useRef(true);
  const generationRef = useRef(0);
  const [active, setActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");

  const stopStream = useCallback(() => {
    const video = videoRef.current;
    const stream = video?.srcObject as MediaStream | null;
    stream?.getTracks().forEach((track) => track.stop());
    if (video) video.srcObject = null;
  }, []);

  const stop = useCallback(() => {
    generationRef.current += 1;
    decodingRef.current = false;
    controlsRef.current?.stop();
    controlsRef.current = null;
    stopStream();
    if (mountedRef.current) {
      setActive(false);
      setStarting(false);
    }
  }, [stopStream]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stop();
    };
  }, [stop]);

  async function start() {
    stop();
    const generation = generationRef.current;
    decodingRef.current = false;
    setError("");
    setStarting(true);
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
          decodingRef.current = true;
          generationRef.current += 1;
          controlsRef.current?.stop();
          controlsRef.current = null;
          stopStream();
          if (mountedRef.current) {
            setActive(false);
            setStarting(false);
          }
          onResult(code);
        },
      );
      // A decode or a newer start/stop can finish before this promise resolves.
      // Only the still-current request may publish controls or update the video.
      if (!mountedRef.current || generation !== generationRef.current || decodingRef.current) controls.stop();
      else {
        controlsRef.current = controls;
        setActive(true);
      }
    } catch (reason) {
      if (!mountedRef.current || generation !== generationRef.current) return;
      setError(reason instanceof Error ? reason.message : "Camera could not be started");
      stop();
    } finally {
      if (mountedRef.current && generation === generationRef.current) setStarting(false);
    }
  }

  return (
    <div className={className}>
      <Button type="button" variant="outline" size="sm" onClick={active ? stop : start} loading={starting}>
        {active ? <CameraOff className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
        {active ? "Stop camera" : label}
      </Button>
      <div className={active ? "relative mt-3 overflow-hidden rounded-2xl bg-ink" : "hidden"}>
        <video ref={videoRef} className="aspect-video w-full object-cover" muted playsInline aria-label="Live barcode camera preview" />
        <p className="absolute inset-x-0 bottom-0 bg-ink/75 p-2 text-center text-xs text-white">Point the camera at a YCS QR code or barcode</p>
      </div>
      {error && <p role="alert" className="mt-2 max-w-md text-xs leading-5 text-red-700">{error} You can still type or paste the code.</p>}
      {starting && !active && <p className="mt-2 flex items-center gap-2 text-xs text-slate-500"><LoaderCircle className="h-3 w-3 animate-spin" />Requesting camera permission…</p>}
    </div>
  );
}
