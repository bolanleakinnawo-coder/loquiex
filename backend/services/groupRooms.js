// Live group practice rooms (audio only).
//
// Audio goes directly between members' browsers (WebRTC, peer to peer). The
// server only:
//   - keeps the list of open rooms and who is in each (in memory),
//   - relays the WebRTC connection messages ("signals") between members,
//   - checks the member's plan and counts their group minutes.
//
// Every room has a short invite code (e.g. "K7M2QF") that members can share.
// A private room is never listed under Open rooms: the only way in is its
// code (or its link). Plan and minute rules apply to everyone who joins.
//
// Rooms live in this process's memory, so a redeploy or restart ends any
// calls in progress (members are told the room closed and can start again).
//
// Socket events, app -> server (each takes an ack callback):
//   group:lobby      { watch: true|false }   follow the open-rooms list
//   group:create     { mode?, topic?, categoryId, categoryTitle, prompt, private?, code?, max? }
//                    or { scheduledId }  start a practice planned for later
//   group:join       { roomId } or { code }
//   group:lookup     { code }                preview a call before joining
//                    (a planned practice that hasn't started replies
//                    { ok: false, error: "not-started", scheduled })
//   group:leave
//   group:signal     { to, data }            WebRTC offer/answer/candidate
//   group:state      { muted?, hand? }
//   group:prompt     { prompt, categoryId?, categoryTitle? }  host only
//   group:sfu-publish { sdp, mid }        round 29, big calls only (room.sfu):
//   group:sfu-pull    { userIds, fresh? }  share my voice / hear others /
//   group:sfu-answer  { sdp }              answer / stop hearing, all through
//   group:sfu-close   { mids, sdp }        Cloudflare (services/cloudflareSfu.js)
// Server -> app:
//   group:rooms            open rooms (lobby)
//   group:member-joined    { member }
//   group:member-left      { userId }
//   group:member-updated   { member }
//   group:host             { hostId }
//   group:prompt           { prompt, categoryId, categoryTitle }
//   group:signal           { from, data }
//   group:usage            { total, left, usedThisMonth, usedToday }
//   group:time-up
//   group:ended            { reason }  ("host-ended": the host ended the call)
const crypto = require("crypto");
const User = require("../MODELS/User");
const ScheduledPractice = require("../MODELS/ScheduledPractice");
const { hasGroupPractice, limitsFor } = require("../utils/plans");
const { summarise, addMinutes, pruneOld } = require("../utils/groupUsage");
const credits = require("./credits");
const { callCostOf } = require("../utils/credits");

// Seat rules for a member: credits members can host big calls (no cap).
function seatLimitsOf(user) {
  if (user?._credits) return { unlimitedSeats: true };
  return limitsFor(user);
}
const sfu = require("./cloudflareSfu");

const MAX_MEMBERS = Math.max(2, Number(process.env.GROUP_ROOM_MAX) || 6);
// "Unlimited" seats (Infinity hosts). Calls are peer-to-peer, so every phone
// sends audio to every other phone; past about 10-12 people that gets too
// heavy for phones. GROUP_ROOM_MAX_UNLIMITED sets the technical ceiling when
// Cloudflare Realtime SFU isn't set up (round 29, see SFU_MAX below).
const UNLIMITED_MAX = Math.max(
  MAX_MEMBERS,
  Number(process.env.GROUP_ROOM_MAX_UNLIMITED) || 12,
);
// Round 29: with Cloudflare Realtime SFU set up (see services/cloudflareSfu.js)
// "Unlimited" rooms go through Cloudflare instead, and hold up to
// GROUP_ROOM_MAX_SFU people (default 200). Without it, the limit above stays.
const SFU_MAX = Math.max(
  UNLIMITED_MAX,
  Number(process.env.GROUP_ROOM_MAX_SFU) || 200,
);
const TOPIC_MAX = 60;
const MINUTE_MS = 60 * 1000;
// A member whose connection drops (phone locked, app sent to the background,
// network blip) keeps their seat this long, so they can come straight back.
const AWAY_GRACE_MS = Math.max(
  10000,
  // Round 19 (Sheriff): 10 minutes (was 2).
  Number(process.env.GROUP_AWAY_GRACE_MS) || 10 * 60 * 1000,
);
const LOBBY = "group:lobby";

const rooms = new Map(); // roomId -> room
const codes = new Map(); // invite code -> roomId

// No 0/O, 1/I/L: easy to read out loud and to type.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;

function normaliseCode(value) {
  return String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 12);
}

