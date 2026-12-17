// Loquiex credits: balance, packages, welcome bonus and charging.
// Prices, rates and packages are in utils/credits.js.
//
// Each purchase (and the welcome bonus) is a "lot" on the member:
//   { source, packageId, reference, regular, bonus, days, addedAt,
//     startsAt, expiresAt, endedAt, done }
// Rules (Sheriff, 2026-12-16):
//   - Older credits are used first. A newer lot's days start only when the
//     lot before it finishes: at its end date, or at once when its credits
//     run out before that.
//   - A member who still has a plan (or the old free trial) keeps using it;
//     their credits start when the plan ends.
//   - The balance shows every lot that hasn't finished, old and new together.
//   - Bonus credits are for group calls only and are used first there.
//   - Credits that reach their end date unused are lost.
const mongoose = require("mongoose");
const User = require("../MODELS/User");
const { getSettings } = require("./clubAccess");
const { accessPlanIdOf, planFromTeam, isOnAiTrial, aiTrialEndsAt } = require("../utils/plans");
const { WELCOME, packageById, creditsLaunched, CREDITS_LAUNCH_AT } = require("../utils/credits");

const DAY_MS = 24 * 60 * 60 * 1000;

const USER_FIELDS = {
  email: 1,
  createdAt: 1,
  plan: 1,
  planExpiresAt: 1,
  planStartedAt: 1,
  teamPlan: 1,
  teamPlanExpiresAt: 1,
  trialByChoice: 1,
  aiTrialStartedAt: 1,
  credits: 1,
};

// ---- who sees credits ------------------------------------------------------

async function isTester(email) {
  const s = await getSettings();
  return s.testers.includes(String(email || "").toLowerCase());
}

// True when credits are on for this member: everyone from launch, testers
// before. `user` needs email.
async function creditsLiveFor(user, now = new Date()) {
  if (!user) return false;
  if (creditsLaunched(now)) return true;
  return isTester(user.email);
}

// When the member's plan (or old free trial) ends, if they still have one.
// Credits wait until then.
function planEndsAt(user, now = new Date()) {
  if (accessPlanIdOf(user, now) === "free") return null;
  if (isOnAiTrial(user, now)) return aiTrialEndsAt(user);
  if (planFromTeam(user, now)) return user.teamPlanExpiresAt ? new Date(user.teamPlanExpiresAt) : null;
  const own = user.planExpiresAt ? new Date(user.planExpiresAt) : null;
  const team = user.teamPlanExpiresAt ? new Date(user.teamPlanExpiresAt) : null;
  if (own && team) return own > team ? own : team;
  return own || team;
}

// ---- lots -------------------------------------------------------------------

function plainLots(user) {
  const lots = user?.credits?.lots || [];
  return lots.map((l) => (typeof l.toObject === "function" ? l.toObject() : { ...l }));
}

function left(lot) {
  return (lot.regular || 0) + (lot.bonus || 0);
}

// Moves the lots forward to `now`: ends lots past their date or with nothing
// left, and starts the next one. Changes `lots` in place; true if anything
// changed.
function settleLots(lots, now = new Date(), notBefore = null) {
  let changed = false;
  let prevEnd = null;
  for (const lot of lots) {
    if (lot.done) {
      prevEnd = lot.endedAt ? new Date(lot.endedAt) : prevEnd;
      continue;
    }
    if (!lot.startsAt) {
      let start = new Date(lot.addedAt || now);
      if (prevEnd && prevEnd > start) start = prevEnd;
      if (notBefore && notBefore > start) start = notBefore;
      if (start > now) break; // still waiting (a plan is running)
      lot.startsAt = start;
      lot.expiresAt = new Date(start.getTime() + lot.days * DAY_MS);
      changed = true;
    }
    if (new Date(lot.expiresAt) <= now) {
      lot.done = true;
      lot.endedAt = new Date(lot.expiresAt);
      lot.lost = left(lot);
      lot.regular = 0;
      lot.bonus = 0;
      prevEnd = lot.endedAt;
      changed = true;
      continue;
    }
    if (left(lot) <= 0) {
      lot.done = true;
      lot.endedAt = lot.emptiedAt ? new Date(lot.emptiedAt) : now;
      prevEnd = lot.endedAt;
      changed = true;
      continue;
    }
    break; // the lot in use
  }
  return changed;
}

