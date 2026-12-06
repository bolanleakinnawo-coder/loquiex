// Round 43 (Sheriff): an accountability challenge, created in Admin > Club.
// startDate is a calendar day (YYYY-MM-DD, Lagos time). Day 1 is startDate.
const mongoose = require("mongoose");

const clubChallengeSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, maxlength: 120 },
    startDate: { type: String, required: true },
    totalDays: { type: Number, required: true, min: 1, max: 366 },
  },
  { timestamps: true },
);

module.exports = mongoose.model("ClubChallenge", clubChallengeSchema);
