// Admin > Learn resources (Sheriff, Dec 2026): the founder creates and edits
// the resources shown on the Learn page. Admin key required.
//
//   GET  /api/admin/learn-resources            all resources (drafts too)
//   GET  /api/admin/learn-resources/:slug      one resource
//   POST /api/admin/learn-resources            create { ...fields, status }
//   PUT  /api/admin/learn-resources/:slug      update { ...fields, status }
//   PUT  /api/admin/learn-resources/order      arrange { slugs }
//   DELETE /api/admin/learn-resources/:slug    delete
//   POST /api/admin/learn-resources/images     upload a cover/preview image -> { url, key }
// The resource PDF uses POST /api/admin/learn/books/:slug/file (ROUTES/admin.js).
const crypto = require("crypto");
const express = require("express");
const multer = require("multer");
const { PutObjectCommand } = require("@aws-sdk/client-s3");

const r2 = require("../config/r2");
const LearnResource = require("../MODELS/LearnResource");
const LibraryItem = require("../MODELS/LibraryItem");
const BookFile = require("../MODELS/BookFile");
const catalog = require("../services/learnCatalog");

const router = express.Router();
router.use(require("../middleware/adminAuth"));

const imageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const IMAGE_TYPES = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const FORMATS = ["template", "guide", "workbook"];
const PLACEMENTS = ["explore", "featured", "collections", "savemoney"];

function money(v, { nullable = false } = {}) {
  if (v === "" || v == null) return nullable ? null : 0;
  const n = Number(String(v).replace(/[^\d.]/g, ""));
  if (!Number.isFinite(n) || n < 0) return nullable ? null : 0;
  return Math.round(n * 100) / 100;
}

function lines(v) {
  const list = Array.isArray(v) ? v : String(v || "").split("\n");
  return list.map((x) => String(x).trim()).filter(Boolean).slice(0, 20).map((x) => x.slice(0, 300));
}

function publicUrlOk(url) {
  const base = String(process.env.R2_PUBLIC_URL || "").replace(/\/$/, "");
  return typeof url === "string" && base && url.startsWith(`${base}/learn/`);
}

// Turns the form into safe fields.
function fieldsFrom(body, { publishing }) {
  const title = String(body.title || "").trim().slice(0, 140);
  const errors = [];
  if (!title) errors.push("Add a resource title.");
  const placements = (Array.isArray(body.placements) ? body.placements : []).filter((p) => PLACEMENTS.includes(p));
  const includes = (Array.isArray(body.includes) ? body.includes : []).map(String).slice(0, 20);
  const cover = body.cover && publicUrlOk(body.cover.url) ? { url: body.cover.url, key: String(body.cover.key || "") } : { url: "", key: "" };
  const previews = (Array.isArray(body.previews) ? body.previews : [])
    .filter((p) => p && publicUrlOk(p.url))
    .slice(0, 30)
    .map((p) => ({ url: p.url, key: String(p.key || ""), caption: String(p.caption || "").trim().slice(0, 80) }));
  const fields = {
    title,
    subtitle: String(body.subtitle || "").trim().slice(0, 300),
    format: FORMATS.includes(body.format) ? body.format : "template",
    placements: [...new Set(placements)],
    cover,
    descriptionHtml: catalog.cleanHtml(body.descriptionHtml),
    previews,
    forYou: lines(body.forYou),
    notForYou: lines(body.notForYou),
    closingHtml: catalog.cleanHtml(body.closingHtml),
    priceNGN: money(body.priceNGN),
    priceUSD: money(body.priceUSD),
    discountPct: Math.min(90, Math.max(0, Math.round(Number(body.discountPct) || 0))),
    includes,
    status: body.status === "published" ? "published" : "draft",
  };
  if (publishing) {
    if (!fields.placements.length) errors.push("Choose where it appears on Learn.");
    if (fields.priceNGN > 0 && !fields.priceUSD) errors.push("Add the dollar price.");
  }
  // Sales prices from the discount (naira to the nearest ₦100, dollars to the cent).
  const pct = fields.priceNGN > 0 ? fields.discountPct : 0;
  fields.discountPct = pct;
  fields.saleNGN = pct ? Math.round((fields.priceNGN * (100 - pct)) / 100 / 100) * 100 : null;
  fields.saleUSD = pct ? Math.round(fields.priceUSD * (100 - pct)) / 100 : null;
  return { fields, errors };
}

async function adminView(r) {
  const [file, owners] = await Promise.all([
    BookFile.findOne({ bookId: r.slug }, { size: 1, pages: 1, originalName: 1, updatedAt: 1 }).lean(),
    LibraryItem.countDocuments({ bookId: r.slug }),
  ]);
  return {
    ...r,
    // A discount that has stopped (countdown ended) shows as empty, so typing
    // one again turns it back on.
    discountPct: catalog.discountOn(r) ? r.discountPct : 0,
    id: r.slug,
    owners,
    bundle: catalog.isBundle(r),
    file: file ? { size: file.size, pages: file.pages, name: file.originalName, uploadedAt: file.updatedAt } : null,
  };
}

