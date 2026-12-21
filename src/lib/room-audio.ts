"use client";

/**
 * Room voice — WebRTC peer-to-peer audio for EVERY study room.
 *
 * Signaling rides the existing room WebSocket ({t:"rtc"} relayed by the
 * Durable Object to the target peer only); media is peer-to-peer, so there
 * is no media server to run or pay for (STUN is a free, stateless
 * directory service). Mesh scales to the room cap comfortably.
 *
 * Model: "join voice" = your mic goes live to the room; everyone else
 * hears you and you hear them. Leave voice closes the peers. Mute toggles
 * the outgoing track without leaving.
 */
import * as React from "react";
import { subscribeRealtime, sendRealtime } from "@/lib/realtime-client";
import type { ServerMessage } from "@/realtime/types";

const ICE: RTCConfiguration = {
  iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }],
};

type AudioState = {
  joined: boolean;
  joining: boolean;
  muted: boolean;
  error: string | null;
  /** userIds with mic connected */
  speakers: string[];
  /** userids currently talking (level above threshold) */
  talking: string[];
  /** remote audio couldn't autoplay — user must tap listen */
  needListen: boolean;
};

export function useRoomAudio(roomId: string, myUserId: string | undefined, onlineIds: string[]) {
  const [state, setState] = React.useState<AudioState>({
    joined: false,
    joining: false,
    muted: false,
    error: null,
    speakers: [],
    talking: [],
    needListen: false,
  });

  const pcs = React.useRef(new Map<string, RTCPeerConnection>());
  const localStream = React.useRef<MediaStream | null>(null);
  const audioEls = React.useRef(new Map<string, HTMLAudioElement>());
  const analysers = React.useRef(new Map<string, { ctx: AudioContext; raf: number; last: number }>());
  const onlineIdsRef = React.useRef<string[]>(onlineIds);
  const joinedRef = React.useRef(false);
  React.useEffect(() => {
    onlineIdsRef.current = onlineIds;
  }, [onlineIds]);
  React.useEffect(() => {
    joinedRef.current = state.joined;
  }, [state.joined]);

  const emit = React.useCallback((patch: Partial<AudioState>) => {
    setState((prev) => ({ ...prev, ...patch }));
  }, []);

  const stopAnalyser = React.useCallback((uid: string) => {
    const a = analysers.current.get(uid);
    if (!a) return;
    cancelAnimationFrame(a.raf);
    analysers.current.delete(uid);
    void a.ctx.close().catch(() => undefined);
  }, []);

  const attachRemote = React.useCallback(
    (uid: string, stream: MediaStream) => {
      let el = audioEls.current.get(uid);
      if (!el) {
        el = document.createElement("audio");
        el.autoplay = true;
        el.dataset.peer = uid;
        (el as HTMLAudioElement & { playsInline: boolean }).playsInline = true;
        document.body.appendChild(el);
        audioEls.current.set(uid, el);
      }
      el.srcObject = stream;
      void el
        .play()
        .then(() => emit({ needListen: false }))
        .catch(() => emit({ needListen: true }));

      // talking indicator (throttled rAF level check)
      stopAnalyser(uid);
      try {
        const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new Ctor();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const buf = new Uint8Array(analyser.frequencyBinCount);
        let lastEmit = 0;
        const loop = () => {
          analyser.getByteFrequencyData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += buf[i];
          const level = sum / buf.length;
          const now = performance.now();
          if (now - lastEmit > 250) {
            lastEmit = now;
            setState((prev) => {
              const has = prev.talking.includes(uid);
              if (level > 22 !== has) {
                const talking = level > 22 ? [...prev.talking, uid] : prev.talking.filter((t) => t !== uid);
                return { ...prev, talking };
              }
              return prev;
            });
          }
          const entry = analysers.current.get(uid);
          if (entry) entry.raf = requestAnimationFrame(loop);
        };
        analysers.current.set(uid, { ctx, raf: requestAnimationFrame(loop), last: 0 });
      } catch {
        /* indicator is cosmetic — audio still works */
      }
    },
    [emit, stopAnalyser],
  );

  const ensurePeer = React.useCallback(
    (uid: string, initiator: boolean): RTCPeerConnection => {
      const existing = pcs.current.get(uid);
      if (existing) return existing;

      const pc = new RTCPeerConnection(ICE);
      pcs.current.set(uid, pc);

      // Send my mic if I have one; otherwise receive-only.
      if (localStream.current) {
        for (const track of localStream.current.getTracks()) pc.addTrack(track, localStream.current);
      } else {
        pc.addTransceiver("audio", { direction: "recvonly" });
      }

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          sendRealtime({ t: "rtc", room: roomId, to: uid, data: { ice: e.candidate.toJSON() } });
        }
      };
      pc.ontrack = (e) => {
        // Renegotiated tracks (sender.replaceTrack) arrive with NO stream
        // association — e.streams is empty. Wrap the track so audio always
        // plays.
        const stream = e.streams[0] ?? new MediaStream([e.track]);
        attachRemote(uid, stream);
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "connected") {
          setState((prev) => ({
            ...prev,
            speakers: prev.speakers.includes(uid) ? prev.speakers : [...prev.speakers, uid],
          }));
        } else if (pc.connectionState === "failed" || pc.connectionState === "closed") {
          stopAnalyser(uid);
          pcs.current.delete(uid);
          setState((prev) => ({
            ...prev,
            speakers: prev.speakers.filter((s) => s !== uid),
            talking: prev.talking.filter((s) => s !== uid),
          }));
        }
      };

      if (initiator) {
        void (async () => {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          sendRealtime({ t: "rtc", room: roomId, to: uid, data: { sdp: pc.localDescription?.toJSON() } });
        })().catch(() => undefined);
      }
      return pc;
    },
    [attachRemote, roomId, stopAnalyser],
  );

  // Handle inbound signaling
  React.useEffect(() => {
    const off = subscribeRealtime((msg: ServerMessage) => {
      if (msg.t !== "rtc" || msg.room !== roomId || msg.from === myUserId) return;
      const data = msg.data as { sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit };
      if (data.sdp) {
        const sdp = data.sdp;
        const pc = ensurePeer(msg.from, false);
        void (async () => {
          try {
            await pc.setRemoteDescription(sdp);
            if (sdp.type === "offer") {
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              sendRealtime({ t: "rtc", room: roomId, to: msg.from, data: { sdp: pc.localDescription?.toJSON() } });
            }
          } catch {
            /* renegotiation races are recoverable by ICE restart later */
          }
        })();
      } else if (data.ice) {
        void pcs.current.get(msg.from)?.addIceCandidate(data.ice).catch(() => undefined);
      }
    });
    return off;
  }, [ensurePeer, myUserId, roomId]);

  // While I'm in voice, call anyone new who appears online.
  React.useEffect(() => {
    if (!state.joined) return;
    for (const uid of onlineIds) {
      if (uid !== myUserId && !pcs.current.has(uid)) ensurePeer(uid, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onlineIds.join(","), state.joined]);

  const join = React.useCallback(async () => {
    if (state.joined || state.joining) return;
    emit({ joining: true, error: null });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      localStream.current = stream;
      joinedRef.current = true;
      emit({ joined: true, joining: false, muted: false });

      // Peers created while I was only LISTENING (or before I had a mic)
      // are receive-only — attach the mic now and renegotiate.
      for (const [uid, pc] of pcs.current) {
        // Find the audio transceiver the runtime-safe way: RTCRtpTransceiver
        // has NO .kind in the spec, and sender.track is null while a peer is
        // still receive-only — but receiver.track.kind exists from creation.
        const tx = pc.getTransceivers().find(
          (t) => t.receiver.track?.kind === "audio" || t.sender.track?.kind === "audio",
        );
        if (!tx) continue;
        tx.direction = "sendrecv";
        await tx.sender.replaceTrack(stream.getAudioTracks()[0] ?? null).catch(() => undefined);
        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          sendRealtime({ t: "rtc", room: roomId, to: uid, data: { sdp: pc.localDescription?.toJSON() } });
        } catch {
          /* this peer keeps listening; the next reconnect retries */
        }
      }

      // Offer to everyone already online who has no connection yet.
      for (const uid of onlineIdsRef.current) {
        if (uid !== myUserId && !pcs.current.has(uid)) ensurePeer(uid, true);
      }
    } catch {
      emit({
        joining: false,
        error: "Microphone blocked — allow mic access in your browser, then try again.",
      });
    }
  }, [emit, ensurePeer, myUserId, state.joined, state.joining]);

  const leave = React.useCallback(() => {
    for (const [uid, pc] of pcs.current) {
      try {
        pc.close();
      } catch {
        /* already closed */
      }
      stopAnalyser(uid);
      const el = audioEls.current.get(uid);
      if (el) {
        el.srcObject = null;
        el.remove();
        audioEls.current.delete(uid);
      }
    }
    pcs.current.clear();
    localStream.current?.getTracks().forEach((t) => t.stop());
    localStream.current = null;
    emit({ joined: false, joining: false, muted: false, talking: [], speakers: [], needListen: false });
  }, [emit, stopAnalyser]);

  const toggleMute = React.useCallback(() => {
    const stream = localStream.current;
    if (!stream) return;
    const next = !state.muted;
    for (const track of stream.getAudioTracks()) track.enabled = !next;
    emit({ muted: next });
  }, [emit, state.muted]);

  /** Grant playback after a gesture when autoplay was blocked. */
  const armPlayback = React.useCallback(() => {
    for (const el of audioEls.current.values()) void el.play().catch(() => undefined);
    emit({ needListen: false });
  }, [emit]);

  React.useEffect(() => {
    return () => {
      // unmount cleanup — close everything
      for (const pc of pcs.current.values()) {
        try {
          pc.close();
        } catch {
          /* noop */
        }
      }
      pcs.current.clear();
      localStream.current?.getTracks().forEach((t) => t.stop());
      for (const a of analysers.current.values()) cancelAnimationFrame(a.raf);
      analysers.current.clear();
      for (const el of audioEls.current.values()) el.remove();
      audioEls.current.clear();
    };
  }, []);


  return { ...state, join, leave, toggleMute, armPlayback };
}