function newCode(preferred) {
  const wanted = normaliseCode(preferred);
  if (
    wanted.length === CODE_LENGTH &&
    [...wanted].every((ch) => CODE_ALPHABET.includes(ch)) &&
    !codes.has(wanted)
  ) {
    return wanted;
  }
  for (;;) {
    const bytes = crypto.randomBytes(CODE_LENGTH);
    let code = "";
    for (const b of bytes) code += CODE_ALPHABET[b % CODE_ALPHABET.length];
    if (!codes.has(code)) return code;
  }
}

function seatCount(value) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return MAX_MEMBERS;
  return Math.min(MAX_MEMBERS, Math.max(2, n));
}

// What the app shows for a planned practice.
function publicScheduled(doc, viewerId) {
  const live = doc.roomId ? rooms.get(doc.roomId) : null;
  return {
    id: String(doc._id),
    mode: doc.mode,
    topic: doc.topic,
    categoryId: doc.categoryId,
    categoryTitle: doc.categoryTitle,
    prompt: doc.prompt,
    private: doc.private,
    max: doc.max || 0,
    unlimited: doc.max === 0,
    startsAt: new Date(doc.startsAt).toISOString(),
    hostId: String(doc.host),
    hostName: doc.hostName,
    isHost: String(doc.host) === String(viewerId),
    code: String(doc.host) === String(viewerId) || doc.private ? doc.code : "",
    reminded: (doc.reminders || []).some(
      (id) => String(id) === String(viewerId),
    ),
    reminderCount: (doc.reminders || []).length,
    liveRoomId: live ? live.id : "",
    seatsTaken: live ? live.members.size : 0,
    // Round 11: team practices (shown to the team on the Group tab).
    isTeam: Boolean(doc.team),
    teamName: doc.teamName || "",
  };
}

function roomById(id) {
  return rooms.get(String(id || "")) || null;
}

function isCodeLive(code) {
  return codes.has(code);
}

function deleteRoom(room) {
  rooms.delete(room.id);
  if (codes.get(room.code) === room.id) codes.delete(room.code);
  logSession(room);
}

// Round 14: one row per call for Admin > Group Practice. A host re-joining
// an empty room re-opens it (see addToRoom), so the row is written a moment
// later and only if the room is really gone.
function logSession(room) {
  setTimeout(() => {
    if (rooms.get(room.id) === room || room.logged) return;
    room.logged = true;
    const participants = [...(room.participants || [])];
    if (!participants.length) return;
    const GroupSession = require("../MODELS/GroupSession");
    GroupSession.create({
      roomId: room.id,
      hostId: room.ownerId || null,
      mode: room.mode || "guided",
      private: Boolean(room.private),
      team: Boolean(room.teamId),
      planned: Boolean(room.scheduledId),
      startedAt: new Date(room.createdAt || Date.now()),
      endedAt: new Date(),
      participants,
      peakMembers: room.peak || participants.length,
    }).catch((err) => console.error("Group session log failed:", err.message));
  }, 3000).unref?.();
}

// Slows down anyone trying to guess codes: 10 wrong codes per 10 minutes.
const CODE_TRIES = 10;
const CODE_WINDOW_MS = 10 * 60 * 1000;
const wrongCodes = new Map(); // userId -> [timestamps]

function tooManyWrongCodes(userId) {
  const now = Date.now();
  const recent = (wrongCodes.get(userId) || []).filter(
    (t) => now - t < CODE_WINDOW_MS,
  );
  wrongCodes.set(userId, recent);
  return recent.length >= CODE_TRIES;
}

function noteWrongCode(userId) {
  const list = wrongCodes.get(userId) || [];
  list.push(Date.now());
  wrongCodes.set(userId, list);
}

// Finds a room by code. Returns { room } or { error }.
function roomForCode(userId, value) {
  if (tooManyWrongCodes(userId)) return { error: "slow-down" };
  const code = normaliseCode(value);
  if (code.length !== CODE_LENGTH) return { error: "bad-code" };
  const room = rooms.get(codes.get(code));
  if (!room) {
    noteWrongCode(userId);
    return { error: "no-code" };
  }
  return { room };
}
const memberships = new Map(); // userId -> { roomId, socketId }

let io = null;

function clean(text, max) {
  return typeof text === "string" ? text.trim().slice(0, max) : "";
}

function publicMember(m) {
  return {
    userId: m.userId,
    name: m.name,
    avatar: m.avatar,
    muted: m.muted,
    hand: m.hand,
    away: Boolean(m.away),
    joinedAt: m.joinedAt,
    // Round 29 (big calls): the name of this member's voice on Cloudflare,
    // "" until they share it. Changes when they reconnect.
    track: m.sfu?.trackName || "",
  };
}