router.get("/", async (_req, res) => {
  try {
    const rows = await LearnResource.find({ status: { $ne: "deleted" } }).sort({ order: 1, createdAt: 1 }).lean();
    res.json({ resources: await Promise.all(rows.map(adminView)) });
  } catch (err) {
    console.error("Admin resources load failed:", err);
    res.status(500).json({ message: "Could not load resources." });
  }
});

router.post("/images", (req, res) => {
  imageUpload.single("file")(req, res, async (error) => {
    if (error) {
      const tooBig = error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE";
      return res.status(tooBig ? 413 : 400).json({ message: tooBig ? "The image must be smaller than 10 MB." : "Could not read the file." });
    }
    const file = req.file;
    const ext = file && IMAGE_TYPES[file.mimetype];
    if (!ext) return res.status(400).json({ message: "Choose a PNG, JPG or WEBP image." });
    if (!process.env.R2_PUBLIC_URL) return res.status(503).json({ message: "Image storage is not set up." });
    try {
      const key = `learn/${crypto.randomBytes(16).toString("hex")}.${ext}`;
      await r2.send(
        new PutObjectCommand({
          Bucket: process.env.R2_BUCKET_NAME,
          Key: key,
          Body: file.buffer,
          ContentType: file.mimetype,
          CacheControl: "public, max-age=31536000, immutable",
        }),
      );
      res.status(201).json({ url: `${String(process.env.R2_PUBLIC_URL).replace(/\/$/, "")}/${key}`, key });
    } catch (err) {
      console.error("Learn image upload failed:", err.message);
      res.status(502).json({ message: "Could not save the image. Please try again." });
    }
  });
});

router.get("/:slug", async (req, res) => {
  try {
    const r = await LearnResource.findOne({ slug: req.params.slug }).lean();
    if (!r) return res.status(404).json({ message: "Resource not found." });
    res.json({ resource: await adminView(r) });
  } catch (err) {
    console.error("Admin resource load failed:", err);
    res.status(500).json({ message: "Could not load the resource." });
  }
});

function slugFor(title) {
  const base = String(title).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "resource";
  return `${base}-${crypto.randomBytes(3).toString("hex")}`;
}

router.post("/", express.json({ limit: "1mb" }), async (req, res) => {
  const { fields, errors } = fieldsFrom(req.body || {}, { publishing: req.body?.status === "published" });
  if (errors.length) return res.status(400).json({ message: errors[0] });
  try {
    const last = await LearnResource.findOne({}, { order: 1 }).sort({ order: -1 }).lean();
    if (fields.discountPct) fields.discountSetAt = new Date();
    const r = await LearnResource.create({ ...fields, slug: slugFor(fields.title), order: (last?.order || 0) + 1 });
    catalog.refreshTitles();
    res.status(201).json({ resource: await adminView(r.toObject()) });
  } catch (err) {
    console.error("Resource create failed:", err);
    res.status(500).json({ message: "Could not save the resource." });
  }
});

// Order on Learn: { slugs: [...] } in the order she wants them shown.
router.put("/order", express.json({ limit: "100kb" }), async (req, res) => {
  const slugs = Array.isArray(req.body?.slugs) ? req.body.slugs.map(String).slice(0, 500) : [];
  if (!slugs.length) return res.status(400).json({ message: "Nothing to arrange." });
  try {
    await LearnResource.bulkWrite(slugs.map((slug, i) => ({ updateOne: { filter: { slug }, update: { $set: { order: i + 1 } } } })));
    res.json({ ok: true });
  } catch (err) {
    console.error("Resource order failed:", err);
    res.status(500).json({ message: "Could not save the order." });
  }
});

// Delete: gone from Admin and Learn. Kept out of sight so members who
// already bought it can still open it in My Library.
router.delete("/:slug", async (req, res) => {
  try {
    const r = await LearnResource.findOneAndUpdate({ slug: req.params.slug }, { $set: { status: "deleted" } }, { new: true }).lean();
    if (!r) return res.status(404).json({ message: "Resource not found." });
    await LearnResource.updateMany({ includes: r.slug }, { $pull: { includes: r.slug } });
    catalog.refreshTitles();
    res.json({ ok: true });
  } catch (err) {
    console.error("Resource delete failed:", err);
    res.status(500).json({ message: "Could not delete the resource." });
  }
});

router.put("/:slug", express.json({ limit: "1mb" }), async (req, res) => {
  const { fields, errors } = fieldsFrom(req.body || {}, { publishing: req.body?.status === "published" });
  if (errors.length) return res.status(400).json({ message: errors[0] });
  try {
    fields.includes = fields.includes.filter((id) => id !== req.params.slug);
    const before = await LearnResource.findOne({ slug: req.params.slug }).lean();
    if (!before) return res.status(404).json({ message: "Resource not found." });
    if (!fields.discountPct) fields.discountSetAt = null;
    else if (!catalog.discountOn(before) || before.discountPct !== fields.discountPct) fields.discountSetAt = new Date();
    const r = await LearnResource.findOneAndUpdate({ slug: req.params.slug }, { $set: fields }, { new: true }).lean();
    if (!r) return res.status(404).json({ message: "Resource not found." });
    catalog.refreshTitles();
    res.json({ resource: await adminView(r) });
  } catch (err) {
    console.error("Resource update failed:", err);
    res.status(500).json({ message: "Could not save the resource." });
  }
});

module.exports = router;
