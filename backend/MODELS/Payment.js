const mongoose = require("mongoose");

// One row per checkout started. The expected amount is the server-set base
// price; amountMinor/currency track the amount and currency actually paid.
const paymentSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    reference: { type: String, required: true, unique: true },
    provider: { type: String, default: "bachs" },
    mode: { type: String, enum: ["test", "live"], required: true },
    // "plan" = membership, "book" = a Learn book or bundle (productId),
    // "credits" = a credit package (productId = package id).
    kind: { type: String, enum: ["plan", "book", "credits"], default: "plan" },
    productId: { type: String, default: null },
    // Team plans (round 10): the name given on "Create your team".
    teamName: { type: String, default: "" },
    // Round 11 upgrade credit, stored in the checkout's base currency.
    // The full price, unused-day credit and plan being replaced at checkout.
    fullAmountMinor: { type: Number, default: null },
    creditMinor: { type: Number, default: 0 },
    creditDays: { type: Number, default: 0 },
    upgradeFromPlanId: { type: String, default: null },
    upgradeFromExpiresAt: { type: Date, default: null },
    // Round 11 team plans: the payer agreed to the "Joining a team" warning,
    // so their individual plan ends when this payment is applied.
    endsIndividualPlan: { type: Boolean, default: false },
    // True when the launch price was charged.
    launchPrice: { type: Boolean, default: false },
    planId: { type: String, required: function () { return this.kind === "plan"; } },
    periodId: { type: String, required: function () { return this.kind === "plan"; } },
    months: { type: Number, required: function () { return this.kind === "plan"; } },
    // Amount and currency paid (initially the base price while pending).
    amountMinor: { type: Number, required: true },
    currency: {
      type: String,
      enum: [
        "NGN",
        "USD",
        "GBP",
        "EUR",
        "CAD",
        "AUD",
        "GHS",
        "KES",
        "MWK",
        "RWF",
        "TZS",
        "UGX",
        "XAF",
        "XOF",
        "ZMW",
      ],
      required: true,
    },
    // Base amount and currency used to verify the checkout, distinct from the
    // actual paid currency when Bachs Adaptive Pricing converts the payment.
    expectedAmountMinor: { type: Number, default: null },
    expectedCurrency: { type: String, enum: ["NGN", "USD"], default: null },
    // pending -> success | failed | abandoned. "flagged" = Bachs reported
    // success but the amount, currency or mode didn't match (never applied).
    status: {
      type: String,
      enum: ["pending", "success", "failed", "abandoned", "flagged"],
      default: "pending",
      index: true,
    },
    flagReason: { type: String, default: "" },
    paystackId: { type: Number, default: null },
    bachsCheckoutId: { type: String, default: null },
    bachsChargeId: { type: String, default: null },
    channel: { type: String, default: "" },
    paidAt: { type: Date, default: null },
    // Set once the plan has been given to the member.
    appliedAt: { type: Date, default: null },
    planStartsAt: { type: Date, default: null },
    planExpiresAt: { type: Date, default: null },
    // Last time the server asked Paystack about this payment (pending sweep).
    lastCheckedAt: { type: Date, default: null },
    // A second successful payment for the same plan or book by the same
    // account soon after another one. Shown in Admin so it can be refunded.
    possibleDuplicate: { type: Boolean, default: false },
    duplicateOf: { type: String, default: "" },
    // Round 37: charged automatically to the saved card (Auto renew).
    renewal: { type: Boolean, default: false },
    // Set by Admin after refunding the payment in Paystack.
    refundedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// Finding a member's unconfirmed payments quickly (app-open check).
paymentSchema.index({ user: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model("Payment", paymentSchema);
