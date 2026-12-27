"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { EventType, RosterEntry, ShotZoneId, Team } from "@/lib/stats";
import { describeGroup } from "@/lib/stats";
import {
  isDuplicatePlay,
  PASS_TO_ASSIST_WINDOW_MS,
  type DetectedPlay,
  type RecentCommittedMarker,
  type RecentPassMarker,
  type StreamFrameInput,
  type StreamRosterPlayer,
} from "@/lib/streamVision";
import { shortName } from "@/app/components/Avatar";

type Ev = {
  playerId: number;
  type: EventType;
  team?: Team;
  zone?: ShotZoneId;
};

type CameraFeed = {
  id: string;
  source: "local" | "remote";
  deviceId?: string;
  peerId?: string;
  label: string;
  stream: MediaStream;
  aiEnabled: boolean;
  mirrored: boolean;
};

type AutoLogEntry = {
  id: string;
  grp: string;
  summary: string;
  atMs: number;
};

type LocalDevice = {
  deviceId: string;
  label: string;
};

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

const MAX_CAMERAS = 4;
const FRAME_SAMPLE_MS = 750;
const MAX_BUFFER_FRAMES_PER_CAM = 4;
const MAX_FRAMES_PER_REQUEST = 8;

function makeDirectorId(): string {
  return `dir-${Math.random().toString(36).slice(2, 10)}`;
}

function readAutoLogPref(): boolean {
  try {
    return localStorage.getItem("pl-stream-autolog-v1") !== "off";
  } catch {
    return true;
  }
}

function writeAutoLogPref(on: boolean) {
  try {
    localStorage.setItem("pl-stream-autolog-v1", on ? "on" : "off");
  } catch {
    /* ignore */
  }
}

/** Tiny luma-grid motion detector (0..1 average pixel change) to skip idle court calls. */
function computeFrameDiff(prev: Uint8ClampedArray, next: Uint8ClampedArray): number {
  if (prev.length !== next.length || prev.length === 0) return 1;
  let total = 0;
  const pixels = prev.length / 4;
  for (let i = 0; i < prev.length; i += 4) {
    const l1 = 0.299 * prev[i] + 0.587 * prev[i + 1] + 0.114 * prev[i + 2];
    const l2 = 0.299 * next[i] + 0.587 * next[i + 1] + 0.114 * next[i + 2];
    total += Math.abs(l1 - l2);
  }
  return total / (pixels * 255);
}

function CameraTile({
  feed,
  onLabelChange,
  onToggleAi,
  onToggleMirror,
  onRemove,
  registerVideo,
}: {
  feed: CameraFeed;
  onLabelChange: (id: string, label: string) => void;
  onToggleAi: (id: string) => void;
  onToggleMirror: (id: string) => void;
  onRemove: (id: string) => void;
  registerVideo: (id: string, el: HTMLVideoElement | null) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.srcObject !== feed.stream) {
      el.srcObject = feed.stream;
    }
    registerVideo(feed.id, el);
    return () => registerVideo(feed.id, null);
  }, [feed.id, feed.stream, registerVideo]);

  return (
    <div className="relative overflow-hidden rounded-2xl bg-stone-950 ring-1 ring-white/10">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={`aspect-video w-full object-cover ${feed.mirrored ? "-scale-x-100" : ""}`}
      />
      <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-1.5 bg-gradient-to-b from-black/75 to-transparent p-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              feed.aiEnabled ? "animate-pulse bg-emerald-400" : "bg-stone-400"
            }`}
          />
          <input
            type="text"
            value={feed.label}
            maxLength={24}
            onChange={(e) => onLabelChange(feed.id, e.target.value)}
            aria-label="Camera angle name"
            className="min-w-0 max-w-[8.5rem] rounded-md bg-black/40 px-1.5 py-0.5 text-[11px] font-bold text-white ring-1 ring-white/15 focus:outline-none focus:ring-court"
          />
          <span className="rounded bg-white/15 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-white/90">
            {feed.source === "remote" ? "Phone" : "Local"}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onToggleAi(feed.id)}
            title={feed.aiEnabled ? "AI tracking on" : "AI tracking off"}
            className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold transition ${
              feed.aiEnabled
                ? "bg-emerald-500/90 text-white"
                : "bg-white/15 text-white/75"
            }`}
          >
            {feed.aiEnabled ? "AI ON" : "AI OFF"}
          </button>
          <button
            type="button"
            onClick={() => onToggleMirror(feed.id)}
            title="Mirror horizontally"
            className="rounded-md bg-white/15 px-1.5 py-0.5 text-[10px] font-bold text-white/85 hover:bg-white/25"
          >
            ⇄
          </button>
          <button
            type="button"
            onClick={() => onRemove(feed.id)}
            aria-label={`Remove ${feed.label}`}
            className="rounded-md bg-black/50 px-1.5 py-0.5 text-[10px] font-bold text-rose-300 hover:bg-rose-600 hover:text-white"
          >
            ✕
          </button>
        </div>
      </div>
    </div>
  );
}

