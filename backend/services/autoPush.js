// Round 38 (Sheriff): automated phone notifications.
//
// Sheriff's list (Notification.docx, 1 December 2026) replaces the old
// streak reminders (7:00 pm keep, 9:00 am / 8:00 pm grace day, 6:00 pm come
// back and first streak). Every notification is in autoPushCatalog.json with
// Sheriff's wording. In Admin > Notifications each one can be switched off
// and its heading and text edited; the changes are kept in AppSetting
// "autoPush" ({ key: { title, body, enabled } }).
//
// All times are each member's own local time:
//   12:00 noon  Daily reminder, to everyone, every day (one message a day,
//               in order, starting again after the last)
//   3:00 pm     Feature tips (Spin the Jar, Research, Yap, Group), at most
//               one tip a day and each tip at most once a week
//   8:40 pm     Come back, every day while their streak is lost (in order)
//               Streak at risk, when they have a streak and haven't
//               practised today
//   12:00 am    Limit reset, to everyone
// Straight after something happens:
//   first practice, 3/7/14/30-day streak, streak saved, streak restored,
//   10/25/50/100 practices, 10 minutes of practice in a day, AI feedback
//   used up for the day, call time used up for the day, 5 minutes before a
//   call (people who asked to be reminded), host starts the call (people
//   who asked to be reminded), new public practice (everyone else).
//
// Members get these on phones where they allowed notifications. The
// Profile switches still apply: "Streak pop-ups" off stops the streak and
// come back ones, "Practice nudges" off stops the daily reminders and tips.
const User = require("../MODELS/User");
const Recording = require("../MODELS/Recording");
const AppSetting = require("../MODELS/AppSetting");
const CATALOG = require("./autoPushCatalog.json");
const { pushReady, sendPushToUser } = require("./push");
const { getStreakStatus, zonedParts, localDayNumber, localDayStart, dayKey, safeZone } = require("../utils/streak");

const SETTINGS_KEY = "autoPush";
const SENT_KEY = "autoPushSent";
const RUN_EVERY_MS = 5 * 60 * 1000;

// What each group is and when it goes out (shown in Admin).
const GROUPS = [
  { id: "daily", label: "Daily practice reminders", when: "Every day at 12 noon, to everyone. One message a day, in order, starting again after the last." },
  { id: "comeback", label: "Come back", when: "Every day at 8:40 pm to members who have lost their streak, until they start a streak again. One message a day, in order." },
  { id: "celebrations", label: "First practice and streak celebrations", when: "Straight after the practice that earns it. Streak at risk goes at 8:40 pm." },
  { id: "milestones", label: "Practice milestones", when: "Straight after the practice that reaches it." },
  { id: "features", label: "Feature discovery", when: "3 pm. At most one tip a day, and each tip at most once a week." },
  { id: "limits", label: "AI feedback limits", when: "When the limit is reached. Limit reset goes to everyone at 12 am." },
  { id: "calls", label: "Upcoming call reminders", when: "To members who tapped Remind me on a planned call." },
  { id: "public", label: "Public practice notifications", when: "To everyone else when someone starts a public practice." },
];

// When each one goes out (shown in Admin).
const WHEN = {
  first_practice: "Straight after their first ever practice",
  streak_3: "When their streak reaches 3 days",
  streak_7: "When their streak reaches 7 days",
  streak_14: "When their streak reaches 14 days",
  streak_30: "When their streak reaches 30 days",
  streak_at_risk: "8:40 pm, when they have a streak and haven't practised today",
  streak_saved: "When they practise after getting Streak at risk that day",
  streak_restored: "When they practise on their grace day and get their streak back",
  sessions_10: "Straight after their 10th practice",
  sessions_25: "Straight after their 25th practice",
  sessions_50: "Straight after their 50th practice",
  sessions_100: "Straight after their 100th practice",
  minutes_10: "When their practice time that day reaches 10 minutes",
  tip_spin_jar: "3 pm, when their last 5 Spin the Jar practices were all from chosen categories (not Surprise me)",
  tip_research: "3 pm, when they joined 7 or more days ago and haven't used Research Mode in the last 7 days",
  tip_yap: "3 pm, when they joined 7 or more days ago and haven't used Yap Mode in the last 7 days",
  tip_group: "3 pm, when they joined 7 or more days ago and haven't joined a group practice in the last 7 days",
  ai_limit_reached: "When they use their last AI feedback of the day",
  limit_reset: "12 am, to everyone",
  call_limit_reached: "When they use up the day's call time",
  call_5_min: "5 minutes before a planned call",
  call_host_started: "When the host starts a planned call",
  public_practice: "When someone starts a public practice",
};

