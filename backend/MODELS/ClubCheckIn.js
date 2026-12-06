// Round 43: one daily check-in (practice evidence image) for a challenge.
const mongoose = require("mongoose");

const clubCheckInSchema = new mongoose.Schema(
  {
    challenge: { type: mongoose.Schema.Types.ObjectId, ref: "ClubChallenge", required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    day: { type: Number, required: true },
    imageUrl: { type: String, default: "" },
    imageKey: { type: String, default: "" },
  },
  { timestamps: true },
);

clubCheckInSchema.index({ challenge: 1, user: 1, day: 1 }, { unique: true });

module.exports = mongoose.model("ClubCheckIn", clubCheckInSchema);
