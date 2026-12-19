// Learn tab before release: the server-owned access gate controls when the
// shop opens. This component only displays the coming-soon card.
import { BookOpen } from "lucide-react";
import { LEARN_LAUNCH_AT } from "../../data/learn";
import { getStoredUser } from "../../data/plans";
import "../../styles/Club.css";

export default function LearnComingSoon({ releaseAt = LEARN_LAUNCH_AT }) {

  // Round 18 (Sheriff's mockup): their first name, from their full name.
  const first = (getStoredUser()?.fullName || "").trim().split(/\s+/)[0] || "";
  const firstName = first ? first.charAt(0).toUpperCase() + first.slice(1) : "";
  // Round 18 (Sheriff): same card as the Club tab, with the launch date.
  const launchDay = new Date(releaseAt)
    .toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" })
    .toUpperCase();

  return (
    <div className="learn-content club-page">
      <header className="learn-header">
        <h1 className="learn-title">Learn</h1>
        <p className="learn-subtitle">
          Build the skills to communicate better.
        </p>
      </header>

      <div className="club-stage">
        <section className="club-card" aria-labelledby="lx-cs-title">
          <BookOpen className="club-card-icon" size={36} strokeWidth={1.6} aria-hidden="true" />
          <h2 id="lx-cs-title" className="club-card-title">
            Something is coming!
          </h2>
          <p className="club-card-date">
            <time dateTime={releaseAt}>{launchDay}</time>
          </p>
          <p className="club-card-text">
            There&apos;s a lot to learn about communication
            {firstName ? `, ${firstName}` : ""}. And we&apos;re bringing some of
            it right here.
          </p>
        </section>
      </div>
    </div>
  );
}