// Where each one opens in the app.
function urlFor(key) {
  if (key.startsWith("tip_research")) return "/app/practice";
  if (key === "tip_group" || key === "call_limit_reached") return "/app/group-practice";
  if (key === "ai_limit_reached") return "/app/membership";
  if (key === "limit_reset") return "/app/home";
  return "/app/practice";
}

const BY_KEY = Object.fromEntries(CATALOG.map((c) => [c.key, c]));

// ---- Settings (admin's wording and switches) -------------------------------
let cache = null;
let cacheAt = 0;
async function settings() {
  if (cache && Date.now() - cacheAt < 60 * 1000) return cache;
  const row = await AppSetting.findOne({ key: SETTINGS_KEY }).lean();
  cache = row && row.value && typeof row.value === "object" ? row.value : {};
  cacheAt = Date.now();
  return cache;
}

function itemWith(saved, c) {
  const s = saved[c.key] || {};
  return {
    key: c.key,
    group: c.group,
    topic: c.topic,
    when: WHEN[c.key] || "",
    title: s.title || c.title,
    body: s.body || c.body,
    enabled: s.enabled !== false,
    edited: Boolean(s.title || s.body),
  };
}

async function listForAdmin() {
  const saved = await settings();
  const sentRow = await AppSetting.findOne({ key: SENT_KEY }).lean();
  const sent = sentRow?.value || {};
  return GROUPS.map((g) => ({
    ...g,
    items: CATALOG.filter((c) => c.group === g.id).map((c) => ({
      ...itemWith(saved, c),
      sent: Number(sent[c.key] || 0),
    })),
  }));
}

// Throws an Error with .status 400/404 when it can't be saved.
async function saveForAdmin(key, { title, body, enabled } = {}) {
  if (!BY_KEY[key]) throw Object.assign(new Error("Unknown notification."), { status: 404 });
  const set = {};
  if (title !== undefined) {
    const t = String(title || "").trim().slice(0, 200);
    if (!t) throw Object.assign(new Error("The heading can't be empty."), { status: 400 });
    set[`value.${key}.title`] = t;
  }
  if (body !== undefined) {
    const b = String(body || "").trim().slice(0, 500);
    if (!b) throw Object.assign(new Error("The text can't be empty."), { status: 400 });
    set[`value.${key}.body`] = b;
  }
  if (typeof enabled === "boolean") set[`value.${key}.enabled`] = enabled;
  if (Object.keys(set).length) {
    await AppSetting.updateOne({ key: SETTINGS_KEY }, { $set: set }, { upsert: true });
    cache = null;
  }
  const saved = await settings();
  return itemWith(saved, BY_KEY[key]);
}

// ---- Sending ---------------------------------------------------------------
const USER_FIELDS =
  "firstName fullName username displayUsername timeZone notificationPrefs pushSubscriptions reminderLog createdAt";

// Round 40: shared name helpers (any spelling of {name} works).
const { firstNameOf, normaliseName } = require("../utils/fillName");

function fill(text, values) {
  return normaliseName(text)
    .replace(/\{\s*name\s+of\s+(?:the\s+)?host\s*\}/gi, values.host || "Someone")
    .replace(/\{(\w+)\}/g, (m, w) => (values[w] !== undefined && values[w] !== null ? String(values[w]) : m));
}