// What the app shows.
function summaryOf(user, lots, now = new Date(), live = true) {
  const open = lots.filter((l) => !l.done);
  const regular = open.reduce((t, l) => t + (l.regular || 0), 0);
  const bonus = open.reduce((t, l) => t + (l.bonus || 0), 0);
  // "Available until": the end of the last lot, if each one runs its days.
  let until = null;
  for (const lot of open) {
    if (lot.expiresAt) until = new Date(lot.expiresAt);
    else {
      let start = until || new Date(lot.addedAt || now);
      const notBefore = planEndsAt(user, now);
      if (notBefore && notBefore > start) start = notBefore;
      if (start < now) start = now;
      until = new Date(start.getTime() + lot.days * DAY_MS);
    }
  }
  const planEnds = planEndsAt(user, now);
  return {
    live,
    // true when credits are what this member uses right now (no plan left).
    inUse: live && !planEnds,
    planEndsAt: planEnds,
    balance: regular + bonus,
    regular,
    bonus,
    availableUntil: until,
    daysLeft: until ? Math.max(0, Math.ceil((until.getTime() - now.getTime()) / DAY_MS)) : 0,
    welcome: Boolean(user?.credits?.welcomeAt),
    welcomeSeen: Boolean(user?.credits?.welcomeSeenAt),
    // "Loquiex now runs on credits" pop-up: members who joined before launch.
    announce: Boolean(user?.createdAt) && new Date(user.createdAt) < new Date(CREDITS_LAUNCH_AT),
    announceSeen: Boolean(user?.credits?.announceSeenAt),
  };
}

// Saves `lots` if nobody else changed the member's credits meanwhile.
async function saveLots(user, lots, extra = {}) {
  const v = Number(user?.credits?.v) || 0;
  const filter = {
    _id: user._id,
    ...(v ? { "credits.v": v } : { $or: [{ "credits.v": 0 }, { "credits.v": { $exists: false } }] }),
  };
  const result = await User.updateOne(filter, {
    $set: { "credits.lots": lots, "credits.v": v + 1, ...extra },
  });
  return result.modifiedCount === 1;
}

async function loadUser(userId) {
  return User.findById(userId, USER_FIELDS).lean();
}

// The member's credits, moved forward to now (and saved if they changed).
// Testers (before launch) and members who joined after launch get the
// welcome bonus the first time, once.
async function stateFor(userId, now = new Date()) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const user = await loadUser(userId);
    if (!user) return null;
    const live = await creditsLiveFor(user, now);
    let lots = plainLots(user);
    const extra = {};
    let changed = false;
    // Sheriff 2026-12-16: welcome credits given to members who joined
    // before launch (the testers, before the fix) are taken away.
    const keep = lots.filter((l) => !(l.source === "welcome" && !welcomeDue(user, new Date(CREDITS_LAUNCH_AT))));
    if (keep.length !== lots.length) {
      lots = keep;
      extra["credits.welcomeSeenAt"] = now;
      changed = true;
    }
    if (live && !user.credits?.welcomeAt && welcomeDue(user, now)) {
      lots.push(welcomeLot(now));
      extra["credits.welcomeAt"] = now;
      changed = true;
    }
    if (settleLots(lots, now, planEndsAt(user, now))) changed = true;
    if (changed && !(await saveLots(user, lots, extra))) continue;
    const fresh = changed ? { ...user, credits: { ...(user.credits || {}), ...flat(extra) } } : user;
    return { user: fresh, lots, live, summary: summaryOf(fresh, lots, now, live) };
  }
  throw new Error("Credits are busy, please try again.");
}

function flat(extra) {
  const out = {};
  for (const [k, v] of Object.entries(extra)) out[k.replace(/^credits\./, "")] = v;
  return out;
}

// New members from launch day; before launch, the testers (so they can see
// it). Members who joined before launch don't get it.
// Sheriff 2026-12-16: only new members who join from launch day, never
// existing members (testers included).
function welcomeDue(user, now = new Date()) {
  if (!creditsLaunched(now)) return false;
  const created = user.createdAt ? new Date(user.createdAt) : null;
  return Boolean(created && creditsLaunched(created));
}

