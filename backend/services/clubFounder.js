// Round 44 (Sheriff): the founder in the Loquiex Club.
// Admin > Club > Updates keeps one saved profile picture (add, change or
// remove) and the founder's account email. Every update shows that picture,
// and comments/replies from that account show the picture and the tag
// "Founder, Loquiex".
const AppSetting = require("../MODELS/AppSetting");

const KEY = "clubFounder";
const EMAIL_RE = /^\S+@\S+\.\S+$/;
const FOUNDER_TAG = "Founder, Loquiex";

async function getFounder() {
  const row = await AppSetting.findOne({ key: KEY }).lean();
  const value = row?.value || {};
  return {
    email: typeof value.email === "string" ? value.email : "",
    photoUrl: typeof value.photoUrl === "string" ? value.photoUrl : "",
  };
}

async function saveFounder(patch) {
  const next = { ...(await getFounder()), ...patch };
  await AppSetting.updateOne({ key: KEY }, { $set: { value: next } }, { upsert: true });
  return next;
}

async function setFounderEmail(email) {
  const clean = String(email || "").trim().toLowerCase();
  if (clean && !EMAIL_RE.test(clean)) {
    const err = new Error("Enter a valid email.");
    err.status = 400;
    throw err;
  }
  return saveFounder({ email: clean });
}

async function setFounderPhoto(photoUrl) {
  return saveFounder({ photoUrl: String(photoUrl || "") });
}

module.exports = { getFounder, setFounderEmail, setFounderPhoto, FOUNDER_TAG };
