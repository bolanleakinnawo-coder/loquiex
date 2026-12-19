// Loquiex credits (Dec 2026).
//
//   GET  /api/credits                  -> { credits, packages, rates, ... }
//   POST /api/credits/checkout         { packageId, currency, popup }
//                                      -> { accessCode, authorizationUrl, reference }
//   POST /api/credits/verify           { reference } -> { payment, credits }
//   GET  /api/credits/purchases        -> { purchases }
//   POST /api/credits/welcome-seen     the welcome pop-up was closed
//
// The price and credits come from utils/credits.js only. Credits are added
// only after Paystack's API confirms the payment (services/billing.js).
const crypto = require("crypto");
const express = require("express");
const rateLimit = require("express-rate-limit");

const authMiddleware = require("../middleware/auth");
const User = require("../MODELS/User");
const Payment = require("../MODELS/Payment");
const paystack = require("../services/paystack");
const { canUseCorrections } = require("../services/correctionsRelease");
const { releaseAt } = require("../services/correctionsRelease");
const { settlePayment } = require("../services/billing");
const { returnUrlFor } = require("../utils/returnUrl");
const { enabledCurrencies } = require("../utils/plans");
const {
  PACKAGES,
  AI_CREDITS_PER_MIN,
  CALL_CREDITS_PER_MIN,
  WELCOME,
  packageById,
  priceMinorOf,
} = require("../utils/credits");
const credits = require("../services/credits");

const router = express.Router();
router.use(authMiddleware);

const REFERENCE_RE = /^LQX-[a-f0-9]{24}$/;

const checkoutLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => String(req.userId),
  message: { message: "Too many checkout attempts. Please wait a few minutes." },
});

function publicPackage(p) {
  return {
    id: p.id,
    name: p.name,
    tag: p.tag,
    credits: p.credits,
    bonus: p.bonus,
    days: p.days,
    extraDays: p.extraDays,
    prices: { NGN: p.NGN, USD: p.USD },
  };
}

router.get("/", async (req, res) => {
  try {
    const state = await credits.stateFor(req.userId);
    if (!state) return res.status(404).json({ message: "User not found." });
    res.json({
      credits: state.summary,
      packages: state.summary.live ? PACKAGES.map(publicPackage) : [],
      rates: state.summary.live ? { ai: AI_CREDITS_PER_MIN, call: CALL_CREDITS_PER_MIN } : null,
      welcome: state.summary.live ? WELCOME : null,
      currencies: state.summary.live ? enabledCurrencies() : [],
      available: state.summary.live && paystack.isConfigured(),
      releaseAt: releaseAt().toISOString(),
    });
  } catch (err) {
    console.error("Credits failed:", err.message);
    res.status(500).json({ message: "Couldn't load your credits." });
  }
});

router.post("/checkout", checkoutLimiter, async (req, res) => {
  if (!(await canUseCorrections(req.userId))) {
    return res.status(403).json({
      code: "CORRECTIONS_PREVIEW",
      message: "This update is available only to Loquiex Club testers until it is released.",
    });
  }
  if (!paystack.isConfigured()) {
    return res.status(503).json({
      code: "PAYMENTS_UNAVAILABLE",
      message: "Payments aren't available right now. Please try again later.",
    });
  }
  const pkg = packageById(String(req.body?.packageId || ""));
  const currency = String(req.body?.currency || "NGN").toUpperCase();
  if (!pkg) return res.status(400).json({ message: "Choose a package." });
  if (!enabledCurrencies().includes(currency)) {
    return res.status(400).json({ message: "That currency isn't available." });
  }
  try {
    const user = await User.findById(req.userId, { email: 1 });
    if (!user) return res.status(404).json({ message: "User not found." });
    if (!(await credits.creditsLiveFor(user))) {
      return res.status(403).json({ message: "Credits aren't available yet." });
    }
    const amountMinor = priceMinorOf(pkg, currency);
    const usdAmountMinor = priceMinorOf(pkg, "USD");
    const ngnAmountMinor = priceMinorOf(pkg, "NGN");
    if (!amountMinor || !usdAmountMinor || !ngnAmountMinor) {
      return res.status(400).json({ message: "That package price isn't available." });
    }
    const reference = `LQX-${crypto.randomBytes(12).toString("hex")}`;
    const payment = await Payment.create({
      user: user._id,
      reference,
      mode: paystack.mode(),
      kind: "credits",
      productId: pkg.id,
      amountMinor: usdAmountMinor,
      currency: "USD",
      expectedAmountMinor: usdAmountMinor,
      expectedCurrency: "USD",
    });
    // Pop-up checkout needs no return address (see utils/returnUrl.js).
    const back = req.body?.popup !== false ? null : returnUrlFor(req, "/app/credits");
    const tx = await paystack.initializeTransaction({
      email: user.email,
      amountMinor: usdAmountMinor,
      currency: "USD",
      currencyOptionsMinor: { NGN: ngnAmountMinor },
      reference,
      callbackUrl: back,
      metadata: {
        userId: String(user._id),
        kind: "credits",
        productId: pkg.id,
        currency: "USD",
        requestedCurrency: currency,
        cancel_action: back || undefined,
      },
    });
    await Payment.updateOne(
      { _id: payment._id },
      { $set: { bachsCheckoutId: tx.checkout_id || null } },
    );
    res.status(201).json({
      reference,
      accessCode: tx.access_code,
      authorizationUrl: tx.authorization_url,
      amount: amountMinor / 100,
      currency,
    });
  } catch (err) {
    console.error("Credits checkout failed:", err.message);
    res.status(502).json({ message: "Couldn't start the payment. Please try again." });
  }
});

