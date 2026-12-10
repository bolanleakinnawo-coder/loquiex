// Who can use Learn (Sheriff, Dec 2026). Until 19 Dec 2026 (LEARN_LAUNCH_AT)
// only the tester emails in Admin > Club can see the new Learn page; everyone
// else keeps seeing the coming soon page. From launch, everyone can.
const User = require("../MODELS/User");
const { getSettings } = require("./clubAccess");
const { LEARN_LAUNCH_AT } = require("../utils/learn");

function learnLaunched(now = new Date()) {
  return now.getTime() >= new Date(LEARN_LAUNCH_AT).getTime();
}

async function canUseLearn(userId) {
  if (learnLaunched()) return true;
  const [s, user] = await Promise.all([getSettings(), User.findById(userId).select("email").lean()]);
  if (!user) return false;
  return s.testers.includes(String(user.email || "").toLowerCase());
}

module.exports = { learnLaunched, canUseLearn };