function publicRoom(room) {
  return {
    id: room.id,
    // "host" = the host's own topic (shown as the title), "guided" = a
    // Loquiex category and prompt.
    mode: room.mode || "guided",
    topic: room.topic || "",
    scheduledId: room.scheduledId || "",
    categoryId: room.categoryId,
    categoryTitle: room.categoryTitle,
    prompt: room.prompt,
    hostId: room.hostId,
    hostName: room.members.get(room.hostId)?.name || "",
    code: room.code,
    private: room.private,
    createdAt: room.createdAt,
    max: room.max || MAX_MEMBERS,
    unlimited: Boolean(room.unlimited),
    // Round 29: true = voices go through Cloudflare (big call).
    sfu: Boolean(room.sfu),
    members: [...room.members.values()].map(publicMember),
  };
}

function openRooms() {
  return [...rooms.values()]
    .filter((room) => !room.private)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(publicRoom);
}

function broadcastLobby() {
  if (io) io.to(LOBBY).emit("group:rooms", openRooms());
}

function usagePayload(summary) {
  return {
    total: summary.total,
    left: summary.left,
    usedThisMonth: summary.usedThisMonth,
    usedToday: summary.usedToday,
  };
}

// Takes a member out of their room (and closes the room when it's empty).
function removeMember(userId, { notifySelf = null } = {}) {
  const membership = memberships.get(userId);
  if (!membership) return;
  memberships.delete(userId);
  const room = rooms.get(membership.roomId);
  if (!room) return;
  const member = room.members.get(userId);
  room.members.delete(userId);

  const socket = io?.sockets.sockets.get(membership.socketId);
  if (socket) {
    socket.leave(`group-room:${room.id}`);
    if (notifySelf) socket.emit("group:ended", { reason: notifySelf });
  }

  if (room.members.size === 0) {
    deleteRoom(room);
  } else {
    io.to(`group-room:${room.id}`).emit("group:member-left", { userId });
    if (room.hostId === userId) {
      // The longest-standing member becomes host until the original host
      // comes back (see addToRoom).
      const next = [...room.members.values()].sort(
        (a, b) => a.joinedAt - b.joinedAt,
      )[0];
      room.hostId = next.userId;
      io.to(`group-room:${room.id}`).emit("group:host", {
        hostId: room.hostId,
      });
    }
  }
  if (member && !room.private) broadcastLobby();
}

async function loadMember(userId) {
  return User.findById(userId, {
    fullName: 1,
    username: 1,
    displayUsername: 1,
    profileImageUrl: 1,
    plan: 1,
    planExpiresAt: 1,
    planStartedAt: 1,
    teamPlan: 1,
    teamPlanExpiresAt: 1,
    // Round 18: the free trial gives Bloom's group practice.
    createdAt: 1,
    trialByChoice: 1,
    aiTrialStartedAt: 1,
    timeZone: 1,
    groupMinutes: 1,
  });
}

// Checks plan and minutes. Returns { user, summary } or { error }.
// Credits (Dec 2026): members using credits need some credits left, pay
// 5 credits a minute by the second, and have no daily limit or seat cap.
async function checkAccess(userId) {
  const user = await loadMember(userId);
  if (!user) return { error: "not-found" };
  const creditState = await credits.stateFor(userId);
  if (creditState?.summary?.inUse) {
    if (credits.spendable(creditState, "call") <= 0) return { error: "no-credits" };
    user._credits = true;
    return { user, summary: { ...summarise(user), total: null, left: null }, credits: creditState.summary };
  }
  if (!hasGroupPractice(user)) return { error: "no-plan" };
  const summary = summarise(user);
  if (summary.left !== null && summary.left <= 0)
    return { error: "time-up", summary };
  return { user, summary };
}

