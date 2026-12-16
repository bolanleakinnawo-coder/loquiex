const express = require("express");
const multer = require("multer");
const {
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} = require("@aws-sdk/client-s3");
const mongoose = require("mongoose");
const rateLimit = require("express-rate-limit");
const { randomUUID } = require("crypto");
const {
  isPaid,
  isOnAiTrial,
  canUseAiFeedback,
  aiDailyLimit,
  aiTrialEndsAt,
  canStartAiTrial,
  planIdOf,
} = require("../utils/plans");
const router = express.Router();
const credits = require("../services/credits");
const { aiCostOf } = require("../utils/credits");
// Longest recording (2 min, plus a little for the timer).
const MAX_SPEAK_SECONDS = 125;

const authMiddleware = require("../middleware/auth");
const r2 = require("../config/r2");
const Recording = require("../MODELS/Recording");
const User = require("../MODELS/User");
const {
  calculateStreak,
  getStreakStatus,
  localDayNumber,
  localDayStart,
} = require("../utils/streak");
const { resolveTimeZone } = require("../utils/timeZone");
const { emitToUser } = require("../services/realtime");
const { transcribeAudio } = require("../services/deepgram");
const { computeMetrics } = require("../utils/speechMetrics");
const { analyzeSpeech, isBusy } = require("../services/analyzer");
const { toM4a, isPlayableEverywhere } = require("../services/audioConvert");

// Keep the audio in memory just long enough to push it to R2 — never
// touches disk. 15MB cap guards against abuse; a 1-minute recording
// is nowhere near this.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

// POST /api/practice/complete
// multipart/form-data fields: audio (file), topic, category, level,
// durationSeconds, wentWell, improveNextTime
router.post(
  "/complete",
  authMiddleware,
  upload.single("audio"),
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ message: "No audio file uploaded." });
      }

      const {
        topic,
        category,
        level,
        durationSeconds,
        isWordOfTheDay,
        wentWell,
        improveNextTime,
        feature,
        surpriseMe,
      } = req.body;

      if (!topic || !level || !durationSeconds) {
        return res
          .status(400)
          .json({ message: "topic, level, and durationSeconds are required." });
      }

      // Keep every recording as .m4a so it plays in every browser,
      // including iPhone Safari, which can't play webm. If converting
      // fails, the original file is kept so nothing is lost.
      let body = req.file.buffer;
      let contentType = req.file.mimetype || "audio/webm";
      let ext = "webm";
      if (isPlayableEverywhere(contentType)) {
        ext = "m4a";
      } else {
        try {
          body = await toM4a(req.file.buffer);
          contentType = "audio/mp4";
          ext = "m4a";
        } catch (err) {
          console.error("Recording conversion failed, keeping original:", err.message);
        }
      }
      const key = `recordings/${req.userId}/${randomUUID()}.${ext}`;

      await r2.send(
        new PutObjectCommand({
          Bucket: process.env.R2_BUCKET_NAME,
          Key: key,
          Body: body,
          ContentType: contentType,
        }),
      );

      // R2_PUBLIC_URL is your bucket's public base URL — either the
      // r2.dev subdomain Cloudflare gives you, or a custom domain
      // you've connected to the bucket. Set this in your .env.
      const audioUrl = `${process.env.R2_PUBLIC_URL}/${key}`;

      const recording = await Recording.create({
        user: req.userId,
        topic,
        category: category || "",
        feature: ["jar", "yap", "research"].includes(feature) ? feature : "",
        ...(feature === "jar" && (surpriseMe === "true" || surpriseMe === "false")
          ? { surpriseMe: surpriseMe === "true" }
          : {}),
        isWordOfTheDay: isWordOfTheDay === "true",
        level: Number(level),
        durationSeconds: Number(durationSeconds),
        audioUrl,
        reflection: {
          wentWell: wentWell || "",
          improveNextTime: improveNextTime || "",
        },
      });

      const user = await User.findById(req.userId);
      if (!user) {
        return res.status(404).json({ message: "User not found." });
      }

      const zone = await resolveTimeZone(req, user);
      const recordings = await Recording.find({ user: req.userId }).select(
        "createdAt durationSeconds",
      );
      const streak = getStreakStatus(recordings, zone);
      user.currentStreak = streak.current;
      user.longestStreak = streak.longest;
      user.lastPracticeDate = new Date();
      await user.save();

      // Other open tabs/devices update their streak straight away.
      emitToUser(req.userId, "streak:status", streak);

      // Round 38 (Sheriff): first practice, streak, milestone and practice
      // time notifications.
      require("../services/autoPush")
        .afterPractice(req.userId, recordings, zone)
        .catch((err) => console.error("Practice notifications failed:", err.message));

      res.status(201).json({
        recording,
        streak: {
          current: streak.current,
          longest: user.longestStreak,
        },
      });
    } catch (err) {
      console.error("Failed to save recording:", err);
      res.status(500).json({ message: "Failed to save recording." });
    }
  },
);

