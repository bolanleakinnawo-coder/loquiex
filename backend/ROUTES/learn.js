// Learn shop, library and reading progress (signed-in members).
//
//   GET    /api/learn                      -> { offer, currencies, products, library, notify }
//   POST   /api/learn/checkout   { productId, currency } -> { authorizationUrl, reference }
//   POST   /api/learn/verify     { reference }           -> { payment, library }
//   POST   /api/learn/progress   { bookId, page, totalPages } -> { item }
//   GET    /api/learn/books/:bookId/file   the PDF (owners only)
//   POST   /api/learn/notify     { productId }  "Notify me" on
//   DELETE /api/learn/notify/:productId         "Notify me" off
//
// Prices come from utils/learn.js on the server. The launch price is used
// only while the offer is running (LAUNCH_OFFER_ENDS_AT), and books are added
// to the library only after Paystack confirms the payment (services/billing.js,
// the same flow and webhook as memberships).
const crypto = require("crypto");
const express = require("express");
const rateLimit = require("express-rate-limit");
const { GetObjectCommand } = require("@aws-sdk/client-s3");

const authMiddleware = require("../middleware/auth");
const r2 = require("../config/r2");
const User = require("../MODELS/User");
const Payment = require("../MODELS/Payment");
const LibraryItem = require("../MODELS/LibraryItem");
const BookFile = require("../MODELS/BookFile");
const LearnNotification = require("../MODELS/LearnNotification");
const LearnSaved = require("../MODELS/LearnSaved");
const catalog = require("../services/learnCatalog");
const { canUseLearn } = require("../services/learnAccess");
const { releaseAt } = require("../services/correctionsRelease");
const paystack = require("../services/paystack");
const { settlePayment } = require("../services/billing");
const { returnUrlFor } = require("../utils/returnUrl");
const { enabledCurrencies } = require("../utils/plans");
const { UPCOMING, offerActive, offerEndsAt } = require("../utils/learn");

const router = express.Router();
router.use(authMiddleware);

// Does this member see the new Learn page? (Testers only until 19 Dec.)
router.get("/access", async (req, res) => {
  try {
    res.json({
      open: await canUseLearn(req.userId),
      releaseAt: releaseAt().toISOString(),
    });
  } catch (error) {
    console.error("Learn access check failed:", error);
    res.json({ open: false });
  }
});

// Every other Learn route checks again on its own.
router.use(async (req, res, next) => {
  try {
    if (await canUseLearn(req.userId)) return next();
    return res.status(403).json({ code: "LEARN_CLOSED", message: "Learn is not open yet." });
  } catch (error) {
    console.error("Learn access check failed:", error);
    return res.status(503).json({ message: "Please try again in a moment." });
  }
});

const REFERENCE_RE = /^LQX-[a-f0-9]{24}$/;

const checkoutLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => String(req.userId),
  message: { message: "Too many checkout attempts. Please wait a few minutes." },
});

const progressLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => String(req.userId),
  message: { message: "Please slow down a little." },
});

function publicItem(item, files = {}, info = {}) {
  const book = info[item.bookId];
  return {
    bookId: item.bookId,
    title: book?.title || item.bookId,
    cover: book?.cover || "",
    productId: item.productId,
    purchasedAt: item.purchasedAt,
    percent: item.percent(),
    lastPage: item.lastPage,
    furthestPage: item.furthestPage,
    totalPages: item.totalPages || files[item.bookId]?.pages || 0,
    lastReadAt: item.lastReadAt,
    completedAt: item.completedAt,
    ready: Boolean(files[item.bookId]),
  };
}

async function libraryFor(userId) {
  const [items, files] = await Promise.all([
    LibraryItem.find({ user: userId }).sort({ lastReadAt: -1, purchasedAt: -1 }),
    BookFile.find({}, { bookId: 1, pages: 1 }).lean(),
  ]);
  const byBook = Object.fromEntries(files.map((f) => [f.bookId, f]));
  const info = await catalog.bookInfo(items.map((i) => i.bookId));
  return items.map((i) => publicItem(i, byBook, info));
}

