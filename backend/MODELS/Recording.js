const mongoose = require("mongoose");

const recordingSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    topic: { type: String, required: true },
    category: { type: String, default: "" },
    isWordOfTheDay: { type: Boolean, default: false },
    // Round 14: which practice feature it came from, for Admin > Practice
    // Analytics: "jar" (Spin the Jar), "yap" (Yap Mode), "research"
    // (Research Mode). Empty on practices saved before round 14.
    feature: { type: String, default: "" },
    // Round 38: Spin the Jar with "Surprise me" (true) or a chosen category
    // (false). Not set on older practices. Used for the Spin the Jar tip.
    surpriseMe: { type: Boolean },
    level: { type: Number, required: true },
    durationSeconds: { type: Number, required: true },
    audioUrl: { type: String, required: true },
    reflection: {
      wentWell: { type: String, default: "" },
      improveNextTime: { type: String, default: "" },
    },

    // --- AI feedback (filled in by POST /api/practice/recordings/:id/analyze) ---
    transcript: { type: String, default: "" },
    metrics: { type: mongoose.Schema.Types.Mixed, default: null },
    analysis: { type: mongoose.Schema.Types.Mixed, default: null },
    analysisStatus: {
      type: String,
      enum: ["none", "processing", "done", "failed"],
      default: "none",
    },
    analysisError: { type: String, default: "" },
    analyzedAt: { type: Date, default: null },
  },
  { timestamps: true }, // gives us createdAt for "Recent Activity" and streak dating
);

// Every "my recordings" list and streak check filters by user and sorts by
// date; the AI allowance counts today's finished analyses per user.
recordingSchema.index({ user: 1, createdAt: -1 });
recordingSchema.index({ user: 1, analysisStatus: 1, analyzedAt: 1 });

module.exports = mongoose.model("Recording", recordingSchema);
