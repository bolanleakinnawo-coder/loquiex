// Round 43 (Sheriff): members who tapped "Join Loquiex Club".
const mongoose = require("mongoose");

const clubMemberSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
  },
  { timestamps: true },
);

module.exports = mongoose.model("ClubMember", clubMemberSchema);
