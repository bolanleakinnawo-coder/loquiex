// Membership plans, allowances and Paystack checkout.
//
// Prices here are for display only. The server (Articulate60-backend/
// utils/plans.js) sets the amount charged and gives a plan only after
// Paystack confirms the payment. Keep both files in step. The server enforces
// paid access to AI feedback and group practice (plan and monthly minutes),
// and the AI feedback daily caps (aiFeedbackPerDay). The monthly AI feedback
// counts here are not enforced by the server yet.
//
// Allowances: `null` means unlimited, 0 means not included.
//   aiFeedbackPerMonth / aiFeedbackPerDay  AI feedback sessions
//   groupMinutesPerMonth                   group practice minutes

import api from "../api/axios";
import { isPaystackUrl, openPaystackPopup } from "../lib/paystackPopup";
import { creditsInUse, saveCredits } from "../lib/credits";

export const PLANS = [
  {
    id: "free",
    name: "Loquiex Free",
    tagline: "Start practising on your own.",
    priceNaira: 0,
    // No AI feedback after the 3-day free trial (see AI_TRIAL below).
    limits: {
      aiFeedbackPerMonth: null,
      aiFeedbackPerDay: 0,
      groupMinutesPerMonth: 0,
    },
    features: [
      "3-day free trial of Loquiex Bloom",
      "Unlimited personal practice",
      "Your recordings and streaks",
    ],
  },
  // Round 10 (Sheriff, 2026-11-19): new prices and features, word for word
  // from the Individual Plans page.
  {
    id: "bloom",
    name: "Loquiex Bloom",
    tagline: "Build a consistent practice habit.",
    priceNaira: 6800,
    limits: {
      aiFeedbackPerMonth: 150,
      aiFeedbackPerDay: 5,
      groupMinutesPerMonth: 1350,
      groupMinutesPerDay: 45,
      maxSeats: 2,
    },
    features: [
      "Spin the Jar, Yap Mode and Research Mode",
      "5 AI feedback sessions daily",
      "Unlimited personal speaking practice without AI feedback",
      "Group Practice: 2 participants total, including the host",
      "45 minutes of Group Practice daily",
    ],
  },
  {
    id: "flourish",
    name: "Loquiex Flourish",
    tagline: "More room to practise and improve.",
    priceNaira: 12500,
    badge: "Recommended",
    limits: {
      aiFeedbackPerMonth: 360,
      aiFeedbackPerDay: 12,
      groupMinutesPerMonth: 2700,
      // Enforced daily by the server (utils/plans.js groupMinutesPerDay).
      groupMinutesPerDay: 90,
      maxSeats: 6,
    },
    features: [
      "Everything in Bloom",
      "12 AI feedback sessions daily",
      "Group Practice: up to 6 participants total, including the host",
      "1 hour 30 minutes of Group Practice daily",
      "Discounts on Loquiex Learn resources",
    ],
  },
  {
    id: "infinity",
    name: "Loquiex Infinity",
    tagline: "Practise without set usage limits.",
    priceNaira: 25000,
    limits: {
      aiFeedbackPerMonth: null,
      aiFeedbackPerDay: null,
      groupMinutesPerMonth: null,
      groupMinutesPerDay: null,
      unlimitedSeats: true,
    },
    features: [
      "Everything in Flourish",
      "Unlimited AI feedback",
      "Unlimited Group Practice sessions and participants",
    ],
  },
];

// Team plans (round 10): the Team Admin pays once for up to 5 members (the
// admin included). Every member gets the base plan's own allowance. Words
// are Sheriff's, from the Team Plans page.
export const TEAM_MAX_MEMBERS = 5;
export const TEAM_PLANS = [
  {
    id: "bloom-team",
    base: "bloom",
    name: "Loquiex Bloom Team",
    priceNaira: 24500,
    features: [
      "Up to 5 members, including the Team Admin",
      "Spin the Jar, Yap Mode and Research Mode",
      "5 AI feedback sessions per member daily",
      "Unlimited personal speaking practice per member without AI feedback",
      "Group Practice: 2 participants total, including the host",
      "45 minutes of Group Practice daily per member",
      "Team member and invitation management",
    ],
  },
  {
    id: "flourish-team",
    base: "flourish",
    name: "Loquiex Flourish Team",
    priceNaira: 49500,
    badge: "Recommended",
    features: [
      "Everything in Bloom Team",
      "12 AI feedback sessions per member daily",
      "Group Practice: up to 6 participants total, including the host",
      "1 hour 30 minutes of Group Practice daily per member",
      "Discounts on Loquiex Learn resources",
    ],
  },
  {
    id: "infinity-team",
    base: "infinity",
    name: "Loquiex Infinity Team",
    priceNaira: 99500,
    features: [
      "Everything in Flourish Team",
      "Unlimited AI feedback per member",
      "Unlimited personal speaking practice",
      "Unlimited Group Practice sessions and participants",
    ],
  },
];

