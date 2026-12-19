// Who can use Learn (Sheriff, Dec 2026). Until the corrections release time,
// only the tester emails in Admin > Club can see the new Learn page.
const User = require("../MODELS/User");
const { getSettings } = require("./clubAccess");

function learnLaunched(now = new Date()) {
  return require("./correctionsRelease").correctionsReleased(now);
}

async function canUseLearn(userId) {
  if (learnLaunched()) return true;
  const [s, user] = await Promise.all([getSettings(), User.findById(userId).select("email").lean()]);
  if (!user) return false;
  return s.testers.includes(String(user.email || "").toLowerCase());
}

module.exports = { learnLaunched, canUseLearn };
