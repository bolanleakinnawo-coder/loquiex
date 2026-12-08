// Round 43: a comment on a Loquiex Club post.
// Round 44 (Sheriff's Post conversation page): a comment can be a reply to
// another comment (parent, one level), and members can like comments.
const mongoose = require("mongoose");

const clubCommentSchema = new mongoose.Schema(
  {
    post: { type: mongoose.Schema.Types.ObjectId, ref: "ClubPost", required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    parent: { type: mongoose.Schema.Types.ObjectId, ref: "ClubComment", default: null },
    text: { type: String, required: true, maxlength: 500 },
    likes: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
  },
  { timestamps: true },
);

module.exports = mongoose.model("ClubComment", clubCommentSchema);
