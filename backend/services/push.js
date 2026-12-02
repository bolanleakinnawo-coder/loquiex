// Web Push (VAPID). Free, no third-party account needed.
// Needs VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT in .env.
// Generate the keys once with:  npx web-push generate-vapid-keys
const webpush = require("web-push");
const User = require("../MODELS/User");
const { fillName, hasNamePlaceholder, NAME_FIELDS } = require("../utils/fillName");

let configured = false;

function setupPush() {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
    console.warn(
      "Push notifications are off: set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY.",
    );
    return false;
  }
  webpush.setVapidDetails(
    VAPID_SUBJECT || "mailto:hello@loquiex.com",
    VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY,
  );
  configured = true;
  return true;
}

function pushReady() {
  return configured;
}

// Round 40 (Sheriff): a last check before anything reaches a phone. If a
// {name} placeholder (any spelling) is still in the heading or text, it is
// replaced with the member's real first name, so it never shows as "{name}".
async function withRealName(user, payload) {
  const { title, body } = payload || {};
  if (!hasNamePlaceholder(title) && !hasNamePlaceholder(body)) return payload;
  let who = user;
  if (!firstNameKnown(user)) {
    who = (await User.findById(user._id, NAME_FIELDS).lean().catch(() => null)) || user;
  }
  return {
    ...payload,
    title: title === undefined ? title : fillName(title, who),
    body: body === undefined ? body : fillName(body, who),
  };
}

function firstNameKnown(user) {
  return Boolean(
    String(user?.firstName || "").trim() ||
      String(user?.fullName || "").trim() ||
      user?.displayUsername ||
      user?.username,
  );
}

// Sends one notification to every device the member allowed. Devices whose
// subscription has expired (404/410) are removed.
async function sendPushToUser(user, payload) {
  if (!configured || !user.pushSubscriptions?.length) return 0;
  payload = await withRealName(user, payload);
  const body = JSON.stringify(payload);
  const expired = [];
  let delivered = 0;

  await Promise.all(
    user.pushSubscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: sub.keys },
          body,
          { TTL: 6 * 60 * 60, urgency: "normal", topic: payload.tag },
        );
        delivered += 1;
      } catch (err) {
        if (err.statusCode === 404 || err.statusCode === 410) {
          expired.push(sub.endpoint);
        } else {
          console.error(
            "Push failed:",
            err.statusCode,
            err.body || err.message,
          );
        }
      }
    }),
  );

  if (expired.length) {
    await User.updateOne(
      { _id: user._id },
      { $pull: { pushSubscriptions: { endpoint: { $in: expired } } } },
    );
  }
  return delivered;
}

module.exports = { setupPush, pushReady, sendPushToUser, withRealName };
