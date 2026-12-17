// "Loquiex now runs on credits" pop-up (Sheriff 2026-12-17). Shown once to
// members who joined before credits launched.
import { Coins, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { markAnnounceSeen, useCredits } from "../../lib/credits";
import "../../styles/CreditStore.css";

export default function CreditsAnnouncement() {
  const credits = useCredits();
  const navigate = useNavigate();

  if (!credits?.live || !credits.announce || credits.announceSeen) return null;
  // The welcome pop-up goes first.
  if (credits.welcome && !credits.welcomeSeen) return null;

  const close = () => markAnnounceSeen();
  const visitStore = () => {
    markAnnounceSeen();
    navigate("/app/credits");
  };

  return (
    <div
      className="cw-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section className="cw-dialog" role="dialog" aria-modal="true" aria-labelledby="ca-title">
        <button type="button" className="cw-close" onClick={close} aria-label="Close">
          <X size={20} />
        </button>
        <span className="cw-gift" aria-hidden="true">
          <Coins size={28} />
        </span>
        <h2 id="ca-title" className="cw-title">
          Loquiex now runs on credits
        </h2>
        <p className="cw-sub">No more monthly plans. Buy credits and use them for AI feedback and group calls.</p>
        <div className="cw-bonus ca-rates">
          <span className="ca-rate">
            <span>AI Feedback</span>
            <strong>39 credits / min</strong>
          </span>
          <span className="ca-rate">
            <span>Group Calls</span>
            <strong>5 credits / min</strong>
          </span>
        </div>
        <p className="cw-sub">No daily limits.</p>
        {credits.planEndsAt && <p className="cw-sub">Your current plan stays active until it ends.</p>}
        <button type="button" className="cs-btn" onClick={visitStore}>
          Visit Credit Store
        </button>
        <button type="button" className="ca-later" onClick={close}>
          Maybe later
        </button>
      </section>
    </div>
  );
}