// GET /api/practice/leaderboard
// Ranks all users with saved recordings by current streak, sessions, and
// total recorded speaking time (highest first; shown as hours, minutes, seconds).
// The leaderboard reads every recording, so it is worked out at most once
// every LEADERBOARD_TTL_MS and shared by everyone in between (it is loaded on
// every Home visit). Same answer for every member.
const LEADERBOARD_TTL_MS = 5 * 60 * 1000;
// Round 46: one cache per period. "all" is the Home leaderboard; the Club
// leaderboard also has "week" (from Monday) and "month" (from the 1st),
// ranked the same way but counting only practice in that period. Days are
// UTC, as on Home.
const leaderboardCaches = {};

function periodStart(range) {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (range === "week") start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  else if (range === "month") start.setUTCDate(1);
  else return null;
  return start;
}

async function getLeaderboard(range = "all") {
  const key = ["week", "month"].includes(range) ? range : "all";
  const cache = (leaderboardCaches[key] ||= { at: 0, data: null, full: null, pending: null });
  if (cache.data && Date.now() - cache.at < LEADERBOARD_TTL_MS) return cache;
  if (!cache.pending) {
    cache.pending = buildLeaderboard(periodStart(key))
      .then(({ data, full }) => {
        Object.assign(cache, { at: Date.now(), data, full, pending: null });
        return cache;
      })
      .catch((err) => {
        cache.pending = null;
        throw err;
      });
  }
  try {
    return await cache.pending;
  } catch (err) {
    if (cache.data) return cache;
    throw err;
  }
}

router.get("/leaderboard", authMiddleware, async (_req, res) => {
  try {
    res.json((await getLeaderboard()).data);
  } catch (err) {
    console.error("Failed to fetch leaderboard:", err);
    res.status(500).json({ message: "Failed to fetch leaderboard." });
  }
});

