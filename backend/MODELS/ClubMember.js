// Round 43 (Sheriff): members who tapped "Join Loquiex Club".
// Round 44/45: notify = the member's Club notification settings (all on
// unless they switch one off in Notification settings).
const mongoose = require("mongoose");

const clubMemberSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    notify: {
      posts: { type: Boolean, default: true },
      likes: { type: Boolean, default: true },
      comments: { type: Boolean, default: true },
      announcements: { type: Boolean, default: true },
      important: { type: Boolean, default: true },
    },
  },
  { timestamps: true },
);

module.exports = mongoose.model("ClubMember", clubMemberSchema);
