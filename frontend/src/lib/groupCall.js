// Live audio for group practice.
//
// Audio travels directly between members' browsers (WebRTC). The server only
// passes connection messages along (Socket.IO, see src/lib/realtime.js) and
// counts minutes. Each pair of members has one connection; the member who
// joins later always starts it, so two people never "call" each other at
// the same moment.
import api from "../api/axios";
import { getSocket } from "./realtime";
import { requestMic } from "./microphone";

const FALLBACK_ICE = [
  { urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] },
];

let iceCache = null;
async function loadIceServers() {
  if (iceCache && iceCache.until > Date.now()) return iceCache.servers;
  try {
    const { data } = await api.get("/api/group/ice");
    const servers = data.iceServers?.length ? data.iceServers : FALLBACK_ICE;
    iceCache = { servers, until: Date.now() + 60 * 60 * 1000 };
    return servers;
  } catch {
    return FALLBACK_ICE;
  }
}

// Socket.IO call with an acknowledgement, as a promise.
export function groupRequest(event, payload, timeoutMs = 60000) {
  const socket = getSocket();
  if (!socket) return Promise.resolve({ ok: false, error: "signed-out" });
  return new Promise((resolve) => {
    socket.timeout(timeoutMs).emit(event, payload, (err, reply) =>
      resolve(
        err
          ? {
              ok: false,
              error: "timeout",
              message:
                "We couldn't reach the server. Check your connection and try again.",
            }
          : reply,
      ),
    );
  });
}

// Invite codes: 6 letters/numbers, no 0/O or 1/I/L (see the server).
export const CODE_LENGTH = 6;
export function normaliseCode(value) {
  return String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, CODE_LENGTH);
}

// Link that opens the join screen for a code.
export function inviteLink(code) {
  return `${window.location.origin}/app/group-practice/join/${code}`;
}

// Looks up a live call by its code without joining it.
export function lookupCode(code) {
  return groupRequest("group:lookup", { code: normaliseCode(code) }, 20000);
}

// Watches the open-rooms list. Returns a function that stops watching.
export function watchRooms(onRooms, onConnection) {
  const socket = getSocket();
  if (!socket) {
    onConnection?.("signed-out");
    return () => {};
  }
  const subscribe = () => {
    onConnection?.("connected");
    socket.emit("group:lobby", { watch: true }, (reply) => {
      if (reply?.rooms) onRooms(reply.rooms);
    });
  };
  const down = () => onConnection?.("connecting");
  socket.on("group:rooms", onRooms);
  socket.on("connect", subscribe);
  socket.on("disconnect", down);
  if (socket.connected) subscribe();
  else onConnection?.("connecting");
  return () => {
    socket.off("group:rooms", onRooms);
    socket.off("connect", subscribe);
    socket.off("disconnect", down);
    if (socket.connected) socket.emit("group:lobby", { watch: false });
  };
}

const SPEAKING_LEVEL = 0.035;

// Round 29 (big calls): waits until the browser has found its network
// addresses (at most 2 seconds), so the offer sent to Cloudflare has them.
function iceGathered(pc) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", check);
      resolve();
    };
    const check = () => {
      if (pc.iceGatheringState === "complete") done();
    };
    const timer = setTimeout(done, 2000);
    pc.addEventListener("icegatheringstatechange", check);
  });
}

// Round 29: turns on Opus DTX (almost no data while someone is silent).
function withDtx(sdp) {
  const pt = /a=rtpmap:(\d+) opus\/48000/i.exec(sdp || "")?.[1];
  if (!pt) return sdp;
  const fmtp = new RegExp(`a=fmtp:${pt} ([^\r\n]*)`);
  if (fmtp.test(sdp)) {
    return sdp.replace(fmtp, (line, params) =>
      /usedtx=/.test(params) ? line : `${line};usedtx=1`,
    );
  }
  return sdp.replace(
    new RegExp(`(a=rtpmap:${pt} [^\r\n]*\r?\n)`),
    `$1a=fmtp:${pt} usedtx=1\r\n`,
  );
}

