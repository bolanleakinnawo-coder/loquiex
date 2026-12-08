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

// Round 42 (Sheriff): one notification per phone, never two.
// A phone can hold more than one subscription for the same member, for
// example Loquiex added to the Home Screen twice, or the Loquiex Admin app
// also allowing notifications. Each one used to get its own copy, so the
// same message arrived twice. Subscriptions from the same kind of device
// (same browser details) are now treated as one phone: only the newest gets
// the message, and the next newest is tried only if that one has expired.
// Round 43 (Sheriff: still arriving twice): grouping by the full browser
// details was not enough. Those details change with every iPhone update
// ("OS 18_1" becomes "OS 18_2") and differ between Safari and a Home Screen
// app, so one iPhone could still end up in two groups and get two copies.
// Subscriptions are now grouped by the kind of device (iPhone, iPad,
// Android, Mac, Windows, Linux): one copy per kind of device, sent to the
// newest subscription, with the next newest tried only if that one expired.
function deviceOf(userAgent) {
  const ua = String(userAgent || "");
  if (/iPhone|iPod/i.test(ua)) return "iphone";
  if (/iPad/i.test(ua)) return "ipad";
  if (/Android/i.test(ua)) return "android";
  if (/Macintosh|Mac OS X/i.test(ua)) return "mac";
  if (/Windows/i.test(ua)) return "windows";
  if (/CrOS/i.test(ua)) return "chromebook";
  if (/Linux/i.test(ua)) return "linux";
  return "";
}

function phonesOf(subscriptions) {
  const groups = new Map();
  const seen = new Set();
  subscriptions.forEach((sub, i) => {
    if (!sub?.endpoint || seen.has(sub.endpoint)) return; // same subscription saved twice
    seen.add(sub.endpoint);
    const device = deviceOf(sub.userAgent);
    const id = device ? `device:${device}` : `sub:${i}`;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(sub);
  });
  const time = (sub) => new Date(sub.createdAt || 0).getTime() || 0;
  return [...groups.values()].map((subs) => subs.sort((a, b) => time(b) - time(a)));
}

// Sends one notification to every device the member allowed (one per
// phone, see above). Devices whose subscription has expired (404/410) are
// removed.
async function sendPushToUser(user, payload) {
  if (!configured || !user.pushSubscriptions?.length) return 0;
  payload = await withRealName(user, payload);
  const body = JSON.stringify(payload);
  const expired = [];
  let delivered = 0;

  await Promise.all(
    phonesOf(user.pushSubscriptions).map(async (subs) => {
      for (const sub of subs) {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: sub.keys },
            body,
            { TTL: 6 * 60 * 60, urgency: "normal", topic: payload.tag },
          );
          delivered += 1;
          return;
        } catch (err) {
          if (err.statusCode === 404 || err.statusCode === 410) {
            expired.push(sub.endpoint);
            // That one has gone: try the next subscription on this phone.
          } else {
            console.error(
              "Push failed:",
              err.statusCode,
              err.body || err.message,
            );
            return;
          }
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