// GET /api/learn — everything the Learn page needs.
router.get("/", async (req, res) => {
  try {
    const now = new Date();
    const currencies = enabledCurrencies();
    const active = offerActive(now);
    const [library, requests, resources, saved] = await Promise.all([
      libraryFor(req.userId),
      LearnNotification.find({ user: req.userId }, { productId: 1 }).lean(),
      catalog.publishedResources(),
      LearnSaved.find({ user: req.userId }, { slug: 1 }).sort({ createdAt: -1 }).lean(),
    ]);
    const cards = resources.map((r) => catalog.cardOf(r, active));
    const bySlug = Object.fromEntries(cards.map((c) => [c.id, c]));
    res.json({
      offer: {
        active: offerActive(now),
        endsAt: offerEndsAt().toISOString(),
        serverNow: now.toISOString(),
      },
      available: paystack.isConfigured(),
      currencies,
      resources: cards,
      library,
      saved: saved.map((x) => bySlug[x.slug]).filter(Boolean),
      notify: requests.map((r) => r.productId),
    });
  } catch (err) {
    console.error("Learn load failed:", err);
    res.status(500).json({ message: "Couldn't load Learn. Please try again." });
  }
});

// GET /api/learn/resources/:slug — the product page.
router.get("/resources/:slug", async (req, res) => {
  try {
    const r = await catalog.publishedResources().then((all) => all.find((x) => x.slug === req.params.slug));
    if (!r) return res.status(404).json({ message: "This resource isn't available." });
    const now = new Date();
    const [saved, includes] = await Promise.all([
      LearnSaved.exists({ user: req.userId, slug: r.slug }),
      catalog.bookInfo(catalog.booksOf(r)),
    ]);
    res.json({
      resource: catalog.pageOf(r, offerActive(now)),
      included: catalog.isBundle(r) ? r.includes.map((id) => ({ id, ...(includes[id] || { title: id }) })) : [],
      saved: Boolean(saved),
      offer: { active: offerActive(now), endsAt: offerEndsAt().toISOString(), serverNow: now.toISOString() },
      currencies: enabledCurrencies(),
      available: paystack.isConfigured(),
      library: await libraryFor(req.userId),
    });
  } catch (err) {
    console.error("Learn resource load failed:", err);
    res.status(500).json({ message: "Couldn't load this resource. Please try again." });
  }
});

// Bookmark on the product page: saved resources show in My Library.
router.post("/saved/:slug", async (req, res) => {
  try {
    const exists = await catalog.publishedResources().then((all) => all.some((x) => x.slug === req.params.slug));
    if (!exists) return res.status(404).json({ message: "This resource isn't available." });
    await LearnSaved.updateOne(
      { user: req.userId, slug: req.params.slug },
      { $setOnInsert: { user: req.userId, slug: req.params.slug } },
      { upsert: true },
    );
    res.status(201).json({ saved: true });
  } catch (err) {
    if (err.code === 11000) return res.status(201).json({ saved: true });
    console.error("Save failed:", err);
    res.status(500).json({ message: "Couldn't save this. Please try again." });
  }
});

router.delete("/saved/:slug", async (req, res) => {
  try {
    await LearnSaved.deleteOne({ user: req.userId, slug: req.params.slug });
    res.json({ saved: false });
  } catch (err) {
    console.error("Unsave failed:", err);
    res.status(500).json({ message: "Please try again." });
  }
});

// POST /api/learn/claim { productId } — a free resource goes straight into
// the library (no payment).
router.post("/claim", checkoutLimiter, async (req, res) => {
  try {
    const product = await catalog.findProduct(req.body?.productId);
    if (!product || !product.free) return res.status(400).json({ message: "Choose a free resource." });
    await Promise.all(
      product.books.map((bookId) =>
        LibraryItem.updateOne(
          { user: req.userId, bookId },
          { $setOnInsert: { productId: product.id, paymentRef: "free", purchasedAt: new Date() } },
          { upsert: true },
        ).catch((err) => {
          if (err.code !== 11000) throw err;
        }),
      ),
    );
    res.status(201).json({ library: await libraryFor(req.userId) });
  } catch (err) {
    console.error("Free claim failed:", err);
    res.status(500).json({ message: "Couldn't add this to your library. Please try again." });
  }
});

