// Round 43 (Sheriff): the Loquiex Club API.
// Every request is checked: signed in (auth), then allowed to use the Club
// (tester email or Club opened to everyone in Admin > Club). Anyone else gets
// 403 CLUB_CLOSED, so the Club can't leak even if the app shows it by mistake.
const express = require("express");
const multer = require("multer");
const rateLimit = require("express-rate-limit");
const { randomUUID } = require("crypto");
const { PutObjectCommand } = require("@aws-sdk/client-s3");
const r2 = require("../config/r2");
const auth = require("../middleware/auth");
const User = require("../MODELS/User");
const ClubMember = require("../MODELS/ClubMember");
const ClubPost = require("../MODELS/ClubPost");
const ClubComment = require("../MODELS/ClubComment");
const ClubChallenge = require("../MODELS/ClubChallenge");
const ClubCheckIn = require("../MODELS/ClubCheckIn");
const { canUseClub } = require("../services/clubAccess");
const { releaseAt } = require("../services/correctionsRelease");
const { dayKey, dayNumber, challengeView } = require("../services/clubChallenge");
const { getFounder, FOUNDER_TAG } = require("../services/clubFounder");
const ClubNotification = require("../MODELS/ClubNotification");
const notify = require("../services/clubNotify");

const router = express.Router();

const POST_LIMITS = { win: 280, discussion: 280, partner: 100 };
const COMMENT_LIMIT = 500;
const IMAGE_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif" };

const evidenceUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });

const writeLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 60,
  keyGenerator: (req) => String(req.userId),
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "You're posting a lot. Please try again later." },
});

router.use(auth);

// Does this member see the real Club? The app asks this first; the answer is
// only for display. Every other route below checks again on its own.
router.get("/access", async (req, res) => {
  try {
    res.json({
      open: await canUseClub(req.userId),
      releaseAt: releaseAt().toISOString(),
    });
  } catch (error) {
    console.error("Club access check failed:", error);
    res.json({ open: false });
  }
});

router.use(async (req, res, next) => {
  try {
    if (await canUseClub(req.userId)) return next();
    return res.status(403).json({ code: "CLUB_CLOSED", message: "The Loquiex Club is not open yet." });
  } catch (error) {
    console.error("Club access check failed:", error);
    return res.status(503).json({ message: "Please try again in a moment." });
  }
});

// ---------- helpers ----------

function firstNameOf(user) {
  const first = String(user?.firstName || "").trim() || String(user?.fullName || "").trim().split(/\s+/)[0] || "";
  const name = first || String(user?.displayUsername || user?.username || "Member");
  return name.charAt(0).toUpperCase() + name.slice(1);
}

const USER_FIELDS = "firstName fullName displayUsername username profileImageUrl";

function personView(user) {
  const name = firstNameOf(user);
  return { name, initial: name.charAt(0).toUpperCase(), photo: user?.profileImageUrl || "" };
}

// Round 44: updates show the founder picture saved in Admin > Club.
const REACTION_TYPES = ["like", "celebrate", "support"];

// Round 48 fix (Sheriff): how many of each reaction, so the post shows
// the icons people actually used (like WhatsApp).
function reactionCounts(post) {
  const counts = { like: 0, celebrate: 0, support: 0 };
  for (const id of post.reactions || []) counts[reactionTypeOf(post, id)] += 1;
  return counts;
}

function reactionTypeOf(post, userId) {
  const types = post.reactionTypes || {};
  const t = types instanceof Map ? types.get(String(userId)) : types[String(userId)];
  return REACTION_TYPES.includes(t) ? t : "like";
}

function postView(post, viewerId, founder) {
  const viewer = String(viewerId);
  const author =
    post.kind === "update"
      ? {
          name: post.authorName || "Loquiex",
          initial: (post.authorName || "L").charAt(0).toUpperCase(),
          photo: founder?.photoUrl || post.authorPhotoUrl || "",
        }
      : personView(post.user);
  return {
    id: String(post._id),
    kind: post.kind,
    text: post.text,
    code: post.code || "",
    title: post.title || "",
    authorRole: post.authorRole || "",
    author,
    createdAt: post.createdAt,
    reactions: (post.reactions || []).length,
    reacted: (post.reactions || []).some((id) => String(id) === viewer),
    myReaction: (post.reactions || []).some((id) => String(id) === viewer)
      ? reactionTypeOf(post, viewer)
      : null,
    reactionCounts: reactionCounts(post),
    comments: post.commentsCount || 0,
    mine: post.user && String(post.user._id || post.user) === viewer,
  };
}

