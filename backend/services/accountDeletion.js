// Round 37 (Sheriff): deleting an account now works in two steps.
//  1. softDeleteAccount: the member deletes their account. It is hidden
//     straight away (signed out everywhere, can't sign in, no emails or
//     notifications, gone from leaderboards and admin counts) and the
//     account deleted email carries a Restore my account button.
//  2. After 30 days (RESTORE_DAYS) the clean-up job below calls
//     deleteAccount, which removes everything for good, as before.
// restoreAccount brings it back within the 30 days.
//
// deleteAccount: deletes a member's account and everything tied to it.
//
// Removed: the user row, recordings (and their audio files in R2), AI
// feedback (stored on the recordings), wins/testimonials, password reset
// links, push subscriptions (on the user row), waitlist and "notify me"
// sign-ups with the same email, and the profile photo in R2.
//
// Kept: Payment rows. They hold no personal details (no email or name), only
// the user id, amount and Paystack reference, and are needed for accounting,
// refunds and chargebacks. Plans are prepaid with no auto-renewal, so there
// is no Paystack subscription to cancel.
const { ListObjectsV2Command, DeleteObjectsCommand } = require("@aws-sdk/client-s3");
const r2 = require("../config/r2");
const User = require("../MODELS/User");
const Recording = require("../MODELS/Recording");
const Testimonial = require("../MODELS/Testimonial");
const Payment = require("../MODELS/Payment");
const PasswordReset = require("../MODELS/PasswordReset");
const WaitlistSignup = require("../MODELS/WaitlistSignup");
const LearnNotification = require("../MODELS/LearnNotification");
const ScheduledPractice = require("../MODELS/ScheduledPractice");
const LibraryItem = require("../MODELS/LibraryItem");
const crypto = require("crypto");
const { disconnectUser } = require("./realtime");

const RESTORE_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;
const hashToken = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");

function r2KeyFromUrl(url) {
  const base = (process.env.R2_PUBLIC_URL || "").replace(/\/+$/, "");
  if (!url || !base || !url.startsWith(`${base}/`)) return null;
  return decodeURIComponent(url.slice(base.length + 1));
}

async function deleteR2Keys(keys) {
  const bucket = process.env.R2_BUCKET_NAME;
  if (!bucket) return;
  for (let i = 0; i < keys.length; i += 1000) {
    const batch = keys.slice(i, i + 1000);
    await r2.send(
      new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true },
      }),
    );
  }
}

async function listR2Prefix(prefix) {
  const bucket = process.env.R2_BUCKET_NAME;
  if (!bucket) return [];
  const keys = [];
  let token;
  do {
    const page = await r2.send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }),
    );
    (page.Contents || []).forEach((o) => keys.push(o.Key));
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return keys;
}

// Files are removed after the database rows. If R2 is down the account is
// still gone; the leftover files are logged so they can be removed by hand.
async function deleteFiles(userId, fileKeys) {
  try {
    const underPrefix = await listR2Prefix(`recordings/${userId}/`);
    const all = [...new Set([...fileKeys, ...underPrefix])];
    await deleteR2Keys(all);
  } catch (err) {
    console.error(
      `Account ${userId} deleted, but some files could not be removed from R2:`,
      err.message,
      fileKeys,
    );
  }
}

async function deleteAccount(user) {
  const userId = String(user._id);

  const recordings = await Recording.find({ user: userId }).select("audioUrl").lean();
  const fileKeys = [
    ...recordings.map((r) => r2KeyFromUrl(r.audioUrl)),
    r2KeyFromUrl(user.profileImageUrl),
  ].filter(Boolean);

  // Pending checkouts can't be applied any more. If one is paid later, the
  // billing service flags it for a refund (see services/billing.js).
  await Payment.updateMany(
    { user: userId, status: "pending" },
    { $set: { status: "abandoned", flagReason: "account deleted" } },
  );

  // Team plans: leave the team (an admin's team closes; members keep the
  // plan until the date already paid for).
  await require("./team").onAccountDeleted(userId);

  await Promise.all([
    Recording.deleteMany({ user: userId }),
    Testimonial.deleteMany({ user: userId }),
    PasswordReset.deleteMany({ user: userId }),
    WaitlistSignup.deleteMany({ email: user.email }),
    LearnNotification.deleteMany({ email: user.email }),
    LearnNotification.deleteMany({ user: userId }),
    LibraryItem.deleteMany({ user: userId }),
    ScheduledPractice.deleteMany({ host: userId }),
    ScheduledPractice.updateMany(
      { reminders: userId },
      { $pull: { reminders: userId } },
    ),
  ]);
  // The user row goes last, so a failure above can simply be retried.
  await User.deleteOne({ _id: userId });

  // Sign out every open tab (also removes them from any group call).
  disconnectUser(userId, "account:deleted", {});

  // Don't make the member wait for file clean-up.
  setImmediate(() => deleteFiles(userId, fileKeys));

  return { recordings: recordings.length };
}