export const PAID_PLANS = PLANS.filter((p) => p.id !== "free");

// Free members get AI feedback for their first 3 days (up to 3 a day). The
// server enforces this (utils/plans.js); these numbers are for display.
export const AI_TRIAL = { days: 3, perDay: 3 };

// When the free AI trial ends, from the server's subscription, else from the
// sign-up date. null when unknown.
export function aiTrialEndsAt(user = getStoredUser()) {
  const raw = user?.subscription?.aiTrialEndsAt;
  if (raw) return new Date(raw);
  // Round 14: the trial is no longer automatic. The server says when it
  // hasn't been started (or there's none), so don't guess from sign-up.
  if (user?.subscription && "aiTrialEndsAt" in user.subscription) return null;
  if (!user?.createdAt) return null;
  const created = new Date(user.createdAt);
  if (Number.isNaN(created.getTime())) return null;
  return new Date(created.getTime() + AI_TRIAL.days * 24 * 60 * 60 * 1000);
}

// Round 14 (Sheriff): a free member who can still choose to start the
// 3-day free trial.
export function canStartAiTrial(user = getStoredUser()) {
  return getPlanId(user) === "free" && Boolean(user?.subscription?.aiTrialAvailable);
}

export function isOnAiTrial(user = getStoredUser()) {
  if (getPlanId(user) !== "free") return false;
  const ends = aiTrialEndsAt(user);
  return Boolean(ends && ends > new Date());
}

// Days of the free AI trial left, counting today (0 when over).
export function aiTrialDaysLeft(user = getStoredUser()) {
  if (!isOnAiTrial(user)) return 0;
  const ms = aiTrialEndsAt(user).getTime() - Date.now();
  return Math.max(1, Math.ceil(ms / (24 * 60 * 60 * 1000)));
}

// Plan allowances right now. Round 18 (Sheriff): the 3-day free trial is
// 3 days of everything in Loquiex Bloom.
export const TRIAL_PLAN_ID = "bloom";
export function effectiveLimits(user = getStoredUser()) {
  // Credits (Dec 2026): no daily limits or seat caps; the balance is the limit.
  if (creditsInUse(user)) return PLANS.find((p) => p.id === "infinity").limits;
  const plan = getPlan(user);
  if (plan.id === "free" && isOnAiTrial(user)) {
    return PLANS.find((p) => p.id === TRIAL_PLAN_ID).limits;
  }
  return plan.limits;
}

// A paid plan, or the free trial (which gives Bloom's features).
export function hasPlanFeatures(user = getStoredUser()) {
  // Credits (Dec 2026): members with credits get Research and Yap Mode too.
  if (creditsInUse(user)) return (user?.credits?.balance || 0) > 0;
  return isPaidPlan(user) || isOnAiTrial(user);
}

export function canUseAiFeedback(user = getStoredUser()) {
  if (creditsInUse(user)) return (user?.credits?.regular || 0) > 0;
  return getPlanId(user) !== "free" || isOnAiTrial(user);
}

export const BILLING_PERIODS = [
  { id: "monthly", months: 1, label: "Monthly", discount: 0 },
  { id: "quarterly", months: 3, label: "3 months", discount: 5 },
  { id: "half-year", months: 6, label: "6 months", discount: 8 },
  { id: "yearly", months: 12, label: "12 months", discount: 15 },
];

// Monthly prices per currency (display only). The server charges from its
// own table in Articulate60-backend/utils/plans.js and sends it to Manage
// Membership, which uses the server's numbers when it has them.
// Round 10 (Sheriff, 2026-11-19): new individual and team prices.
export const PRICES = {
  NGN: {
    bloom: 6800,
    flourish: 12500,
    infinity: 25000,
    "bloom-team": 24500,
    "flourish-team": 49500,
    "infinity-team": 99500,
  },
  USD: {
    bloom: 6.8,
    flourish: 12.5,
    infinity: 25,
    "bloom-team": 24.5,
    "flourish-team": 49.5,
    "infinity-team": 99.5,
  },
};