async function isMember(userId) {
  return Boolean(await ClubMember.exists({ user: userId }));
}

async function requireMember(req, res, next) {
  try {
    if (await isMember(req.userId)) return next();
    return res.status(403).json({ code: "CLUB_JOIN", message: "Join Loquiex Club first." });
  } catch (error) {
    console.error("Club member check failed:", error);
    return res.status(503).json({ message: "Please try again in a moment." });
  }
}

// ---------- home: join state, member count, latest update ----------

router.get("/home", async (req, res) => {
  try {
    const [joined, memberCount, recent, update, founder] = await Promise.all([
      isMember(req.userId),
      ClubMember.countDocuments(),
      ClubMember.find().sort({ createdAt: -1 }).limit(12).populate("user", USER_FIELDS).lean(),
      ClubPost.findOne({ kind: "update", removedAt: null }).sort({ createdAt: -1 }).lean(),
      getFounder(),
    ]);
    const preview = recent.filter((m) => m.user).slice(0, 3).map((m) => personView(m.user));
    res.json({
      joined,
      memberCount,
      preview,
      update: update ? postView(update, req.userId, founder) : null,
    });
  } catch (error) {
    console.error("Club home failed:", error);
    res.status(500).json({ message: "Could not load the Club." });
  }
});

router.post("/join", async (req, res) => {
  try {
    await ClubMember.updateOne({ user: req.userId }, { $setOnInsert: { user: req.userId } }, { upsert: true });
    res.json({ joined: true, memberCount: await ClubMember.countDocuments() });
  } catch (error) {
    if (error.code === 11000) return res.json({ joined: true, memberCount: await ClubMember.countDocuments() });
    console.error("Club join failed:", error);
    res.status(500).json({ message: "Could not join the Club. Please try again." });
  }
});

// Everything below is for members only.
router.use(requireMember);

// ---------- feed ----------

const FEED_KINDS = { all: ["win", "discussion", "partner"], win: ["win"], discussion: ["discussion"], partner: ["partner"] };

router.get("/posts", async (req, res) => {
  try {
    const kinds = FEED_KINDS[req.query.kind] || FEED_KINDS.all;
    const filter = { removedAt: null, kind: { $in: kinds } };
    const before = req.query.before ? new Date(req.query.before) : null;
    if (before && !Number.isNaN(before.getTime())) filter.createdAt = { $lt: before };
    const posts = await ClubPost.find(filter).sort({ createdAt: -1 }).limit(20).populate("user", USER_FIELDS).lean();
    res.json({ posts: posts.filter((p) => p.user).map((p) => postView(p, req.userId)), more: posts.length === 20 });
  } catch (error) {
    console.error("Club feed failed:", error);
    res.status(500).json({ message: "Could not load posts." });
  }
});

router.post("/posts", writeLimiter, async (req, res) => {
  try {
    const kind = String(req.body?.kind || "");
    if (!POST_LIMITS[kind]) return res.status(400).json({ message: "Unknown post type." });
    const text = String(req.body?.text || "").trim();
    if (!text) return res.status(400).json({ message: "Write something first." });
    if (text.length > POST_LIMITS[kind]) {
      return res.status(400).json({ message: `Keep it under ${POST_LIMITS[kind]} characters.` });
    }
    let code = "";
    if (kind === "partner") {
      code = String(req.body?.code || "").trim().toUpperCase().replace(/\s+/g, "").slice(0, 20);
      if (!code) return res.status(400).json({ message: "Enter your Group Practice code." });
    }
    const post = await ClubPost.create({ user: req.userId, kind, text, code });
    const full = await ClubPost.findById(post._id).populate("user", USER_FIELDS).lean();
    if (full?.user) notify.newPost(full, full.user);
    res.status(201).json({ post: postView(full, req.userId) });
  } catch (error) {
    console.error("Club post failed:", error);
    res.status(500).json({ message: "Could not publish. Please try again." });
  }
});

