// Round 45 (Sheriff): Club notifications.
// Each one is saved for the Club Notifications page and, for members who
// allowed phone notifications, also pops up on the phone. Members choose
// which kinds they get in Notification settings (ClubMember.notify).
//   post         - New community posts      (every member except the writer)
//   like         - Likes on your posts
//   comment      - Comments on your posts
//   announcement - Club announcements        (Admin > Club > Updates)
//   important    - Important community updates (Admin > Club > Updates)
const User = require("../MODELS/User");
const ClubMember = require("../MODELS/ClubMember");
const ClubNotification = require("../MODELS/ClubNotification");
const { pushReady, sendPushToUser } = require("./push");

const PREF = { post: "posts", like: "likes", comment: "comments", announcement: "announcements", important: "important" };

function nameOf(user) {
  const first = String(user?.firstName || "").trim() || String(user?.fullName || "").trim().split(/\s+/)[0] || "";
  const name = first || String(user?.displayUsername || user?.username || "Member");
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function snippet(text, max = 60) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

// Who wants this kind: members whose setting is on (missing = on).
async function recipients(kind, userIds) {
  const filter = { [`notify.${PREF[kind]}`]: { $ne: false } };
  if (userIds) filter.user = { $in: userIds };
  const rows = await ClubMember.find(filter).select("user").lean();
  return rows.map((r) => r.user);
}

async function deliver(kind, userIds, note) {
  if (!userIds.length) return;
  await ClubNotification.insertMany(
    userIds.map((user) => ({ user, kind, ...note })),
    { ordered: false },
  );
  if (!pushReady()) return;
  const url = note.post ? `/app/club?post=${note.post}` : "/app/club?view=notifications";
  const users = await User.find({ _id: { $in: userIds }, "pushSubscriptions.0": { $exists: true } })
    .select("pushSubscriptions firstName fullName displayUsername username")
    .lean();
  for (const user of users) {
    try {
      await sendPushToUser(user, {
        kind: "club",
        title: note.title,
        body: note.body,
        url,
        action: "Open",
        tag: `club-${kind}-${note.post || Date.now()}`,
      });
    } catch (error) {
      console.error("Club push failed:", error.message);
    }
  }
}

// Runs in the background: never slows down or breaks the request.
function later(task) {
  setImmediate(() => task().catch((error) => console.error("Club notification failed:", error)));
}

function newPost(post, author) {
  later(async () => {
    const ids = (await recipients("post")).filter((id) => String(id) !== String(author._id));
    await deliver("post", ids, {
      actor: author._id,
      name: "Loquiex Club",
      title: "There's a new post in the Club",
      body: "A member just shared something with the community.",
      post: post._id,
    });
  });
}

function liked(post, liker) {
  if (!post.user || String(post.user) === String(liker._id)) return;
  later(async () => {
    // Liking, unliking and liking again only tells them once.
    const seen = await ClubNotification.exists({ user: post.user, kind: "like", actor: liker._id, post: post._id });
    if (seen) return;
    const ids = await recipients("like", [post.user]);
    const name = nameOf(liker);
    await deliver("like", ids, {
      actor: liker._id,
      name,
      photo: liker.profileImageUrl || "",
      title: `${name} reacted to your post`,
      body: snippet(post.text),
      post: post._id,
    });
  });
}

function commented(post, commenter, text) {
  if (!post.user || String(post.user) === String(commenter._id)) return;
  later(async () => {
    const ids = await recipients("comment", [post.user]);
    const name = nameOf(commenter);
    await deliver("comment", ids, {
      actor: commenter._id,
      name,
      photo: commenter.profileImageUrl || "",
      title: `${name} commented on your post`,
      body: snippet(text, 120),
      post: post._id,
    });
  });
}

// Admin > Club > Updates. kind: "announcement" or "important".
function update(post, kind, photo) {
  later(async () => {
    const ids = await recipients(kind);
    const name = post.authorName || "Loquiex";
    await deliver(kind, ids, {
      name,
      photo: photo || "",
      title:
        kind === "important"
          ? `An important update from ${name}`
          : `A new announcement from ${name}`,
      body:
        kind === "important"
          ? post.title || "Tap to read the update."
          : "There's something new happening in Loquiex Club. Tap to read the update.",
      post: post._id,
    });
  });
}

module.exports = { newPost, liked, commented, update, PREF };