// Step 1: hide the account and give back the restore token (for the email).
async function softDeleteAccount(user) {
  const userId = String(user._id);

  // Same as a full deletion: pending checkouts can't be applied any more.
  await Payment.updateMany(
    { user: userId, status: "pending" },
    { $set: { status: "abandoned", flagReason: "account deleted" } },
  );

  // Leave the team now (a Team Admin's team closes, as before), so the
  // team isn't left waiting for 30 days. A restored account comes back
  // without a team.
  await require("./team").onAccountDeleted(userId);

  await Promise.all([
    PasswordReset.deleteMany({ user: userId }),
    // Group practices they host are called off; they stop getting reminders.
    ScheduledPractice.deleteMany({ host: userId }),
    ScheduledPractice.updateMany({ reminders: userId }, { $pull: { reminders: userId } }),
    // Their wins stop showing on the site while the account is deleted.
    Testimonial.updateMany({ user: userId }, { $set: { hiddenForDeletion: true } }),
  ]);

  const token = crypto.randomBytes(32).toString("hex");
  await User.updateOne(
    { _id: userId },
    {
      $set: {
        deletedAt: new Date(),
        restoreTokenHash: hashToken(token),
        team: null,
        teamPlan: null,
        teamPlanStartedAt: null,
        teamPlanExpiresAt: null,
        // No automatic charges while the account is deleted.
        "autoRenew.on": false,
      },
      // Signs out every device.
      $inc: { tokenVersion: 1 },
    },
  );

  // Sign out every open tab (also removes them from any group call).
  disconnectUser(userId, "account:deleted", {});

  return { token, restoreBy: new Date(Date.now() + RESTORE_DAYS * DAY) };
}

// Brings a deleted account back. Returns the user, or null when the link is
// wrong, already used, or the 30 days have passed.
async function restoreAccount(token) {
  const value = String(token || "").trim();
  if (!/^[a-f0-9]{64}$/.test(value)) return null;
  const user = await User.findOne({
    restoreTokenHash: hashToken(value),
    deletedAt: { $ne: null, $gt: new Date(Date.now() - RESTORE_DAYS * DAY) },
  }).withDeleted();
  if (!user) return null;
  await User.updateOne(
    { _id: user._id },
    { $set: { deletedAt: null, restoreTokenHash: "" } },
  );
  await Testimonial.updateMany({ user: user._id }, { $unset: { hiddenForDeletion: "" } });
  return user;
}

// Step 2: every hour, accounts deleted more than 30 days ago are removed
// for good.
async function purgeExpiredAccounts() {
  const cutoff = new Date(Date.now() - RESTORE_DAYS * DAY);
  const users = await User.find({ deletedAt: { $ne: null, $lte: cutoff } })
    .withDeleted()
    .limit(200);
  for (const user of users) {
    try {
      await deleteAccount(user);
    } catch (err) {
      console.error(`Removing deleted account ${user._id} failed:`, err.message);
    }
  }
}

let purgeTimer = null;
function startAccountPurgeJob() {
  if (purgeTimer) return;
  const run = () =>
    purgeExpiredAccounts().catch((e) => console.error("Account clean-up failed:", e.message));
  setTimeout(run, 60 * 1000);
  purgeTimer = setInterval(run, 60 * 60 * 1000);
}

module.exports = {
  RESTORE_DAYS,
  deleteAccount,
  softDeleteAccount,
  restoreAccount,
  purgeExpiredAccounts,
  startAccountPurgeJob,
};
