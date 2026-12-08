// Round 43 (Sheriff): Admin > Club.
// - Testers: the only emails that see the real Club until launch.
// - Open the Club to everyone: the launch-day switch.
// - Challenges for the Accountability tab.
// - Updates (shown at the top of the Community Feed).
// - Posts: remove any post that breaks the community rules.
const express = require("express");
const multer = require("multer");
const { randomUUID } = require("crypto");
const { PutObjectCommand } = require("@aws-sdk/client-s3");
const r2 = require("../config/r2");
const ClubPost = require("../MODELS/ClubPost");
const ClubMember = require("../MODELS/ClubMember");
const ClubChallenge = require("../MODELS/ClubChallenge");
const ClubCheckIn = require("../MODELS/ClubCheckIn");
const ClubComment = require("../MODELS/ClubComment");
const access = require("../services/clubAccess");
const founderSettings = require("../services/clubFounder");
const notify = require("../services/clubNotify");
const { dayKey, challengeView, isValidDay } = require("../services/clubChallenge");

const router = express.Router();
router.use(require("../middleware/adminAuth"));

const photoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const IMAGE_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

const validId = (id) => /^[a-f0-9]{24}$/i.test(String(id || ""));

// ---------- access ----------

router.get("/settings", async (_req, res) => {
  try {
    const [settings, members] = await Promise.all([access.getSettings(), ClubMember.countDocuments()]);
    res.json({ ...settings, members });
  } catch (error) {
    console.error("Admin club settings failed:", error);
    res.status(500).json({ message: "Could not load Club settings." });
  }
});

router.post("/testers", async (req, res) => {
  try {
    res.json(await access.addTester(req.body?.email));
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ message: error.message });
    console.error("Admin club add tester failed:", error);
    res.status(500).json({ message: "Could not add the email." });
  }
});

router.delete("/testers", async (req, res) => {
  try {
    res.json(await access.removeTester(req.body?.email));
  } catch (error) {
    console.error("Admin club remove tester failed:", error);
    res.status(500).json({ message: "Could not remove the email." });
  }
});

router.put("/open", async (req, res) => {
  try {
    res.json(await access.setOpenToAll(req.body?.openToAll === true));
  } catch (error) {
    console.error("Admin club switch failed:", error);
    res.status(500).json({ message: "Could not save." });
  }
});

// ---------- challenges ----------

router.get("/challenges", async (_req, res) => {
  try {
    const today = dayKey();
    const list = await ClubChallenge.find().sort({ startDate: -1, createdAt: -1 }).lean();
    const counts = await ClubCheckIn.aggregate([
      { $group: { _id: { c: "$challenge", u: "$user" } } },
      { $group: { _id: "$_id.c", people: { $sum: 1 } } },
    ]);
    const byId = new Map(counts.map((c) => [String(c._id), c.people]));
    res.json({
      challenges: list.map((c) => ({ ...challengeView(c, today), committed: byId.get(String(c._id)) || 0 })),
    });
  } catch (error) {
    console.error("Admin club challenges failed:", error);
    res.status(500).json({ message: "Could not load challenges." });
  }
});

router.post("/challenges", async (req, res) => {
  try {
    const title = String(req.body?.title || "").trim();
    const startDate = String(req.body?.startDate || "").trim();
    const totalDays = Number(req.body?.totalDays);
    if (!title || title.length > 120) return res.status(400).json({ message: "Enter a title (up to 120 characters)." });
    if (!isValidDay(startDate)) return res.status(400).json({ message: "Choose a start date." });
    if (!Number.isInteger(totalDays) || totalDays < 1 || totalDays > 366) {
      return res.status(400).json({ message: "Total days must be between 1 and 366." });
    }
    const challenge = await ClubChallenge.create({ title, startDate, totalDays });
    res.status(201).json({ challenge: { ...challengeView(challenge), committed: 0 } });
  } catch (error) {
    console.error("Admin club challenge create failed:", error);
    res.status(500).json({ message: "Could not create the challenge." });
  }
});

router.delete("/challenges/:id", async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ message: "Challenge not found." });
  try {
    await ClubChallenge.deleteOne({ _id: req.params.id });
    await ClubCheckIn.deleteMany({ challenge: req.params.id });
    res.json({ deleted: true });
  } catch (error) {
    console.error("Admin club challenge delete failed:", error);
    res.status(500).json({ message: "Could not delete the challenge." });
  }
});

// ---------- founder (Round 44) ----------
// One saved profile picture, shown on every update and on the founder's
// comments and replies, plus the founder's account email.

router.get("/founder", async (_req, res) => {
  try {
    res.json(await founderSettings.getFounder());
  } catch (error) {
    console.error("Admin club founder failed:", error);
    res.status(500).json({ message: "Could not load the founder settings." });
  }
});

router.put("/founder/email", async (req, res) => {
  try {
    res.json(await founderSettings.setFounderEmail(req.body?.email));
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ message: error.message });
    console.error("Admin club founder email failed:", error);
    res.status(500).json({ message: "Could not save the email." });
  }
});