// One live call. `onChange(snapshot)` runs whenever anything changes.
export class GroupCall {
  constructor(onChange) {
    this.onChange = onChange;
    this.socket = getSocket();
    this.selfId = null;
    this.room = null;
    this.members = new Map(); // userId -> member (from server)
    this.peers = new Map(); // userId -> { pc, offerer, pending, audio, state }
    this.speaking = new Set();
    this.localStream = null;
    this.micError = null;
    this.muted = false;
    this.hand = false;
    this.usage = null;
    this.status = "idle"; // idle | joining | live | ended
    this.endReason = null;
    this.audioBlocked = false;
    this.handlers = [];
    this.meters = new Map();
    this.audioCtx = null;
    this.closed = false;
    this.joinedAt = null;
  }

  snapshot() {
    return {
      status: this.status,
      joinedAt: this.joinedAt,
      endReason: this.endReason,
      selfId: this.selfId,
      room: this.room,
      members: [...this.members.values()].map((m) => ({
        ...m,
        isSelf: m.userId === this.selfId,
        speaking: this.speaking.has(m.userId),
        connection:
          m.userId === this.selfId
            ? "connected"
            : this.room?.sfu
              ? this.sfu?.state || "connecting"
              : this.peers.get(m.userId)?.state || "connecting",
      })),
      muted: this.muted,
      hand: this.hand,
      micError: this.micError,
      usage: this.usage,
      audioBlocked: this.audioBlocked,
      hasMic: Boolean(this.localStream),
      isHost: this.room?.hostId === this.selfId,
      awayNotice: Boolean(this.awayNotice),
    };
  }

  emit() {
    if (!this.closed || this.status === "ended") this.onChange(this.snapshot());
  }

  on(event, fn) {
    this.socket.on(event, fn);
    this.handlers.push([event, fn]);
  }

  // Uses the stream the member already allowed on the join screen. Without
  // one they join to listen, and can turn the mic on later with Unmute.
  useStream(stream) {
    if (!stream) {
      this.micError = this.micError || "listen-only";
      this.muted = true;
      return;
    }
    this.localStream = stream;
    this.micError = null;
    this.muted = false;
    this.meter(this.selfIdOrLocal(), stream);
  }

  // Turns the microphone on during a call (after joining without it).
  // Returns { ok } or { error } (see requestMic).
  async enableMic() {
    if (this.localStream) {
      this.setMuted(false);
      return { ok: true };
    }
    const result = await requestMic();
    if (this.closed || this.status === "ended") {
      result.stream?.getTracks().forEach((t) => t.stop());
      return { error: "ended" };
    }
    if (result.error) {
      this.micError = result.error;
      this.emit();
      return result;
    }
    this.localStream = result.stream;
    const track = result.stream.getAudioTracks()[0];
    // Round 29 (big call): start sharing the voice through Cloudflare.
    if (this.room?.sfu && this.sfu && !this.sfu.pub) this.sfuPublish();
    // Every connection already has an audio slot, so the new track simply
    // starts flowing: no reconnecting needed.
    for (const peer of this.peers.values()) {
      const sender = peer.transceiver?.sender;
      if (sender) sender.replaceTrack(track).catch(() => {});
    }
    this.micError = null;
    this.meter(this.selfIdOrLocal(), result.stream);
    this.setMuted(false);
    return { ok: true };
  }

  selfIdOrLocal() {
    return this.selfId || "__self";
  }