function validId(id) {
  return /^[a-f0-9]{24}$/i.test(String(id || ""));
}

router.delete("/posts/:id", async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ message: "Post not found." });
  try {
    const result = await ClubPost.updateOne(
      { _id: req.params.id, user: req.userId, removedAt: null },
      { $set: { removedAt: new Date() } },
    );
    if (!result.matchedCount) return res.status(404).json({ message: "Post not found." });
    await ClubNotification.deleteMany({ post: req.params.id });
    res.json({ removed: true });
  } catch (error) {
    console.error("Club post delete failed:", error);
    res.status(500).json({ message: "Could not delete the post." });
  }
});

router.post("/posts/:id/report", writeLimiter, async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ message: "Post not found." });
  try {
    const post = await ClubPost.findOne({ _id: req.params.id, removedAt: null }).select("reports").lean();
    if (!post) return res.status(404).json({ message: "Post not found." });
    if (!(post.reports || []).some((r) => String(r.user) === String(req.userId))) {
      await ClubPost.updateOne({ _id: post._id }, { $push: { reports: { user: req.userId, at: new Date() } } });
    }
    res.json({ reported: true });
  } catch (error) {
    console.error("Club report failed:", error);
    res.status(500).json({ message: "Could not report the post." });
  }
});

// Round 48 (Sheriff): three reactions, like WhatsApp. Each member has one
// reaction per post; picking the same one again takes it off.
router.post("/posts/:id/react", async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ message: "Post not found." });
  try {
    const post = await ClubPost.findOne({ _id: req.params.id, removedAt: null })
      .select("reactions reactionTypes user text")
      .lean();
    if (!post) return res.status(404).json({ message: "Post not found." });
    const uid = String(req.userId);
    const has = (post.reactions || []).some((id) => String(id) === uid);
    const current = has ? reactionTypeOf(post, uid) : null;
    const asked = REACTION_TYPES.includes(req.body?.type) ? req.body.type : null;
    // No type (older app): tap toggles Like as before.
    const next = asked ? (current === asked ? null : asked) : has ? null : "like";
    const typeKey = `reactionTypes.${uid}`;
    const change = next
      ? {
          $addToSet: { reactions: req.userId },
          ...(next === "like" ? { $unset: { [typeKey]: "" } } : { $set: { [typeKey]: next } }),
        }
      : { $pull: { reactions: req.userId }, $unset: { [typeKey]: "" } };
    const updated = await ClubPost.findByIdAndUpdate(post._id, change, { new: true })
      .select("reactions reactionTypes")
      .lean();
    if (!has && next && post.user) {
      const liker = await User.findById(req.userId).select(USER_FIELDS).lean();
      if (liker) notify.liked(post, liker);
    }
    res.json({
      reacted: Boolean(next),
      myReaction: next,
      reactions: (updated?.reactions || []).length,
      reactionCounts: updated ? reactionCounts(updated) : { like: 0, celebrate: 0, support: 0 },
    });
  } catch (error) {
    console.error("Club reaction failed:", error);
    res.status(500).json({ message: "Could not save your reaction." });
  }
});

// Round 44: one post, for the Post conversation page.
router.get("/posts/:id", async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ message: "Post not found." });
  try {
    const [post, founder] = await Promise.all([
      ClubPost.findOne({ _id: req.params.id, removedAt: null }).populate("user", USER_FIELDS).lean(),
      getFounder(),
    ]);
    if (!post || (post.kind !== "update" && !post.user)) return res.status(404).json({ message: "Post not found." });
    res.json({ post: postView(post, req.userId, founder) });
  } catch (error) {
    console.error("Club post failed:", error);
    res.status(500).json({ message: "Could not load the post." });
  }
});

