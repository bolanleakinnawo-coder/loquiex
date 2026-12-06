// Round 43: a comment on a Loquiex Club post.
const mongoose = require("mongoose");

const clubCommentSchema = new mongoose.Schema(
  {
    post: { type: mongoose.Schema.Types.ObjectId, ref: "ClubPost", required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    text: { type: String, required: true, maxlength: 500 },
  },
  { timestamps: true },
);

module.exports = mongoose.model("ClubComment", clubCommentSchema);
