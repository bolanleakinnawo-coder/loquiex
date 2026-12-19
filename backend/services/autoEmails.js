// Round 14 (Sheriff): automatic emails, sent through Resend (or Brevo) with
// the settings in services/email.js. Each one can be switched off and its
// subject and text edited in Admin > Emails. The text below is only the
// starting text until the admin saves their own.
//
// Words in curly brackets are filled in for each member:
//   {name}      the member's first name
//   {plan}      the plan, e.g. "Loquiex Bloom"
//   {amount}    the amount paid, e.g. "₦6,800"
//   {reference} the payment reference
//   {date}      the payment date (or the day a failed payment was tried),
//               or the date the plan or trial ends
//   {item}      what was bought
//   {time}      the time the free trial ends, e.g. "9:00 pm" (round 25)
//   {renewal}   the date the plan ends / is due for renewal (round 25)
//   {start}     the date the plan started (round 26)
//   {method}    how they paid, e.g. "Card" or "Bank transfer" (round 27)
//   {support}   the support email address, from EMAIL_REPLY_TO on the server,
//               in every email (round 27)
//
// When each one is sent:
//   welcome          straight after sign-up
//   trial_started    when the member starts the 3-day free trial
//   trial_ending     24 hours before the free trial ends
//   trial_ended      when the free trial has ended
//   sub_confirmed    a plan payment went through
//   payment_success  any payment went through (receipt details)
//   payment_failed   Paystack reports a payment failed
//   sub_expiring     3 days before the plan ends
//   sub_expired      the plan has ended
//   account_deleted  the member deleted their account (round 19)
//   team_invite      a Team Admin invites someone by email (round 22)
//                    {admin} who invited them, {team} the team, {plan} the team plan
const User = require("../MODELS/User");
const EmailTemplate = require("../MODELS/EmailTemplate");
const { sendEmail, adminTextEmail, isConfigured } = require("./email");
const { aiTrialEndsAt, planIdOf, PLAN_LIMITS } = require("../utils/plans");

const DEFAULTS = {
  welcome: {
    label: "Welcome",
    when: "Immediately after registration",
    subject: "Welcome to Loquiex, {name}",
    body:
      "Hi {name},\n\nWelcome to Loquiex. Your account is ready.\n\nStart your 3-day free trial or choose a plan, then take your first speaking practice today.",
    button: { label: "Open Loquiex", path: "/app/home" },
  },
  trial_started: {
    label: "3-day free trial confirmation",
    when: "When they activate the trial",
    subject: "Your 3-day free trial has started",
    body:
      "Hi {name},\n\nYour 3-day free trial is on. You get everything in Loquiex Bloom until {date}.\n\nMake the most of it: practise every day and see exactly how you communicate.",
    button: { label: "Start practising", path: "/app/practice" },
  },
  trial_ending: {
    label: "Trial ending soon",
    when: "24 hours before the trial ends",
    subject: "Your free trial ends tomorrow",
    body:
      "Hi {name},\n\nYour free trial ends on {date}. Choose a plan to keep your AI feedback going.",
    button: { label: "Choose a plan", path: "/app/membership" },
  },
  trial_ended: {
    label: "Trial ended",
    when: "When the trial has ended",
    subject: "Your free trial has ended",
    body:
      "Hi {name},\n\nYour 3-day free trial has ended. You can keep practising, and a plan brings back your AI feedback.",
    button: { label: "Choose a plan", path: "/app/membership" },
  },
  sub_confirmed: {
    label: "Subscription confirmation",
    when: "When a plan payment goes through",
    subject: "You're on {plan}",
    body:
      "Hi {name},\n\nYour {plan} subscription is active until {date}. Enjoy your practice.",
    button: { label: "Open Loquiex", path: "/app/home" },
  },
  payment_success: {
    label: "Payment successful",
    when: "When any payment goes through (with receipt details)",
    subject: "Payment received: {item}",
    body:
      "Hi {name},\n\nThank you. We received your payment.\n\nItem: {item}\nAmount: {amount}\nReference: {reference}\nDate: {date}",
    button: null,
  },
  payment_failed: {
    label: "Payment failed",
    when: "When a payment fails",
    subject: "Your payment didn't go through",
    body:
      "Hi {name},\n\nYour payment for {item} ({amount}) didn't go through, and you haven't been charged for it. Please try again.",
    button: { label: "Try again", path: "/app/membership" },
  },
  sub_expiring: {
    label: "Subscription expiry reminder",
    when: "3 days before the plan ends",
    subject: "Your {plan} ends in 3 days",
    body:
      "Hi {name},\n\nYour {plan} subscription ends on {date}. Renew to keep everything in your plan.",
    button: { label: "Renew", path: "/app/membership" },
  },
  sub_expired: {
    label: "Subscription expired",
    when: "When the plan has ended",
    subject: "Your {plan} has ended",
    body:
      "Hi {name},\n\nYour {plan} subscription ended on {date}, and your account is now on Loquiex Free. Renew any time to get everything back.",
    button: { label: "Renew", path: "/app/membership" },
  },
  // Round 19 (Sheriff): draft text; the admin can edit it.
  account_deleted: {
    label: "Account deleted",
    when: "When they delete their account",
    subject: "Your Loquiex account has been deleted",
    body:
      "Hi {name},\n\nYour Loquiex account, recordings, feedback and wins have been deleted, as you asked. You're welcome back any time.\n\nIf you didn't do this, reply to this email straight away so we can help.",
    // Round 37 (Sheriff): always carries the member's own restore link
    // (works for 30 days). The admin can change the button text.
    button: { label: "Restore my account" },
  },
  // Round 22 (Sheriff): the team plan invitation, now editable here. The
  // starting text is the wording the invitation already used.
  team_invite: {
    label: "Team plan invitation",
    when: "When a Team Admin invites someone by email",
    subject: "You've been invited to join {team} on Loquiex",
    body:
      "{admin} invited you to join {team} on Loquiex.\n\nTeam plan: {plan}. Your subscription cost is covered by the team.\n\nAlready have a Loquiex account? Sign in to join your team. If you weren't expecting this, you can ignore this email.",
    // The link is each team's own invitation link (set when it is sent).
    button: { label: "Accept invitation", path: "" },
  },
};

