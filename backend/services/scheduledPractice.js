// Planned group practices: reminders shortly before they start.
//
// Every minute, practices starting within the next REMIND_BEFORE_MIN minutes
// get one reminder: a phone notification (when push is set up) and an
// in-app message to any open tab. It goes to the host and to everyone who
// tapped "Remind me". Each practice is claimed with one atomic write, so it
// is never reminded twice.
const ScheduledPractice = require("../MODELS/ScheduledPractice");
const User = require("../MODELS/User");
const Team = require("../MODELS/Team");
const { pushReady, sendPushToUser } = require("./push");
const { emitToUser } = require("./realtime");

// Sheriff (2026-11-10): remind 5 minutes before.
const REMIND_BEFORE_MIN = 5;
const RUN_EVERY_MS = 60 * 1000;

function titleOf(doc) {
  return doc.mode === "host" ? doc.topic : doc.prompt || doc.categoryTitle;
}

async function remindDue(now = new Date()) {
  const soon = new Date(now.getTime() + REMIND_BEFORE_MIN * 60 * 1000);
  // Missed by more than an hour (server asleep): don't remind late.
  const tooLate = new Date(now.getTime() - 60 * 60 * 1000);
  const due = await ScheduledPractice.find({
    status: "scheduled",
    reminderSentAt: null,
    startsAt: { $lte: soon, $gte: tooLate },
  })
    .select("_id")
    .lean();

  let sent = 0;
  for (const { _id } of due) {
    const doc = await ScheduledPractice.findOneAndUpdate(
      { _id, reminderSentAt: null },
      { $set: { reminderSentAt: now } },
      { new: true },
    ).lean();
    if (!doc) continue; // another run claimed it
    const minutes = Math.max(
      0,
      Math.round((new Date(doc.startsAt) - now) / 60000),
    );
    const when = minutes <= 0 ? "now" : `in ${minutes} min`;
    const title = titleOf(doc);
    // Round 11: a team practice reminds the whole team.
    let teamIds = [];
    if (doc.team) {
      const team = await Team.findById(doc.team, { members: 1 }).lean();
      teamIds = (team?.members || []).map((m) => m.user);
    }
    const recipients = [doc.host, ...(doc.reminders || []), ...teamIds].map(String);
    const unique = [...new Set(recipients)];
    const users = await User.find({ _id: { $in: unique } })
      .select("pushSubscriptions firstName fullName username")
      .lean();
    const autoPush = require("./autoPush");
    for (const user of users) {
      const isHost = String(user._id) === String(doc.host);
      // Round 38 (Sheriff): people who asked to be reminded (and the team)
      // get "Your call starts in 5!" from Admin > Notifications. The host's
      // own reminder is unchanged.
      const custom = isHost ? null : await autoPush.textFor("call_5_min", user);
      if (!isHost && !custom) {
        // Switched off in Admin: in-app reminder only.
        emitToUser(user._id, "group:reminder", {
          id: String(doc._id),
          title,
          startsAt: new Date(doc.startsAt).toISOString(),
          isHost,
        });
        continue;
      }
      const payload = {
        title: isHost ? `Your group practice starts ${when}` : custom.title,
        body: isHost ? `"${title}". Open Loquiex to start it.` : custom.body,
        url: "/app/practice?tab=group",
        tag: `group-scheduled-${doc._id}`,
        kind: "group-scheduled",
        action: "Open Loquiex",
      };
      emitToUser(user._id, "group:reminder", {
        id: String(doc._id),
        title,
        startsAt: new Date(doc.startsAt).toISOString(),
        isHost,
      });
      if (pushReady()) {
        try {
          sent += await sendPushToUser(user, payload);
        } catch (err) {
          console.error("Group reminder push failed", err.message);
        }
      }
    }
  }
  return { due: due.length, sent };
}

let timer = null;
let running = false;
function startScheduledPracticeJob() {
  if (timer) return;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await remindDue();
    } catch (err) {
      console.error("Group practice reminders failed:", err);
    } finally {
      running = false;
    }
  };
  timer = setInterval(tick, RUN_EVERY_MS);
  timer.unref?.();
  setTimeout(tick, 20 * 1000).unref?.();
}

module.exports = { startScheduledPracticeJob, remindDue, titleOf };