function addToRoom(socket, room, user, summary) {
  const userId = socket.data.userId;
  // Coming back to the same room after a dropped connection keeps hosting.
  const existing = memberships.get(userId);
  const keepHost =
    existing && existing.roomId === room.id && room.hostId === userId;
  // One room at a time: joining again (new tab/device) replaces the old seat.
  if (existing) {
    removeMember(userId, {
      notifySelf: existing.socketId === socket.id ? null : "joined-elsewhere",
    });
  }
  // Re-joining an otherwise empty room closes it above; keep it open.
  if (!rooms.has(room.id)) {
    rooms.set(room.id, room);
    codes.set(room.code, room.id);
  }

  const now = Date.now();
  const member = {
    userId,
    socketId: socket.id,
    // Round 19 (Sheriff): calls show the username, not the full name.
    name: user.displayUsername || user.username || user.fullName || "Member",
    avatar: user.profileImageUrl || "",
    timeZone: user.timeZone || "",
    muted: false,
    hand: false,
    joinedAt: now,
    nextChargeAt: now + MINUTE_MS,
    usage: usagePayload(summary),
    // Credits members: seconds counted and credits taken in this call.
    credits: Boolean(user._credits),
    creditSeconds: 0,
    creditsTaken: 0,
    lastTickAt: now,
  };
  const others = [...room.members.values()].map(publicMember);
  room.members.set(userId, member);
  memberships.set(userId, { roomId: room.id, socketId: socket.id });
  // Round 14: who took part, for Admin > Group Practice.
  if (!room.participants) room.participants = new Set();
  room.participants.add(String(userId));
  room.peak = Math.max(room.peak || 0, room.members.size);
  // The member who started the call gets hosting back when they return,
  // even after it was handed to someone else (Sheriff, 2026-11-10).
  if ((keepHost || room.ownerId === userId) && room.hostId !== userId) {
    room.hostId = userId;
    io.to(`group-room:${room.id}`).emit("group:host", { hostId: userId });
  }
  socket.join(`group-room:${room.id}`);
  socket
    .to(`group-room:${room.id}`)
    .emit("group:member-joined", { member: publicMember(member) });
  if (!room.private) broadcastLobby();
  pruneOld(user).catch(() => {});
  return { room: publicRoom(room), others, self: publicMember(member) };
}

function errorMessage(code) {
  switch (code) {
    case "no-plan":
      return "Group practice comes with Loquiex Bloom, Flourish and Infinity.";
    case "time-up":
      return "You've used all your group call time for today. It resets at midnight.";
    case "no-credits":
      return "You don't have enough credits for group calls.";
    case "full":
      return "This room is full. Try another room or start your own.";
    case "gone":
      return "This room has closed.";
    case "bad-code":
      return "Codes have 6 letters and numbers. Check the code and try again.";
    case "no-code":
      return "No live call has that code. It may have ended, or the code has a typo.";
    case "slow-down":
      return "Too many wrong codes. Please wait a few minutes and try again.";
    case "no-topic":
      return "Type the topic you'd like to discuss.";
    case "not-started":
      return "This practice hasn't started yet.";
    default:
      return "Something went wrong. Please try again.";
  }
}

function fail(ack, code, extra = {}) {
  if (typeof ack === "function")
    ack({ ok: false, error: code, message: errorMessage(code), ...extra });
}