// Round 44: comments show the founder picture and tag for the founder's
// account, and "Author" for the person who wrote the post.
function commentView(comment, viewerId, founder, postAuthorId) {
  const user = comment.user;
  const author = personView(user);
  const isFounder = Boolean(founder.email) && String(user?.email || "").toLowerCase() === founder.email;
  if (isFounder && founder.photoUrl) author.photo = founder.photoUrl;
  let tag = "";
  if (isFounder) tag = FOUNDER_TAG;
  else if (postAuthorId && String(user?._id) === String(postAuthorId)) tag = "Author";
  const viewer = String(viewerId);
  return {
    id: String(comment._id),
    parent: comment.parent ? String(comment.parent) : null,
    text: comment.text,
    createdAt: comment.createdAt,
    author,
    tag,
    likes: (comment.likes || []).length,
    liked: (comment.likes || []).some((id) => String(id) === viewer),
  };
}

const COMMENT_USER_FIELDS = `${USER_FIELDS} email`;

router.get("/posts/:id/comments", async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ message: "Post not found." });
  try {
    const [post, comments, founder] = await Promise.all([
      ClubPost.findById(req.params.id).select("user").lean(),
      ClubComment.find({ post: req.params.id }).sort({ createdAt: 1 }).limit(500).populate("user", COMMENT_USER_FIELDS).lean(),
      getFounder(),
    ]);
    res.json({
      comments: comments.filter((c) => c.user).map((c) => commentView(c, req.userId, founder, post?.user)),
    });
  } catch (error) {
    console.error("Club comments failed:", error);
    res.status(500).json({ message: "Could not load comments." });
  }
});

router.post("/posts/:id/comments", writeLimiter, async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ message: "Post not found." });
  try {
    const text = String(req.body?.text || "").trim();
    if (!text) return res.status(400).json({ message: "Write a comment first." });
    if (text.length > COMMENT_LIMIT) return res.status(400).json({ message: `Keep it under ${COMMENT_LIMIT} characters.` });
    const post = await ClubPost.findOne({ _id: req.params.id, removedAt: null }).select("_id user text").lean();
    if (!post) return res.status(404).json({ message: "Post not found." });
    // A reply always hangs under the top comment (one level, as in Sheriff's design).
    let parent = null;
    if (req.body?.parent) {
      if (!validId(req.body.parent)) return res.status(404).json({ message: "Comment not found." });
      const target = await ClubComment.findOne({ _id: req.body.parent, post: post._id }).select("_id parent").lean();
      if (!target) return res.status(404).json({ message: "Comment not found." });
      parent = target.parent || target._id;
    }
    const comment = await ClubComment.create({ post: post._id, user: req.userId, parent, text });
    const [updated, full, founder] = await Promise.all([
      ClubPost.findByIdAndUpdate(post._id, { $inc: { commentsCount: 1 } }, { new: true }).select("commentsCount").lean(),
      ClubComment.findById(comment._id).populate("user", COMMENT_USER_FIELDS).lean(),
      getFounder(),
    ]);
    if (full?.user) notify.commented(post, full.user, text);
    res.status(201).json({
      comment: commentView(full, req.userId, founder, post.user),
      comments: updated?.commentsCount || 0,
    });
  } catch (error) {
    console.error("Club comment failed:", error);
    res.status(500).json({ message: "Could not post your comment." });
  }
});

// Round 44: Like on a comment (tap again to undo).
router.post("/comments/:id/like", async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ message: "Comment not found." });
  try {
    const comment = await ClubComment.findById(req.params.id).select("likes").lean();
    if (!comment) return res.status(404).json({ message: "Comment not found." });
    const has = (comment.likes || []).some((id) => String(id) === String(req.userId));
    const updated = await ClubComment.findByIdAndUpdate(
      comment._id,
      has ? { $pull: { likes: req.userId } } : { $addToSet: { likes: req.userId } },
      { new: true },
    )
      .select("likes")
      .lean();
    res.json({ liked: !has, likes: (updated?.likes || []).length });
  } catch (error) {
    console.error("Club comment like failed:", error);
    res.status(500).json({ message: "Could not save your like." });
  }
});

// ---------- notifications (Round 45, Sheriff's two designs) ----------

