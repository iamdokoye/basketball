"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

type CameraDevice = {
  deviceId: string;
  label: string;
};

type SignalRow = {
  id: number;
  peerId: string;
  kind: "offer" | "answer" | "ice" | "leave";
  payload: unknown;
};

function makePeerId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `cam-${rand}`;
}

export default function CameraSender({
  gameId,
  initialScore,
}: {
  gameId: number;
  initialScore: { A: number; B: number };
}) {
  const [peerId] = useState(makePeerId);
  const [label, setLabel] = useState("Court Angle");
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [devices, setDevices] = useState<CameraDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");
  const [resolution, setResolution] = useState<"480p" | "720p">("720p");
  const [streaming, setStreaming] = useState(false);
  const [status, setStatus] = useState<string>("Ready to stream");
  const [error, setError] = useState<string | null>(null);
  const [connectedDirectors, setConnectedDirectors] = useState<number>(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const sinceIdRef = useRef<number>(0);

  const refreshConnectedCount = useCallback(() => {
    let count = 0;
    for (const pc of pcsRef.current.values()) {
      if (pc.connectionState === "connected" || pc.connectionState === "connecting") {
        count++;
      }
    }
    setConnectedDirectors(count);
  }, []);

  const loadDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const cams = list
        .filter((d) => d.kind === "videoinput")
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Camera ${idx + 1}`,
        }));
      setDevices(cams);
    } catch {
      // Ignore enumerate failure before permission
    }
  }, []);

  useEffect(() => {
    const md = navigator.mediaDevices;
    if (!md?.enumerateDevices) return;
    let cancelled = false;
    const sync = () => {
      void md
        .enumerateDevices()
        .then((list) => {
          if (cancelled) return;
          setDevices(
            list
              .filter((d) => d.kind === "videoinput")
              .map((d, idx) => ({
                deviceId: d.deviceId,
                label: d.label || `Camera ${idx + 1}`,
              })),
          );
        })
        .catch(() => {});
    };
    sync();
    md.addEventListener?.("devicechange", sync);
    return () => {
      cancelled = true;
      md.removeEventListener?.("devicechange", sync);
    };
  }, []);

  const stopStreaming = useCallback(async () => {
    for (const pc of pcsRef.current.values()) {
      pc.close();
    }
    pcsRef.current.clear();
    setConnectedDirectors(0);

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStreaming(false);
    setStatus("Camera stopped");

    try {
      await fetch(`/api/games/${gameId}/stream-signal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ peerId, kind: "leave" }),
      });
    } catch {
      // Best-effort leave notification
    }
  }, [gameId, peerId]);

  const startStreaming = useCallback(async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This browser does not support camera capture. Use HTTPS or localhost.");
      return;
    }
    try {
      const dims =
        resolution === "720p"
          ? { width: { ideal: 1280 }, height: { ideal: 720 } }
          : { width: { ideal: 854 }, height: { ideal: 480 } };

      const videoConstraint: MediaTrackConstraints = selectedDeviceId
        ? { deviceId: { exact: selectedDeviceId }, ...dims, frameRate: { ideal: 24, max: 30 } }
        : { facingMode: { ideal: facing }, ...dims, frameRate: { ideal: 24, max: 30 } };

      const stream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraint,
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      await loadDevices();
      setStreaming(true);
      setStatus("Live · Waiting for Scorekeeper in Stream Mode");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not access camera. Check browser permissions.",
      );
    }
  }, [facing, loadDevices, resolution, selectedDeviceId]);

  // Signaling loop while camera is live
  useEffect(() => {
    if (!streaming) return;
    let cancelled = false;

    const sendSignal = async (
      kind: "presence" | "answer" | "ice",
      targetPeerId?: string,
      payload?: unknown,
    ) => {
      try {
        await fetch(`/api/games/${gameId}/stream-signal`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            peerId,
            targetPeerId,
            kind,
            label,
            payload,
          }),
        });
      } catch {
        // Retry on next tick
      }
    };

    const handleOffer = async (directorId: string, sdp: RTCSessionDescriptionInit) => {
      const stream = streamRef.current;
      if (!stream) return;

      const existing = pcsRef.current.get(directorId);
      if (existing) existing.close();

      const pc = new RTCPeerConnection(ICE_SERVERS);
      pcsRef.current.set(directorId, pc);

      for (const track of stream.getVideoTracks()) {
        pc.addTrack(track, stream);
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          void sendSignal("ice", directorId, ev.candidate.toJSON());
        }
      };

      pc.onconnectionstatechange = () => {
        refreshConnectedCount();
        if (pc.connectionState === "connected") {
          setStatus("Connected to Scorekeeper");
        } else if (pc.connectionState === "failed" || pc.connectionState === "closed") {
          pcsRef.current.delete(directorId);
          refreshConnectedCount();
        }
      };

      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await sendSignal("answer", directorId, answer);
    };

    const poll = async () => {
      if (cancelled) return;
      try {
        const res = await fetch(
          `/api/games/${gameId}/stream-signal?peerId=${encodeURIComponent(peerId)}&sinceId=${sinceIdRef.current}`,
          { cache: "no-store" },
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          signals: SignalRow[];
          maxId: number;
        };
        if (typeof data.maxId === "number" && data.maxId > sinceIdRef.current) {
          sinceIdRef.current = data.maxId;
        }
        for (const sig of data.signals ?? []) {
          if (sig.kind === "offer" && sig.payload) {
            await handleOffer(sig.peerId, sig.payload as RTCSessionDescriptionInit);
          } else if (sig.kind === "ice" && sig.payload) {
            const pc = pcsRef.current.get(sig.peerId);
            if (pc) {
              await pc.addIceCandidate(new RTCIceCandidate(sig.payload as RTCIceCandidateInit)).catch(() => {});
            }
          } else if (sig.kind === "leave") {
            const pc = pcsRef.current.get(sig.peerId);
            if (pc) {
              pc.close();
              pcsRef.current.delete(sig.peerId);
              refreshConnectedCount();
            }
          }
        }
      } catch {
        // Ignore transient poll errors
      }
    };

    void sendSignal("presence");
    const presenceTimer = setInterval(() => void sendSignal("presence"), 4000);
    const pollTimer = setInterval(() => void poll(), 1200);

    const onLeave = () => {
      navigator.sendBeacon?.(
        `/api/games/${gameId}/stream-signal`,
        new Blob([JSON.stringify({ peerId, kind: "leave" })], { type: "application/json" }),
      );
    };
    window.addEventListener("pagehide", onLeave);

    return () => {
      cancelled = true;
      clearInterval(presenceTimer);
      clearInterval(pollTimer);
      window.removeEventListener("pagehide", onLeave);
    };
  }, [gameId, label, peerId, refreshConnectedCount, streaming]);

  useEffect(() => {
    const pcs = pcsRef.current;
    return () => {
      for (const pc of pcs.values()) pc.close();
      pcs.clear();
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  return (
    <div className="mx-auto max-w-xl space-y-4 pb-12">
      <div className="flex items-center justify-between gap-2">
        <Link
          href={`/games/${gameId}`}
          className="rounded-full bg-black/[0.06] px-3 py-1.5 text-xs font-bold text-ink active:scale-95"
        >
          ← Back to Game #{gameId}
        </Link>
        <div className="tabular rounded-full bg-white/80 px-3 py-1 text-xs font-extrabold ring-1 ring-black/5">
          Team A {initialScore.A} – {initialScore.B} Team B
        </div>
      </div>

      <div className="glass-2 overflow-hidden rounded-3xl">
        <div className="relative aspect-video bg-stone-950">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="h-full w-full object-cover"
          />
          {!streaming && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-white/80">
              <div className="text-3xl">📹</div>
              <p className="mt-2 text-sm font-bold">Court Camera Transmitter</p>
              <p className="mt-1 max-w-xs text-xs text-white/60">
                Position this phone on a tripod or baseline, label the angle, and tap Go Live to stream directly to the Scorekeeper.
              </p>
            </div>
          )}
          {streaming && (
            <div className="absolute left-3 top-3 flex items-center gap-2 rounded-full bg-black/70 px-3 py-1 text-xs font-bold text-white backdrop-blur-md">
              <span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />
              <span>{label || "Camera"}</span>
              <span className="text-white/60">·</span>
              <span className={connectedDirectors > 0 ? "text-emerald-300" : "text-amber-300"}>
                {connectedDirectors > 0 ? `Streaming (${connectedDirectors})` : "Waiting"}
              </span>
            </div>
          )}
        </div>

        <div className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-muted">
            <span>{status}</span>
            <span className="font-mono text-[10px] opacity-70">{peerId}</span>
          </div>

          {error && (
            <div className="rounded-xl bg-loss/10 px-3 py-2 text-xs font-semibold text-loss">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="label text-[10px] text-muted">Camera Angle Label</span>
              <input
                type="text"
                value={label}
                maxLength={28}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. Baseline Left"
                className="h-10 w-full rounded-xl bg-white/80 px-3 text-sm font-semibold ring-1 ring-black/10 focus:outline-none focus:ring-2 focus:ring-court"
              />
            </label>

            <label className="block space-y-1">
              <span className="label text-[10px] text-muted">Resolution</span>
              <select
                value={resolution}
                disabled={streaming}
                onChange={(e) => setResolution(e.target.value as "480p" | "720p")}
                className="h-10 w-full rounded-xl bg-white/80 px-3 text-sm font-semibold ring-1 ring-black/10 disabled:opacity-60"
              >
                <option value="720p">720p HD (Recommended)</option>
                <option value="480p">480p Fast / Low Bandwidth</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="label text-[10px] text-muted">Lens / Device</span>
              <select
                value={selectedDeviceId}
                disabled={streaming}
                onChange={(e) => setSelectedDeviceId(e.target.value)}
                className="h-10 w-full rounded-xl bg-white/80 px-3 text-sm font-semibold ring-1 ring-black/10 disabled:opacity-60"
              >
                <option value="">
                  Auto ({facing === "environment" ? "Back Camera" : "Front Camera"})
                </option>
                {devices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>

            {!selectedDeviceId && (
              <div className="space-y-1">
                <span className="label text-[10px] text-muted">Facing Mode</span>
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-black/[0.05] p-1">
                  {(["environment", "user"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      disabled={streaming}
                      onClick={() => setFacing(mode)}
                      className={`h-8 rounded-lg text-xs font-bold transition ${
                        facing === mode ? "bg-white shadow-xs" : "text-muted"
                      } disabled:opacity-60`}
                    >
                      {mode === "environment" ? "Back" : "Front"}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {!streaming ? (
            <button
              type="button"
              onClick={() => void startStreaming()}
              className="h-12 w-full rounded-2xl bg-court-ink text-sm font-extrabold text-white shadow-sm active:scale-[0.98]"
            >
              Go Live as Camera
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void stopStreaming()}
              className="h-12 w-full rounded-2xl bg-loss text-sm font-extrabold text-white shadow-sm active:scale-[0.98]"
            >
              Stop Camera Stream
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
