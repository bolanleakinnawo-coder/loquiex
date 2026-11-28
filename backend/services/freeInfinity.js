// Round 31 (Sheriff): Admin > Free Infinity. Emails on this list get Loquiex
// Infinity free, with no payment and no end date, as soon as the account
// exists (already made, or made later). Removing an email takes it away and
// puts back the plan the member had before.
const AppSetting = require("../MODELS/AppSetting");
const User = require("../MODELS/User");

const KEY = "freeInfinityEmails";
// "No end date": far enough away that it never runs out.
const NO_END = new Date("2099-12-31T23:59:59.000Z");

function clean(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

async function listEmails() {
  const row = await AppSetting.findOne({ key: KEY }).lean();
  return Array.isArray(row?.value) ? row.value : [];
}

async function saveEmails(emails) {
  await AppSetting.updateOne({ key: KEY }, { $set: { value: emails } }, { upsert: true });
}

// Give Infinity to the account with this email (if there is one).
async function grant(email) {
  const user = await User.findOne(
    { email },
    { plan: 1, planExpiresAt: 1, planStartedAt: 1, planPeriodId: 1, freeInfinity: 1 },
  ).lean();
  if (!user || user.freeInfinity) return;
  await User.updateOne(
    { _id: user._id },
    {
      $set: {
        freeInfinity: true,
        freeInfinityPrev: {
          plan: user.plan || "free",
          planExpiresAt: user.planExpiresAt ?? null,
          planStartedAt: user.planStartedAt ?? null,
          planPeriodId: user.planPeriodId ?? null,
        },
        plan: "infinity",
        planExpiresAt: NO_END,
        planStartedAt: null,
        planPeriodId: null,
        planCancelledAt: null,
      },
    },
  );
}

// Take it away and put back the plan they had before.
async function revoke(email) {
  const user = await User.findOne({ email, freeInfinity: true }, { freeInfinityPrev: 1 }).lean();
  if (!user) return;
  const prev = user.freeInfinityPrev || {};
  await User.updateOne(
    { _id: user._id },
    {
      $set: {
        plan: prev.plan || "free",
        planExpiresAt: prev.planExpiresAt ?? null,
        planStartedAt: prev.planStartedAt ?? null,
        planPeriodId: prev.planPeriodId ?? null,
        freeInfinity: false,
      },
      $unset: { freeInfinityPrev: 1 },
    },
  );
}

async function addEmail(raw) {
  const email = clean(raw);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    const err = new Error("Enter a valid email.");
    err.status = 400;
    throw err;
  }
  const emails = await listEmails();
  if (!emails.includes(email)) await saveEmails([...emails, email]);
  await grant(email);
  return listEmails();
}

async function removeEmail(raw) {
  const email = clean(raw);
  const emails = await listEmails();
  await saveEmails(emails.filter((e) => e !== email));
  await revoke(email);
  return listEmails();
}

// Called right after sign up.
async function applyOnSignup(email) {
  const e = clean(email);
  if (e && (await listEmails()).includes(e)) await grant(e);
}

module.exports = { listEmails, addEmail, removeEmail, applyOnSignup };
