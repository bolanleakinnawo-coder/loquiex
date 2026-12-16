// Profile: the member's credit balance (opens the Credit Store).
import { Crown } from "lucide-react";
import { formatCreditDate, formatCredits } from "../../lib/credits";
import "../../styles/CreditStore.css";

export default function CreditsCard({ credits, onClick }) {
  return (
    <button type="button" className="cs-profile-card" onClick={onClick}>
      <span className="cs-balance-head">
        <span className="cs-eyebrow">LOQUIEX CREDITS</span>
        <Crown size={20} aria-hidden="true" />
      </span>
      <strong className="cs-balance-amount">{formatCredits(credits.balance)} credits</strong>
      {credits.availableUntil && (
        <span className="cs-balance-foot">
          <span>
            <span className="cs-eyebrow">AVAILABLE UNTIL</span>
            <strong>{formatCreditDate(credits.availableUntil)}</strong>
          </span>
          <span className="cs-days-left">
            {credits.daysLeft} {credits.daysLeft === 1 ? "day" : "days"} left
          </span>
        </span>
      )}
    </button>
  );
}
