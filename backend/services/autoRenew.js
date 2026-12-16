// Round 37 (Sheriff): Auto renew for card payers.
//
// Plans are prepaid. After a successful CARD payment Paystack gives back a
// reusable card authorization; it is saved on the member (User.savedCard)
// and Auto renew can then be switched on in Manage Membership. Paying by
// bank transfer (or any other way) removes the saved card and switches Auto
// renew off, so only card payers can use it.
//
// With Auto renew on, the job below charges the saved card for the same plan
// and billing period in the last day before the plan ends (up to 3 tries, 8
// hours apart). The charge goes through the normal payment checks in
// services/billing.js, so the plan is only extended once Paystack confirms it,
// and the usual payment emails are sent. If every try fails the plan simply
// ends on its date, as before.
const crypto = require("crypto");
const User = require("../MODELS/User");
const Payment = require("../MODELS/Payment");
const Team = require("../MODELS/Team");
const paystack = require("./paystack");
const {
  BILLING_PERIODS,
  TEAM_PLANS,
  priceMinorFor,
  ownPlanIdOf,
} = require("../utils/plans");

const HOUR = 60 * 60 * 1000;
const CHARGE_FROM = 24 * HOUR; // start charging 24 hours before the end
const RETRY_GAP = 8 * HOUR;
const MAX_TRIES = 3;

// Called by services/billing.js for every successful plan payment.
async function rememberCard(payment, tx) {
  if (!payment || payment.kind === "book" || payment.kind === "credits") return;
  const auth = tx?.authorization || {};
  const isCard = String(tx?.channel || "").toLowerCase() === "card";
  if (isCard && auth.reusable && auth.authorization_code) {
    await User.updateOne(
      { _id: payment.user },
      {
        $set: {
          "savedCard.authorizationCode": auth.authorization_code,
          "savedCard.signature": auth.signature || "",
          "savedCard.email": tx.customer?.email || "",
          "savedCard.brand": auth.card_type || auth.brand || "",
          "savedCard.last4": auth.last4 || "",
          "savedCard.expMonth": auth.exp_month || "",
          "savedCard.expYear": auth.exp_year || "",
          "savedCard.savedAt": new Date(),
          "autoRenew.kind": TEAM_PLANS[payment.planId] ? "team" : "plan",
          "autoRenew.planId": payment.planId,
          "autoRenew.periodId": payment.periodId,
          "autoRenew.currency": payment.currency,
          "autoRenew.forExpiry": null,
          "autoRenew.tries": 0,
        },
      },
    );
    return;
  }
  // Paid another way: no card to renew with.
  await User.updateOne(
    { _id: payment.user },
    {
      $set: {
        "savedCard.authorizationCode": "",
        "savedCard.signature": "",
        "savedCard.brand": "",
        "savedCard.last4": "",
        "savedCard.expMonth": "",
        "savedCard.expYear": "",
        "savedCard.savedAt": null,
        "autoRenew.on": false,
      },
    },
  );
}

// The end date Auto renew is renewing (null when that plan isn't active).
async function currentExpiry(user, now = new Date()) {
  const ar = user.autoRenew || {};
  if (ar.kind === "team") {
    const base = TEAM_PLANS[ar.planId]?.base;
    const team = await Team.findOne({ admin: user._id }, { planId: 1, expiresAt: 1, cancelledAt: 1 }).lean();
    if (!team || team.planId !== base || !team.expiresAt) return null;
    return new Date(team.expiresAt) > now ? new Date(team.expiresAt) : null;
  }
  if (ownPlanIdOf(user, now) !== ar.planId || !user.planExpiresAt) return null;
  return new Date(user.planExpiresAt);
}

// What the app shows in Manage Membership.
async function statusFor(userId) {
  const user = await User.findById(userId, {
    savedCard: 1,
    autoRenew: 1,
    plan: 1,
    planExpiresAt: 1,
    planStartedAt: 1,
  }).lean();
  if (!user) return null;
  const card = user.savedCard || {};
  const ar = user.autoRenew || {};
  const available = Boolean(card.authorizationCode);
  const expiresAt = available ? await currentExpiry(user) : null;
  return {
    // Card payers only (the last plan payment was by card).
    available: available && Boolean(expiresAt),
    on: Boolean(available && ar.on && expiresAt),
    card: available ? { brand: card.brand || "Card", last4: card.last4 || "" } : null,
    kind: ar.kind || "plan",
    planId: ar.planId || null,
    periodId: ar.periodId || null,
    renewsOn: expiresAt,
  };
}