function notificationView(n) {
  const name = n.name || "Loquiex Club";
  return {
    id: String(n._id),
    kind: n.kind,
    name,
    initial: name.charAt(0).toUpperCase(),
    photo: n.photo || "",
    title: n.title,
    body: n.body,
    post: n.post ? String(n.post) : null,
    read: Boolean(n.readAt),
    createdAt: n.createdAt,
  };
}

router.get("/notifications", async (req, res) => {
  try {
    const filter = { user: req.userId };
    if (req.query.filter === "unread") filter.readAt = null;
    const [list, unread, founder] = await Promise.all([
      ClubNotification.find(filter).sort({ createdAt: -1 }).limit(100).lean(),
      ClubNotification.countDocuments({ user: req.userId, readAt: null }),
      getFounder(),
    ]);
    res.json({
      notifications: list.map((n) => {
        const view = notificationView(n);
        // Updates always show the founder picture saved in Admin > Club.
        if ((n.kind === "announcement" || n.kind === "important") && founder.photoUrl) view.photo = founder.photoUrl;
        return view;
      }),
      unread,
    });
  } catch (error) {
    console.error("Club notifications failed:", error);
    res.status(500).json({ message: "Could not load notifications." });
  }
});

router.post("/notifications/read-all", async (req, res) => {
  try {
    await ClubNotification.updateMany({ user: req.userId, readAt: null }, { $set: { readAt: new Date() } });
    res.json({ unread: 0 });
  } catch (error) {
    console.error("Club notifications read failed:", error);
    res.status(500).json({ message: "Could not mark them as read." });
  }
});

router.post("/notifications/:id/read", async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ message: "Notification not found." });
  try {
    await ClubNotification.updateOne({ _id: req.params.id, user: req.userId, readAt: null }, { $set: { readAt: new Date() } });
    res.json({ read: true });
  } catch (error) {
    console.error("Club notification read failed:", error);
    res.status(500).json({ message: "Could not mark it as read." });
  }
});

const PREF_KEYS = ["posts", "likes", "comments", "announcements", "important"];

function prefsOf(member) {
  const n = member?.notify || {};
  return Object.fromEntries(PREF_KEYS.map((k) => [k, n[k] !== false]));
}

router.get("/notify-settings", async (req, res) => {
  try {
    const member = await ClubMember.findOne({ user: req.userId }).select("notify").lean();
    res.json({ settings: prefsOf(member) });
  } catch (error) {
    console.error("Club notification settings failed:", error);
    res.status(500).json({ message: "Could not load your settings." });
  }
});

router.put("/notify-settings", async (req, res) => {
  try {
    const body = req.body?.settings || {};
    const set = Object.fromEntries(PREF_KEYS.map((k) => [`notify.${k}`, body[k] === true]));
    const member = await ClubMember.findOneAndUpdate({ user: req.userId }, { $set: set }, { new: true }).select("notify").lean();
    res.json({ settings: prefsOf(member) });
  } catch (error) {
    console.error("Club notification settings save failed:", error);
    res.status(500).json({ message: "Could not save your settings." });
  }
});

// ---------- leaderboard (Round 46, Sheriff) ----------
// The same leaderboard as the Home tab: every Loquiex member ranked by
// current streak, ties going to whoever spoke longer during that streak.
// This week / This month count only practice in that period; All time is
// exactly the Home leaderboard. "Your position" is the member's real place.

router.get("/leaderboard", async (req, res) => {
  try {
    const range = ["week", "month", "all"].includes(req.query.range) ? req.query.range : "week";
    const { full = [] } = await require("./practice").getLeaderboard(range);
    const view = (entry, index) => {
      const name = String(entry.username || "Member");
      return {
        rank: index + 1,
        name: name.charAt(0).toUpperCase() + name.slice(1),
        initial: name.charAt(0).toUpperCase(),
        photo: entry.profileImageUrl || "",
        streak: entry.currentStreak,
        seconds: entry.streakSpeakingTimeSeconds || 0,
        me: entry.userId === String(req.userId),
      };
    };
    const myIndex = full.findIndex((entry) => entry.userId === String(req.userId));
    res.json({
      range,
      rows: full.slice(0, 20).map(view),
      total: full.length,
      me: myIndex >= 0 ? view(full[myIndex], myIndex) : null,
    });
  } catch (error) {
    console.error("Club leaderboard failed:", error);
    res.status(500).json({ message: "Could not load the leaderboard." });
  }
});