async function buildLeaderboard(since = null) {
  {
    const statsByUser = await Recording.aggregate([
      ...(since ? [{ $match: { createdAt: { $gte: since } } }] : []),
      {
        $group: {
          _id: {
            user: "$user",
            day: {
              $dateToString: {
                format: "%Y-%m-%d",
                date: "$createdAt",
                timezone: "UTC",
              },
            },
          },
          sessions: { $sum: 1 },
          speakingTimeSeconds: { $sum: "$durationSeconds" },
          lastActive: { $max: "$createdAt" },
        },
      },
      {
        $group: {
          _id: "$_id.user",
          sessions: { $sum: "$sessions" },
          speakingTimeSeconds: { $sum: "$speakingTimeSeconds" },
          practiceDays: { $push: "$_id.day" },
          dailySeconds: {
            $push: { day: "$_id.day", seconds: "$speakingTimeSeconds" },
          },
          lastActive: { $max: "$lastActive" },
        },
      },
    ]);

    const users = await User.find({
      _id: { $in: statsByUser.map((stats) => stats._id) },
    })
      .select("username displayUsername profileImageUrl")
      .lean();
    const usersById = new Map(
      users.map((user) => [
        user._id.toString(),
        {
          username: user.displayUsername || user.username,
          profileImageUrl: user.profileImageUrl,
        },
      ]),
    );

    const entries = statsByUser
      .filter((stats) => usersById.has(stats._id.toString()))
      .map((stats) => {
        // Days were grouped in UTC above, so count them in UTC too.
        const streak = calculateStreak(
          stats.practiceDays.map((day) => ({ createdAt: new Date(day) })),
          new Date(),
          "UTC",
        ).current;
        const user = usersById.get(stats._id.toString());
        // Speaking time of the current streak only: the streak is always the
        // member's most recent run of practice days, so add up the seconds of
        // their latest `streak` practice days.
        const streakSpeakingTimeSeconds = streak
          ? [...stats.dailySeconds]
              .sort((a, b) => (a.day < b.day ? 1 : -1))
              .slice(0, streak)
              .reduce((total, day) => total + (day.seconds || 0), 0)
          : 0;

        return {
          userId: stats._id.toString(),
          username: user.username,
          profileImageUrl: user.profileImageUrl,
          currentStreak: streak,
          sessions: stats.sessions,
          speakingTimeSeconds: stats.speakingTimeSeconds,
          streakSpeakingTimeSeconds,
          lastActive: stats.lastActive,
        };
      });

    // Streak ranking: longest current streak first; ties go to whoever spoke
    // longer during that streak.
    const tieBreak = (metric) =>
      metric === "currentStreak" ? "streakSpeakingTimeSeconds" : null;
    // Only members who have actually practised appear: a streak list entry
    // needs a live streak with speaking time in it (no "0 days, 0 seconds").
    const hasPractised = (entry, metric) =>
      metric === "currentStreak"
        ? entry.currentStreak > 0 && entry.streakSpeakingTimeSeconds > 0
        : entry[metric] > 0 && entry.speakingTimeSeconds > 0;
    const sortedBy = (metric) =>
      entries
        .filter((entry) => hasPractised(entry, metric))
        .sort(
          (left, right) =>
            right[metric] - left[metric] ||
            (tieBreak(metric)
              ? right[tieBreak(metric)] - left[tieBreak(metric)]
              : 0) ||
            left.username.localeCompare(right.username),
        );
    const rankBy = (metric) =>
      sortedBy(metric)
        .slice(0, 5)
        .map((entry) => ({
          userId: entry.userId,
          username: entry.username,
          profileImageUrl: entry.profileImageUrl,
          currentStreak: entry.currentStreak,
          speakingTimeSeconds: entry.speakingTimeSeconds,
          speakingTimeDisplay: formatSpeakingTime(entry.speakingTimeSeconds),
          streakSpeakingTimeSeconds: entry.streakSpeakingTimeSeconds,
          streakSpeakingTimeDisplay: formatSpeakingTime(
            entry.streakSpeakingTimeSeconds,
          ),
          lastActive: entry.lastActive,
          displayValue:
            metric === "currentStreak"
              ? `${entry.currentStreak} day${entry.currentStreak === 1 ? "" : "s"}`
              : metric === "sessions"
                ? `${entry.sessions} session${entry.sessions === 1 ? "" : "s"}`
                : formatSpeakingTime(entry.speakingTimeSeconds),
        }));

    return {
      data: {
        streak: rankBy("currentStreak"),
        sessions: rankBy("sessions"),
        speakingTime: rankBy("speakingTimeSeconds"),
      },
      full: sortedBy("currentStreak"),
    };
  }
}

// GET /api/practice/recent?limit=1
// Powers the "Your Recent Activity" section on Home.
router.get("/recent", authMiddleware, async (req, res) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 5, 20);

    const recordings = await Recording.find({ user: req.userId })
      .sort({ createdAt: -1 })
      .limit(limit);

    res.json(recordings);
  } catch (err) {
    console.error("Failed to fetch recent activity:", err);
    res.status(500).json({ message: "Failed to fetch recent activity." });
  }
});

// GET /api/practice/recordings
// Full recording history for the signed-in user's profile.
router.get("/recordings", authMiddleware, async (req, res) => {
  try {
    const recordings = await Recording.find({ user: req.userId }).sort({
      createdAt: -1,
    });
    res.json(recordings);
  } catch (err) {
    console.error("Failed to fetch recordings:", err);
    res.status(500).json({ message: "Failed to fetch recordings." });
  }
});