function registerGroupHandlers(socket) {
  const userId = socket.data.userId;

  socket.on("group:lobby", (payload, ack) => {
    if (payload?.watch === false) socket.leave(LOBBY);
    else socket.join(LOBBY);
    if (typeof ack === "function")
      ack({ ok: true, rooms: openRooms(), max: MAX_MEMBERS });
  });

  socket.on("group:create", async (payload, ack) => {
    try {
      const access = await checkAccess(userId);
      if (access.error)
        return fail(
          ack,
          access.error,
          access.summary ? { usage: usagePayload(access.summary) } : {},
        );
      // Starting a practice the host planned for later: its saved settings
      // and invite code are used.
      let settings = payload || {};
      let planned = null;
      if (payload?.scheduledId) {
        planned = await ScheduledPractice.findById(
          String(payload.scheduledId),
        ).catch(() => null);
        if (
          !planned ||
          String(planned.host) !== String(userId) ||
          planned.status === "cancelled"
        )
          return fail(ack, "gone");
        const live = planned.roomId && rooms.get(planned.roomId);
        if (live) {
          const joined = addToRoom(socket, live, access.user, access.summary);
          return ack?.({
            ok: true,
            ...joined,
            usage: usagePayload(access.summary),
          });
        }
        settings = {
          mode: planned.mode,
          topic: planned.topic,
          categoryId: planned.categoryId,
          categoryTitle: planned.categoryTitle,
          prompt: planned.prompt,
          private: planned.private,
          max: planned.max === 0 ? "unlimited" : planned.max,
          code: planned.code,
          // Round 11: a planned team practice opens as a team room.
          team: Boolean(planned.team),
        };
      }
      const mode = settings.mode === "host" ? "host" : "guided";
      const topic =
        mode === "host"
          ? clean(settings.topic, planned ? 200 : TOPIC_MAX)
          : "";
      const unlimited =
        settings.max === "unlimited" &&
        Boolean(seatLimitsOf(access.user).unlimitedSeats);
      if (mode === "host" && !topic) return fail(ack, "no-topic");
      const room = {
        id: crypto.randomBytes(6).toString("hex"),
        // Reconnecting hosts get their old code back if it's still free.
        code: newCode(settings.code),
        private: settings.private === true,
        // The host picks how many seats (2 up to the server limit).
        // Capped by the host's plan (Bloom 2, Flourish 6; round 10).
        max: unlimited
          ? sfu.sfuReady()
            ? SFU_MAX
            : UNLIMITED_MAX
          : Math.min(
              seatCount(settings.max),
              seatLimitsOf(access.user).maxSeats || MAX_MEMBERS,
            ),
        unlimited,
        sfu: unlimited && sfu.sfuReady(),
        mode,
        topic,
        scheduledId: planned ? String(planned._id) : "",
        categoryId: clean(settings.categoryId, 60),
        categoryTitle:
          clean(settings.categoryTitle, 80) || "Open conversation",
        prompt: clean(settings.prompt, 500),
        hostId: userId,
        // Who started it: gets hosting back after leaving and returning.
        ownerId: userId,
        createdAt: Date.now(),
        members: new Map(),
      };
      if (planned) {
        planned.status = "started";
        planned.roomId = room.id;
        planned.code = room.code;
        await planned.save();
      }
      // "Practice as a team" (round 10): a private room for the host's team.
      // Team members are told (in the app and by phone notification).
      let team = null;
      if (settings.team === true) {
        const Team = require("../MODELS/Team");
        team = await Team.findOne({ "members.user": userId }).lean();
        if (team && team.expiresAt && new Date(team.expiresAt) > new Date()) {
          room.private = true;
          room.teamId = String(team._id);
          room.teamName = team.name || "";
        } else {
          team = null;
        }
      }
      rooms.set(room.id, room);
      codes.set(room.code, room.id);
      const joined = addToRoom(socket, room, access.user, access.summary);
      ack?.({ ok: true, ...joined, usage: usagePayload(access.summary) });
      if (team) notifyTeam(team, room, access.user, userId);
      // Round 13 (Sheriff): a planned practice that has started tells the
      // people who asked to be reminded, so "Remind me" becomes "Join now".
      else if (planned) notifyReminded(planned, room, access.user, userId);
      // Round 38 (Sheriff): a public practice tells everyone else.
      if (!room.private && !team) notifyPublic(room, access.user, userId, planned);
    } catch (err) {
      console.error("group:create", err);
      fail(ack, "error");
    }
  });

  // Preview a call from its code (topic, host, who's in) before joining.
  socket.on("group:lookup", async (payload, ack) => {
    const found = roomForCode(userId, payload?.code);
    if (found.error === "no-code") {
      // Not live yet? It may be a practice planned for later.
      const planned = await ScheduledPractice.findOne({
        code: normaliseCode(payload?.code),
        status: { $in: ["scheduled", "started"] },
        startsAt: { $gt: new Date(Date.now() - 3 * 60 * 60 * 1000) },
      })
        .lean()
        .catch(() => null);
      if (planned) {
        // A real code: don't count it as a wrong guess.
        wrongCodes.get(userId)?.pop();
        return fail(ack, "not-started", {
          scheduled: publicScheduled(planned, userId),
        });
      }
    }
    if (found.error) return fail(ack, found.error);
    ack?.({ ok: true, room: publicRoom(found.room) });
  });

  socket.on("group:join", async (payload, ack) => {
    try {
      let room;
      if (payload?.code) {
        const found = roomForCode(userId, payload.code);
        if (found.error) return fail(ack, found.error);
        room = found.room;
      } else {
        room = rooms.get(String(payload?.roomId || ""));
      }
      if (!room) return fail(ack, "gone");
      const access = await checkAccess(userId);
      if (access.error)
        return fail(
          ack,
          access.error,
          access.summary ? { usage: usagePayload(access.summary) } : {},
        );
      const already = room.members.has(userId);
      if (!already && room.members.size >= (room.max || MAX_MEMBERS))
        return fail(ack, "full");
      const joined = addToRoom(socket, room, access.user, access.summary);
      ack?.({ ok: true, ...joined, usage: usagePayload(access.summary) });
    } catch (err) {
      console.error("group:join", err);
      fail(ack, "error");
    }
  });

  socket.on("group:leave", (_payload, ack) => {
    const m = memberships.get(userId);
    if (m && m.socketId === socket.id) removeMember(userId);
    if (typeof ack === "function") ack({ ok: true });
  });

  // Round 19 (Sheriff): the host can end the call for everyone.
  socket.on("group:end-all", (_payload, ack) => {
    const m = memberships.get(userId);
    const room = m && m.socketId === socket.id ? rooms.get(m.roomId) : null;
    if (!room || room.hostId !== userId) {
      if (typeof ack === "function") ack({ ok: false });
      return;
    }
    for (const other of [...room.members.keys()]) {
      if (other !== userId) removeMember(other, { notifySelf: "host-ended" });
    }
    removeMember(userId);
    if (typeof ack === "function") ack({ ok: true });
  });

  // Relays WebRTC messages to one member of the same room.
  socket.on("group:signal", (payload) => {
    const mine = memberships.get(userId);
    const theirs = memberships.get(String(payload?.to || ""));
    if (!mine || !theirs || mine.socketId !== socket.id) return;
    if (mine.roomId !== theirs.roomId) return;
    io.to(theirs.socketId).emit("group:signal", {
      from: userId,
      data: payload.data,
    });
  });

  // ---- Round 29: big calls through Cloudflare (rooms with sfu: true) ----
  // The app's own member record in an SFU room, or null.
  const sfuMember = () => {
    const m = memberships.get(userId);
    const room = m && m.socketId === socket.id ? rooms.get(m.roomId) : null;
    const member = room?.members.get(userId);
    return room?.sfu && member ? { room, member } : null;
  };
  const sfuFail = (ack, err) => {
    console.error("Cloudflare SFU:", err.message);
    if (typeof ack === "function") ack({ ok: false, error: "sfu" });
  };

  // Share my voice: { sdp, mid } (an offer with one send-only audio slot).
  socket.on("group:sfu-publish", async (payload, ack) => {
    const here = sfuMember();
    if (!here || typeof payload?.sdp !== "string") return fail(ack, "gone");
    try {
      const trackName = `${userId}-${crypto.randomBytes(4).toString("hex")}`;
      const out = await sfu.publish({
        sdp: payload.sdp,
        mid: payload.mid,
        trackName,
      });
      // Still in the same seat?
      if (here.room.members.get(userId) !== here.member)
        return fail(ack, "gone");
      here.member.sfu = { sessionId: out.sessionId, trackName };
      io.to(`group-room:${here.room.id}`).emit("group:member-updated", {
        member: publicMember(here.member),
      });
      ack?.({ ok: true, sdp: out.sdp, track: trackName });
    } catch (err) {
      sfuFail(ack, err);
    }
  });

  // Hear some members: { userIds: [...] } (up to 64). Replies with an offer
  // from Cloudflare and which slot (mid) carries whose voice.
  socket.on("group:sfu-pull", async (payload, ack) => {
    const here = sfuMember();
    if (!here) return fail(ack, "gone");
    const wanted = (Array.isArray(payload?.userIds) ? payload.userIds : [])
      .slice(0, 64)
      .map((id) => here.room.members.get(String(id)))
      .filter((m) => m && m.userId !== userId && m.sfu);
    if (!wanted.length) return ack?.({ ok: true, tracks: [] });
    try {
      // fresh: the app started a new listening connection (after a problem).
      if (!here.member.listen || payload?.fresh === true)
        here.member.listen = await sfu.newSession();
      const out = await sfu.pull(
        here.member.listen,
        wanted.map((m) => m.sfu),
      );
      const owner = new Map(wanted.map((m) => [m.sfu.trackName, m.userId]));
      ack?.({
        ok: true,
        sdp: out.sdp,
        type: out.type,
        renegotiate: out.renegotiate,
        tracks: out.tracks
          .filter((t) => !t.error && owner.has(t.trackName))
          .map((t) => ({
            mid: t.mid,
            userId: owner.get(t.trackName),
            track: t.trackName,
          })),
      });
    } catch (err) {
      sfuFail(ack, err);
    }
  });

  // The app's answer to a pull offer: { sdp }.
  socket.on("group:sfu-answer", async (payload, ack) => {
    const here = sfuMember();
    if (!here?.member.listen || typeof payload?.sdp !== "string")
      return fail(ack, "gone");
    try {
      await sfu.answer(here.member.listen, payload.sdp);
      ack?.({ ok: true });
    } catch (err) {
      sfuFail(ack, err);
    }
  });

  // Stop hearing some slots: { mids: [...], sdp } (the app's new offer).
  socket.on("group:sfu-close", async (payload, ack) => {
    const here = sfuMember();
    const mids = Array.isArray(payload?.mids) ? payload.mids.slice(0, 64) : [];
    if (!here?.member.listen || !mids.length || typeof payload?.sdp !== "string")
      return fail(ack, "gone");
    try {
      const out = await sfu.close(here.member.listen, mids, payload.sdp);
      ack?.({ ok: true, sdp: out.sdp });
    } catch (err) {
      sfuFail(ack, err);
    }
  });

  socket.on("group:state", (payload) => {
    const m = memberships.get(userId);
    const room = m && rooms.get(m.roomId);
    const member = room?.members.get(userId);
    if (!member || m.socketId !== socket.id) return;
    if (typeof payload?.muted === "boolean") member.muted = payload.muted;
    if (typeof payload?.hand === "boolean") member.hand = payload.hand;
    io.to(`group-room:${room.id}`).emit("group:member-updated", {
      member: publicMember(member),
    });
  });

  socket.on("group:prompt", (payload) => {
    const m = memberships.get(userId);
    const room = m && rooms.get(m.roomId);
    if (!room || room.hostId !== userId) return;
    const prompt = clean(payload?.prompt, 500);
    if (!prompt) return;
    room.prompt = prompt;
    if (payload.categoryId) {
      room.categoryId = clean(payload.categoryId, 60);
      room.categoryTitle =
        clean(payload.categoryTitle, 80) || room.categoryTitle;
    }
    io.to(`group-room:${room.id}`).emit("group:prompt", {
      prompt: room.prompt,
      categoryId: room.categoryId,
      categoryTitle: room.categoryTitle,
    });
    if (!room.private) broadcastLobby();
  });

  // Connection dropped: keep the seat for a while (see AWAY_GRACE_MS). The
  // app rejoins the same room when it's back; otherwise the seat is freed.
  socket.on("disconnect", () => {
    const m = memberships.get(userId);
    if (!m || m.socketId !== socket.id) return;
    const room = rooms.get(m.roomId);
    const member = room?.members.get(userId);
    if (!member) return removeMember(userId);
    member.away = true;
    io.to(`group-room:${room.id}`).emit("group:member-updated", {
      member: publicMember(member),
    });
    setTimeout(() => {
      const still = memberships.get(userId);
      if (still && still.socketId === socket.id) removeMember(userId);
    }, AWAY_GRACE_MS).unref?.();
  });
}