// The server's price table on top of this one, currency by currency, so a
// price the server doesn't send (e.g. team plans on an older server) still
// shows instead of ₦0.
export function mergePrices(server = {}) {
  const out = {};
  for (const c of new Set([...Object.keys(PRICES), ...Object.keys(server || {})])) {
    out[c] = { ...(PRICES[c] || {}), ...((server || {})[c] || {}) };
  }
  return out;
}

export const CURRENCIES = [
  { id: "NGN", label: "Naira (₦)" },
  { id: "USD", label: "Dollars ($)" },
];

export function formatNaira(amount) {
  return `₦${Math.round(amount).toLocaleString("en-NG")}`;
}

export function formatMoney(amount, currency = "NGN") {
  if (currency === "USD") {
    const whole = Number.isInteger(Math.round(amount * 100) / 100);
    return `$${Number(amount).toLocaleString("en-US", {
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: 2,
    })}`;
  }
  if (currency === "NGN") return formatNaira(amount);
  return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(Number(amount));
}

// Monthly price of a plan in a currency.
export function monthlyPrice(plan, currency = "NGN", prices = PRICES) {
  return (
    prices[currency]?.[plan.id] ?? (currency === "NGN" ? plan.priceNaira : 0)
  );
}

// Total for a plan over a billing period, after its discount.
export function priceFor(
  plan,
  periodId = "monthly",
  currency = "NGN",
  prices = PRICES,
) {
  const period =
    BILLING_PERIODS.find((p) => p.id === periodId) || BILLING_PERIODS[0];
  const total =
    monthlyPrice(plan, currency, prices) *
    period.months *
    (1 - period.discount / 100);
  return Math.round(total * 100) / 100;
}

const GROUP_USAGE_KEY = "loquiex.groupMinutes";
// Old testing keys (plan chosen on this device); cleared on load.
const OLD_DEMO_KEYS = ["loquiex.demoPlan", "loquiex.demoSubscription"];

function readStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Private mode or storage blocked: the cached copy just won't persist.
  }
}

OLD_DEMO_KEYS.forEach((key) => writeStorage(key, null));

export function getStoredUser() {
  try {
    return JSON.parse(localStorage.getItem("user")) || null;
  } catch {
    return null;
  }
}

function saveStoredUser(patch) {
  const user = getStoredUser();
  if (!user) return;
  localStorage.setItem("user", JSON.stringify({ ...user, ...patch }));
}

// The plan comes from the server only (it is set there after Paystack
// confirms a payment). This copy is just for display; the server checks the
// plan again on every request that needs it.
export function getPlanId(user = getStoredUser()) {
  const id = user?.subscription?.planId || user?.plan;
  if (id === "pro") return "bloom";
  if (!PLANS.some((p) => p.id === id) || id === "free") return "free";
  const expires = user?.subscription?.expiresAt;
  if (expires && new Date(expires) <= new Date()) return "free";
  return id;
}

// Reloads the plan from the server into this tab's saved user.
export async function refreshPlanFromServer() {
  if (!getStoredUser()) return null;
  try {
    const { data } = await api.get("/api/billing/me");
    saveStoredUser({
      plan: data.subscription.planId,
      subscription: data.subscription,
    });
    return data;
  } catch {
    return null; // Offline: keep showing the last known plan.
  }
}

export function getPlan(user) {
  const id = getPlanId(user);
  return PLANS.find((p) => p.id === id) || PLANS[0];
}

export function isPaidPlan(user) {
  return getPlanId(user) !== "free";
}

// Group practice is on every paid plan (Bloom included from round 10).
export function hasGroupPractice(user = getStoredUser()) {
  if (creditsInUse(user)) return (user?.credits?.balance || 0) > 0;
  return effectiveLimits(user).groupMinutesPerMonth !== 0;
}

// Most people (host included) in a call this member hosts: Bloom 2,
// Flourish 6, Infinity unlimited (null).
export function maxHostSeats(user) {
  const limits = effectiveLimits(user);
  if (limits.unlimitedSeats) return null;
  return limits.maxSeats || 6;
}