  // `action` is { create: {mode, topic, categoryId, categoryTitle, prompt,
  // private, max} } or { create: { scheduledId } },
  // { roomId } or { code }. `stream` is the microphone the member allowed
  // (none = join to listen only).
  async join(action, { stream = null } = {}) {
    if (!this.socket) {
      this.end("signed-out");
      return;
    }
    this.status = "joining";
    this.emit();
    // Unlock audio playback while we still have the tap that started this.
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        this.audioCtx = new Ctx();
        this.audioCtx.resume?.();
      }
    } catch {
      this.audioCtx = null;
    }

    this.useStream(stream);
    this.iceServers = await loadIceServers();
    if (this.closed) return;

    this.bindSocket();
    await this.enterRoom(action);
  }

  async enterRoom(action) {
    const reply = action.create
      ? await groupRequest("group:create", action.create)
      : action.code
        ? await groupRequest("group:join", { code: action.code })
        : await groupRequest("group:join", { roomId: action.roomId });
    if (this.closed) {
      if (reply?.ok) this.socket.emit("group:leave");
      return;
    }
    if (!reply?.ok && reply?.error === "gone" && action.recreate) {
      // The room closed while we were offline (e.g. we were alone in it):
      // open it again with the same topic.
      await this.enterRoom({ create: action.recreate });
      return;
    }
    if (!reply?.ok) {
      if (reply?.usage) this.usage = reply.usage;
      this.end(reply?.error || "error", reply?.message);
      return;
    }

    // Move the local level meter over to our real id.
    if (this.meters.has("__self")) {
      this.meters.set(reply.self.userId, this.meters.get("__self"));
      this.meters.delete("__self");
    }
    this.selfId = reply.self.userId;
    this.room = reply.room;
    this.usage = reply.usage;
    this.members = new Map(reply.room.members.map((m) => [m.userId, m]));
    this.status = "live";
    this.joinedAt = this.joinedAt || Date.now();
    this.emit();
    this.keepAwake();

    if (this.muted) this.sendState({ muted: true });
    // Round 29: big calls go through Cloudflare instead of phone to phone.
    if (this.room.sfu) {
      this.sfuStart();
      return;
    }
    // We joined last, so we start a connection to everyone already here.
    for (const other of reply.others) this.connectTo(other.userId, true);
  }

  bindSocket() {
    this.on("group:member-joined", ({ member }) => {
      this.members.set(member.userId, member);
      this.sfuSync();
      this.emit();
      // They'll call us; get ready for their offer.
    });
    this.on("group:member-left", ({ userId }) => {
      this.members.delete(userId);
      this.dropPeer(userId);
      this.sfuSync();
      this.emit();
    });
    this.on("group:member-updated", ({ member }) => {
      if (this.members.has(member.userId)) {
        this.members.set(member.userId, member);
        this.sfuSync();
        this.emit();
      }
    });
    this.on("group:host", ({ hostId }) => {
      if (this.room) this.room = { ...this.room, hostId };
      this.emit();
    });
    this.on("group:prompt", (p) => {
      if (this.room) this.room = { ...this.room, ...p };
      this.emit();
    });
    this.on("group:usage", (usage) => {
      this.usage = usage;
      this.emit();
    });
    // Credits (Dec 2026): { reason: "no-credits" } when the credits ran out.
    this.on("group:time-up", (p) => this.end(p?.reason === "no-credits" ? "no-credits" : "time-up"));
    this.on("group:ended", ({ reason }) => this.end(reason));
    this.on("group:signal", ({ from, data }) => this.handleSignal(from, data));
    // After a network drop: take our seat back in the same room.
    const rejoin = () => this.rejoin();
    this.socket.io.on("reconnect", rejoin);
    this.handlers.push(["__reconnect", rejoin]);
    this.watchBackground();
  }

  // Back in the same room after the connection dropped (phone locked, app
  // in the background). The server keeps our seat for a couple of minutes;
  // after that the room is opened again with the same topic and code.
  rejoin() {
    if (this.status !== "live" || !this.room || this.rejoining) return;
    this.rejoining = true;
    for (const id of [...this.peers.keys()]) this.dropPeer(id);
    this.sfuStop();
    const { id, mode, topic, categoryId, categoryTitle, prompt, code } =
      this.room;
    this.enterRoom({
      roomId: id,
      // Same topic, privacy and (if still free) the same invite code.
      recreate: {
        mode,
        topic,
        categoryId,
        categoryTitle,
        prompt,
        code,
        max: this.room.unlimited ? "unlimited" : this.room.max,
        private: Boolean(this.room.private),
      },
    }).finally(() => {
      this.rejoining = false;
    });
  }

  // Phones pause web apps in the background (iPhone always does, Android
  // sometimes). When the member comes back: reconnect, get the microphone
  // back if the phone stopped it, and rebuild any audio links that broke.
  watchBackground() {
    if (typeof document === "undefined") return;
    const onVisible = async () => {
      if (document.visibilityState === "hidden") {
        this.hiddenAt = Date.now();
        // Round 19 (Sheriff): notice if another app takes the microphone.
        const t = this.localStream?.getAudioTracks()[0];
        if (t && this.status === "live") {
          const mark = () => {
            this.micTaken = true;
          };
          t.addEventListener("mute", mark, { once: true });
          t.addEventListener("ended", mark, { once: true });
        }
        return;
      }
      if (this.status !== "live") return;
      {
        const t = this.localStream?.getAudioTracks()[0];
        if (this.micTaken || (t && (t.readyState === "ended" || t.muted))) {
          this.awayNotice = true;
          this.emit();
        }
        this.micTaken = false;
      }
      const hiddenFor = this.hiddenAt ? Date.now() - this.hiddenAt : 0;
      this.hiddenAt = null;
      this.keepAwake();
      this.audioCtx?.resume?.().catch(() => {});
      await this.restoreMic();
      if (!this.socket.connected) {
        // The "reconnect" event then rejoins the room.
        this.socket.connect();
        return;
      }
      const broken = this.room?.sfu
        ? this.sfuBroken()
        : [...this.peers.values()].some((p) => p.state !== "connected");
      const missing =
        !this.room?.sfu &&
        [...this.members.keys()].some(
          (id) => id !== this.selfId && !this.peers.has(id),
        );
      if (broken || missing || hiddenFor > 20000) this.rejoin();
      else this.resumeAudio();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onVisible);
    window.addEventListener("online", onVisible);
    this.cleanups = [
      () => document.removeEventListener("visibilitychange", onVisible),
      () => window.removeEventListener("pageshow", onVisible),
      () => window.removeEventListener("online", onVisible),
    ];
  }

  // iPhone ends the microphone when the app is in the background. Ask for
  // it again (no prompt once allowed) and put it back on every link.
  async restoreMic() {
    const track = this.localStream?.getAudioTracks()[0];
    if (!track || track.readyState !== "ended") return;
    const result = await requestMic();
    if (!result.stream || this.status !== "live") {
      result.stream?.getTracks().forEach((t) => t.stop());
      return;
    }
    this.localStream = result.stream;
    const fresh = result.stream.getAudioTracks()[0];
    fresh.enabled = !this.muted;
    for (const peer of this.peers.values()) {
      peer.transceiver?.sender?.replaceTrack(fresh).catch(() => {});
    }
    this.sfu?.pubTransceiver?.sender?.replaceTrack(fresh).catch(() => {});
    this.meter(this.selfIdOrLocal(), result.stream);
    this.emit();
  }

  // Keeps the screen on during a call (locking it would pause the app on
  // iPhone) and tells the phone a call is playing.
  async keepAwake() {
    try {
      if ("wakeLock" in navigator && !this.wakeLock) {
        this.wakeLock = await navigator.wakeLock.request("screen");
        this.wakeLock.addEventListener?.("release", () => {
          this.wakeLock = null;
        });
      }
    } catch {
      this.wakeLock = null;
    }
    try {
      if ("mediaSession" in navigator) {
        navigator.mediaSession.metadata = new window.MediaMetadata({
          title: this.room?.topic || this.room?.categoryTitle || "Group practice",
          artist: "Loquiex group practice",
        });
        navigator.mediaSession.playbackState = "playing";
      }
    } catch {
      // Optional.
    }
  }

  newPeer(userId, offerer) {
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const peer = { pc, offerer, pending: [], audio: null, state: "connecting" };
    this.peers.set(userId, peer);

    pc.onicecandidate = (e) => {
      if (e.candidate) this.signal(userId, { candidate: e.candidate.toJSON() });
    };
    pc.ontrack = (e) => {
      const stream = e.streams[0] || new MediaStream([e.track]);
      this.playRemote(userId, peer, stream);
    };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      peer.state =
        s === "connected"
          ? "connected"
          : s === "failed"
            ? "failed"
            : "connecting";
      if (s === "failed" && peer.offerer) this.restart(userId);
      this.emit();
    };
    return peer;
  }

  // Every connection gets a two-way audio slot, even without a microphone,
  // so the mic can be switched on later without reconnecting.
  attachLocal(peer, transceiver) {
    const track = this.localStream?.getAudioTracks()[0] || null;
    if (transceiver) {
      transceiver.direction = "sendrecv";
      if (track) transceiver.sender.replaceTrack(track).catch(() => {});
      peer.transceiver = transceiver;
      return;
    }
    if (!this.placeholderStream) this.placeholderStream = new MediaStream();
    peer.transceiver = peer.pc.addTransceiver(track || "audio", {
      direction: "sendrecv",
      streams: [this.localStream || this.placeholderStream],
    });
  }

  async connectTo(userId, offerer) {
    this.dropPeer(userId);
    const peer = this.newPeer(userId, offerer);
    if (!offerer) return peer;
    this.attachLocal(peer);
    try {
      const offer = await peer.pc.createOffer();
      await peer.pc.setLocalDescription(offer);
      this.signal(userId, { description: peer.pc.localDescription });
    } catch (err) {
      console.error("group call offer", err);
    }
    return peer;
  }

  async restart(userId) {
    const peer = this.peers.get(userId);
    if (!peer || this.closed) return;
    try {
      const offer = await peer.pc.createOffer({ iceRestart: true });
      await peer.pc.setLocalDescription(offer);
      this.signal(userId, { description: peer.pc.localDescription });
    } catch {
      this.connectTo(userId, true);
    }
  }

  signal(to, data) {
    this.socket.emit("group:signal", { to, data });
  }

  async handleSignal(from, data) {
    if (this.closed || !this.members.has(from)) return;
    let peer = this.peers.get(from);
    try {
      if (data.description) {
        const desc = data.description;
        if (desc.type === "offer") {
          // A new call from someone (or a restart of an existing one).
          if (!peer || peer.offerer) peer = await this.connectTo(from, false);
          await peer.pc.setRemoteDescription(desc);
          const transceiver = peer.pc
            .getTransceivers()
            .find((t) => t.receiver.track?.kind === "audio");
          if (!peer.attached) {
            this.attachLocal(peer, transceiver);
            peer.attached = true;
          }
          const answer = await peer.pc.createAnswer();
          await peer.pc.setLocalDescription(answer);
          this.signal(from, { description: peer.pc.localDescription });
        } else if (peer) {
          await peer.pc.setRemoteDescription(desc);
        }
        for (const c of peer.pending.splice(0)) {
          await peer.pc.addIceCandidate(c).catch(() => {});
        }
      } else if (data.candidate && peer) {
        if (peer.pc.remoteDescription) {
          await peer.pc.addIceCandidate(data.candidate).catch(() => {});
        } else {
          peer.pending.push(data.candidate);
        }
      }
    } catch (err) {
      console.error("group call signal", err);
    }
  }

  playRemote(userId, peer, stream) {
    if (!peer.audio) {
      peer.audio = new Audio();
      peer.audio.autoplay = true;
      peer.audio.setAttribute("playsinline", "");
    }
    peer.audio.srcObject = stream;
    peer.audio.play().then(
      () => {
        if (this.audioBlocked) {
          this.audioBlocked = false;
          this.emit();
        }
      },
      () => {
        this.audioBlocked = true;
        this.emit();
      },
    );
    this.meter(userId, stream);
  }

  // Tap-to-listen fallback for browsers that block audio until a tap.
  resumeAudio() {
    this.audioCtx?.resume?.();
    for (const peer of this.peers.values()) peer.audio?.play().catch(() => {});
    for (const p of this.sfu?.pulled.values() || []) p.audio?.play().catch(() => {});
    this.audioBlocked = false;
    this.emit();
  }

  // Lightweight level meter so members can see who is talking.
  meter(userId, stream) {
    if (!this.audioCtx) return;
    this.meters.get(userId)?.stop();
    try {
      const source = this.audioCtx.createMediaStreamSource(stream);
      const analyser = this.audioCtx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const data = new Float32Array(analyser.fftSize);
      const timer = setInterval(() => {
        analyser.getFloatTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) sum += data[i] * data[i];
        const id = userId === "__self" ? this.selfId : userId;
        if (!id) return;
        const member = this.members.get(id);
        const loud =
          Math.sqrt(sum / data.length) > SPEAKING_LEVEL && !member?.muted;
        if (loud !== this.speaking.has(id)) {
          if (loud) this.speaking.add(id);
          else this.speaking.delete(id);
          this.emit();
        }
      }, 150);
      this.meters.set(userId, {
        stop: () => {
          clearInterval(timer);
          source.disconnect();
        },
      });
    } catch {
      // Level meter is optional.
    }
  }

  dropPeer(userId) {
    const peer = this.peers.get(userId);
    if (!peer) return;
    this.peers.delete(userId);
    peer.pc.onconnectionstatechange = null;
    peer.pc.close();
    if (peer.audio) {
      peer.audio.pause();
      peer.audio.srcObject = null;
    }
    this.meters.get(userId)?.stop();
    this.meters.delete(userId);
    this.speaking.delete(userId);
  }

  // ---- Round 29: big calls (room.sfu) --------------------------------------
  // Each member sends their voice once to Cloudflare (the "pub" connection)
  // and hears the others through one more connection ("sub"). Only people
  // with their mic on are heard: someone who stays muted for a while is
  // dropped from the sub connection and added back when they unmute. That
  // keeps phones and data use light when 100+ people are in the call.

  sfuStart() {
    this.sfuStop();
    this.sfu = {
      pub: null,
      pubTransceiver: null,
      sub: null,
      fresh: true,
      pulled: new Map(), // userId -> { mid, track, audio }
      midOwner: new Map(), // mid -> userId
      mutedSince: new Map(), // userId -> time they were last heard
      queue: Promise.resolve(),
      timer: null,
      state: this.localStream ? "connecting" : "connected",
    };
    if (this.localStream) this.sfuPublish();
    this.sfuSync();
  }

  sfuStop() {
    const s = this.sfu;
    if (!s) return;
    this.sfu = null;
    clearTimeout(s.timer);
    clearTimeout(s.laterTimer);
    for (const userId of [...s.pulled.keys()]) this.sfuForget(s, userId);
    for (const pc of [s.pub, s.sub]) {
      if (!pc) continue;
      pc.onconnectionstatechange = null;
      pc.ontrack = null;
      pc.close();
    }
  }

  sfuBroken() {
    const s = this.sfu;
    if (!s) return true;
    return [s.pub, s.sub].some(
      (pc) =>
        pc && ["failed", "disconnected", "closed"].includes(pc.connectionState),
    );
  }

  sfuWatch(s, pc) {
    pc.onconnectionstatechange = () => {
      if (this.sfu !== s) return;
      const states = [s.pub, s.sub].filter(Boolean).map((p) => p.connectionState);
      s.state = states.includes("failed")
        ? "failed"
        : states.every((st) => st === "connected")
          ? "connected"
          : "connecting";
      this.emit();
      // A link broke for good: rebuild the call connection once it's back.
      if (pc.connectionState === "failed" && this.status === "live") {
        const now = Date.now();
        if (!this.sfuRetryAt || now - this.sfuRetryAt > 15000) {
          this.sfuRetryAt = now;
          this.rejoin();
        }
      }
    };
  }

  // Runs one change to the sub connection at a time.
  sfuQueue(s, task) {
    s.queue = s.queue.then(task).catch((err) => {
      console.error("group call (big)", err);
      if (this.sfu === s) this.sfuResetSub(s);
    });
    return s.queue;
  }

  async sfuPublish() {
    const s = this.sfu;
    const track = this.localStream?.getAudioTracks()[0];
    if (!s || s.pub || !track) return;
    const pc = new RTCPeerConnection({
      iceServers: this.iceServers,
      bundlePolicy: "max-bundle",
    });
    s.pub = pc;
    s.state = "connecting";
    this.sfuWatch(s, pc);
    try {
      s.pubTransceiver = pc.addTransceiver(track, { direction: "sendonly" });
      await pc.setLocalDescription(await pc.createOffer());
      await iceGathered(pc);
      let reply = null;
      for (let tries = 0; tries < 2 && this.sfu === s; tries += 1) {
        reply = await groupRequest("group:sfu-publish", {
          sdp: pc.localDescription.sdp,
          mid: s.pubTransceiver.mid,
        });
        if (reply?.ok) break;
      }
      if (this.sfu !== s) return;
      if (!reply?.ok) throw new Error(reply?.error || "publish failed");
      // Opus "DTX": send almost nothing while the speaker is silent.
      await pc.setRemoteDescription({ type: "answer", sdp: withDtx(reply.sdp) });
    } catch (err) {
      console.error("group call (big) mic", err);
      if (this.sfu === s) {
        s.state = "failed";
        this.emit();
      }
    }
  }

  // Works out whose voice to hear, a moment after anything changes.
  sfuSync() {
    const s = this.sfu;
    if (!s || !this.room?.sfu) return;
    clearTimeout(s.timer);
    s.timer = setTimeout(() => this.sfuQueue(s, () => this.sfuReconcile(s)), 250);
  }

  async sfuReconcile(s) {
    if (this.sfu !== s || this.status !== "live") return;
    const KEEP_MUTED_MS = 20000;
    const now = Date.now();
    const drop = [];
    let later = Infinity;
    for (const [userId, p] of s.pulled) {
      const m = this.members.get(userId);
      if (!m || m.track !== p.track) {
        drop.push(userId);
      } else if (m.muted || m.away) {
        const since = s.mutedSince.get(userId) || now;
        s.mutedSince.set(userId, since);
        if (now - since >= KEEP_MUTED_MS) drop.push(userId);
        else later = Math.min(later, since + KEEP_MUTED_MS - now);
      } else {
        s.mutedSince.delete(userId);
      }
    }
    if (drop.length && s.sub) await this.sfuClose(s, drop);

    const add = [...this.members.values()]
      .filter(
        (m) =>
          m.userId !== this.selfId &&
          m.track &&
          !m.muted &&
          !m.away &&
          !s.pulled.has(m.userId),
      )
      .map((m) => m.userId);
    for (let i = 0; i < add.length && this.sfu === s; i += 64) {
      await this.sfuPull(s, add.slice(i, i + 64));
    }
    if (later !== Infinity && this.sfu === s) {
      clearTimeout(s.laterTimer);
      s.laterTimer = setTimeout(() => this.sfuSync(), later + 50);
    }
  }

  sfuSubConnection(s) {
    if (s.sub) return s.sub;
    const pc = new RTCPeerConnection({
      iceServers: this.iceServers,
      bundlePolicy: "max-bundle",
    });
    s.sub = pc;
    this.sfuWatch(s, pc);
    pc.ontrack = (e) => {
      const userId = s.midOwner.get(e.transceiver?.mid);
      const p = userId && s.pulled.get(userId);
      if (!p || this.sfu !== s) return;
      if (!p.audio) {
        p.audio = new Audio();
        p.audio.autoplay = true;
        p.audio.setAttribute("playsinline", "");
      }
      const stream = new MediaStream([e.track]);
      p.audio.srcObject = stream;
      p.audio.play().then(
        () => {
          if (this.audioBlocked) {
            this.audioBlocked = false;
            this.emit();
          }
        },
        () => {
          this.audioBlocked = true;
          this.emit();
        },
      );
      this.meter(userId, stream);
    };
    return pc;
  }

  async sfuPull(s, userIds) {
    const pc = this.sfuSubConnection(s);
    const fresh = s.fresh;
    const reply = await groupRequest("group:sfu-pull", { userIds, fresh });
    if (this.sfu !== s) return;
    if (!reply?.ok) throw new Error(reply?.error || "pull failed");
    s.fresh = false;
    for (const t of reply.tracks || []) {
      s.midOwner.set(t.mid, t.userId);
      s.pulled.set(t.userId, { mid: t.mid, track: t.track, audio: null });
    }
    if (!reply.sdp || reply.renegotiate === false) return;
    await pc.setRemoteDescription({ type: "offer", sdp: reply.sdp });
    await pc.setLocalDescription(await pc.createAnswer());
    if (fresh) await iceGathered(pc);
    const done = await groupRequest("group:sfu-answer", {
      sdp: pc.localDescription.sdp,
    });
    if (!done?.ok && this.sfu === s) throw new Error("answer failed");
  }

  async sfuClose(s, userIds) {
    const pc = s.sub;
    const mids = [];
    for (const userId of userIds) {
      const p = s.pulled.get(userId);
      if (p) mids.push(p.mid);
      this.sfuForget(s, userId);
    }
    if (!mids.length) return;
    // The first slot carries the whole connection (BUNDLE): pausing it
    // instead of removing it avoids a short drop in everyone's sound.
    const tag = /a=group:BUNDLE ([^\s]+)/.exec(
      pc.currentLocalDescription?.sdp || "",
    )?.[1];
    for (const t of pc.getTransceivers()) {
      if (!mids.includes(t.mid) || t.stopped) continue;
      if (t.mid === tag || !t.stop) t.direction = "inactive";
      else t.stop();
    }
    await pc.setLocalDescription(await pc.createOffer());
    const reply = await groupRequest("group:sfu-close", {
      mids,
      sdp: pc.localDescription.sdp,
    });
    if (this.sfu !== s) return;
    if (!reply?.ok || !reply.sdp) throw new Error("close failed");
    await pc.setRemoteDescription({ type: "answer", sdp: reply.sdp });
  }

  // Stops playing one member's voice (their slot is closed separately).
  sfuForget(s, userId) {
    const p = s.pulled.get(userId);
    s.pulled.delete(userId);
    s.mutedSince.delete(userId);
    if (p) {
      s.midOwner.delete(p.mid);
      if (p.audio) {
        p.audio.pause();
        p.audio.srcObject = null;
      }
    }
    this.meters.get(userId)?.stop();
    this.meters.delete(userId);
    this.speaking.delete(userId);
  }

  // Something went wrong on the listening connection: start it again from
  // scratch with a new one (the next sync hears everyone again).
  sfuResetSub(s) {
    for (const userId of [...s.pulled.keys()]) this.sfuForget(s, userId);
    if (s.sub) {
      s.sub.onconnectionstatechange = null;
      s.sub.ontrack = null;
      s.sub.close();
    }
    s.sub = null;
    s.fresh = true;
    clearTimeout(s.timer);
    s.timer = setTimeout(() => this.sfuSync(), 2000);
  }

  sendState(state) {
    this.socket?.emit("group:state", state);
  }

  setMuted(muted) {
    // No microphone yet: unmuting asks for it (see enableMic).
    if (!muted && !this.localStream) return;
    this.muted = muted;
    this.localStream?.getAudioTracks().forEach((t) => {
      t.enabled = !muted;
    });
    this.sendState({ muted });
    this.emit();
  }

  setHand(hand) {
    this.hand = hand;
    this.sendState({ hand });
    this.emit();
  }

  setPrompt(prompt, category) {
    this.socket?.emit("group:prompt", {
      prompt,
      categoryId: category?.id,
      categoryTitle: category?.title,
    });
  }

  end(reason, message) {
    if (this.status === "ended") return;
    this.status = "ended";
    this.endReason = { code: reason, message: message || null };
    this.teardown();
    this.onChange(this.snapshot());
  }

  dismissAwayNotice() {
    this.awayNotice = false;
    this.emit();
  }

  // Round 19: the host ends the call for everyone.
  endForAll() {
    if (this.socket && this.status === "live") this.socket.emit("group:end-all");
    this.closed = true;
    this.teardown();
  }

  leave() {
    if (this.socket && this.status === "live") this.socket.emit("group:leave");
    this.closed = true;
    this.teardown();
  }

  teardown() {
    (this.cleanups || []).forEach((fn) => fn());
    this.cleanups = [];
    this.wakeLock?.release?.().catch(() => {});
    this.wakeLock = null;
    try {
      if ("mediaSession" in navigator)
        navigator.mediaSession.playbackState = "none";
    } catch {
      // Optional.
    }
    for (const id of [...this.peers.keys()]) this.dropPeer(id);
    this.sfuStop();
    for (const m of this.meters.values()) m.stop();
    this.meters.clear();
    for (const [event, fn] of this.handlers) {
      if (event === "__reconnect") this.socket.io.off("reconnect", fn);
      else this.socket.off(event, fn);
    }
    this.handlers = [];
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.localStream = null;
    this.audioCtx?.close?.().catch(() => {});
    this.audioCtx = null;
  }
}