router.post("/verify", async (req, res) => {
  if (!(await canUseCorrections(req.userId))) {
    return res.status(403).json({ code: "CREDITS_CLOSED", message: "Credits are not open yet." });
  }
  const reference = String(req.body?.reference || "");
  if (!REFERENCE_RE.test(reference)) return res.status(400).json({ message: "Unknown payment." });
  try {
    let payment = await Payment.findOne({ reference, user: req.userId, kind: "credits" });
    if (!payment) return res.status(404).json({ message: "Unknown payment." });
    if (!(payment.status === "success" && payment.appliedAt)) {
      if (!paystack.isConfigured()) {
        return res.status(503).json({ message: "Payments aren't available right now." });
      }
      payment = await settlePayment(payment);
    }
    const state = await credits.stateFor(req.userId);
    res.json({
      payment: {
        reference: payment.reference,
        status: payment.status === "flagged" ? "failed" : payment.status,
        packageId: payment.productId,
        added: Boolean(payment.status === "success" && payment.appliedAt),
      },
      credits: state?.summary || null,
    });
  } catch (err) {
    console.error("Credits verify failed:", err.message);
    res.status(502).json({ message: "Couldn't confirm the payment yet. Please try again." });
  }
});

router.get("/purchases", async (req, res) => {
  if (!(await canUseCorrections(req.userId))) {
    return res.status(403).json({ code: "CREDITS_CLOSED", message: "Credits are not open yet." });
  }
  try {
    const rows = await Payment.find({ user: req.userId, kind: "credits", status: "success", refundedAt: null })
      .sort({ paidAt: -1, createdAt: -1 })
      .limit(100)
      .lean();
    res.json({
      purchases: rows.map((p) => {
        const pkg = packageById(p.productId);
        return {
          reference: p.reference,
          packageId: p.productId,
          name: pkg?.name || p.productId,
          credits: pkg?.credits || 0,
          bonus: pkg?.bonus || 0,
          amount: p.amountMinor / 100,
          currency: p.currency,
          paidAt: p.paidAt || p.createdAt,
        };
      }),
    });
  } catch (err) {
    console.error("Credit purchases failed:", err.message);
    res.status(500).json({ message: "Couldn't load your purchases." });
  }
});

router.post("/announce-seen", async (req, res) => {
  if (!(await canUseCorrections(req.userId))) {
    return res.status(403).json({ code: "CREDITS_CLOSED", message: "Credits are not open yet." });
  }
  try {
    await credits.markAnnounceSeen(req.userId);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ message: "Please try again." });
  }
});

router.post("/welcome-seen", async (req, res) => {
  if (!(await canUseCorrections(req.userId))) {
    return res.status(403).json({ code: "CREDITS_CLOSED", message: "Credits are not open yet." });
  }
  try {
    await credits.markWelcomeSeen(req.userId);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ message: "Please try again." });
  }
});

module.exports = router;
