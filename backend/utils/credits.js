// Loquiex credits (Sheriff, Dec 2026): credits replace subscriptions.
//
//   AI feedback   39 credits a minute, charged by the second.
//   Group calls    5 credits a minute, charged by the second (only the
//                  member's own time; time alone in a room isn't charged).
//   Half a credit rounds up to one (Math.round).
//
// Packages (₦ / $). Bonus credits are for group calls only and are used
// first. "days" is how long the package lasts once it starts; "extraDays"
// is added on top (Flourish: 30 days + 5 extra days).
//
// Until CREDITS_LAUNCH_AT only the tester emails in Admin > Club see credits.
// From then on everyone does: new subscriptions stop, members who still have
// a plan keep it until it ends, and new members get the welcome bonus
// instead of the 3-day free trial.
const { correctionsReleased, releaseAt } = require("../services/correctionsRelease");
const CREDITS_LAUNCH_AT = releaseAt().toISOString();

const AI_CREDITS_PER_MIN = 39;
const CALL_CREDITS_PER_MIN = 5;

const WELCOME = { credits: 450, days: 7 };

const PACKAGES = [
  { id: "starter", name: "Starter", tag: "ENTRY", credits: 1000, bonus: 0, days: 7, extraDays: 0, NGN: 1000, USD: 1 },
  { id: "bloom", name: "Bloom", tag: "EVERYDAY", credits: 2400, bonus: 0, days: 14, extraDays: 0, NGN: 2400, USD: 2.4 },
  { id: "growth", name: "Growth", tag: "MORE VALUE", credits: 4500, bonus: 225, days: 21, extraDays: 0, NGN: 4500, USD: 4.5 },
  { id: "plus", name: "Plus", tag: "RECOMMENDED", credits: 6800, bonus: 544, days: 30, extraDays: 0, NGN: 6800, USD: 6.8 },
  { id: "flourish", name: "Flourish", tag: "MAXIMUM VALUE", credits: 12000, bonus: 1200, days: 30, extraDays: 5, NGN: 12000, USD: 12 },
];

function packageById(id) {
  return PACKAGES.find((p) => p.id === id) || null;
}

function priceMinorOf(pkg, currency) {
  const amount = pkg?.[currency];
  if (!amount) return null;
  return Math.round(amount * 100);
}

function creditsLaunched(now = new Date()) {
  return correctionsReleased(now);
}

// Credits for `seconds` of AI feedback or call time.
function aiCostOf(seconds) {
  return Math.max(0, Math.round((Math.max(0, Number(seconds) || 0) * AI_CREDITS_PER_MIN) / 60));
}
function callCostOf(seconds) {
  return Math.max(0, Math.round((Math.max(0, Number(seconds) || 0) * CALL_CREDITS_PER_MIN) / 60));
}

module.exports = {
  CREDITS_LAUNCH_AT,
  AI_CREDITS_PER_MIN,
  CALL_CREDITS_PER_MIN,
  WELCOME,
  PACKAGES,
  packageById,
  priceMinorOf,
  creditsLaunched,
  aiCostOf,
  callCostOf,
};
