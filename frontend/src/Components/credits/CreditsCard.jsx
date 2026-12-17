// Loquiex credit balance card (Sheriff 2026-12-17): same design as the
// Loquiex membership card (MembershipCard.css).
import { Coins } from "lucide-react";
import { formatCreditDate, formatCredits } from "../../lib/credits";
import "../MembershipCard.css";

export default function CreditsCard({ credits, onClick }) {
  const Tag = onClick ? "button" : "section";
  return (
    <Tag
      className={`mc-card ${onClick ? "is-button" : ""}`}
      onClick={onClick}
      {...(onClick ? { type: "button", "aria-label": "Your Loquiex credits" } : {})}
    >
      <span className="mc-glow" aria-hidden="true" />
      <span className="mc-top">
        <span className="mc-eyebrow">Loquiex credit</span>
        <Coins size={22} className="mc-crown" aria-hidden="true" />
      </span>
      <span className="mc-plan">{formatCredits(credits.balance)}</span>
      <span className="mc-price">Bonus: {formatCredits(credits.bonus)}</span>
      {credits.availableUntil && (
        <span className="mc-bottom">
          <span className="mc-until">
            <span className="mc-eyebrow">Valid until</span>
            <strong>{formatCreditDate(credits.availableUntil)}</strong>
          </span>
          <span className="mc-days">
            {credits.daysLeft} {credits.daysLeft === 1 ? "day" : "days"} left
          </span>
        </span>
      )}
    </Tag>
  );
}
