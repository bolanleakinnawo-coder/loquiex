// Round 43 (Sheriff): who can see the real Loquiex Club.
// Until Sheriff turns on "Open the Club to everyone" in Admin > Club, only
// the tester emails listed there can use it. Everyone else keeps seeing the
// Club coming soon page. The server checks this on EVERY Club request.
const AppSetting = require("../MODELS/AppSetting");
const User = require("../MODELS/User");

const KEY = "clubAccess";
const EMAIL_RE = /^\S+@\S+\.\S+$/;

async function getSettings() {
  const row = await AppSetting.findOne({ key: KEY }).lean();
  const value = row?.value || {};
  return {
    testers: Array.isArray(value.testers) ? value.testers : [],
    openToAll: value.openToAll === true,
  };
}

async function saveSettings(next) {
  await AppSetting.updateOne({ key: KEY }, { $set: { value: next } }, { upsert: true });
  return next;
}

async function addTester(email) {
  const clean = String(email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(clean)) {
    const err = new Error("Enter a valid email.");
    err.status = 400;
    throw err;
  }
  const s = await getSettings();
  if (!s.testers.includes(clean)) s.testers.push(clean);
  return saveSettings(s);
}

async function removeTester(email) {
  const clean = String(email || "").trim().toLowerCase();
  const s = await getSettings();
  s.testers = s.testers.filter((e) => e !== clean);
  return saveSettings(s);
}

async function setOpenToAll(on) {
  const s = await getSettings();
  s.openToAll = on === true;
  return saveSettings(s);
}

async function canUseClub(userId) {
  const now = new Date();
  if (require("./correctionsRelease").correctionsReleased(now)) return true;
  const [s, user] = await Promise.all([
    getSettings(),
    User.findById(userId).select("email").lean(),
  ]);
  if (!user) return false;
  if (s.openToAll) return true;
  return s.testers.includes(String(user.email || "").toLowerCase());
}

module.exports = { getSettings, addTester, removeTester, setOpenToAll, canUseClub };
