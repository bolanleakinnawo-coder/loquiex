// The gift pop-up (Sheriff's design, 17 Dec): shown once, the first time a
// member opens Learn, after the free book is added to their library.
import { useEffect } from "react";
import { ArrowRight, Check, Gift, X } from "lucide-react";
import giftCover from "../../assets/communication-audit-gift.png";

export default function GiftPopup({ onOpen, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="lr-gift-backdrop" onClick={onClose}>
      <section
        className="lr-gift"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lr-gift-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="lr-gift-close" aria-label="Close" onClick={onClose}>
          <X size={18} />
        </button>
        <Gift className="lr-gift-icon" size={28} aria-hidden="true" />
        <h2 id="lr-gift-title">Guess what????</h2>
        <p className="lr-gift-sub">I have something for you.</p>
        <div className="lr-gift-book">
          <img src={giftCover} alt="The Communication Audit" className="lr-gift-cover" />
          <p className="lr-gift-desc">
            A little guide to help you understand your communication strengths, spot what needs work, and know where to
            begin.
          </p>
          <p className="lr-gift-ready">
            <Check size={14} aria-hidden="true" /> Already waiting in your library
          </p>
        </div>
        <blockquote className="lr-gift-note">
          <p>
            I believe becoming a better communicator starts with understanding where you are right now. So, here's a
            little something to help you get started. I'm rooting for you!
          </p>
          <footer className="lr-gift-sign">
            <span className="lr-gift-avatar" aria-hidden="true">
              A
            </span>
            <span>
              <span className="lr-gift-name">Azimah</span>
              <span className="lr-gift-role">Founder, Loquiex</span>
            </span>
          </footer>
        </blockquote>
        <button type="button" className="lx-cta lx-cta-block lr-gift-cta" onClick={onOpen}>
          Open your gift <ArrowRight size={16} aria-hidden="true" />
        </button>
      </section>
    </div>
  );
}