// Infinity hosts may open calls with "Unlimited" seats.
export function canHostUnlimited(user) {
  return Boolean(effectiveLimits(user).unlimitedSeats);
}

// Plans that include group practice, for "included with ..." copy.
export function groupPracticePlanNames() {
  return PLANS.filter((p) => p.limits.groupMinutesPerMonth !== 0).map((p) =>
    p.name.replace(/^Loquiex\s+/, ""),
  );
}

// { planId, periodId, startedAt, expiresAt } from the server, or null on Free.
export function getSubscription(user = getStoredUser()) {
  const planId = getPlanId(user);
  if (planId === "free") return null;
  const sub = user?.subscription || {};
  const period =
    BILLING_PERIODS.find((p) => p.id === sub.periodId) || BILLING_PERIODS[0];
  return {
    planId,
    periodId: period.id,
    startedAt: sub.startedAt || null,
    expiresAt: sub.expiresAt || null,
    cancelledAt: sub.cancelledAt || null,
    // "team" when the plan comes from a team plan (no cancel, the Team
    // Admin renews it).
    source: sub.source || "own",
  };
}

// Round 11: the member's own individual plan while it's active, even when
// a team plan is the one in use. { planId, expiresAt, daysLeft } or null.
// Used to show the "Joining a team" warning.
export function ownActivePlan(user = getStoredUser()) {
  const own = user?.subscription?.ownPlan;
  if (own) {
    if (!own.expiresAt || new Date(own.expiresAt) <= new Date()) return null;
    return own;
  }
  // Saved before round 11 (no ownPlan yet): an own, active paid plan.
  const sub = getSubscription(user);
  if (sub && sub.source !== "team" && sub.expiresAt) {
    return { planId: sub.planId, expiresAt: sub.expiresAt };
  }
  return null;
}

// Round 11: what the member pays for a plan right now, worked out by the
// server (any upgrade credit for unused days already taken off).
// { kind, total, credit, amount, daysLeft, fromPlanId, fromExpiresAt, tooMuchCredit }
export async function getCheckoutQuote(planId, periodId = "monthly", currency = "NGN") {
  const { data } = await api.get("/api/billing/quote", {
    params: { planId, periodId, currency },
  });
  return data.quote;
}

// Cancel: the plan stays until it expires (plans never renew on their own).
export async function cancelPlan() {
  const { data } = await api.post("/api/billing/cancel");
  saveStoredUser({ plan: data.subscription.planId, subscription: data.subscription });
  return data.subscription;
}

// Round 14 (Sheriff): the 3-day free trial starts only when the member
// chooses it.
export async function startFreeTrial() {
  const { data } = await api.post("/api/billing/start-trial");
  saveStoredUser({ plan: data.subscription.planId, subscription: data.subscription });
  return data.subscription;
}

// Round 37 (Sheriff): card payers switch Auto renew on or off.
// Returns { autoRenew, subscription }.
export async function setAutoRenew(on) {
  const { data } = await api.post("/api/billing/auto-renew", { on: Boolean(on) });
  saveStoredUser({ plan: data.subscription.planId, subscription: data.subscription });
  return data;
}

// Undo a cancel while the plan is still active.
export async function resumePlan() {
  const { data } = await api.post("/api/billing/resume");
  saveStoredUser({ plan: data.subscription.planId, subscription: data.subscription });
  return data.subscription;
}

// Calendar months, clamped so 31 Jan + 1 month = 28/29 Feb (as the server).
function addMonthsLocal(date, months) {
  const d = new Date(date);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return d;
}

// The member's current monthly allowance cycle. It starts on the day they
// paid and resets on the same date each month (not on the 1st), until the
// plan expires. Free members count from their sign-up date.
// Returns { start, resetsAt } as Dates.
export function allowanceCycle(user = getStoredUser(), now = new Date()) {
  const sub = getSubscription(user);
  const anchorRaw = sub?.startedAt || user?.createdAt;
  const anchor = anchorRaw ? new Date(anchorRaw) : null;
  if (!anchor || Number.isNaN(anchor.getTime()) || anchor > now) {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { start, resetsAt: addMonthsLocal(start, 1) };
  }
  let months =
    (now.getFullYear() - anchor.getFullYear()) * 12 +
    (now.getMonth() - anchor.getMonth());
  let start = addMonthsLocal(anchor, months);
  if (start > now) start = addMonthsLocal(anchor, --months);
  let resetsAt = addMonthsLocal(anchor, months + 1);
  const expires = sub?.expiresAt ? new Date(sub.expiresAt) : null;
  if (expires && expires < resetsAt) resetsAt = expires;
  return { start, resetsAt };
}