// ---------- accountability ----------

async function activeChallenge() {
  const today = dayKey();
  const list = await ClubChallenge.find({ startDate: { $lte: today } }).sort({ startDate: -1, createdAt: -1 }).lean();
  return list.find((c) => dayNumber(c, today) <= c.totalDays) || null;
}

async function challengePayload(challenge, userId) {
  const today = dayKey();
  const day = dayNumber(challenge, today);
  const [progress, mineToday] = await Promise.all([
    ClubCheckIn.aggregate([
      { $match: { challenge: challenge._id } },
      { $group: { _id: "$user", count: { $sum: 1 }, last: { $max: "$createdAt" } } },
      { $sort: { count: -1, last: 1 } },
    ]),
    ClubCheckIn.findOne({ challenge: challenge._id, user: userId, day }).lean(),
  ]);
  const users = await User.find({ _id: { $in: progress.map((p) => p._id) } }).select(USER_FIELDS).lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  const members = progress
    .filter((p) => byId.has(String(p._id)))
    .map((p) => ({ ...personView(byId.get(String(p._id))), count: p.count, me: String(p._id) === String(userId) }));
  return {
    ...challengeView(challenge, today),
    committed: members.length,
    members,
    today: mineToday
      ? { submitted: true, imageUrl: mineToday.imageUrl, submittedAt: mineToday.createdAt }
      : { submitted: false },
  };
}

router.get("/challenge", async (req, res) => {
  try {
    const challenge = await activeChallenge();
    if (!challenge) return res.json({ challenge: null });
    res.json({ challenge: await challengePayload(challenge, req.userId) });
  } catch (error) {
    console.error("Club challenge failed:", error);
    res.status(500).json({ message: "Could not load the challenge." });
  }
});

router.post(
  "/challenge/:id/checkin",
  writeLimiter,
  (req, res, next) => {
    evidenceUpload.single("evidence")(req, res, (error) => {
      if (!error) return next();
      if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({ message: "The image must be smaller than 8 MB." });
      }
      return res.status(400).json({ message: "Could not read the image." });
    });
  },
  async (req, res) => {
    if (!validId(req.params.id)) return res.status(404).json({ message: "Challenge not found." });
    try {
      const challenge = await ClubChallenge.findById(req.params.id).lean();
      const today = dayKey();
      if (!challenge) return res.status(404).json({ message: "Challenge not found." });
      const day = dayNumber(challenge, today);
      if (day < 1 || day > challenge.totalDays) return res.status(400).json({ message: "This challenge is not running today." });
      if (!req.file) return res.status(400).json({ message: "Choose your practice image first." });
      const ext = IMAGE_TYPES[req.file.mimetype];
      if (!ext) return res.status(400).json({ message: "Please choose an image (JPG, PNG or WebP)." });
      if (await ClubCheckIn.exists({ challenge: challenge._id, user: req.userId, day })) {
        return res.json({ challenge: await challengePayload(challenge, req.userId) });
      }
      const key = `club/checkins/${randomUUID()}.${ext}`;
      await r2.send(
        new PutObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key, Body: req.file.buffer, ContentType: req.file.mimetype }),
      );
      try {
        await ClubCheckIn.create({
          challenge: challenge._id,
          user: req.userId,
          day,
          imageKey: key,
          imageUrl: `${process.env.R2_PUBLIC_URL}/${key}`,
        });
      } catch (error) {
        if (error.code !== 11000) throw error;
      }
      res.status(201).json({ challenge: await challengePayload(challenge, req.userId) });
    } catch (error) {
      console.error("Club check-in failed:", error);
      res.status(500).json({ message: "Could not submit your check-in. Please try again." });
    }
  },
);

module.exports = router;
