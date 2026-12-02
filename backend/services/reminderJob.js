// Round 38 (Sheriff): the old streak reminders (7:00 pm keep, 9:00 am and
// 8:00 pm grace day, 6:00 pm come back and first streak) are removed. The
// automated notifications in services/autoPush.js replace them. This file
// stays so the existing start-up code and the cron call keep working.
const { startAutoPushJob, runAutoPush } = require("./autoPush");

module.exports = {
  startReminderJob: startAutoPushJob,
  runReminders: runAutoPush,
};