// --- Bachs checkout ---------------------------------------------------------
// The app only sends WHICH plan and period; the server sets the price and
// starts the Bachs payment. Payment happens in Bachs' overlay inside the
// app, so the member never leaves Loquiex. If the overlay can't open, Bachs'
// own page is used instead and brings them back to this same site.
// Whatever happens, the payment belongs to the account that started it, and
// the server applies it (webhook, app-open check and a background check).
const PENDING_KEY = "loquiex.pendingPayment";

// Resolves { status: "success" | "closed", reference }, or leaves the page
// (back-up full-page checkout).
export async function startCheckout(planId, periodId, currency = "NGN", extra = {}) {
  const { data } = await api.post("/api/billing/checkout", {
    planId,
    periodId,
    currency,
    popup: true,
    ...extra,
  });
  writeStorage(PENDING_KEY, data.reference);
  try {
    if (!data.accessCode) throw Object.assign(new Error(), { code: "POPUP_UNAVAILABLE" });
    return await openPaystackPopup(data.accessCode, data.reference);
  } catch (err) {
    if (err.code !== "POPUP_UNAVAILABLE") throw err;
    const { data: page } = await api.post("/api/billing/checkout", {
      planId,
      periodId,
      currency,
      popup: false,
      ...extra,
    });
    if (!isPaystackUrl(page.authorizationUrl)) throw new Error("Unexpected payment page.", { cause: err });
    writeStorage(PENDING_KEY, page.reference);
    window.location.assign(page.authorizationUrl);
    return new Promise(() => {}); // the browser is leaving for Paystack
  }
}

// Asks the server to check this account's unconfirmed payments with
// Paystack and apply any that went through. Returns the list applied.
let syncing = null;
export function syncPendingPayments() {
  if (!getStoredUser()) return Promise.resolve([]);
  if (syncing) return syncing;
  syncing = api
    .post("/api/billing/sync")
    .then(({ data }) => {
      if (data.subscription) {
        saveStoredUser({ plan: data.subscription.planId, subscription: data.subscription });
      }
      if (data.applied?.length) {
        writeStorage(PENDING_KEY, null);
        window.dispatchEvent(new CustomEvent("loquiex:payments-applied", { detail: data.applied }));
      }
      return data.applied || [];
    })
    .catch(() => [])
    .finally(() => {
      syncing = null;
    });
  return syncing;
}

// A payment started in this browser that hasn't been confirmed yet.
export function pendingPaymentReference() {
  return readStorage(PENDING_KEY);
}

// Asks the server to confirm a payment with Paystack. Returns
// { payment: { status, ... }, subscription }.
export async function verifyPayment(reference) {
  const { data } = await api.post("/api/billing/verify", { reference });
  if (data.payment.status !== "pending") writeStorage(PENDING_KEY, null);
  saveStoredUser({
    plan: data.subscription.planId,
    subscription: data.subscription,
  });
  return data;
}