// Switches Auto renew on or off. Throws an Error with .status for the app.
async function setAutoRenew(userId, on) {
  const status = await statusFor(userId);
  if (!status) throw Object.assign(new Error("User not found."), { status: 404 });
  if (on && !status.available) {
    throw Object.assign(
      new Error("Auto renew is only for plans paid by card. Pay with a card to switch it on."),
      { status: 409, code: "AUTO_RENEW_CARD_ONLY" },
    );
  }
  const set = { "autoRenew.on": Boolean(on) };
  if (on) {
    // Switching Auto renew on also undoes a cancel.
    if (status.kind === "team") {
      await Team.updateOne({ admin: userId }, { $set: { cancelledAt: null } });
    } else {
      set.planCancelledAt = null;
    }
  }
  await User.updateOne({ _id: userId }, { $set: set });
  return statusFor(userId);
}

// Cancelling the plan switches Auto renew off.
function stopAutoRenew(userId) {
  return User.updateOne({ _id: userId }, { $set: { "autoRenew.on": false } });
}

async function renewOne(user, now) {
  const ar = user.autoRenew;
  const expiry = await currentExpiry(user, now);
  if (!expiry || expiry.getTime() - now.getTime() > CHARGE_FROM) return;

  const sameExpiry = ar.forExpiry && new Date(ar.forExpiry).getTime() === expiry.getTime();
  const tries = sameExpiry ? ar.tries || 0 : 0;
  if (tries >= MAX_TRIES) return;

  // Claim this try, so two runs never charge twice.
  const claimed = await User.updateOne(
    {
      _id: user._id,
      "autoRenew.on": true,
      $or: [
        { "autoRenew.lastTryAt": null },
        { "autoRenew.lastTryAt": { $lte: new Date(now.getTime() - RETRY_GAP) } },
      ],
    },
    {
      $set: {
        "autoRenew.forExpiry": expiry,
        "autoRenew.tries": tries + 1,
        "autoRenew.lastTryAt": now,
      },
    },
  );
  if (!claimed.modifiedCount) return;

  const planId = ar.planId;
  const periodId = BILLING_PERIODS[ar.periodId] ? ar.periodId : "monthly";
  const currency = ar.currency === "USD" ? "USD" : "NGN";
  const amountMinor = priceMinorFor(planId, periodId, currency);
  if (!amountMinor) return;

  const reference = `LQX-${crypto.randomBytes(12).toString("hex")}`;
  const payment = await Payment.create({
    user: user._id,
    reference,
    mode: paystack.mode(),
    planId,
    periodId,
    months: BILLING_PERIODS[periodId].months,
    amountMinor,
    currency,
    fullAmountMinor: amountMinor,
    renewal: true,
  });

  const { settlePayment } = require("./billing");
  try {
    await paystack.chargeAuthorization({
      authorizationCode: user.savedCard.authorizationCode,
      email: user.savedCard.email || user.email,
      amountMinor,
      currency,
      reference,
      metadata: { userId: String(user._id), kind: "plan", planId, periodId, currency, autoRenew: true },
    });
    // Checks with Paystack and extends the plan once it's paid. Charges
    // still processing are picked up by the pending payment sweep.
    await settlePayment(payment);
  } catch (err) {
    console.error(`Auto renew charge ${reference} failed:`, err.message);
    const failed = await Payment.findOneAndUpdate(
      { _id: payment._id, status: "pending" },
      { $set: { status: "failed", flagReason: `auto renew: ${String(err.message).slice(0, 120)}` } },
      { returnDocument: "after" },
    );
    if (failed) require("./autoEmails").paymentFailed(failed).catch(() => {});
  }
}

async function runAutoRenewals(now = new Date()) {
  if (!paystack.isConfigured()) return;
  // Credits replace subscriptions from launch day: plans don't renew.
  if (require("../utils/credits").creditsLaunched(now)) return;
  const users = await User.find(
    { "autoRenew.on": true, "savedCard.authorizationCode": { $ne: "" } },
    {
      email: 1,
      plan: 1,
      planExpiresAt: 1,
      planStartedAt: 1,
      autoRenew: 1,
      savedCard: 1,
    },
  ).limit(500);
  for (const user of users) {
    try {
      await renewOne(user, now);
    } catch (err) {
      console.error(`Auto renew for ${user._id} failed:`, err.message);
    }
  }
}

let timer = null;
function startAutoRenewJob() {
  if (timer) return;
  const run = () => runAutoRenewals().catch((e) => console.error("Auto renew run failed:", e.message));
  timer = setInterval(run, 30 * 60 * 1000);
  timer.unref?.();
  setTimeout(run, 90 * 1000).unref?.();
}

module.exports = {
  rememberCard,
  statusFor,
  setAutoRenew,
  stopAutoRenew,
  runAutoRenewals,
  startAutoRenewJob,
};
