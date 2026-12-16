const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
    },
    // Round 19 (Sheriff): first name and surname are asked for separately;
    // fullName is "First Surname".
    firstName: { type: String, trim: true, default: "" },
    surname: { type: String, trim: true, default: "" },
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      minlength: 3,
      maxlength: 20,
      match: [
        /^[a-zA-Z0-9_]+$/,
        "Username can only contain letters, numbers, and underscores.",
      ],
    },
    // The username exactly as the member typed it (capital letters kept),
    // for showing. `username` stays lowercase for sign-in and uniqueness.
    displayUsername: {
      type: String,
      trim: true,
      default: "",
    },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      match: [/^\S+@\S+\.\S+$/, "Invalid email address."],
    },
    // Round 17: set once the member clicks the link in the verification
    // email. Password reset links only go to a verified email.
    emailVerified: {
      type: Boolean,
      default: false,
    },
    emailVerifiedAt: {
      type: Date,
      default: null,
    },
    marketingOptIn: {
      type: Boolean,
      default: false,
    },
    marketingOptInAt: {
      type: Date,
      default: null,
    },
    // Round 41 (Sheriff): when they ticked "I am 18 or older and I agree to
    // the Terms and conditions and Privacy policy" at sign up.
    termsAcceptedAt: {
      type: Date,
      default: null,
    },

    password: {
      type: String,
      required: true,
      minlength: 8,
    },
    // Goes up by one whenever the password is reset or changed. Every sign-in
    // token carries the number it was made with, so raising it signs the
    // member out on every device (see utils/authToken.js).
    tokenVersion: { type: Number, default: 0 },
    passwordChangedAt: { type: Date, default: null },
    role: {
      type: String,
      required: true,
    },
    roleOther: {
      type: String,
      default: "",
    },
    improvements: {
      type: [String],
      required: true,
      validate: {
        validator: (arr) => arr.length > 0,
        message: "At least one improvement must be selected.",
      },
    },
    improvementOther: {
      type: String,
      default: "",
    },
    practiceFrequency: {
      type: String,
      required: true,
    },
    profileImageUrl: {
      type: String,
      default: "",
    },
    // --- Streak tracking (used by /api/practice/complete) ---
    currentStreak: {
      type: Number,
      default: 0,
    },
    longestStreak: {
      type: Number,
      default: 0,
    },
    lastPracticeDate: {
      type: Date,
      default: null,
    },
    // "pro" is the old paid value (shown as Bloom). See utils/plans.js.
    // Never set this from a request body: only billing sets it.
    plan: {
      type: String,
      enum: ["free", "pro", "bloom", "flourish", "infinity"],
      default: "free",
    },
    // --- Paid membership (set ONLY by services/billing.js after Paystack
    // confirms a payment). The plan counts only while planExpiresAt is in
    // the future; see utils/plans.js planIdOf().
    planExpiresAt: { type: Date, default: null },
    planStartedAt: { type: Date, default: null },
    planPeriodId: { type: String, default: null },
    // Set when the member cancels. Plans never renew on their own, so this
    // only records the choice: they keep the plan until planExpiresAt.
    // Cleared by the next successful payment.
    planCancelledAt: { type: Date, default: null },
    // Round 31: free Infinity from Admin > Free Infinity (services/freeInfinity.js).
    // freeInfinityPrev keeps the plan they had before, put back on removal.
    freeInfinity: { type: Boolean, default: false },
    freeInfinityPrev: { type: mongoose.Schema.Types.Mixed, default: undefined },
    // Round 11: when the individual plan was ended because the member joined
    // or started a team (no credit, as the "Joining a team" warning says).
    planEndedForTeamAt: { type: Date, default: null },
    // Round 14 (Sheriff): the 3-day free trial is no longer automatic. New
    // accounts get trialByChoice: true and start the trial themselves
    // (aiTrialStartedAt). Accounts made before round 14 have neither field,
    // and their trial ran from the sign-up date as before.
    trialByChoice: { type: Boolean },
    aiTrialStartedAt: { type: Date },
    // --- Team plan (set ONLY by services/team.js). A member of a team gets
    // the team's plan while teamPlanExpiresAt is in the future. The Team
    // Admin is a member too. See MODELS/Team.js and utils/plans.js planIdOf().
    team: { type: mongoose.Schema.Types.ObjectId, ref: "Team", default: null },
    teamPlan: {
      type: String,
      enum: [null, "bloom", "flourish", "infinity"],
      default: null,
    },
    teamPlanStartedAt: { type: Date, default: null },
    teamPlanExpiresAt: { type: Date, default: null },
    // Paystack references already applied, so a payment is never counted twice.
    appliedPaymentRefs: { type: [String], default: [] },
    // Group practice minutes per local day, e.g. { "2026-11-05": 34 }.
    groupMinutes: { type: Map, of: Number, default: {} },

    // --- Streak notifications ---
    // IANA time zone from the member's device (e.g. "Africa/Lagos"). Streak
    // days, the grace day and reminder times are all worked out in it.
    timeZone: { type: String, default: "" },
    // Mirrors the switches on Profile > Notifications.
    notificationPrefs: {
      streakPopups: { type: Boolean, default: true },
      practiceNudges: { type: Boolean, default: true },
    },
    // Web Push subscriptions, one per device/browser that allowed them.
    pushSubscriptions: {
      type: [
        {
          _id: false,
          endpoint: { type: String, required: true },
          keys: {
            p256dh: { type: String, required: true },
            auth: { type: String, required: true },
          },
          userAgent: { type: String, default: "" },
          createdAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    // Last local day (YYYY-MM-DD) each reminder was sent, so none repeats.
    reminderLog: { type: Map, of: String, default: {} },
    // Round 14: automatic emails already sent (key -> when), so none repeats.
    emailLog: { type: Map, of: Date, default: {} },
    // Round 37 (Sheriff): card payers can switch on Auto renew. Paystack
    // returns a reusable card authorization after a card payment; it is kept
    // here. Never send it to the app (services/autoRenew.js only shares the
    // card type and last 4 digits). Paying by bank
    // transfer or USSD clears it, so Auto renew is only for card payers.
    savedCard: {
      authorizationCode: { type: String, default: "" },
      signature: { type: String, default: "" },
      email: { type: String, default: "" },
      brand: { type: String, default: "" },
      last4: { type: String, default: "" },
      expMonth: { type: String, default: "" },
      expYear: { type: String, default: "" },
      savedAt: { type: Date, default: null },
    },
    // What Auto renew charges for: the plan (or team plan) and billing
    // period of the last card payment. The job in services/autoRenew.js
    // charges the card in the last day before the plan ends.
    autoRenew: {
      on: { type: Boolean, default: false },
      kind: { type: String, enum: ["plan", "team"], default: "plan" },
      planId: { type: String, default: "" },
      periodId: { type: String, default: "" },
      currency: { type: String, default: "NGN" },
      // The plan end date being renewed, and the tries made for it.
      forExpiry: { type: Date, default: null },
      tries: { type: Number, default: 0 },
      lastTryAt: { type: Date, default: null },
    },
    // Loquiex credits (Dec 2026), only changed by services/credits.js:
    //   { lots: [...], v (change counter), welcomeAt, welcomeSeenAt }
    credits: { type: mongoose.Schema.Types.Mixed, default: undefined },
    // Round 37 (Sheriff): a deleted account can be restored within 30 days.
    // While deletedAt is set the account is hidden everywhere (see the hooks
    // below) and can't sign in; after 30 days it is removed for good
    // (services/accountDeletion.js). The restore link in the account
    // deleted email carries a token; only its hash is kept here.
    deletedAt: { type: Date, default: null, index: true },
    restoreTokenHash: { type: String, default: "", index: true },
  },
  { timestamps: true },
);

userSchema.index({ "pushSubscriptions.endpoint": 1 });

// Round 37: accounts waiting to be removed (deletedAt set) are left out of
// every find, count and aggregate, so they get no emails, notifications,
// leaderboard places or admin counts. Use .withDeleted() on a query to see
// them (sign-in, sign-up checks, restore and the 30-day clean-up).
userSchema.query.withDeleted = function withDeleted() {
  this._lqxWithDeleted = true;
  return this;
};

userSchema.pre(
  ["find", "findOne", "findOneAndUpdate", "countDocuments", "distinct"],
  function hideDeletedAccounts() {
    if (this._lqxWithDeleted) return;
    const filter = this.getFilter() || {};
    if (Object.prototype.hasOwnProperty.call(filter, "deletedAt")) return;
    this.where({ deletedAt: null });
  },
);

userSchema.pre("aggregate", function hideDeletedAccounts() {
  const first = this.pipeline()[0];
  if (first?.$match && Object.prototype.hasOwnProperty.call(first.$match, "deletedAt")) return;
  this.pipeline().unshift({ $match: { deletedAt: null } });
});

module.exports = mongoose.model("User", userSchema);
