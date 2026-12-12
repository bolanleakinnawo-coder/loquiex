// Learn resources made in Admin > Learn (Dec 2026), plus the older built-in
// books in utils/learn.js (kept so earlier purchases still open).
// This file is the server's truth for what a resource costs right now.
const sanitizeHtml = require("sanitize-html");
const LearnResource = require("../MODELS/LearnResource");
const LegacyLearn = require("../utils/learn");

const BUNDLE_PLACEMENTS = ["savemoney", "collections"];

function isBundle(r) {
  return (r.placements || []).some((p) => BUNDLE_PLACEMENTS.includes(p)) && (r.includes || []).length > 0;
}

function booksOf(r) {
  return isBundle(r) ? [...r.includes] : [r.slug];
}

function isFree(r) {
  return !Number(r.priceNGN);
}

// Discounts run until the launch countdown ends. A discount the founder sets
// after that stays on until she sets it back to 0%.
function saleApplies(r, offerActive) {
  if (r.saleNGN == null || !(Number(r.saleNGN) < Number(r.priceNGN))) return false;
  if (offerActive) return true;
  return Boolean(r.discountSetAt && new Date(r.discountSetAt) > LegacyLearn.offerEndsAt());
}

// Is this resource's discount running right now?
function discountOn(r, now = new Date()) {
  return saleApplies(r, LegacyLearn.offerActive(now));
}

// { NGN: { full, now }, USD: { full, now } } in whole units.
function pricesOf(r, offerActive) {
  const fullUSD = Number(r.priceUSD) || 0;
  const sale = saleApplies(r, offerActive);
  const saleUSD = r.saleUSD != null ? Number(r.saleUSD) : fullUSD;
  return {
    NGN: { full: Number(r.priceNGN) || 0, now: sale ? Number(r.saleNGN) : Number(r.priceNGN) || 0 },
    USD: { full: fullUSD, now: sale ? saleUSD : fullUSD },
  };
}

function cardOf(r, offerActive) {
  return {
    id: r.slug,
    title: r.title,
    subtitle: r.subtitle,
    format: r.format,
    placements: r.placements,
    cover: r.cover?.url || "",
    free: isFree(r),
    sale: saleApplies(r, offerActive),
    discountPct: saleApplies(r, offerActive)
      ? Number(r.discountPct) || Math.round(((r.priceNGN - r.saleNGN) / r.priceNGN) * 100)
      : 0,
    prices: pricesOf(r, offerActive),
    bundle: isBundle(r),
    includes: isBundle(r) ? r.includes : [],
    books: booksOf(r),
    order: r.order || 0,
  };
}

function pageOf(r, offerActive) {
  return {
    ...cardOf(r, offerActive),
    descriptionHtml: r.descriptionHtml || "",
    previews: (r.previews || []).map((p) => ({ url: p.url, caption: p.caption || "" })),
    forYou: r.forYou || [],
    notForYou: r.notForYou || [],
    closingHtml: r.closingHtml || "",
  };
}

async function publishedResources() {
  return LearnResource.find({ status: "published" }).sort({ order: 1, createdAt: 1 }).lean();
}

// Something that can be bought: a published resource, or an older built-in book.
async function findProduct(id) {
  const clean = String(id || "");
  if (!clean) return null;
  // Admin > Learn wins: the older books now live there under the same ids.
  const r = await LearnResource.findOne({ slug: clean, status: "published" }).lean();
  if (r) {
    return {
      id: r.slug,
      legacy: false,
      title: r.title,
      books: booksOf(r),
      free: isFree(r),
      priceMinor: (currency, now = new Date()) => {
        const amount = pricesOf(r, LegacyLearn.offerActive(now))[currency]?.now;
        return amount ? Math.round(amount * 100) : null;
      },
    };
  }
  const legacy = LegacyLearn.PRODUCTS[clean];
  if (!legacy || legacy.retired) return null;
  return {
    id: clean,
    legacy: true,
    title: legacy.title,
    books: legacy.books,
    free: false,
    priceMinor: (currency, now) => LegacyLearn.priceMinorFor(clean, currency, now),
  };
}

// Books (anything that can sit in a library) by id: titles and covers.
async function bookInfo(ids) {
  const unique = [...new Set(ids)];
  const rows = await LearnResource.find({ slug: { $in: unique } }, { slug: 1, title: 1, cover: 1 }).lean();
  const info = {};
  for (const id of unique) {
    const legacy = LegacyLearn.BOOKS[id];
    if (legacy) info[id] = { title: legacy.shortTitle, cover: "" };
  }
  for (const r of rows) info[r.slug] = { title: r.title, cover: r.cover?.url || "" };
  return info;
}

async function isBook(id) {
  if (LegacyLearn.BOOKS[id]) return true;
  return Boolean(await LearnResource.exists({ slug: String(id || "") }));
}

// Titles for emails and Admin lists that need them without waiting.
const titleCache = new Map();
async function refreshTitles() {
  try {
    const rows = await LearnResource.find({}, { slug: 1, title: 1 }).lean();
    titleCache.clear();
    rows.forEach((r) => titleCache.set(r.slug, r.title));
  } catch (err) {
    console.error("Learn titles load failed:", err.message);
  }
}
setTimeout(refreshTitles, 5000).unref?.();

function titleOf(id) {
  return titleCache.get(id) || LegacyLearn.PRODUCTS[id]?.title || id;
}

// Rich text from the admin editor: formatting only, nothing that can run.
function cleanHtml(html) {
  return sanitizeHtml(String(html || "").slice(0, 60000), {
    allowedTags: ["p", "div", "br", "b", "strong", "i", "em", "u", "ul", "ol", "li", "font", "span", "h2", "h3"],
    allowedAttributes: { font: ["size"] },
    allowedSchemes: [],
    transformTags: {
      font: (tagName, attribs) => {
        const size = Math.min(7, Math.max(1, parseInt(attribs.size, 10) || 3));
        return { tagName, attribs: { size: String(size) } };
      },
    },
  }).trim();
}

module.exports = {
  BUNDLE_PLACEMENTS,
  isBundle,
  booksOf,
  isFree,
  pricesOf,
  cardOf,
  pageOf,
  publishedResources,
  discountOn,
  findProduct,
  bookInfo,
  isBook,
  cleanHtml,
  refreshTitles,
  titleOf,
};