// Every few seconds, charge one minute to each member who has spent a full
// minute in a room with at least one other person. Time alone in a room
// waiting for others is not counted.
async function chargeMinutes() {
  const now = Date.now();
  for (const room of rooms.values()) {
    // Members whose connection dropped aren't counted or charged.
    const present = [...room.members.values()].filter((m) => !m.away);
    const together = present.length >= 2;
    for (const member of [...room.members.values()]) {
      if (member.credits) {
        await chargeCredits(member, now, together && !member.away);
        continue;
      }
      if (!together || member.away) {
        member.nextChargeAt = now + MINUTE_MS;
        continue;
      }
      if (now < member.nextChargeAt) continue;
      member.nextChargeAt += MINUTE_MS;
      try {
        const summary = await addMinutes(member.userId, member.timeZone, 1);
        if (!summary) continue;
        member.usage = usagePayload(summary);
        io.to(member.socketId).emit("group:usage", member.usage);
        if (summary.left !== null && summary.left <= 0) {
          io.to(member.socketId).emit("group:time-up");
          removeMember(member.userId);
          // Round 38 (Sheriff): "Want more call time?"
          require("./autoPush")
            .callLimitReached(member.userId)
            .catch((err) => console.error("Call limit notification failed:", err.message));
        }
      } catch (err) {
        console.error("group minutes", err);
      }
    }
  }
}

