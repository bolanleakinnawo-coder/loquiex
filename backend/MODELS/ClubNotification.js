// Round 45 (Sheriff): one notification on the Club Notifications page.
// kind: post (new community post), like, comment, announcement, important.
const mongoose = require("mongoose");

const clubNotificationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    kind: { type: String, enum: ["post", "like", "comment", "announcement", "important"], required: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    name: { type: String, default: "" },
    photo: { type: String, default: "" },
    title: { type: String, default: "" },
    body: { type: String, default: "" },
    post: { type: mongoose.Schema.Types.ObjectId, ref: "ClubPost", default: null },
    readAt: { type: Date, default: null },
  },
  { timestamps: true },
);

clubNotificationSchema.index({ user: 1, createdAt: -1 });
clubNotificationSchema.index({ user: 1, readAt: 1 });

module.exports = mongoose.model("ClubNotification", clubNotificationSchema);