// GET /api/practice/streak
// Powers the streak badge and streak cards on Home. Worked out in the
// member's own time zone (sent by the app in the X-Time-Zone header).
// Returns { current, longest, needsPracticeToday, state, restoreDeadline,
// restoreMsLeft, daysSincePractice, lastPracticeDay, today, timeZone }.
// POST /api/practice/recordings/:id/playable
// Older recordings were saved as webm, which iPhone Safari can't play.
// This converts one to .m4a (once), points the recording at the new file
// and returns its URL. Already playable recordings are returned as they are.
const converting = new Map();
router.post("/recordings/:id/playable", authMiddleware, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ message: "Recording not found." });
    }
    const recording = await Recording.findOne({
      _id: req.params.id,
      user: req.userId,
    });
    if (!recording) {
      return res.status(404).json({ message: "Recording not found." });
    }
    if (isPlayableEverywhere("", recording.audioUrl)) {
      return res.json({ audioUrl: recording.audioUrl });
    }

    const id = String(recording._id);
    if (!converting.has(id)) {
      const job = (async () => {
        const oldKey = r2KeyFromUrl(recording.audioUrl);
        const object = await r2.send(
          new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: oldKey }),
        );
        const original = Buffer.from(await object.Body.transformToByteArray());
        const newKey = oldKey.replace(/\.[a-z0-9]+$/i, "") + ".m4a";
        if (isPlayableEverywhere(object.ContentType)) {
          // Saved as mp4 already, just under a .webm name: copy it across.
          await r2.send(
            new PutObjectCommand({
              Bucket: process.env.R2_BUCKET_NAME,
              Key: newKey,
              Body: original,
              ContentType: "audio/mp4",
            }),
          );
        } else {
          const m4a = await toM4a(original);
          await r2.send(
            new PutObjectCommand({
              Bucket: process.env.R2_BUCKET_NAME,
              Key: newKey,
              Body: m4a,
              ContentType: "audio/mp4",
            }),
          );
        }
        const audioUrl = `${process.env.R2_PUBLIC_URL}/${newKey}`;
        await Recording.updateOne({ _id: recording._id }, { $set: { audioUrl } });
        r2.send(
          new DeleteObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: oldKey }),
        ).catch(() => {});
        return audioUrl;
      })().finally(() => converting.delete(id));
      converting.set(id, job);
    }
    const audioUrl = await converting.get(id);
    return res.json({ audioUrl });
  } catch (err) {
    console.error("Make recording playable failed:", err);
    return res
      .status(500)
      .json({ message: "Couldn't prepare this recording to play." });
  }
});

router.get("/streak", authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId).select("timeZone");
    const zone = await resolveTimeZone(req, user);
    const recordings = await Recording.find({ user: req.userId }).select(
      "createdAt",
    );
    res.json(getStreakStatus(recordings, zone));
  } catch (err) {
    console.error("Failed to fetch streak:", err);
    res.status(500).json({ message: "Failed to fetch streak." });
  }
});

// POST /api/practice/recordings/:id/analyze
// Runs Deepgram (transcript + timings) then Gemini (feedback) on a saved
// recording. Paid plans (a verified payment covering today), or Free members
// in their first 3 days (up to 3 a day), unless ANALYZER_FOR_ALL=true (testing).
// Safe to call twice: finished results are returned without re-running.
const analyzeLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20, // analyses per user per hour
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => String(req.userId),
  message: { message: "Too many analyses. Please try again later." },
});

const MIN_WORDS_TO_ANALYZE = 10;