// Credits members: 5 credits a minute, by the second, only while in the call
// with someone else. When the credits run out the call ends for them.
async function chargeCredits(member, now, counting) {
  const since = Math.max(0, now - (member.lastTickAt || now));
  member.lastTickAt = now;
  if (!counting) return;
  member.creditSeconds += since / 1000;
  const due = callCostOf(member.creditSeconds) - member.creditsTaken;
  if (due <= 0) return;
  try {
    const paid = await credits.charge(member.userId, due, "call", { partial: true });
    member.creditsTaken += paid.taken;
    if (paid.summary) io.to(member.socketId).emit("credits:update", paid.summary);
    if (!paid.ok || (paid.summary && paid.summary.balance <= 0)) {
      io.to(member.socketId).emit("group:time-up", { reason: "no-credits" });
      removeMember(member.userId);
    }
  } catch (err) {
    console.error("group credits", err.message);
  }
}

let ticking = false;
// Tells everyone else in the team that a team practice has started.
function notifyTeam(team, room, host, hostId) {
  const hostName = host.fullName || host.username || "A team member";
  const url = `/app/group-practice/join/${room.code}`;
  const others = team.members
    .map((m) => String(m.user))
    .filter((id) => id !== String(hostId));
  const { emitToUser } = require("./realtime");
  const { pushReady, sendPushToUser } = require("./push");
  for (const id of others) {
    try {
      emitToUser(id, "team:practice", {
        code: room.code,
        hostName,
        teamName: room.teamName,
        url,
      });
    } catch (err) {
      console.error("Team practice notice failed:", err.message);
    }
  }
  if (!pushReady()) return;
  User.find({ _id: { $in: others } }, { pushSubscriptions: 1 })
    .then((users) =>
      Promise.all(
        users.map((u) =>
          sendPushToUser(u, {
            title: `${hostName} started a team practice`,
            body: room.teamName
              ? `Join ${room.teamName} in Group Practice now.`
              : "Join your team in Group Practice now.",
            url,
            tag: `team-practice-${room.code}`,
            kind: "group-scheduled",
            action: "Join now",
          }),
        ),
      ),
    )
    .catch((err) => console.error("Team practice push failed:", err.message));
}

