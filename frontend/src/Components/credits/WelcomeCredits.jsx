// Welcome bonus pop-up (Sheriff's design, Dec 2026). Shown once, the first
// time a new member opens the app with their welcome credits.
import { useEffect } from "react";
import { Clock, Gift, X } from "lucide-react";
import { formatCredits, loadCredits, markWelcomeSeen, saveCredits, useCredits } from "../../lib/credits";
import { getSocket } from "../../lib/realtime";
import "../../styles/CreditStore.css";

const WELCOME_CREDITS = 450;
const WELCOME_DAYS = 7;

export default function WelcomeCredits() {
  const credits = useCredits();

  useEffect(() => {
    loadCredits().catch(() => {});
    // Live balance while credits are being used (group calls).
    const socket = getSocket();
    socket?.on("credits:update", saveCredits);
    return () => socket?.off("credits:update", saveCredits);
  }, []);

  if (!credits?.live || !credits.welcome || credits.welcomeSeen) return null;

  const close = () => markWelcomeSeen();

  return (
    <div
      className="cw-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section className="cw-dialog" role="dialog" aria-modal="true" aria-labelledby="cw-title">
        <button type="button" className="cw-close" onClick={close} aria-label="Close">
          <X size={20} />
        </button>
        <span className="cw-gift" aria-hidden="true">
          <Gift size={28} />
        </span>
        <h2 id="cw-title" className="cw-title">
          Welcome to Loquiex!
        </h2>
        <p className="cw-sub">Your journey to becoming a better communicator starts here.</p>
        <div className="cw-bonus">
          <span className="cw-eyebrow">YOUR WELCOME BONUS</span>
          <strong className="cw-amount">{formatCredits(WELCOME_CREDITS)} Credits</strong>
          <span className="cw-eyebrow">ADDED TO YOUR ACCOUNT</span>
          <span className="cw-valid">
            <Clock size={18} aria-hidden="true" /> Valid for {WELCOME_DAYS} days
          </span>
        </div>
        <div className="cw-what">
          <h3>What can you do with your credits?</h3>
          <p>Use them to get AI feedback on your speaking practice and participate in group calls.</p>
        </div>
        <button type="button" className="cs-btn" onClick={close}>
          Start exploring
        </button>
        <p className="cw-foot">You can view your credit balance anytime by tapping Profile.</p>
      </section>
    </div>
  );
}