function r2KeyFromUrl(audioUrl) {
  const base = `${process.env.R2_PUBLIC_URL}/`;
  if (audioUrl.startsWith(base))
    return decodeURIComponent(audioUrl.slice(base.length));
  return decodeURIComponent(new URL(audioUrl).pathname.replace(/^\//, ""));
}

// AI feedback sessions finished today, in the member's own calendar day.
// With `excludeId`, analyses still running on other recordings count too, so
// tapping "Get feedback" on several recordings at once can't pass the cap.
async function aiUsedToday(req, user, excludeId = null) {
  const zone = await resolveTimeZone(req, user);
  const today = localDayNumber(new Date(), zone);
  const dayStart = new Date(localDayStart(today, zone));
  const done = await Recording.countDocuments({
    user: user._id,
    analysisStatus: "done",
    analyzedAt: { $gte: dayStart },
  });
  const running = excludeId
    ? await Recording.countDocuments({
        user: user._id,
        _id: { $ne: excludeId },
        analysisStatus: "processing",
        updatedAt: { $gte: new Date(Date.now() - 3 * 60 * 1000) },
      })
    : 0;
  const used = done + running;
  return { used, resetsAt: new Date(localDayStart(today + 1, zone)) };
}

// GET /api/practice/ai-allowance
// What the Solo tab shows next to "Your level":
//   state "paid"   -> a paid plan (limit null = unlimited)
//   state "trial"  -> free member inside the 3-day trial
//   state "locked" -> free member whose trial has ended (no AI feedback)
router.get("/ai-allowance", authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId).select(
      "plan planExpiresAt planStartedAt teamPlan teamPlanExpiresAt createdAt timeZone trialByChoice aiTrialStartedAt",
    );
    if (!user) return res.status(404).json({ message: "User not found." });

    const now = new Date();
    // Credits (Dec 2026): no daily count, the balance is the limit.
    const creditState = await credits.stateFor(req.userId);
    if (creditState?.summary?.inUse) {
      return res.json({ state: "credits", credits: creditState.summary });
    }
    const planId = planIdOf(user, now);
    const paid = planId !== "free";
    const onTrial = !paid && isOnAiTrial(user, now);
    const limit = aiDailyLimit(user, now);
    const { used, resetsAt } =
      paid || onTrial ? await aiUsedToday(req, user) : { used: 0, resetsAt: null };
    const trialEnds = paid ? null : aiTrialEndsAt(user);

    res.json({
      state: paid ? "paid" : onTrial ? "trial" : "locked",
      planId,
      limit,
      used,
      left: limit === null ? null : Math.max(0, limit - used),
      resetsAt,
      trialEndsAt: trialEnds,
      trialDaysLeft: onTrial
        ? Math.max(1, Math.ceil((trialEnds.getTime() - now.getTime()) / 86400000))
        : 0,
      // Round 14: free member who can still choose to start the free trial.
      trialAvailable: !paid && canStartAiTrial(user),
    });
  } catch (err) {
    console.error("AI allowance failed:", err.message);
    res.status(500).json({ message: "Couldn't load your AI feedback allowance." });
  }
});