router.post(
  "/founder/photo",
  (req, res, next) => {
    photoUpload.single("photo")(req, res, (error) => {
      if (!error) return next();
      if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({ message: "The photo must be smaller than 5 MB." });
      }
      return res.status(400).json({ message: "Could not read the photo." });
    });
  },
  async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ message: "Choose a photo." });
      const ext = IMAGE_TYPES[req.file.mimetype];
      if (!ext) return res.status(400).json({ message: "The photo must be JPG, PNG or WebP." });
      const key = `club/founder/${randomUUID()}.${ext}`;
      await r2.send(
        new PutObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key, Body: req.file.buffer, ContentType: req.file.mimetype }),
      );
      res.json(await founderSettings.setFounderPhoto(`${process.env.R2_PUBLIC_URL}/${key}`));
    } catch (error) {
      console.error("Admin club founder photo failed:", error);
      res.status(500).json({ message: "Could not save the photo." });
    }
  },
);

router.delete("/founder/photo", async (_req, res) => {
  try {
    res.json(await founderSettings.setFounderPhoto(""));
  } catch (error) {
    console.error("Admin club founder photo remove failed:", error);
    res.status(500).json({ message: "Could not remove the photo." });
  }
});

// ---------- updates ----------

router.get("/updates", async (_req, res) => {
  try {
    const list = await ClubPost.find({ kind: "update", removedAt: null }).sort({ createdAt: -1 }).limit(50).lean();
    res.json({
      updates: list.map((u) => ({
        id: String(u._id),
        title: u.title,
        text: u.text,
        authorName: u.authorName,
        authorRole: u.authorRole,
        authorPhotoUrl: u.authorPhotoUrl,
        important: Boolean(u.important),
        createdAt: u.createdAt,
        reactions: (u.reactions || []).length,
        comments: u.commentsCount || 0,
      })),
    });
  } catch (error) {
    console.error("Admin club updates failed:", error);
    res.status(500).json({ message: "Could not load updates." });
  }
});

router.post(
  "/updates",
  (req, res, next) => {
    photoUpload.single("photo")(req, res, (error) => {
      if (!error) return next();
      if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({ message: "The photo must be smaller than 5 MB." });
      }
      return res.status(400).json({ message: "Could not read the photo." });
    });
  },
  async (req, res) => {
    try {
      const title = String(req.body?.title || "").trim();
      const text = String(req.body?.text || "").trim();
      const authorName = String(req.body?.authorName || "").trim();
      const authorRole = String(req.body?.authorRole || "").trim();
      if (!authorName) return res.status(400).json({ message: "Enter the name." });
      if (!title) return res.status(400).json({ message: "Enter a title." });
      if (!text || text.length > 2000) return res.status(400).json({ message: "Enter the update (up to 2,000 characters)." });
      let authorPhotoUrl = String(req.body?.authorPhotoUrl || "").trim();
      if (!/^https:\/\//.test(authorPhotoUrl)) authorPhotoUrl = "";
      if (req.file) {
        const ext = IMAGE_TYPES[req.file.mimetype];
        if (!ext) return res.status(400).json({ message: "The photo must be JPG, PNG or WebP." });
        const key = `club/updates/${randomUUID()}.${ext}`;
        await r2.send(
          new PutObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key, Body: req.file.buffer, ContentType: req.file.mimetype }),
        );
        authorPhotoUrl = `${process.env.R2_PUBLIC_URL}/${key}`;
      }
      const post = await ClubPost.create({
        kind: "update",
        title: title.slice(0, 160),
        text,
        authorName: authorName.slice(0, 60),
        authorRole: authorRole.slice(0, 80),
        authorPhotoUrl,
        important: req.body?.kind === "important",
      });
      // Round 45: tell members (Club Notifications page + phone).
      const founder = await founderSettings.getFounder();
      notify.update(post, post.important ? "important" : "announcement", founder.photoUrl || authorPhotoUrl);
      res.status(201).json({ id: String(post._id) });
    } catch (error) {
      console.error("Admin club update create failed:", error);
      res.status(500).json({ message: "Could not post the update." });
    }
  },
);

// ---------- posts (moderation) ----------

router.get("/posts", async (_req, res) => {
  try {
    const list = await ClubPost.find({ removedAt: null, kind: { $ne: "update" } })
      .sort({ createdAt: -1 })
      .limit(200)
      .populate("user", "fullName email")
      .lean();
    const rows = list.map((p) => ({
      id: String(p._id),
      kind: p.kind,
      text: p.text,
      code: p.code,
      createdAt: p.createdAt,
      name: p.user?.fullName || "",
      email: p.user?.email || "",
      reports: (p.reports || []).length,
    }));
    rows.sort((a, b) => b.reports - a.reports || new Date(b.createdAt) - new Date(a.createdAt));
    res.json({ posts: rows });
  } catch (error) {
    console.error("Admin club posts failed:", error);
    res.status(500).json({ message: "Could not load posts." });
  }
});

// Removes a post or an update (hidden everywhere, comments deleted).
router.delete("/posts/:id", async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ message: "Post not found." });
  try {
    const result = await ClubPost.updateOne({ _id: req.params.id, removedAt: null }, { $set: { removedAt: new Date() } });
    if (!result.matchedCount) return res.status(404).json({ message: "Post not found." });
    await ClubComment.deleteMany({ post: req.params.id });
    await require("../MODELS/ClubNotification").deleteMany({ post: req.params.id });
    res.json({ removed: true });
  } catch (error) {
    console.error("Admin club post remove failed:", error);
    res.status(500).json({ message: "Could not remove the post." });
  }
});

module.exports = router;