function welcomeLot(now) {
  return {
    _id: new mongoose.Types.ObjectId(),
    source: "welcome",
    packageId: "welcome",
    reference: "",
    regular: WELCOME.credits,
    bonus: 0,
    days: WELCOME.days,
    addedAt: now,
  };
}

// Gives a paid package once per Paystack reference.
async function addPackage(payment) {
  const pkg = packageById(payment.productId);
  if (!pkg) throw new Error(`Unknown credit package ${payment.productId} on ${payment.reference}`);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const user = await loadUser(payment.user);
    if (!user) return { accountDeleted: true };
    const lots = plainLots(user);
    if (lots.some((l) => l.reference === payment.reference)) return {};
    const now = new Date();
    settleLots(lots, now, planEndsAt(user, now));
    lots.push({
      _id: new mongoose.Types.ObjectId(),
      source: "purchase",
      packageId: pkg.id,
      reference: payment.reference,
      regular: pkg.credits,
      bonus: pkg.bonus,
      days: pkg.days + pkg.extraDays,
      addedAt: now,
    });
    settleLots(lots, now, planEndsAt(user, now));
    if (await saveLots(user, lots)) {
      const lot = lots[lots.length - 1];
      return { startsAt: lot.startsAt || null, expiresAt: lot.expiresAt || null };
    }
  }
  throw new Error(`Could not add credits for ${payment.reference} (busy).`);
}

// Takes `amount` credits for "ai" (regular credits only) or "call" (bonus
// first). Older lots first; a lot that runs out ends and the next starts.
// Takes nothing when there isn't enough, unless `partial` (calls: take what's
// there). Returns { ok, taken, summary }.
async function charge(userId, amount, kind, { partial = false } = {}) {
  amount = Math.max(0, Math.round(Number(amount) || 0));
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const now = new Date();
    const user = await loadUser(userId);
    if (!user) return { ok: false, taken: 0, summary: null };
    const live = await creditsLiveFor(user, now);
    const lots = plainLots(user);
    const notBefore = planEndsAt(user, now);
    settleLots(lots, now, notBefore);
    const usable = lots.filter((l) => !l.done && (l.startsAt || !notBefore));
    const available = usable.reduce((t, l) => t + (l.regular || 0) + (kind === "call" ? l.bonus || 0 : 0), 0);
    if (amount > available && !partial) {
      return { ok: false, taken: 0, summary: summaryOf(user, lots, now, live) };
    }
    let need = Math.min(amount, available);
    const taken = need;
    for (const lot of usable) {
      if (need <= 0) break;
      if (kind === "call" && lot.bonus > 0) {
        const t = Math.min(lot.bonus, need);
        lot.bonus -= t;
        need -= t;
      }
      if (need > 0 && lot.regular > 0) {
        const t = Math.min(lot.regular, need);
        lot.regular -= t;
        need -= t;
      }
      if (left(lot) <= 0) lot.emptiedAt = now;
      settleLots(lots, now, notBefore);
    }
    if (taken === 0 && amount > 0 && !partial) {
      return { ok: false, taken: 0, summary: summaryOf(user, lots, now, live) };
    }
    if (taken > 0 && !(await saveLots(user, lots))) continue;
    return { ok: taken >= amount, taken, summary: summaryOf(user, lots, now, live) };
  }
  throw new Error("Credits are busy, please try again.");
}

// Credits the member can spend on "ai" or "call" right now.
function spendable(state, kind) {
  if (!state?.summary?.inUse) return 0;
  return kind === "call" ? state.summary.balance : state.summary.regular;
}

async function markWelcomeSeen(userId) {
  await User.updateOne({ _id: userId }, { $set: { "credits.welcomeSeenAt": new Date() } });
}

async function markAnnounceSeen(userId) {
  await User.updateOne({ _id: userId }, { $set: { "credits.announceSeenAt": new Date() } });
}

module.exports = {
  markAnnounceSeen,
  creditsLiveFor,
  stateFor,
  addPackage,
  charge,
  spendable,
  markWelcomeSeen,
  summaryOf,
  settleLots,
};