// Sends notification `key` to one member (if it's switched on and they have
// a phone that allows notifications). Returns the number of devices reached.
async function sendTo(user, key, values = {}, extra = {}) {
  if (!pushReady() || !user?.pushSubscriptions?.length) return 0;
  const c = BY_KEY[key];
  if (!c) return 0;
  const item = itemWith(await settings(), c);
  if (!item.enabled) return 0;
  const all = { ...values, name: values.name || firstNameOf(user) };
  const delivered = await sendPushToUser(user, {
    title: fill(item.title, all),
    body: fill(item.body, all),
    url: extra.url || urlFor(key),
    tag: extra.tag || `auto-${key}`,
    kind: "auto",
    action: extra.action || "Open Loquiex",
  });
  if (delivered) {
    AppSetting.updateOne({ key: SENT_KEY }, { $inc: { [`value.${key}`]: 1 } }, { upsert: true }).catch(() => {});
  }
  return delivered;
}

function isOn(key, saved) {
  return BY_KEY[key] && itemWith(saved, BY_KEY[key]).enabled;
}

// Marks `slot` as done with `value` in one atomic write, so it's never sent
// twice (two server runs, or the cron call at the same time).
async function claim(userId, slot, value) {
  const field = `reminderLog.${slot}`;
  const result = await User.updateOne(
    { _id: userId, [field]: { $ne: value } },
    { $set: { [field]: value } },
  );
  return result.modifiedCount === 1;
}

function logOf(user, slot) {
  const log = user.reminderLog;
  if (!log) return undefined;
  return typeof log.get === "function" ? log.get(slot) : log[slot];
}

// Next message in a rotating list (daily, comeback), skipping switched-off
// ones. Returns { key, step } or null when all are off.
function nextInTurn(group, step, saved) {
  const keys = CATALOG.filter((c) => c.group === group).map((c) => c.key);
  for (let i = 0; i < keys.length; i += 1) {
    const at = (step + i) % keys.length;
    if (isOn(keys[at], saved)) return { key: keys[at], step: at + 1 };
  }
  return null;
}

async function loadUser(userId) {
  return User.findById(userId).select(USER_FIELDS).lean();
}

// ---- Timed notifications (every 5 minutes) ---------------------------------
const NOON = 12 * 60;
const THREE_PM = 15 * 60;
const EIGHT_FORTY = 20 * 60 + 40;
const WINDOW = 3 * 60; // a missed run (server asleep) can still send for 3 hours

function inWindow(minuteOfDay, start, length = WINDOW) {
  return minuteOfDay >= start && minuteOfDay < Math.min(24 * 60, start + length);
}

const WEEK_DAYS = 7;
const TIPS = ["tip_spin_jar", "tip_research", "tip_yap", "tip_group"];

async function tipWanted(key, user, now, zone) {
  const weekAgo = new Date(now.getTime() - WEEK_DAYS * 24 * 60 * 60 * 1000);
  if (key === "tip_spin_jar") {
    // Their last 5 Spin the Jar practices were all from a chosen category.
    const last = await Recording.find({ user: user._id, feature: "jar", surpriseMe: { $in: [true, false] } })
      .sort({ createdAt: -1 })
      .limit(5)
      .select("surpriseMe")
      .lean();
    return last.length === 5 && last.every((r) => r.surpriseMe === false);
  }
  // Research / Yap / Group: joined 7+ days ago and not used in the last 7 days.
  if (new Date(user.createdAt) > weekAgo) return false;
  if (key === "tip_research" || key === "tip_yap") {
    const used = await Recording.exists({
      user: user._id,
      feature: key === "tip_research" ? "research" : "yap",
      createdAt: { $gte: weekAgo },
    });
    return !used;
  }
  if (key === "tip_group") {
    const GroupSession = require("../MODELS/GroupSession");
    const used = await GroupSession.exists({ participants: user._id, startedAt: { $gte: weekAgo } });
    return !used;
  }
  return false;
}