// Local calendar day, e.g. "2026-11-05" (resets follow the user's clock).
function dayKeyOf(date = new Date()) {
  const d = new Date(date);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function todayKey() {
  return dayKeyOf();
}

// AI feedback used today, worked out from the saved recordings.
export function aiFeedbackUsedToday(recordings = []) {
  const today = new Date().toDateString();
  return recordings.filter(
    (r) =>
      r.analysisStatus === "done" &&
      r.analyzedAt &&
      new Date(r.analyzedAt).toDateString() === today,
  ).length;
}

// AI feedback used so far in this monthly cycle (from the day they paid).
export function aiFeedbackUsedThisMonth(recordings = [], user = getStoredUser()) {
  const { start } = allowanceCycle(user);
  return recordings.filter(
    (r) =>
      r.analysisStatus === "done" &&
      r.analyzedAt &&
      new Date(r.analyzedAt) >= start,
  ).length;
}

// Group practice minutes are counted by the server while a member is in a
// call (GET /api/group/usage). This browser keeps a copy, as
// { days: { "2026-11-05": 12, ... } }, so pages can show usage instantly;
// fetchGroupUsage() refreshes it from the server.
function readGroupLog() {
  try {
    const saved = JSON.parse(readStorage(GROUP_USAGE_KEY) || "{}");
    if (saved.days && typeof saved.days === "object") return saved.days;
    // Older format: { day, minutes } for a single day.
    if (saved.day) return { [saved.day]: Number(saved.minutes) || 0 };
  } catch {
    // Corrupt value: start fresh.
  }
  return {};
}

export function groupMinutesUsedToday() {
  return Number(readGroupLog()[todayKey()]) || 0;
}

// Group minutes used in this monthly cycle (from the day they paid).
export function groupMinutesUsedThisMonth(user = getStoredUser()) {
  const from = dayKeyOf(allowanceCycle(user).start);
  return Object.entries(readGroupLog())
    .filter(([day]) => day >= from)
    .reduce((total, [, minutes]) => total + (Number(minutes) || 0), 0);
}

// Replaces the local copy with the server's day-by-day minutes.
export function applyServerGroupDays(days) {
  if (!days || typeof days !== "object") return;
  writeStorage(GROUP_USAGE_KEY, JSON.stringify({ days }));
}

// Today's AI feedback allowance, counted by the server (Solo tab meter).
// { state: "paid" | "trial" | "locked", planId, limit (null = unlimited),
//   used, left, resetsAt, trialEndsAt, trialDaysLeft }, or null when offline.
export async function fetchAiAllowance() {
  try {
    const { data } = await api.get("/api/practice/ai-allowance");
    return data && data.state ? data : null;
  } catch {
    return null;
  }
}

// Loads this month's group minutes from the server (and the plan the server
// applies). Returns the server summary, or null when offline.
export async function fetchGroupUsage() {
  try {
    const { data } = await api.get("/api/group/usage");
    applyServerGroupDays(data.days);
    if (data.credits) saveCredits(data.credits);
    return data;
  } catch {
    return null;
  }
}

export function addGroupMinutes(minutes) {
  const days = readGroupLog();
  const key = todayKey();
  days[key] = (Number(days[key]) || 0) + minutes;
  // Keep about two months of history.
  const keep = Object.keys(days).sort().slice(-62);
  const trimmed = Object.fromEntries(keep.map((day) => [day, days[day]]));
  writeStorage(GROUP_USAGE_KEY, JSON.stringify({ days: trimmed }));
  return groupMinutesUsedThisMonth();
}

// What's left right now. `total`/`left` are null when unlimited.
//   aiFeedback: today's room, limited by both the daily cap and what's left
//               of the monthly allowance.
//   groupMinutes: what's left of this month's minutes.
export function getUsage(recordings, user) {
  const plan = getPlan(user);
  const limits = effectiveLimits(user);
  const { aiFeedbackPerDay, aiFeedbackPerMonth, groupMinutesPerMonth } = limits;
  const aiToday = aiFeedbackUsedToday(recordings);
  const aiMonth = aiFeedbackUsedThisMonth(recordings, user);
  const groupMonth = groupMinutesUsedThisMonth(user);
  const cycle = allowanceCycle(user);

  let aiLeft = null;
  if (aiFeedbackPerDay !== null)
    aiLeft = Math.max(0, aiFeedbackPerDay - aiToday);
  if (aiFeedbackPerMonth !== null) {
    const monthLeft = Math.max(0, aiFeedbackPerMonth - aiMonth);
    aiLeft = aiLeft === null ? monthLeft : Math.min(aiLeft, monthLeft);
  }

  return {
    plan,
    limits,
    cycle,
    onAiTrial: plan.id === "free" && isOnAiTrial(user),
    aiTrialDaysLeft: aiTrialDaysLeft(user),
    aiFeedback: {
      total: aiFeedbackPerDay,
      left: aiLeft,
      usedToday: aiToday,
      usedThisMonth: aiMonth,
      monthTotal: aiFeedbackPerMonth,
    },
    groupMinutes: {
      total: groupMinutesPerMonth,
      left:
        groupMinutesPerMonth === null
          ? null
          : Math.max(0, groupMinutesPerMonth - groupMonth),
      usedToday: groupMinutesUsedToday(),
      usedThisMonth: groupMonth,
    },
  };
}