router.post(
  "/recordings/:id/analyze",
  authMiddleware,
  analyzeLimiter,
  async (req, res) => {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid recording id." });
    }

    let recording;
    try {
      // Only the owner can analyze their own recording.
      recording = await Recording.findOne({ _id: id, user: req.userId });
      if (!recording) {
        return res.status(404).json({ message: "Recording not found." });
      }

      const user = await User.findById(req.userId).select(
        "plan planExpiresAt planStartedAt teamPlan teamPlanExpiresAt createdAt timeZone trialByChoice aiTrialStartedAt",
      );

      // Finished results can always be read again.
      if (recording.analysisStatus === "done" && recording.analysis) {
        return res.json({
          transcript: recording.transcript,
          metrics: recording.metrics,
          analysis: recording.analysis,
        });
      }

      const testingForAll = process.env.ANALYZER_FOR_ALL === "true";
      // Credits (Dec 2026): members using credits pay 39 credits a minute,
      // by the second, and have no daily limit. Charged once the feedback
      // is ready.
      const creditState = await credits.stateFor(req.userId);
      const usesCredits = Boolean(creditState?.summary?.inUse);
      const creditCost = usesCredits ? aiCostOf(Math.min(Number(recording.durationSeconds) || 0, MAX_SPEAK_SECONDS)) : 0;
      if (usesCredits && credits.spendable(creditState, "ai") < creditCost) {
        return res.status(402).json({
          code: "NO_CREDITS",
          message: "You don't have enough credits for AI feedback.",
          credits: creditState.summary,
        });
      }
      if (!usesCredits && !testingForAll && !(user && canUseAiFeedback(user))) {
        return res.status(403).json({
          code: "UPGRADE_REQUIRED",
          message:
            "Your free AI feedback trial has ended. Upgrade to Loquiex Bloom or higher to get AI feedback.",
        });
      }

      // Daily allowance (the member's own calendar day): the free trial
      // gets Bloom's cap (round 18), or the paid plan's cap (Bloom 5, Flourish 12, Infinity none).
      const dailyLimit = usesCredits ? null : aiDailyLimit(user);
      let usedBefore = null;
      if (!testingForAll && dailyLimit !== null) {
        const { used } = await aiUsedToday(req, user, recording._id);
        usedBefore = used;
        if (used >= dailyLimit) {
          // Round 18: the trial is Bloom, so it gets Bloom's daily message.
          if (!isPaid(user) && !isOnAiTrial(user)) {
            return res.status(403).json({
              code: "UPGRADE_REQUIRED",
              reason: "TRIAL_DAILY_LIMIT",
              message: `You've used today's ${dailyLimit} free AI feedback sessions. Come back tomorrow, or get Bloom for 5 a day.`,
            });
          }
          return res.status(429).json({
            code: "DAILY_LIMIT",
            message: `You've used today's ${dailyLimit} AI feedback sessions. Your recording is saved, and you can get feedback on it tomorrow from Profile.`,
          });
        }
      }

      const STALE_MS = 3 * 60 * 1000;
      if (
        recording.analysisStatus === "processing" &&
        Date.now() - new Date(recording.updatedAt).getTime() < STALE_MS
      ) {
        return res
          .status(409)
          .json({ message: "Analysis already in progress." });
      }

      recording.analysisStatus = "processing";
      recording.analysisError = "";
      await recording.save();

      // 1) Get the audio back from R2
      const object = await r2.send(
        new GetObjectCommand({
          Bucket: process.env.R2_BUCKET_NAME,
          Key: r2KeyFromUrl(recording.audioUrl),
        }),
      );
      const audio = Buffer.from(await object.Body.transformToByteArray());

      // 2) Transcribe + measure
      const { transcript, words } = await transcribeAudio(
        audio,
        object.ContentType || "audio/webm",
      );
      const metrics = computeMetrics(words);

      if (metrics.wordCount < MIN_WORDS_TO_ANALYZE) {
        recording.analysisStatus = "failed";
        recording.analysisError = "too_short";
        recording.transcript = transcript;
        recording.metrics = metrics;
        await recording.save();
        return res.status(422).json({
          code: "TOO_SHORT",
          message:
            "We couldn't hear enough speech to give feedback. Try again a little closer to your mic.",
        });
      }

      // 3) AI feedback (text only)
      const analysis = await analyzeSpeech({
        transcript,
        topic: recording.topic,
        category: recording.category,
        level: recording.level,
        metrics,
      });

      recording.transcript = transcript;
      recording.metrics = metrics;
      recording.analysis = analysis;
      recording.analysisStatus = "done";
      recording.analyzedAt = new Date();
      await recording.save();

      let creditsAfter = null;
      // The time the app reported, or the last word heard if that's later.
      const heardSeconds = Math.ceil(Number(words?.[words.length - 1]?.end) || 0);
      const finalCost = usesCredits
        ? Math.max(creditCost, aiCostOf(Math.min(heardSeconds, MAX_SPEAK_SECONDS)))
        : 0;
      if (usesCredits && finalCost > 0) {
        const paid = await credits.charge(req.userId, finalCost, "ai", { partial: true });
        creditsAfter = paid.summary;
        if (!paid.ok) console.warn(`AI feedback ${recording._id}: charged ${paid.taken} of ${finalCost} credits.`);
      }

      // Round 38 (Sheriff): "That's all your AI feedback for today."
      if (usedBefore !== null && usedBefore + 1 >= dailyLimit) {
        require("../services/autoPush")
          .aiLimitReached(user._id)
          .catch((err) => console.error("AI limit notification failed:", err.message));
      }

      res.json({ transcript, metrics, analysis, ...(creditsAfter ? { credits: creditsAfter } : {}) });
    } catch (err) {
      // Log the reason, but never the transcript or audio.
      console.error("Analysis failed:", err.message);
      if (recording) {
        recording.analysisStatus = "failed";
        recording.analysisError = String(err.message).slice(0, 200);
        await recording.save().catch(() => {});
      }
      if (isBusy(err)) {
        return res.status(503).json({
          code: "AI_BUSY",
          message:
            "Our AI coach is very busy right now. Your recording is saved, so please try again in a minute.",
        });
      }
      res.status(502).json({
        message:
          "We couldn't analyse this recording right now. Please try again.",
      });
    }
  },
);

// Hours, minutes and seconds, e.g. "1h 04m 09s", "12m 30s", "45s".
function formatSpeakingTime(totalSeconds) {
  const total = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (n) => String(n).padStart(2, "0");

  if (hours > 0) return `${hours}h ${pad(minutes)}m ${pad(seconds)}s`;
  if (minutes > 0) return `${minutes}m ${pad(seconds)}s`;
  return `${seconds}s`;
}

module.exports = router;
module.exports.getLeaderboard = getLeaderboard;