export function StreamModePanel({
  gameId,
  roster,
  court,
  score,
  clockLabel,
  clockRunning,
  recentPlays,
  onCommit,
  onSaved,
  onUndoGroup,
  nameOf,
}: {
  gameId: number;
  roster: RosterEntry[];
  court: Set<number>;
  score: { A: number; B: number };
  clockLabel: string;
  clockRunning: boolean;
  recentPlays: string[];
  onCommit: (events: Ev[]) => string;
  onSaved: (saved: { text: string; grps: string[] }) => void;
  onUndoGroup: (grp: string) => void;
  nameOf: (id: number) => string;
}) {
  const [dirPeerId] = useState(makeDirectorId);
  const [feeds, setFeeds] = useState<CameraFeed[]>([]);
  const [localDevices, setLocalDevices] = useState<LocalDevice[]>([]);
  const [showPhoneJoin, setShowPhoneJoin] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [showHud, setShowHud] = useState(true);

  const [teamColors, setTeamColors] = useState<{ A: string; B: string }>(() => {
    try {
      const raw = localStorage.getItem(`pl-stream-kits-${gameId}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { A?: string; B?: string };
        return { A: parsed.A ?? "Light / White", B: parsed.B ?? "Dark / Black" };
      }
    } catch {
      /* ignore */
    }
    return { A: "Light / White", B: "Dark / Black" };
  });

  // Session-level jersey tag overrides so players without saved jerseys can be tagged on the spot
  const [jerseyOverrides, setJerseyOverrides] = useState<Record<number, string>>({});
  const [showJerseys, setShowJerseys] = useState(false);

  // Vision AI state
  const [aiRunning, setAiRunning] = useState(false);
  const [intervalSec, setIntervalSec] = useState<3 | 5 | 8>(5);
  const [motionGate, setMotionGate] = useState(true);
  const [autoLogClear, setAutoLogClear] = useState<boolean>(readAutoLogPref);
  const [analyzing, setAnalyzing] = useState(false);
  const [aiStatus, setAiStatus] = useState<string>("Add at least 1 camera to start");
  const [visionConfigured, setVisionConfigured] = useState<boolean | null>(null);
  const [setupHint, setSetupHint] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [pendingQueue, setPendingQueue] = useState<DetectedPlay[]>([]);
  const [autoLogged, setAutoLogged] = useState<AutoLogEntry[]>([]);

  const feedsRef = useRef<CameraFeed[]>([]);
  useEffect(() => {
    feedsRef.current = feeds;
  }, [feeds]);

  const videoMapRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const bufferRef = useRef<Map<string, StreamFrameInput[]>>(new Map());
  const prevLumaRef = useRef<Map<string, Uint8ClampedArray>>(new Map());
  const motionSeenRef = useRef<boolean>(true);
  const recentPassesRef = useRef<RecentPassMarker[]>([]);
  const recentCommittedRef = useRef<RecentCommittedMarker[]>([]);

  // WebRTC director state for remote phones
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingPeersRef = useRef<Set<string>>(new Set());
  const sinceIdRef = useRef<number>(0);

  // Persist team kit colors per game
  useEffect(() => {
    try {
      localStorage.setItem(`pl-stream-kits-${gameId}`, JSON.stringify(teamColors));
    } catch {
      /* ignore */
    }
  }, [gameId, teamColors]);

  const registerVideo = useCallback((id: string, el: HTMLVideoElement | null) => {
    if (el) videoMapRef.current.set(id, el);
    else videoMapRef.current.delete(id);
  }, []);

  const refreshLocalDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const cams = all
        .filter((d) => d.kind === "videoinput")
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Camera ${idx + 1}`,
        }));
      setLocalDevices(cams);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const md = navigator.mediaDevices;
    if (!md?.enumerateDevices) return;
    let cancelled = false;
    const sync = () => {
      void md
        .enumerateDevices()
        .then((all) => {
          if (cancelled) return;
          setLocalDevices(
            all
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

  const addLocalCamera = useCallback(
    async (deviceId?: string) => {
      setCameraError(null);
      if (feedsRef.current.length >= MAX_CAMERAS) {
        setCameraError(`Maximum ${MAX_CAMERAS} active cameras reached.`);
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError("Camera access requires HTTPS or localhost.");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: deviceId
            ? {
                deviceId: { exact: deviceId },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              }
            : {
                facingMode: { ideal: "environment" },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              },
          audio: false,
        });
        await refreshLocalDevices();
        const track = stream.getVideoTracks()[0];
        const trackLabel = track?.label || `Camera ${feedsRef.current.length + 1}`;
        const shortLabel =
          trackLabel.replace(/\s*\([^)]*\)\s*/g, "").slice(0, 22) ||
          `Angle ${feedsRef.current.length + 1}`;

        const id = `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
        setFeeds((prev) => [
          ...prev,
          {
            id,
            source: "local",
            deviceId: track?.getSettings().deviceId ?? deviceId,
            label: shortLabel,
            stream,
            aiEnabled: true,
            mirrored: false,
          },
        ]);
        setAiStatus("Camera ready · tap Start AI Tracking");
      } catch (err) {
        setCameraError(
          err instanceof Error ? err.message : "Could not open camera.",
        );
      }
    },
    [refreshLocalDevices],
  );

  const removeFeed = useCallback((id: string) => {
    setFeeds((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target) {
        if (target.source === "local") {
          target.stream.getTracks().forEach((t) => t.stop());
        }
        if (target.peerId) {
          const pc = pcsRef.current.get(target.peerId);
          if (pc) {
            pc.close();
            pcsRef.current.delete(target.peerId);
          }
          pendingPeersRef.current.delete(target.peerId);
        }
      }
      bufferRef.current.delete(id);
      prevLumaRef.current.delete(id);
      return prev.filter((f) => f.id !== id);
    });
  }, []);

  // Cleanup all streams & WebRTC connections on unmount
  useEffect(() => {
    const pcs = pcsRef.current;
    return () => {
      for (const f of feedsRef.current) {
        if (f.source === "local") {
          f.stream.getTracks().forEach((t) => t.stop());
        }
      }
      for (const pc of pcs.values()) {
        pc.close();
      }
      pcs.clear();
    };
  }, []);

  // WebRTC Director signaling loop to receive remote phone cameras automatically
  useEffect(() => {
    let cancelled = false;

    const sendSignal = async (
      kind: "offer" | "ice" | "leave",
      targetPeerId: string,
      payload?: unknown,
    ) => {
      try {
        await fetch(`/api/games/${gameId}/stream-signal`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            peerId: dirPeerId,
            targetPeerId,
            kind,
            payload,
          }),
        });
      } catch {
        /* ignore */
      }
    };

    const connectToCamera = async (camPeerId: string, label: string) => {
      if (
        pcsRef.current.has(camPeerId) ||
        pendingPeersRef.current.has(camPeerId) ||
        feedsRef.current.length >= MAX_CAMERAS
      ) {
        return;
      }
      pendingPeersRef.current.add(camPeerId);

      const pc = new RTCPeerConnection(ICE_SERVERS);
      pcsRef.current.set(camPeerId, pc);
      pc.addTransceiver("video", { direction: "recvonly" });

      pc.ontrack = (ev) => {
        const stream = ev.streams[0] ?? new MediaStream([ev.track]);
        setFeeds((prev) => {
          const exists = prev.find((f) => f.peerId === camPeerId);
          if (exists) {
            return prev.map((f) => (f.peerId === camPeerId ? { ...f, stream, label } : f));
          }
          if (prev.length >= MAX_CAMERAS) return prev;
          return [
            ...prev,
            {
              id: `remote-${camPeerId}`,
              source: "remote",
              peerId: camPeerId,
              label: label || "Phone Angle",
              stream,
              aiEnabled: true,
              mirrored: false,
            },
          ];
        });
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          void sendSignal("ice", camPeerId, ev.candidate.toJSON());
        }
      };

      pc.onconnectionstatechange = () => {
        if (
          pc.connectionState === "disconnected" ||
          pc.connectionState === "failed" ||
          pc.connectionState === "closed"
        ) {
          pc.close();
          pcsRef.current.delete(camPeerId);
          pendingPeersRef.current.delete(camPeerId);
          setFeeds((prev) => prev.filter((f) => f.peerId !== camPeerId));
        }
      };

      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await sendSignal("offer", camPeerId, offer);
      } catch {
        pc.close();
        pcsRef.current.delete(camPeerId);
        pendingPeersRef.current.delete(camPeerId);
      }
    };

    const poll = async () => {
      if (cancelled) return;
      try {
        const res = await fetch(
          `/api/games/${gameId}/stream-signal?peerId=${encodeURIComponent(dirPeerId)}&sinceId=${sinceIdRef.current}`,
          { cache: "no-store" },
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          cameras: { peerId: string; label: string }[];
          signals: { id: number; peerId: string; kind: string; payload: unknown }[];
          maxId: number;
        };
        if (typeof data.maxId === "number" && data.maxId > sinceIdRef.current) {
          sinceIdRef.current = data.maxId;
        }

        // Remove remote feeds whose presence expired
        const activeIds = new Set((data.cameras ?? []).map((c) => c.peerId));
        for (const [peerId, pc] of pcsRef.current.entries()) {
          if (!activeIds.has(peerId)) {
            pc.close();
            pcsRef.current.delete(peerId);
            pendingPeersRef.current.delete(peerId);
            setFeeds((prev) => prev.filter((f) => f.peerId !== peerId));
          }
        }

        for (const cam of data.cameras ?? []) {
          if (!pcsRef.current.has(cam.peerId) && !pendingPeersRef.current.has(cam.peerId)) {
            void connectToCamera(cam.peerId, cam.label);
          } else {
            // Update label if phone renamed it
            setFeeds((prev) =>
              prev.map((f) =>
                f.peerId === cam.peerId && f.label !== cam.label
                  ? { ...f, label: cam.label }
                  : f,
              ),
            );
          }
        }

        for (const sig of data.signals ?? []) {
          const pc = pcsRef.current.get(sig.peerId);
          if (!pc) continue;
          if (sig.kind === "answer" && sig.payload) {
            await pc
              .setRemoteDescription(new RTCSessionDescription(sig.payload as RTCSessionDescriptionInit))
              .catch(() => {});
          } else if (sig.kind === "ice" && sig.payload) {
            await pc
              .addIceCandidate(new RTCIceCandidate(sig.payload as RTCIceCandidateInit))
              .catch(() => {});
          } else if (sig.kind === "leave") {
            pc.close();
            pcsRef.current.delete(sig.peerId);
            pendingPeersRef.current.delete(sig.peerId);
            setFeeds((prev) => prev.filter((f) => f.peerId !== sig.peerId));
          }
        }
      } catch {
        /* ignore transient errors */
      }
    };

    void poll();
    const t = setInterval(() => void poll(), 1500);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [dirPeerId, gameId]);

  const effectiveRoster: StreamRosterPlayer[] = useMemo(
    () =>
      roster.map((p) => ({
        id: p.id,
        name: p.name,
        team: p.team,
        onCourt: court.has(p.id),
        jersey: jerseyOverrides[p.id] ?? p.jersey ?? null,
        nicknames: p.nicknames,
      })),
    [court, jerseyOverrides, roster],
  );

  // Sample frames into rolling ring buffer while cameras are active
  useEffect(() => {
    if (feeds.length === 0) return;
    const captureCanvas = document.createElement("canvas");
    captureCanvas.width = 640;
    captureCanvas.height = 360;
    const captureCtx = captureCanvas.getContext("2d");

    const motionCanvas = document.createElement("canvas");
    motionCanvas.width = 32;
    motionCanvas.height = 18;
    const motionCtx = motionCanvas.getContext("2d", { willReadFrequently: true });

    const sampleAll = () => {
      const now = Date.now();
      for (const feed of feedsRef.current) {
        if (!feed.aiEnabled) continue;
        const video = videoMapRef.current.get(feed.id);
        if (!video || video.readyState < 2 || video.videoWidth === 0) continue;

        if (captureCtx) {
          captureCtx.drawImage(video, 0, 0, captureCanvas.width, captureCanvas.height);
          const dataUrl = captureCanvas.toDataURL("image/jpeg", 0.72);
          const list = bufferRef.current.get(feed.id) ?? [];
          list.push({
            cameraId: feed.id,
            cameraLabel: feed.label,
            capturedAtMs: now,
            dataUrl,
          });
          while (list.length > MAX_BUFFER_FRAMES_PER_CAM) list.shift();
          bufferRef.current.set(feed.id, list);
        }

        if (motionCtx) {
          motionCtx.drawImage(video, 0, 0, motionCanvas.width, motionCanvas.height);
          const img = motionCtx.getImageData(0, 0, motionCanvas.width, motionCanvas.height).data;
          const prev = prevLumaRef.current.get(feed.id);
          if (prev) {
            const diff = computeFrameDiff(prev, img);
            if (diff > 0.018) motionSeenRef.current = true;
          } else {
            motionSeenRef.current = true;
          }
          prevLumaRef.current.set(feed.id, new Uint8ClampedArray(img));
        }
      }
    };

    sampleAll();
    const t = setInterval(sampleAll, FRAME_SAMPLE_MS);
    return () => clearInterval(t);
  }, [feeds.length]);

  const commitDetectedPlay = useCallback(
    (play: DetectedPlay) => {
      const now = Date.now();
      const evs: Ev[] = play.events.map((e) => ({
        playerId: e.playerId,
        type: e.type,
        ...(e.zone ? { zone: e.zone } : {}),
      }));
      const grp = onCommit(evs);
      if (!grp) return;

      for (const e of play.events) {
        if (e.type === "ZONE" || e.type === "AST") continue;
        recentCommittedRef.current.push({
          playerId: e.playerId,
          type: e.type,
          atMs: now,
        });
        if (e.type === "PASS") {
          const p = roster.find((r) => r.id === e.playerId);
          if (p) {
            recentPassesRef.current.push({ playerId: p.id, team: p.team, atMs: now });
          }
        }
      }
      // Trim old history markers
      recentCommittedRef.current = recentCommittedRef.current.filter(
        (m) => now - m.atMs < 15_000,
      );
      recentPassesRef.current = recentPassesRef.current.filter(
        (m) => now - m.atMs <= PASS_TO_ASSIST_WINDOW_MS + 1_500,
      );

      const label = describeGroup(
        evs.map((e, i) => ({
          id: i,
          playerId: e.playerId,
          type: e.type,
          zone: e.zone,
          grp,
          at: now,
        })),
        nameOf,
      );
      onSaved({ text: `🎥 ${label}`, grps: [grp] });
      setAutoLogged((prev) => [{ id: play.id, grp, summary: label, atMs: now }, ...prev].slice(0, 6));
    },
    [nameOf, onCommit, onSaved, roster],
  );

  const runAnalysis = useCallback(
    async (manual = false) => {
      if (analyzing) return;
      const aiFeeds = feedsRef.current.filter((f) => f.aiEnabled);
      if (aiFeeds.length === 0) {
        setAiStatus("Enable AI on at least one camera");
        return;
      }

      if (!manual && motionGate && !motionSeenRef.current) {
        setAiStatus("Idle court · skipped API call");
        return;
      }

      // Collect balanced frames across active AI cameras
      const allFrames: StreamFrameInput[] = [];
      const perCamLimit = Math.max(1, Math.floor(MAX_FRAMES_PER_REQUEST / aiFeeds.length));
      for (const f of aiFeeds) {
        const buf = bufferRef.current.get(f.id) ?? [];
        allFrames.push(...buf.slice(-perCamLimit));
      }

      if (allFrames.length === 0) {
        setAiStatus("Buffering camera frames…");
        return;
      }

      motionSeenRef.current = false;
      setAnalyzing(true);
      setAiStatus(`Analyzing ${allFrames.length} frames across ${aiFeeds.length} cam(s)…`);

      try {
        const now = Date.now();
        recentPassesRef.current = recentPassesRef.current.filter(
          (p) => now - p.atMs <= PASS_TO_ASSIST_WINDOW_MS,
        );

        const res = await fetch("/api/stream/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            gameId,
            frames: allFrames,
            roster: effectiveRoster,
            teamColors,
            recentPlays: recentPlays.slice(0, 5),
            recentPasses: recentPassesRef.current,
          }),
        });
        const data = (await res.json()) as {
          ok: boolean;
          configured?: boolean;
          error?: string;
          setup?: string;
          ms?: number;
          plays?: DetectedPlay[];
        };

        if (data.configured === false) {
          setVisionConfigured(false);
          setSetupHint(data.setup ?? data.error ?? "Gemini API key not configured.");
          setAiRunning(false);
          setAiStatus("AI setup needed (add GEMINI_API_KEY)");
          return;
        }

        if (!data.ok) {
          setAiStatus(data.error ?? "Vision check failed");
          return;
        }

        setVisionConfigured(true);
        setSetupHint(null);

        const fresh = (data.plays ?? []).filter(
          (p) => !isDuplicatePlay(p, recentCommittedRef.current, now),
        );

        if (fresh.length === 0) {
          setAiStatus(`No new plays (${data.ms ?? 0}ms)`);
          return;
        }

        let committedCount = 0;
        const reviewList: DetectedPlay[] = [];

        for (const play of fresh) {
          const allActorsKnown = play.events.every(
            (e) => e.playerId > 0 && roster.some((r) => r.id === e.playerId),
          );
          if (
            autoLogClear &&
            play.confidence === "high" &&
            play.confidenceScore >= 0.8 &&
            allActorsKnown
          ) {
            commitDetectedPlay(play);
            committedCount++;
          } else {
            reviewList.push(play);
          }
        }

        if (reviewList.length > 0) {
          setPendingQueue((prev) => [...reviewList, ...prev].slice(0, 12));
        }

        setAiStatus(
          `Logged ${committedCount}, queued ${reviewList.length} (${data.ms ?? 0}ms)`,
        );
      } catch {
        setAiStatus("Network error while analyzing frames");
      } finally {
        setAnalyzing(false);
      }
    },
    [
      analyzing,
      autoLogClear,
      commitDetectedPlay,
      effectiveRoster,
      gameId,
      motionGate,
      recentPlays,
      roster,
      teamColors,
    ],
  );

  // Periodic AI vision analysis loop
  useEffect(() => {
    if (!aiRunning || feeds.length === 0) return;
    const t = setInterval(() => {
      void runAnalysis(false);
    }, intervalSec * 1000);
    return () => clearInterval(t);
  }, [aiRunning, feeds.length, intervalSec, runAnalysis]);

  const phoneJoinUrl =
    typeof window !== "undefined" ? `${window.location.origin}/games/${gameId}/camera` : "";

  const swapActorOnPending = (playId: string, newPlayerId: number) => {
    setPendingQueue((prev) =>
      prev.map((p) => {
        if (p.id !== playId) return p;
        const firstIdx = p.events.findIndex((e) => e.type !== "ZONE" && e.type !== "AST");
        if (firstIdx < 0) return p;
        const nextEvs = p.events.map((e, i) =>
          i === firstIdx || (e.type === "ZONE" && e.playerId === p.events[firstIdx].playerId)
            ? { ...e, playerId: newPlayerId }
            : e,
        );
        return {
          ...p,
          events: nextEvs,
          summary: describeGroup(
            nextEvs.map((e, i) => ({
              id: i,
              playerId: e.playerId,
              type: e.type,
              zone: e.zone,
              grp: playId,
              at: p.capturedAtMs,
            })),
            nameOf,
          ),
        };
      }),
    );
  };

  const missingJerseysCount = roster.filter(
    (p) => court.has(p.id) && !(jerseyOverrides[p.id] ?? p.jersey),
  ).length;

  return (
    <div className="space-y-3">
      {/* Camera Controls Header */}
      <div className="glass-2 space-y-3 rounded-3xl p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="label flex items-center gap-1.5 text-court-ink">
              <span>📹 Multi-Camera Stream</span>
              <span className="rounded-full bg-black/[0.06] px-2 py-0.5 text-[10px] font-extrabold text-ink">
                {feeds.length}/{MAX_CAMERAS} cams
              </span>
            </div>
            <p className="text-xs text-muted">
              Connect USB/built-in cameras here or pair phones from around the court.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void addLocalCamera()}
              disabled={feeds.length >= MAX_CAMERAS}
              className="h-9 rounded-full bg-court-ink px-3.5 text-xs font-extrabold text-white shadow-xs disabled:opacity-40 active:scale-95"
            >
              + Local Camera
            </button>
            <button
              type="button"
              onClick={() => setShowPhoneJoin((s) => !s)}
              className={`h-9 rounded-full px-3.5 text-xs font-extrabold ring-1 transition active:scale-95 ${
                showPhoneJoin
                  ? "bg-ink text-paper ring-ink"
                  : "bg-white/80 text-ink ring-black/10"
              }`}
            >
              + Phone Camera
            </button>
          </div>
        </div>

        {/* Picker when multiple local USB/external cameras are detected */}
        {localDevices.length > 1 && feeds.length < MAX_CAMERAS && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-semibold text-muted">Available devices:</span>
            {localDevices.map((d) => {
              const inUse = feeds.some((f) => f.deviceId === d.deviceId);
              return (
                <button
                  key={d.deviceId}
                  type="button"
                  disabled={inUse}
                  onClick={() => void addLocalCamera(d.deviceId)}
                  className="rounded-full bg-white/80 px-2.5 py-1 text-[11px] font-bold text-ink ring-1 ring-black/10 disabled:opacity-40 active:scale-95"
                >
                  {inUse ? `✓ ${d.label}` : `+ ${d.label}`}
                </button>
              );
            })}
          </div>
        )}

        {cameraError && (
          <div className="rounded-xl bg-loss/10 px-3 py-2 text-xs font-semibold text-loss">
            {cameraError}
          </div>
        )}

        {/* Pair Remote Phone Camera Drawer */}
        {showPhoneJoin && (
          <div className="space-y-2 rounded-2xl bg-black/[0.04] p-3 ring-1 ring-black/5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-ink">
                Pair another phone or tablet via WebRTC
              </span>
              <button
                type="button"
                onClick={() => setShowPhoneJoin(false)}
                className="text-xs font-bold text-muted"
              >
                Hide
              </button>
            </div>
            <p className="text-xs text-muted">
              Open this link on any phone positioned on the court and tap{" "}
              <strong>Go Live as Camera</strong>. Its feed will appear here automatically.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-xl bg-white/90 px-2.5 py-2 text-[11px] font-semibold text-ink ring-1 ring-black/10">
                {phoneJoinUrl || `/games/${gameId}/camera`}
              </code>
              <button
                type="button"
                onClick={() => {
                  if (!phoneJoinUrl) return;
                  void navigator.clipboard?.writeText(phoneJoinUrl);
                  setCopiedUrl(true);
                  setTimeout(() => setCopiedUrl(false), 2000);
                }}
                className="h-9 rounded-xl bg-white px-3 text-xs font-bold text-ink ring-1 ring-black/10 active:scale-95"
              >
                {copiedUrl ? "Copied!" : "Copy Link"}
              </button>
              {typeof navigator !== "undefined" && "share" in navigator && (
                <button
                  type="button"
                  onClick={() =>
                    void navigator
                      .share({
                        title: `Game #${gameId} Court Camera`,
                        url: phoneJoinUrl,
                      })
                      .catch(() => {})
                  }
                  className="h-9 rounded-xl bg-court-ink px-3 text-xs font-bold text-white active:scale-95"
                >
                  Share
                </button>
              )}
            </div>
          </div>
        )}

        {/* Multi-Camera Video Grid + Broadcast HUD */}
        <div className="relative overflow-hidden rounded-2xl bg-stone-950 p-2">
          {feeds.length === 0 ? (
            <div className="flex aspect-video flex-col items-center justify-center p-6 text-center text-white/75">
              <div className="text-3xl">🎥</div>
              <p className="mt-2 text-sm font-bold text-white">No cameras connected yet</p>
              <p className="mt-1 max-w-sm text-xs text-white/60">
                Add a local webcam/phone camera or share the Phone Camera link to stream multiple angles with live scoreboard HUD and AI tracking.
              </p>
            </div>
          ) : (
            <div
              className={`grid gap-2 ${
                feeds.length === 1 ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2"
              }`}
            >
              {feeds.map((feed) => (
                <CameraTile
                  key={feed.id}
                  feed={feed}
                  onLabelChange={(id, nextLabel) =>
                    setFeeds((prev) =>
                      prev.map((f) => (f.id === id ? { ...f, label: nextLabel } : f)),
                    )
                  }
                  onToggleAi={(id) =>
                    setFeeds((prev) =>
                      prev.map((f) => (f.id === id ? { ...f, aiEnabled: !f.aiEnabled } : f)),
                    )
                  }
                  onToggleMirror={(id) =>
                    setFeeds((prev) =>
                      prev.map((f) => (f.id === id ? { ...f, mirrored: !f.mirrored } : f)),
                    )
                  }
                  onRemove={removeFeed}
                  registerVideo={registerVideo}
                />
              ))}
            </div>
          )}

          {showHud && (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-black/80 px-3 py-1.5 text-xs font-extrabold text-white ring-1 ring-white/10">
              <div className="flex items-center gap-2">
                <span className="inline-block h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
                <span className="text-court-soft">TEAM A</span>
                <span className="tabular text-base">{score.A}</span>
                <span className="text-white/40">–</span>
                <span className="tabular text-base">{score.B}</span>
                <span className="text-away-soft">TEAM B</span>
              </div>
              <div className="tabular flex items-center gap-2 text-[11px] text-white/80">
                <span>{clockLabel}</span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[9px] uppercase ${
                    clockRunning ? "bg-emerald-500/25 text-emerald-300" : "bg-white/10 text-white/60"
                  }`}
                >
                  {clockRunning ? "Live" : "Paused"}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Team Appearance & Jersey Context */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex items-center gap-2 rounded-xl bg-white/70 px-3 py-1.5 ring-1 ring-black/5">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-court-soft" />
            <span className="text-[11px] font-bold text-muted">Team A Kit</span>
            <input
              type="text"
              value={teamColors.A}
              maxLength={28}
              onChange={(e) => setTeamColors((c) => ({ ...c, A: e.target.value }))}
              placeholder="e.g. White / Light"
              className="min-w-0 flex-1 bg-transparent text-xs font-bold text-ink focus:outline-none"
            />
          </label>
          <label className="flex items-center gap-2 rounded-xl bg-white/70 px-3 py-1.5 ring-1 ring-black/5">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-away-soft" />
            <span className="text-[11px] font-bold text-muted">Team B Kit</span>
            <input
              type="text"
              value={teamColors.B}
              maxLength={28}
              onChange={(e) => setTeamColors((c) => ({ ...c, B: e.target.value }))}
              placeholder="e.g. Black / Dark"
              className="min-w-0 flex-1 bg-transparent text-xs font-bold text-ink focus:outline-none"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <button
            type="button"
            onClick={() => setShowJerseys((s) => !s)}
            className="font-bold text-court-ink underline-offset-2 hover:underline"
          >
            {showJerseys
              ? "Hide session jersey numbers"
              : missingJerseysCount > 0
                ? `Tag jersey #s (${missingJerseysCount} on court missing)`
                : "Edit session jersey #s"}
          </button>
          <label className="flex items-center gap-1.5 font-semibold text-muted">
            <input
              type="checkbox"
              checked={showHud}
              onChange={(e) => setShowHud(e.target.checked)}
              className="rounded"
            />
            Scoreboard HUD
          </label>
        </div>

        {showJerseys && (
          <div className="grid grid-cols-2 gap-2 rounded-2xl bg-black/[0.04] p-2.5">
            {roster
              .filter((p) => court.has(p.id))
              .map((p) => (
                <label
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-white/80 px-2.5 py-1.5 text-xs ring-1 ring-black/5"
                >
                  <span className="truncate font-bold">
                    <span
                      className={`mr-1.5 inline-block h-2 w-2 rounded-full ${
                        p.team === "A" ? "bg-court-soft" : "bg-away-soft"
                      }`}
                    />
                    {shortName(p.name)}
                  </span>
                  <input
                    type="text"
                    maxLength={3}
                    placeholder="#"
                    value={jerseyOverrides[p.id] ?? p.jersey ?? ""}
                    onChange={(e) =>
                      setJerseyOverrides((prev) => ({
                        ...prev,
                        [p.id]: e.target.value.replace(/[^0-9]/g, ""),
                      }))
                    }
                    className="w-10 rounded-md bg-black/[0.05] px-1.5 py-0.5 text-center font-mono text-xs font-extrabold"
                  />
                </label>
              ))}
          </div>
        )}
      </div>

      {/* Vision AI Stat Tracker Bar */}
      <div className="glass-2 space-y-2.5 rounded-3xl p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="label text-ink">AI Vision Stat Tracker</div>
            <p className="text-xs font-medium text-muted">{aiStatus}</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={feeds.length === 0 || analyzing}
              onClick={() => void runAnalysis(true)}
              className="h-9 rounded-full bg-white/90 px-3 text-xs font-bold text-ink ring-1 ring-black/10 disabled:opacity-40 active:scale-95"
            >
              {analyzing ? "Scanning…" : "Analyze Clip Now"}
            </button>
            <button
              type="button"
              disabled={feeds.length === 0}
              onClick={() => {
                setAiRunning((r) => {
                  const next = !r;
                  setAiStatus(next ? `Auto-tracking every ${intervalSec}s` : "AI tracking paused");
                  return next;
                });
              }}
              className={`h-9 rounded-full px-4 text-xs font-extrabold text-white shadow-xs disabled:opacity-40 active:scale-95 ${
                aiRunning ? "bg-loss" : "bg-win"
              }`}
            >
              {aiRunning ? "Pause AI" : "Start AI Tracking"}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
          <label className="flex items-center gap-1.5 font-semibold text-muted">
            <span>Interval:</span>
            <select
              value={intervalSec}
              onChange={(e) => setIntervalSec(Number(e.target.value) as 3 | 5 | 8)}
              className="rounded-lg bg-white/80 px-2 py-1 text-xs font-bold text-ink ring-1 ring-black/10"
            >
              <option value={3}>3s (Fast)</option>
              <option value={5}>5s (Balanced)</option>
              <option value={8}>8s (Low usage)</option>
            </select>
          </label>

          <label className="flex items-center gap-1.5 font-semibold text-muted">
            <input
              type="checkbox"
              checked={autoLogClear}
              onChange={(e) => {
                const next = e.target.checked;
                setAutoLogClear(next);
                writeAutoLogPref(next);
              }}
              className="rounded"
            />
            Auto-log clear plays (1-tap Undo)
          </label>

          <label className="flex items-center gap-1.5 font-semibold text-muted">
            <input
              type="checkbox"
              checked={motionGate}
              onChange={(e) => setMotionGate(e.target.checked)}
              className="rounded"
            />
            Skip idle frames
          </label>
        </div>

        {visionConfigured === false && setupHint && (
          <div className="rounded-2xl bg-amber-500/10 p-3 text-xs text-amber-950 ring-1 ring-amber-500/25">
            <div className="font-extrabold">Gemini Vision API not configured yet</div>
            <p className="mt-0.5 text-amber-900">{setupHint}</p>
            <p className="mt-1 text-[11px] text-amber-800">
              Your multi-camera stream &amp; HUD still work right now—you can score manually below or with Voice Entry while filming.
            </p>
          </div>
        )}
      </div>

      {/* Uncertain Plays Confirmation Queue */}
      {pendingQueue.length > 0 && (
        <div className="glass-2 space-y-2 rounded-3xl p-3.5">
          <div className="flex items-center justify-between">
            <span className="label text-amber-700">
              Needs Confirmation ({pendingQueue.length})
            </span>
            <button
              type="button"
              onClick={() => setPendingQueue([])}
              className="text-xs font-bold text-muted"
            >
              Clear all
            </button>
          </div>

          <div className="space-y-2">
            {pendingQueue.map((item) => {
              const primaryEv = item.events.find(
                (e) => e.type !== "ZONE" && e.type !== "AST",
              );
              return (
                <div
                  key={item.id}
                  className="flex flex-col gap-2.5 rounded-2xl bg-white/80 p-2.5 ring-1 ring-black/5 sm:flex-row sm:items-center"
                >
                  {item.previewDataUrl && (
                    <div
                      role="img"
                      aria-label={item.summary}
                      className="h-16 w-28 shrink-0 rounded-xl bg-stone-900 bg-cover bg-center ring-1 ring-black/10"
                      style={{ backgroundImage: `url(${item.previewDataUrl})` }}
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                          item.confidence === "medium"
                            ? "bg-amber-500/15 text-amber-800"
                            : "bg-loss/15 text-loss"
                        }`}
                      >
                        {item.confidence} {Math.round(item.confidenceScore * 100)}%
                      </span>
                      <span className="truncate text-sm font-extrabold text-ink">
                        {item.summary}
                      </span>
                    </div>
                    {item.reason && (
                      <p className="text-[11px] text-muted">{item.reason}</p>
                    )}
                    {primaryEv && (
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-muted">
                          Player:
                        </span>
                        <select
                          value={primaryEv.playerId}
                          onChange={(e) =>
                            swapActorOnPending(item.id, Number(e.target.value))
                          }
                          className="rounded-lg bg-black/[0.05] px-2 py-0.5 text-xs font-bold text-ink"
                        >
                          {roster.map((r) => (
                            <option key={r.id} value={r.id}>
                              Team {r.team} · {r.name}
                              {r.jersey ? ` #${r.jersey}` : ""}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        commitDetectedPlay(item);
                        setPendingQueue((prev) => prev.filter((x) => x.id !== item.id));
                      }}
                      className="h-9 rounded-xl bg-win px-3 text-xs font-extrabold text-white active:scale-95"
                    >
                      ✓ Log
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingQueue((prev) => prev.filter((x) => x.id !== item.id))
                      }
                      className="h-9 rounded-xl bg-black/[0.06] px-2.5 text-xs font-bold text-muted active:scale-95"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Recent AI Auto-Logged Feed with 1-tap Undo */}
      {autoLogged.length > 0 && (
        <div className="glass-1 rounded-2xl p-3">
          <div className="label mb-1.5 text-[10px] text-muted">
            Recently Auto-Logged by Camera AI
          </div>
          <div className="flex flex-wrap gap-1.5">
            {autoLogged.map((a) => (
              <div
                key={a.id}
                className="flex items-center gap-1.5 rounded-full bg-white/80 py-1 pl-3 pr-1.5 text-xs font-bold text-ink ring-1 ring-black/5"
              >
                <span>{a.summary}</span>
                <button
                  type="button"
                  onClick={() => {
                    onUndoGroup(a.grp);
                    setAutoLogged((prev) => prev.filter((x) => x.id !== a.id));
                  }}
                  className="rounded-full bg-loss/10 px-2 py-0.5 text-[10px] font-extrabold text-loss active:scale-95"
                >
                  Undo
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