async function timedFor(user, now, saved) {
  const zone = safeZone(user.timeZone);
  const p = zonedParts(now, zone);
  const minute = p.hour * 60 + p.minute;
  const todayNum = localDayNumber(now, zone);
  const today = dayKey(todayNum);
  const prefs = user.notificationPrefs || {};
  const nudgesOn = prefs.practiceNudges !== false;
  const streakOn = prefs.streakPopups !== false;
  let sent = 0;

  // 12 am: Limit reset (everyone).
  if (inWindow(minute, 0, 60) && logOf(user, "auto_reset") !== today && isOn("limit_reset", saved)) {
    if (await claim(user._id, "auto_reset", today)) sent += await sendTo(user, "limit_reset");
  }

  // 12 noon: Daily reminder (everyone, in turn).
  if (nudgesOn && inWindow(minute, NOON) && logOf(user, "auto_daily") !== today) {
    const step = Number(logOf(user, "auto_dailyStep") || 0);
    const next = nextInTurn("daily", step, saved);
    if (next && (await claim(user._id, "auto_daily", today))) {
      await User.updateOne({ _id: user._id }, { $set: { "reminderLog.auto_dailyStep": String(next.step) } });
      sent += await sendTo(user, next.key);
    }
  }

  // 3 pm: one feature tip, each at most once a week.
  if (nudgesOn && inWindow(minute, THREE_PM) && logOf(user, "auto_tipDay") !== today) {
    const candidates = TIPS.filter((k) => {
      if (!isOn(k, saved)) return false;
      const last = logOf(user, `auto_${k}`);
      if (!last) return true;
      const lastNum = Math.floor(Date.parse(`${last}T00:00:00Z`) / 86400000);
      return todayNum - lastNum >= WEEK_DAYS;
    });
    // The tip sent longest ago (or never) goes first.
    candidates.sort((a, b) => String(logOf(user, `auto_${a}`) || "").localeCompare(String(logOf(user, `auto_${b}`) || "")));
    for (const key of candidates) {
      if (!(await tipWanted(key, user, now, zone))) continue;
      if (await claim(user._id, "auto_tipDay", today)) {
        await User.updateOne({ _id: user._id }, { $set: { [`reminderLog.auto_${key}`]: today } });
        sent += await sendTo(user, key);
      }
      break;
    }
  }

  // 8:40 pm: Come back (streak lost) or Streak at risk.
  if (streakOn && inWindow(minute, EIGHT_FORTY) && logOf(user, "auto_evening") !== today) {
    const recordings = await Recording.find({ user: user._id }).select("createdAt").lean();
    const status = getStreakStatus(recordings, zone, now);
    // Once they practise again, the next Come back starts from message 1.
    if (status.state !== "lost" && logOf(user, "auto_comebackStep")) {
      await User.updateOne({ _id: user._id }, { $unset: { "reminderLog.auto_comebackStep": "" } });
    }
    if (status.state === "lost") {
      const step = Number(logOf(user, "auto_comebackStep") || 0);
      const next = nextInTurn("comeback", step, saved);
      if (next && (await claim(user._id, "auto_evening", today))) {
        await User.updateOne({ _id: user._id }, { $set: { "reminderLog.auto_comebackStep": String(next.step) } });
        sent += await sendTo(user, next.key);
      }
    } else if ((status.state === "active" || status.state === "grace") && status.current > 0) {
      if (isOn("streak_at_risk", saved) && (await claim(user._id, "auto_evening", today))) {
        await User.updateOne({ _id: user._id }, { $set: { "reminderLog.auto_atRisk": today } });
        sent += await sendTo(user, "streak_at_risk");
      }
    }
  }
  return sent;
}

async function runAutoPush(now = new Date()) {
  if (!pushReady()) return { checked: 0, sent: 0 };
  const saved = await settings();
  let checked = 0;
  let sent = 0;
  const cursor = User.find({ "pushSubscriptions.0": { $exists: true } })
    .select(USER_FIELDS)
    .lean()
    .cursor();
  for await (const user of cursor) {
    checked += 1;
    try {
      sent += await timedFor(user, now, saved);
    } catch (err) {
      console.error("Automated notification failed for", String(user._id), err.message);
    }
  }
  return { checked, sent };
}

let timer = null;
let running = false;
function startAutoPushJob() {
  if (timer) return;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runAutoPush();
    } catch (err) {
      console.error("Automated notifications run failed:", err);
    } finally {
      running = false;
    }
  };
  timer = setInterval(tick, RUN_EVERY_MS);
  timer.unref?.();
  setTimeout(tick, 30 * 1000).unref?.();
}

// ---- Straight after something happens --------------------------------------
const STREAK_KEYS = { 3: "streak_3", 7: "streak_7", 14: "streak_14", 30: "streak_30" };
const SESSION_KEYS = { 10: "sessions_10", 25: "sessions_25", 50: "sessions_50", 100: "sessions_100" };

