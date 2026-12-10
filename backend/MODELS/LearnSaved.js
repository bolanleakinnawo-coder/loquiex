const mongoose = require("mongoose");

// A resource a member bookmarked on its product page (shown in My Library).
const learnSavedSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    slug: { type: String, required: true },
  },
  { timestamps: true },
);
learnSavedSchema.index({ user: 1, slug: 1 }, { unique: true });

module.exports = mongoose.model("LearnSaved", learnSavedSchema);
