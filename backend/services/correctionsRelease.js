const { getSettings } = require("./clubAccess");
const User = require("../MODELS/User");

const DEFAULT_RELEASE_AT = "2026-12-19T18:00:00+01:00";

function releaseAt(now = new Date()) {
  const configured = (process.env.CORRECTIONS_RELEASE_AT || "").trim();
  const value = configured || DEFAULT_RELEASE_AT;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : new Date(DEFAULT_RELEASE_AT);
}

function correctionsReleased(now = new Date()) {
  return now.getTime() >= releaseAt(now).getTime();
}

async function canUseCorrections(userId, now = new Date()) {
  if (correctionsReleased(now)) return true;
  const [settings, user] = await Promise.all([
    getSettings(),
    User.findById(userId).select("email").lean(),
  ]);
  if (!user) return false;
  return settings.testers.includes(String(user.email || "").toLowerCase());
}

module.exports = { releaseAt, correctionsReleased, canUseCorrections };