// Round 13: tells the people who tapped "Remind me" on a planned practice
// that the host has started it. No auto-cancel if the host is late.
function notifyReminded(planned, room, host, hostId) {
  const hostName = host.fullName || host.username || "The host";
  const url = `/app/group-practice/join/${room.code}`;
  const others = (planned.reminders || [])
    .map((id) => String(id))
    .filter((id) => id !== String(hostId));
  if (!others.length) return;
  const { emitToUser } = require("./realtime");
  const { pushReady, sendPushToUser } = require("./push");
  for (const id of others) {
    try {
      emitToUser(id, "group:planned-started", { code: room.code, hostName, url });
    } catch (err) {
      console.error("Planned practice notice failed:", err.message);
    }
  }
  if (!pushReady()) return;
  // Round 38 (Sheriff): "We're LIVE!" (Admin > Notifications, Host starts
  // the call). Switched off there: no phone notification.
  const autoPush = require("./autoPush");
  User.find({ _id: { $in: others } }, { pushSubscriptions: 1, firstName: 1, fullName: 1, username: 1 })
    .then((users) =>
      Promise.all(
        users.map((u) =>
          autoPush.sendTo(u, "call_host_started", {}, {
            url,
            tag: `planned-practice-${room.code}`,
            action: "Join now",
          }),
        ),
      ),
    )
    .catch((err) => console.error("Planned practice push failed:", err.message));
}

// Round 38 (Sheriff): "There's a new practice happening!" to everyone with
// notifications on, except the host and anyone already told the call has
// started (Remind me). A host reconnecting doesn't send it again for 30 min.
const publicNotified = new Map(); // hostId -> time
function notifyPublic(room, host, hostId, planned) {
  const last = publicNotified.get(String(hostId)) || 0;
  if (Date.now() - last < 30 * 60 * 1000) return;
  publicNotified.set(String(hostId), Date.now());
  const hostName = host.fullName || host.username || "Someone";
  require("./autoPush")
    .publicPracticeStarted({
      hostId,
      hostName,
      url: `/app/group-practice/join/${room.code}`,
      tag: `public-practice-${room.code}`,
      skip: planned ? planned.reminders || [] : [],
    })
    .catch((err) => console.error("Public practice push failed:", err.message));
}

// The team's practice that is on right now, if any (for My Team).
function teamLiveRoom(teamId, viewerId) {
  for (const room of rooms.values()) {
    if (room.teamId && room.teamId === String(teamId) && room.members.size > 0) {
      const host = room.members.get(room.hostId);
      return {
        // Round 14: the starter (or anyone already in it) goes back into
        // this call instead of joining it again by code.
        id: room.id,
        isStarter: String(room.ownerId) === String(viewerId || ""),
        isInCall: room.members.has(String(viewerId || "")),
        code: room.code,
        hostName: host?.name || "",
        members: room.members.size,
        max: room.max,
      };
    }
  }
  return null;
}

function initGroupRooms(server) {
  io = server;
  setInterval(async () => {
    if (ticking) return;
    ticking = true;
    try {
      await chargeMinutes();
    } finally {
      ticking = false;
    }
  }, 5000).unref?.();
}

module.exports = {
  initGroupRooms,
  publicScheduled,
  roomById,
  isCodeLive,
  normaliseCode,
  CODE_ALPHABET,
  CODE_LENGTH,
  registerGroupHandlers,
  openRooms,
  teamLiveRoom,
  MAX_MEMBERS,
};