// After a practice is saved. `recordings` are all their practices (with
// createdAt and durationSeconds), including the new one.
async function afterPractice(userId, recordings, zone, now = new Date()) {
  if (!pushReady()) return;
  const user = await loadUser(userId);
  if (!user?.pushSubscriptions?.length) return;
  const newest = recordings.reduce((a, r) => (!a || new Date(r.createdAt) > new Date(a.createdAt) ? r : a), null);
  const before = getStreakStatus(recordings.filter((r) => r !== newest), zone, now);
  const after = getStreakStatus(recordings, zone, now);
  const today = after.today;
  const streakOn = (user.notificationPrefs || {}).streakPopups !== false;

  // One streak message: restored, saved, a streak milestone or first practice.
  let streakKey = null;
  if (recordings.length === 1) streakKey = "first_practice";
  else if (before.state === "grace" && after.current > 0) streakKey = "streak_restored";
  else if (before.state === "active" && logOf(user, "auto_atRisk") === today) streakKey = "streak_saved";
  else if (before.state !== "done" && STREAK_KEYS[after.current]) streakKey = STREAK_KEYS[after.current];
  if (streakKey && (streakOn || streakKey === "first_practice")) {
    const once = streakKey === "first_practice" ? "done" : today;
    if (await claim(user._id, `auto_${streakKey}`, once)) await sendTo(user, streakKey);
  }

  // Practice milestones.
  const sessionKey = SESSION_KEYS[recordings.length];
  if (sessionKey && (await claim(user._id, `auto_${sessionKey}`, "done"))) await sendTo(user, sessionKey);

  // 10 minutes of practice today.
  const todayNum = localDayNumber(now, zone);
  const dayStart = localDayStart(todayNum, zone);
  const secondsToday = recordings
    .filter((r) => new Date(r.createdAt).getTime() >= dayStart)
    .reduce((t, r) => t + (Number(r.durationSeconds) || 0), 0);
  if (secondsToday >= 600 && (await claim(user._id, "auto_minutes_10", today))) {
    await sendTo(user, "minutes_10");
  }
}

// Once a day per member for these.
async function onceToday(userId, key) {
  if (!pushReady()) return;
  const user = await loadUser(userId);
  if (!user?.pushSubscriptions?.length) return;
  const today = dayKey(localDayNumber(new Date(), safeZone(user.timeZone)));
  if (await claim(user._id, `auto_${key}`, today)) await sendTo(user, key);
}

const aiLimitReached = (userId) => onceToday(userId, "ai_limit_reached");
const callLimitReached = (userId) => onceToday(userId, "call_limit_reached");

// A public practice started: everyone with notifications on, except the
// host and `skip` (people already told another way).
async function publicPracticeStarted({ hostId, hostName, url, tag, skip = [] }) {
  if (!pushReady()) return;
  const saved = await settings();
  if (!isOn("public_practice", saved)) return;
  const leave = new Set([String(hostId), ...skip.map(String)]);
  const cursor = User.find({ "pushSubscriptions.0": { $exists: true } }).select(USER_FIELDS).lean().cursor();
  for await (const user of cursor) {
    if (leave.has(String(user._id))) continue;
    try {
      await sendTo(user, "public_practice", { host: hostName }, { url, tag, action: "Join now" });
    } catch (err) {
      console.error("Public practice notification failed:", err.message);
    }
  }
}

// Heading and text for the call reminders (used by group practice code).
async function textFor(key, user, values = {}) {
  const c = BY_KEY[key];
  if (!c) return null;
  const item = itemWith(await settings(), c);
  if (!item.enabled) return null;
  const all = { ...values, name: values.name || firstNameOf(user) };
  return { title: fill(item.title, all), body: fill(item.body, all) };
}

module.exports = {
  CATALOG,
  GROUPS,
  listForAdmin,
  saveForAdmin,
  runAutoPush,
  startAutoPushJob,
  afterPractice,
  aiLimitReached,
  callLimitReached,
  publicPracticeStarted,
  textFor,
  sendTo,
};
