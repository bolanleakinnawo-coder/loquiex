// Makes payments land on their own. When the app opens (and when it comes
// back to the front), the server checks this account's unconfirmed Paystack
// payments and applies any that went through. A live message from the server
// does the same the moment a webhook lands. Either way a short notice says
// what was added.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BookOpen, Sparkles, X } from "lucide-react";
import { PLANS, getPlan, getStoredUser, refreshPlanFromServer, syncPendingPayments } from "../../data/plans";

const formatLongDate = (d) =>
  new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
import { PRODUCTS } from "../../data/learn";
import { getSocket } from "../../lib/realtime";
import { loadCredits } from "../../lib/credits";
import { runAtRelease } from "../../lib/correctionsRelease";
import "../../styles/GroupCall.css";

const MIN_GAP_MS = 60 * 1000;

function noticeFor(applied) {
  const book = applied.find((p) => p.kind === "book");
  const credits = applied.find((p) => p.kind === "credits");
  const plan = applied.find((p) => p.kind !== "book" && p.kind !== "credits");
  if (credits) {
    loadCredits().catch(() => {});
    return {
      icon: Sparkles,
      title: "Payment received",
      body: "Your credits have been added.",
      action: "View credits",
      url: "/app/credits",
    };
  }
  if (plan) {
    // Round 18: a Team Admin's individual plan starts when the team plan ends.
    const starts = plan.planStartsAt ? new Date(plan.planStartsAt) : null;
    const waiting = starts && starts > new Date();
    const name = waiting
      ? PLANS.find((p) => p.id === plan.planId)?.name || "Your plan"
      : getPlan(getStoredUser()).name;
    return {
      icon: Sparkles,
      title: "Payment received",
      body: waiting
        ? `${name} starts on ${formatLongDate(starts)}, when your team plan ends.`
        : `${name} is now active on your account.`,
      // The longer "starts on" line wraps instead of being cut off.
      full: Boolean(waiting),
      action: "View plan",
      url: "/app/membership",
    };
  }
  if (book) {
    return {
      icon: BookOpen,
      title: "Payment received",
      body: `${PRODUCTS[book.productId]?.title || "Your book"} is in your library.`,
      action: "Open library",
      url: "/app/learn?tab=library",
    };
  }
  return null;
}

export default function PaymentSync() {
  const [notice, setNotice] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    let cancelRelease = () => {};
    const refreshCredits = async () => {
      try {
        const data = await loadCredits();
        if (active && !data.credits?.live && data.releaseAt) {
          cancelRelease = runAtRelease(data.releaseAt, refreshCredits);
        }
      } catch (error) {
        console.error("Credits release sync failed:", error.message);
      }
    };
    refreshCredits();
    return () => {
      active = false;
      cancelRelease();
    };
  }, []);

  useEffect(() => {
    let last = 0;
    const run = () => {
      if (Date.now() - last < MIN_GAP_MS) return;
      last = Date.now();
      syncPendingPayments();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") run();
    };
    const onApplied = (e) => {
      const n = noticeFor(e.detail || []);
      if (n) setNotice(n);
    };
    const onLive = async (p) => {
      if (p?.kind === "credits") await loadCredits().catch(() => {});
      else if (p?.kind !== "book") await refreshPlanFromServer();
      // Membership, Credit Store and Learn show their own confirmation after the pop-up.
      if (/^\/app\/(membership|credits|learn)/.test(window.location.pathname)) return;
      const n = noticeFor([p || {}]);
      if (n) setNotice(n);
    };
    run();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("loquiex:payments-applied", onApplied);
    const socket = getSocket();
    socket?.on("payment:applied", onLive);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("loquiex:payments-applied", onApplied);
      socket?.off("payment:applied", onLive);
    };
  }, []);

  if (!notice) return null;
  const Icon = notice.icon;
  const open = () => {
    setNotice(null);
    navigate(notice.url);
  };
  return (
    <div className={`callbar${notice.full ? " callbar--full" : ""}`} role="status">
      <Icon size={16} aria-hidden="true" />
      <button type="button" className="callbar-text" onClick={open}>
        <strong>{notice.title}</strong>
        <span>{notice.body}</span>
      </button>
      <button type="button" className="callbar-return" onClick={open}>
        {notice.action}
      </button>
      <button type="button" className="callbar-icon" onClick={() => setNotice(null)} aria-label="Dismiss">
        <X size={16} />
      </button>
    </div>
  );
}
