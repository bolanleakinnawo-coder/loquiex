const mongoose = require("mongoose");

// The free gift added to a member's library the first time they open Learn
// (Sheriff, 17 Dec). One row per member, so the pop-up shows only once.
const learnGiftSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    slugs: { type: [String], default: [] },
    seenAt: { type: Date, default: null },
  },
  { timestamps: true },
);

module.exports = mongoose.model("LearnGift", learnGiftSchema);
