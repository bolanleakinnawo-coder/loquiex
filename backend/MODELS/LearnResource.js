const mongoose = require("mongoose");

// A Learn resource the admin creates in Admin > Learn (Sheriff, Dec 2026).
// Single resources have their PDF in BookFile (bookId = slug). A resource
// placed in "Save Money" / "Complete Collections" is a bundle: buying it
// gives every resource in `includes`.
const previewSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    key: { type: String, default: "" },
    caption: { type: String, default: "", maxlength: 80 },
  },
  { _id: false },
);

const learnResourceSchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true },
    title: { type: String, required: true, maxlength: 140 },
    subtitle: { type: String, default: "", maxlength: 300 },
    format: { type: String, enum: ["template", "guide", "workbook"], default: "template" },
    placements: {
      type: [{ type: String, enum: ["explore", "featured", "collections", "savemoney"] }],
      default: [],
    },
    cover: { url: { type: String, default: "" }, key: { type: String, default: "" } },
    descriptionHtml: { type: String, default: "" },
    previews: { type: [previewSchema], default: [] },
    forYou: { type: [String], default: [] },
    notForYou: { type: [String], default: [] },
    closingHtml: { type: String, default: "" },
    // Original prices, typed in Admin in naira and dollars. The founder sets
    // a discount (%) for sales; the sales prices are worked out from it on
    // save (naira to the nearest ₦100, dollars to the cent).
    priceNGN: { type: Number, default: 0, min: 0 },
    priceUSD: { type: Number, default: 0, min: 0 },
    discountPct: { type: Number, default: 0, min: 0, max: 90 },
    saleNGN: { type: Number, default: null, min: 0 },
    saleUSD: { type: Number, default: null, min: 0 },
    // When the discount was last set. Discounts stop when the launch
    // countdown ends; one set after that stays on until she sets 0%.
    discountSetAt: { type: Date, default: null },
    includes: { type: [String], default: [] },
    status: { type: String, enum: ["draft", "published", "deleted"], default: "draft", index: true },
    order: { type: Number, default: 0 },
  },
  { timestamps: true },
);

module.exports = mongoose.model("LearnResource", learnResourceSchema);
