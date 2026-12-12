// Round 43 (Sheriff): a post in the Loquiex Club.
// kind: "win" (Share a win), "discussion" (Start a discussion),
// "partner" (Find a speaking partner, with a Group Practice code) or
// "update" (posted by the Loquiex team from Admin > Club, shown under Updates).
const mongoose = require("mongoose");

const clubPostSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
    kind: { type: String, enum: ["win", "discussion", "partner", "update"], required: true },
    text: { type: String, required: true, maxlength: 2000 },
    code: { type: String, default: "" },
    // Updates only (Admin > Club): who it is from.
    title: { type: String, default: "" },
    authorName: { type: String, default: "" },
    authorRole: { type: String, default: "" },
    authorPhotoUrl: { type: String, default: "" },
    // Round 45: an update is a Club announcement, or an Important community update.
    important: { type: Boolean, default: false },
    reactions: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    // Round 48 (Sheriff): user id -> "celebrate" or "support". Anyone in
    // reactions without an entry here reacted with Like.
    reactionTypes: { type: Map, of: String, default: {} },
    commentsCount: { type: Number, default: 0 },
    reports: [
      {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        at: { type: Date, default: Date.now },
      },
    ],
    removedAt: { type: Date, default: null, index: true },
  },
  { timestamps: true },
);

clubPostSchema.index({ removedAt: 1, kind: 1, createdAt: -1 });

module.exports = mongoose.model("ClubPost", clubPostSchema);