const KEYS = Object.keys(DEFAULTS);

function appUrl() {
  return (process.env.APP_URL || "").trim().replace(/\/+$/, "");
}

// Round 40: shared helper (first name only, Round 34).
const { firstNameOf: firstName, normaliseName } = require("../utils/fillName");

function formatDate(d) {
  if (!d) return "";
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Africa/Lagos",
  });
}

// Round 25 (Sheriff): {time}, e.g. "9:00 pm", in the member's own time zone
// (Lagos time if we don't know it).
function formatTime(d, timeZone) {
  if (!d) return "";
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return "";
  const opts = { hour: "numeric", minute: "2-digit", hour12: true };
  let text;
  try {
    text = date.toLocaleTimeString("en-GB", { ...opts, timeZone: timeZone || "Africa/Lagos" });
  } catch {
    text = date.toLocaleTimeString("en-GB", { ...opts, timeZone: "Africa/Lagos" });
  }
  return text.replace(/\s*(am|pm)$/i, (m, x) => ` ${x.toLowerCase()}`);
}

function planName(planId) {
  const name = PLAN_LIMITS[planId]?.name;
  return name ? `Loquiex ${name.replace(/^Loquiex\s+/, "")}` : "your plan";
}

// Round 27 (Sheriff): {support} is read from one setting (EMAIL_REPLY_TO on
// Render, where replies already go), so changing the address there updates
// every email.
function supportEmail() {
  return (process.env.EMAIL_REPLY_TO || "").trim();
}

