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
    // Original and sales prices, typed in Admin in naira and dollars.
    // The sales price applies until the launch discount ends.
    priceNGN: { type: Number, default: 0, min: 0 },
    priceUSD: { type: Number, default: 0, min: 0 },
    saleNGN: { type: Number, default: null, min: 0 },
    saleUSD: { type: Number, default: null, min: 0 },
    includes: { type: [String], default: [] },
    status: { type: String, enum: ["draft", "published"], default: "draft", index: true },
    order: { type: Number, default: 0 },
  },
  { timestamps: true },
);

module.exports = mongoose.model("LearnResource", learnResourceSchema);