// POST /api/learn/gift: the first time a member opens Learn, every free
// resource goes into their library and the gift pop-up shows once.
// Answers { gift: { title, subtitle, cover, bookId } } or { gift: null }.
router.post("/gift", async (req, res) => {
  try {
    const LearnGift = require("../MODELS/LearnGift");
    if (await LearnGift.exists({ user: req.userId })) return res.json({ gift: null });
    const free = (await catalog.publishedResources()).filter((r) => catalog.isFree(r) && !catalog.isBundle(r));
    if (!free.length) return res.json({ gift: null });
    try {
      await LearnGift.create({ user: req.userId, slugs: free.map((r) => r.slug), seenAt: new Date() });
    } catch (err) {
      if (err.code === 11000) return res.json({ gift: null }); // another tab got there first
      throw err;
    }
    await Promise.all(
      free.map((r) =>
        LibraryItem.updateOne(
          { user: req.userId, bookId: r.slug },
          { $setOnInsert: { productId: r.slug, paymentRef: "gift", purchasedAt: new Date() } },
          { upsert: true },
        ).catch((err) => {
          if (err.code !== 11000) throw err;
        }),
      ),
    );
    const g = free[0];
    res.json({ gift: { title: g.title, subtitle: g.subtitle || "", cover: g.cover?.url || "", bookId: g.slug } });
  } catch (err) {
    console.error("Learn gift failed:", err);
    res.status(500).json({ gift: null });
  }
});