// Round 27 (Sheriff): {method}, the way Paystack says they paid, in plain words.
const METHODS = {
  card: "Card",
  bank: "Bank account",
  bank_transfer: "Bank transfer",
  ussd: "USSD",
  mobile_money: "Mobile money",
  qr: "QR code",
  apple_pay: "Apple Pay",
  eft: "EFT",
  opay: "OPay",
};
function methodOf(channel) {
  const c = String(channel || "").trim().toLowerCase();
  if (!c) return "";
  if (METHODS[c]) return METHODS[c];
  const words = c.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function fill(text, values) {
  // Round 40: {Name}, { name }, {first name}... all count as {name}.
  return normaliseName(text).replace(/\{(\w+)\}/g, (match, word) =>
    values[word] !== undefined && values[word] !== null ? String(values[word]) : match,
  );
}

// Round 22 (Sheriff): each email's button can be switched on or off in
// Admin > Emails, with its own text and link. A link may be a full https://
// address or a page in the app starting with "/" (e.g. /app/membership).
// The team invitation's link is always that team's own invitation link.
const FIXED_LINK = new Set(["team_invite", "account_deleted"]);
// Round 37: these buttons can't be switched off (the restore button is the
// only way back into a deleted account).
const ALWAYS_ON = new Set(["account_deleted"]);

function buttonSettings(key, row) {
  const d = DEFAULTS[key];
  const saved = row && typeof row.buttonOn === "boolean";
  const base = appUrl();
  const defaultLink = d.button?.path ? `${base}${d.button.path}` : "";
  return {
    on: ALWAYS_ON.has(key) ? true : saved ? row.buttonOn : Boolean(d.button),
    label: (saved && row.buttonLabel) || d.button?.label || "",
    link: FIXED_LINK.has(key) ? "" : (saved && row.buttonLink) || defaultLink,
    fixedLink: FIXED_LINK.has(key),
    alwaysOn: ALWAYS_ON.has(key),
  };
}

function resolveButton(key, row, buttonUrl) {
  const b = buttonSettings(key, row);
  if (!b.on || !b.label) return null;
  let url = b.fixedLink ? buttonUrl : b.link;
  if (url && url.startsWith("/")) url = appUrl() ? `${appUrl()}${url}` : "";
  if (!url || !/^https?:\/\//i.test(url)) return null;
  return { label: b.label, url };
}

// Round 40: placeholders in the button text are filled too.
function fillButton(button, values) {
  return button ? { ...button, label: fill(button.label, values) } : null;
}

function cleanLink(value) {
  const link = String(value || "").trim().slice(0, 500);
  if (!link) return "";
  if (link.startsWith("/") || /^https?:\/\/\S+$/i.test(link)) return link;
  return null; // not a link we can use
}

// Every email with the admin's saved text (or the starting text).
async function listTemplates() {
  const rows = await EmailTemplate.find({ key: { $in: KEYS } }).lean();
  const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
  return KEYS.map((key) => {
    const d = DEFAULTS[key];
    const row = byKey[key];
    return {
      key,
      label: d.label,
      when: d.when,
      subject: row?.subject || d.subject,
      body: row?.body || d.body,
      enabled: row ? row.enabled !== false : true,
      button: buttonSettings(key, row),
      sentCount: row?.sentCount || 0,
      lastSentAt: row?.lastSentAt || null,
    };
  });
}

// Throws an Error with .status 400 when the button settings can't be used.
async function saveTemplate(key, { subject, body, enabled, button }) {
  if (!DEFAULTS[key]) return null;
  const set = {};
  if (typeof subject === "string") set.subject = subject.trim().slice(0, 200);
  if (typeof body === "string") set.body = body.trim().slice(0, 5000);
  if (typeof enabled === "boolean") set.enabled = enabled;
  if (button && typeof button === "object" && typeof button.on === "boolean") {
    if (ALWAYS_ON.has(key)) button = { ...button, on: true };
    const label = String(button.label || "").trim().slice(0, 60);
    const link = FIXED_LINK.has(key) ? "" : cleanLink(button.link);
    const bad = (message) => Object.assign(new Error(message), { status: 400 });
    if (link === null) throw bad("The button link must start with https:// or /.");
    if (button.on && !label) throw bad("Add the button text, or switch the button off.");
    if (button.on && !FIXED_LINK.has(key) && !link) throw bad("Add the button link, or switch the button off.");
    set.buttonOn = button.on;
    set.buttonLabel = label;
    set.buttonLink = link;
  }
  await EmailTemplate.updateOne({ key }, { $set: set }, { upsert: true });
  return (await listTemplates()).find((t) => t.key === key);
}

// Sends email `key` to a member, once per `onceKey` (defaults to the key).
// Returns true when it was sent.
async function sendAutoEmail(key, userOrId, values = {}, { onceKey } = {}) {
  const d = DEFAULTS[key];
  if (!d || !isConfigured()) return false;
  const row = await EmailTemplate.findOne({ key }).lean();
  if (row && row.enabled === false) return false;

  const user =
    userOrId && typeof userOrId === "object" && userOrId.email
      ? userOrId
      : await User.findById(userOrId, {
          fullName: 1,
          firstName: 1,
          username: 1,
          displayUsername: 1,
          email: 1,
          emailLog: 1,
          timeZone: 1,
        }).lean();
  if (!user?.email) return false;

  const logKey = onceKey || key;
  // Claim it first, so two runs never send the same email twice.
  const claimed = await User.updateOne(
    { _id: user._id, [`emailLog.${logKey}`]: { $exists: false } },
    { $set: { [`emailLog.${logKey}`]: new Date() } },
  );
  if (!claimed.modifiedCount) return false;

  const { timeAt, ...rest } = values;
  const all = { support: supportEmail(), ...rest, name: rest.name || firstName(user) };
  if (timeAt) all.time = formatTime(timeAt, user.timeZone);
  const mail = adminTextEmail({
    subject: fill(row?.subject || d.subject, all),
    body: fill(row?.body || d.body, all),
    button: fillButton(resolveButton(key, row), all),
  });
  try {
    const sent = await sendEmail({ to: user.email, ...mail });
    if (sent) {
      await EmailTemplate.updateOne(
        { key },
        { $inc: { sentCount: 1 }, $set: { lastSentAt: new Date() } },
        { upsert: true },
      );
    }
    return sent;
  } catch (err) {
    // Let a later run try again.
    await User.updateOne({ _id: user._id }, { $unset: { [`emailLog.${logKey}`]: "" } });
    console.error(`Email ${key} failed:`, err.message);
    return false;
  }
}

// Sends email `key` to an address with no saved account (the account was
// just deleted), so there is no once-only log. Returns true when sent.
// `buttonUrl` replaces the button's usual link (the team invitation link).
async function sendAutoEmailTo(key, { email, name } = {}, values = {}, { buttonUrl } = {}) {
  const d = DEFAULTS[key];
  if (!d || !email || !isConfigured()) return false;
  const row = await EmailTemplate.findOne({ key }).lean();
  if (row && row.enabled === false) return false;
  const first = String(name || "").trim().split(/\s+/)[0] || "there";
  const all = { support: supportEmail(), ...values, name: values.name || first };
  const mail = adminTextEmail({
    subject: fill(row?.subject || d.subject, all),
    body: fill(row?.body || d.body, all),
    button: fillButton(resolveButton(key, row, buttonUrl), all),
  });
  const sent = await sendEmail({ to: email, ...mail });
  if (sent) {
    await EmailTemplate.updateOne(
      { key },
      { $inc: { sentCount: 1 }, $set: { lastSentAt: new Date() } },
      { upsert: true },
    );
  }
  return sent;
}

// ---- Payment emails (called from services/billing.js) ---------------------
function moneyOf(payment) {
  const amount = (payment.amountMinor || 0) / 100;
  if (payment.currency === "USD") return `$${amount.toFixed(2)}`;
  if (payment.currency === "NGN") {
    return `₦${amount.toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;
  }
  return new Intl.NumberFormat(undefined, { style: "currency", currency: payment.currency }).format(amount);
}

function itemOf(payment) {
  if (payment.kind === "credits") {
    const pkg = require("../utils/credits").packageById(payment.productId);
    return `${pkg ? pkg.name : "Loquiex"} credits`;
  }
  if (payment.kind === "book") {
    const { titleOf } = require("./learnCatalog");
    return titleOf(payment.productId) || "Learn";
  }
  const months = payment.months === 1 ? "1 month" : `${payment.months || 1} months`;
  const base = String(payment.planId || "").replace(/-team$/, "");
  const team = String(payment.planId || "").endsWith("-team") ? " Team" : "";
  return `${planName(base)}${team} · ${months}`;
}

// Round 25 (Sheriff): {renewal} is the date the plan ends (the next renewal
// date). Plans are prepaid, so this is when they need to renew.
// Round 26 (Sheriff): {start} is the date the plan started.
async function paymentSucceeded(payment) {
  const plan = payment.kind !== "book" && payment.kind !== "credits";
  const base = String(payment.planId || "").replace(/-team$/, "");
  const team = String(payment.planId || "").endsWith("-team");
  let ends = null;
  let starts = null;
  if (plan) {
    const user = await User.findById(payment.user, {
      planExpiresAt: 1,
      planStartedAt: 1,
      teamPlanExpiresAt: 1,
      teamPlanStartedAt: 1,
    }).lean();
    ends = team ? user?.teamPlanExpiresAt : user?.planExpiresAt;
    starts = (team ? user?.teamPlanStartedAt : user?.planStartedAt) || payment.paidAt || new Date();
  }
  const values = {
    item: itemOf(payment),
    amount: moneyOf(payment),
    reference: payment.reference,
    date: formatDate(payment.paidAt || new Date()),
    renewal: formatDate(ends),
    start: formatDate(starts),
    method: methodOf(payment.channel),
  };
  await sendAutoEmail("payment_success", payment.user, values, {
    onceKey: `payment_success:${payment.reference}`,
  });
  if (plan) {
    await sendAutoEmail(
      "sub_confirmed",
      payment.user,
      {
        plan: `${planName(base)}${team ? " Team" : ""}`,
        date: formatDate(ends),
        renewal: formatDate(ends),
        start: formatDate(starts),
        method: methodOf(payment.channel),
      },
      { onceKey: `sub_confirmed:${payment.reference}` },
    );
  }
}

async function trialStarted(userId, endsAt) {
  return sendAutoEmail("trial_started", userId, { date: formatDate(endsAt), timeAt: endsAt });
}

// Round 32 (Sheriff): {date} is the day the payment was attempted.
async function paymentFailed(payment) {
  await sendAutoEmail(
    "payment_failed",
    payment.user,
    {
      item: itemOf(payment),
      amount: moneyOf(payment),
      reference: payment.reference,
      date: formatDate(payment.createdAt || new Date()),
    },
    { onceKey: `payment_failed:${payment.reference}` },
  );
}

// ---- Timed emails (trial and plan end dates) ------------------------------
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

async function runTimedEmails(now = new Date()) {
  if (!isConfigured()) return { sent: 0 };
  let sent = 0;
  const fields = {
    fullName: 1,
    firstName: 1,
    username: 1,
    displayUsername: 1,
    email: 1,
    emailLog: 1,
    timeZone: 1,
    plan: 1,
    planExpiresAt: 1,
    planStartedAt: 1,
    teamPlan: 1,
    teamPlanExpiresAt: 1,
    createdAt: 1,
    trialByChoice: 1,
    aiTrialStartedAt: 1,
  };

  // Free trials ending within 24 hours, or ended in the last 2 days.
  const trialUsers = await User.find(
    {
      $or: [
        { aiTrialStartedAt: { $gte: new Date(now - 6 * DAY) } },
        { trialByChoice: { $exists: false }, createdAt: { $gte: new Date(now - 6 * DAY) } },
      ],
    },
    fields,
  ).lean();
  for (const user of trialUsers) {
    if (planIdOf(user, now) !== "free") continue;
    const ends = aiTrialEndsAt(user);
    if (!ends) continue;
    const left = ends - now;
    const stamp = ends.toISOString().slice(0, 10);
    if (left > 0 && left <= DAY) {
      if (await sendAutoEmail("trial_ending", user, { date: formatDate(ends), timeAt: ends }, { onceKey: `trial_ending:${stamp}` })) sent += 1;
    } else if (left <= 0 && left > -2 * DAY) {
      if (await sendAutoEmail("trial_ended", user, { date: formatDate(ends), timeAt: ends }, { onceKey: `trial_ended:${stamp}` })) sent += 1;
    }
  }

  // Individual plans ending within 3 days, or ended in the last 2 days.
  const planUsers = await User.find(
    {
      plan: { $ne: "free" },
      planExpiresAt: { $gte: new Date(now - 2 * DAY), $lte: new Date(now.getTime() + 3 * DAY) },
    },
    fields,
  ).lean();
  for (const user of planUsers) {
    const ends = new Date(user.planExpiresAt);
    const stamp = ends.toISOString().slice(0, 10);
    const values = { plan: planName(user.plan === "pro" ? "bloom" : user.plan), date: formatDate(ends) };
    if (ends > now) {
      if (await sendAutoEmail("sub_expiring", user, values, { onceKey: `sub_expiring:${stamp}` })) sent += 1;
    } else if (await sendAutoEmail("sub_expired", user, values, { onceKey: `sub_expired:${stamp}` })) {
      sent += 1;
    }
  }
  return { sent };
}

let timer = null;
function startAutoEmailJob() {
  if (timer) return;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runTimedEmails();
    } catch (err) {
      console.error("Automatic emails failed:", err.message);
    } finally {
      running = false;
    }
  };
  timer = setInterval(tick, 30 * 60 * 1000);
  timer.unref?.();
  setTimeout(tick, 60 * 1000).unref?.();
}

// Round 22: true when the admin has switched email `key` off.
async function isSwitchedOff(key) {
  const row = await EmailTemplate.findOne({ key }, { enabled: 1 }).lean();
  return Boolean(row && row.enabled === false);
}

module.exports = {
  isSwitchedOff,
  formatDate,
  EMAIL_KEYS: KEYS,
  EMAIL_DEFAULTS: DEFAULTS,
  listTemplates,
  saveTemplate,
  sendAutoEmail,
  sendAutoEmailTo,
  paymentSucceeded,
  paymentFailed,
  trialStarted,
  runTimedEmails,
  startAutoEmailJob,
};
