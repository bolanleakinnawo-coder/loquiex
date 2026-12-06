// Round 43: challenge days are counted in Lagos time (UTC+1, no DST).
// Day 1 is the start date. On day 23 of 30 there are 8 days remaining
// (today included), as in Sheriff's design.
const LAGOS_OFFSET_MS = 60 * 60 * 1000;

function dayKey(date = new Date()) {
  return new Date(date.getTime() + LAGOS_OFFSET_MS).toISOString().slice(0, 10);
}

function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

function dayNumber(challenge, today = dayKey()) {
  return daysBetween(challenge.startDate, today) + 1;
}

function challengeView(challenge, today = dayKey()) {
  const day = dayNumber(challenge, today);
  const total = challenge.totalDays;
  return {
    id: String(challenge._id),
    title: challenge.title,
    startDate: challenge.startDate,
    totalDays: total,
    day,
    daysLeft: Math.max(0, Math.min(total, total - day + 1)),
    isLastDay: day >= total,
  };
}

function isValidDay(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

module.exports = { dayKey, dayNumber, challengeView, isValidDay };