// POST /api/learn/checkout
router.post("/checkout", checkoutLimiter, async (req, res) => {
  if (!paystack.isConfigured()) {
    return res.status(503).json({
      code: "PAYMENTS_UNAVAILABLE",
      message: "Payments aren't available right now. Please try again later.",
    });
  }
  const productId = String(req.body?.productId || "");
  const currency = String(req.body?.currency || "NGN").toUpperCase();
  const product = await catalog.findProduct(productId);
  if (!product || product.free) return res.status(400).json({ message: "Choose a book." });
  if (!enabledCurrencies().includes(currency)) {
    return res.status(400).json({ message: "That currency isn't available." });
  }

  try {
    const owned = await LibraryItem.find({ user: req.userId, bookId: { $in: product.books } }, { bookId: 1 }).lean();
    if (owned.length === product.books.length) {
      return res.status(409).json({ code: "OWNED", message: "This is already in your library." });
    }
    const user = await User.findById(req.userId, { email: 1 });
    if (!user) return res.status(404).json({ message: "User not found." });

    const now = new Date();
    const amountMinor = product.priceMinor(currency, now);
    const usdAmountMinor = product.priceMinor("USD", now);
    const ngnAmountMinor = product.priceMinor("NGN", now);
    if (!amountMinor || !usdAmountMinor || !ngnAmountMinor) {
      return res.status(400).json({ message: "Choose a book." });
    }

    const reference = `LQX-${crypto.randomBytes(12).toString("hex")}`;
    const payment = await Payment.create({
      user: user._id,
      reference,
      mode: paystack.mode(),
      kind: "book",
      productId,
      launchPrice: offerActive(now),
      amountMinor: usdAmountMinor,
      currency: "USD",
      expectedAmountMinor: usdAmountMinor,
      expectedCurrency: "USD",
    });

    // Pop-up checkout needs no return address (see utils/returnUrl.js).
    const back = req.body?.popup !== false ? null : returnUrlFor(req, "/app/learn");
    const tx = await paystack.initializeTransaction({
      email: user.email,
      amountMinor: usdAmountMinor,
      currency: "USD",
      currencyOptionsMinor: { NGN: ngnAmountMinor },
      reference,
      callbackUrl: back,
      metadata: {
        userId: String(user._id),
        kind: "book",
        productId,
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
    console.error("Book checkout failed:", err.message);
    res.status(502).json({ message: "Couldn't start the payment. Please try again." });
  }
});

// POST /api/learn/verify — when the member comes back from Paystack.
router.post("/verify", async (req, res) => {
  const reference = String(req.body?.reference || "");
  if (!REFERENCE_RE.test(reference)) return res.status(400).json({ message: "Unknown payment." });
  try {
    let payment = await Payment.findOne({ reference, user: req.userId, kind: "book" });
    if (!payment) return res.status(404).json({ message: "Unknown payment." });
    if (!(payment.status === "success" && payment.appliedAt)) {
      if (!paystack.isConfigured()) {
        return res.status(503).json({ message: "Payments aren't available right now." });
      }
      payment = await settlePayment(payment);
    }
    res.json({
      payment: {
        reference: payment.reference,
        status: payment.status === "flagged" ? "failed" : payment.status,
        productId: payment.productId,
        amount: payment.amountMinor / 100,
        currency: payment.currency,
        added: Boolean(payment.status === "success" && payment.appliedAt),
      },
      library: await libraryFor(req.userId),
    });
  } catch (err) {
    console.error("Book verify failed:", err.message);
    res.status(502).json({ message: "Couldn't confirm the payment yet. Please try again." });
  }
});

// POST /api/learn/progress — the reader reports the page the member is on.
router.post("/progress", progressLimiter, async (req, res) => {
  const bookId = String(req.body?.bookId || "");
  const page = Math.floor(Number(req.body?.page));
  const reportedTotal = Math.floor(Number(req.body?.totalPages));
  if (!(await catalog.isBook(bookId)) || !Number.isFinite(page) || page < 1) {
    return res.status(400).json({ message: "Invalid progress." });
  }
  try {
    const item = await LibraryItem.findOne({ user: req.userId, bookId });
    if (!item) return res.status(403).json({ message: "This book isn't in your library." });

    // The page count is worked out from the PDF once and kept on the file.
    const file = await BookFile.findOne({ bookId });
    if (!file) return res.status(409).json({ message: "This book isn't ready yet." });
    if (!file.pages && reportedTotal > 0 && reportedTotal <= 5000) {
      file.pages = reportedTotal;
      await file.save();
    }
    const total = file.pages || item.totalPages;
    if (!total) return res.status(400).json({ message: "Invalid progress." });
    const current = Math.min(page, total);

    item.totalPages = total;
    item.lastPage = current;
    item.furthestPage = Math.max(item.furthestPage || 0, current);
    item.lastReadAt = new Date();
    if (item.furthestPage >= total && !item.completedAt) item.completedAt = new Date();
    await item.save();
    res.json({ item: publicItem(item, { [bookId]: file }, await catalog.bookInfo([bookId])) });
  } catch (err) {
    console.error("Progress save failed:", err);
    res.status(500).json({ message: "Couldn't save your progress." });
  }
});

// GET /api/learn/books/:bookId/file — streams the PDF to its owner.
router.get("/books/:bookId/file", async (req, res) => {
  const { bookId } = req.params;
  if (!(await catalog.isBook(bookId))) return res.status(404).json({ message: "Book not found." });
  try {
    const owns = await LibraryItem.exists({ user: req.userId, bookId });
    if (!owns) return res.status(403).json({ message: "This book isn't in your library." });
    const file = await BookFile.findOne({ bookId }).lean();
    if (!file) return res.status(409).json({ code: "NOT_READY", message: "This book isn't ready yet." });

    const obj = await r2.send(
      new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: file.r2Key }),
    );
    res.set({
      "Content-Type": "application/pdf",
      "Cache-Control": "private, no-store",
      "Content-Disposition": "inline",
      ...(obj.ContentLength ? { "Content-Length": String(obj.ContentLength) } : {}),
    });
    obj.Body.on("error", (e) => {
      console.error("Book stream failed:", e.message);
      res.destroy(e);
    });
    obj.Body.pipe(res);
  } catch (err) {
    console.error("Book file failed:", err.message);
    if (!res.headersSent) res.status(502).json({ message: "Couldn't open the book. Please try again." });
  }
});

// POST /api/learn/notify — "Notify me" for something coming soon.
router.post("/notify", async (req, res) => {
  const productId = String(req.body?.productId || "");
  const productName = UPCOMING[productId];
  if (!productName) return res.status(400).json({ message: "Choose a valid item." });
  try {
    const user = await User.findById(req.userId, { email: 1, fullName: 1, username: 1 }).lean();
    if (!user) return res.status(404).json({ message: "User not found." });
    await LearnNotification.findOneAndUpdate(
      { email: user.email, productId },
      {
        $set: { user: user._id, name: (user.fullName || user.username || "").slice(0, 80), productName },
        $setOnInsert: { email: user.email, productId },
      },
      { upsert: true },
    );
    res.status(201).json({ productId, on: true });
  } catch (err) {
    console.error("Notify save failed:", err);
    res.status(500).json({ message: "We couldn't save your request. Please try again." });
  }
});

router.delete("/notify/:productId", async (req, res) => {
  try {
    await LearnNotification.deleteOne({ user: req.userId, productId: req.params.productId, notifiedAt: null });
    res.json({ productId: req.params.productId, on: false });
  } catch (err) {
    console.error("Notify delete failed:", err);
    res.status(500).json({ message: "Please try again." });
  }
});

module.exports = router;
