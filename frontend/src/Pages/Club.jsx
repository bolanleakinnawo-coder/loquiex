// Round 17 (Sheriff): the Club tab. Before the Club opens it shows Sheriff's
// "We're opening soon!" card with the opening date (data/club.js).
// Round 43 (Sheriff): the real Club shows only to the tester emails in
// Admin > Club, or to everyone once "Open the Club to everyone" is on.
// The server decides (GET /api/club/access) and checks again on every Club
// request, so everyone else keeps seeing this coming soon card unchanged.
import { useEffect, useState } from "react";
import { CalendarDays } from "lucide-react";
import api from "../api/axios";
import { CLUB_OPENS_AT } from "../data/club";
import ClubApp from "../Components/club/ClubApp";
import { runAtRelease } from "../lib/correctionsRelease";
import "../styles/Club.css";

const openingDay = new Date(CLUB_OPENS_AT)
  .toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" })
  .toUpperCase();

export default function Club() {
  const [access, setAccess] = useState("checking"); // checking | open | closed
  const [releaseAt, setReleaseAt] = useState(null);

  useEffect(() => {
    let alive = true;
    api
      .get("/api/club/access")
      .then(({ data }) => {
        if (!alive) return;
        setReleaseAt(data?.releaseAt || null);
        setAccess(data?.open === true ? "open" : "closed");
      })
      .catch(() => alive && setAccess("closed"));
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (access !== "closed" || !releaseAt) return undefined;
    return runAtRelease(releaseAt, () => setAccess("open"));
  }, [access, releaseAt]);

  if (access === "checking") return <div className="learn-content club-page" aria-busy="true" />;
  if (access === "open") return <ClubApp onClosed={() => setAccess("closed")} />;
  return <ClubComingSoon />;
}

function ClubComingSoon() {
  return (
    <div className="learn-content club-page">
      <header className="learn-header">
        <h1 className="learn-title">Loquiex Club</h1>
        <p className="learn-subtitle">Many voices. One community.</p>
      </header>

      <div className="club-stage">
        <section className="club-card" aria-labelledby="club-soon-title">
          <CalendarDays className="club-card-icon" size={36} strokeWidth={1.6} aria-hidden="true" />
          <h2 id="club-soon-title" className="club-card-title">
            We&apos;re opening soon!
          </h2>
          <p className="club-card-date">
            <time dateTime={CLUB_OPENS_AT}>{openingDay}</time>
          </p>
          <p className="club-card-text">
            A community to stay accountable, find speaking partners and grow
            together.
          </p>
        </section>
      </div>
    </div>
  );
}
