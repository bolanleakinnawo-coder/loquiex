// Credit Store (Sheriff's design, Dec 2026). Text is Sheriff's, word for word.
// Packages, prices and rates come from the server (ROUTES/credits.js).
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, Coins, Gift, History, Info, Loader2, Mic, PieChart, Users, X } from "lucide-react";
import {
  formatCreditDate,
  formatCredits,
  loadCredits,
  startCreditCheckout,
  verifyCreditPayment,
} from "../lib/credits";
import { isPaystackUrl, openPaystackPopup, preloadPaystack } from "../lib/paystackPopup";
import { money } from "../lib/learn";
import "../styles/CreditStore.css";

// "45 extra call minutes", "108 extra call minutes (1 hour 48 minutes)",
// "240 extra call minutes (4 hours)".
function extraCallMinutes(minutes) {
  const base = `${formatCredits(minutes)} extra call minutes`;
  if (minutes < 60) return base;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const hours = `${h} hour${h === 1 ? "" : "s"}`;
  return `${base} (${m ? `${hours} ${m} minutes` : hours})`;
}

function usdLabel(amount) {
  return `$${Number(amount).toFixed(2)}`;
}

function validityPill(pkg) {
  if (pkg.extraDays) return `${pkg.days} DAYS + ${pkg.extraDays} EXTRA DAYS`;
  return `VALID FOR ${pkg.days} DAYS`;
}

export default function CreditStore() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [active, setActive] = useState(0);
  const [choosingCurrency, setChoosingCurrency] = useState(false);
  const [currency, setCurrency] = useState("NGN");
  const [starting, setStarting] = useState(false);
  const [payError, setPayError] = useState("");
  const [payment, setPayment] = useState(null);
  const trackRef = useRef(null);

  const load = useCallback(() => {
    loadCredits()
      .then((d) => {
        // Only testers see credits until launch day.
        if (!d.credits?.live) {
          navigate("/app/membership", { replace: true });
          return;
        }
        setData(d);
        setError("");
        setSelectedId((id) => id || d.packages[0]?.id || null);
      })
      .catch((e) => setError(e.response?.data?.message || "Couldn't load your credits. Please try again."));
  }, [navigate]);

  useEffect(() => {
    load();
    preloadPaystack();
  }, [load]);

  const checkPayment = async (reference) => {
    setPayment({ kind: "checking" });
    try {
      const r = await verifyCreditPayment(reference);
      if (r.payment.added) {
        setPayment({ kind: "added" });
        if (r.credits) setData((d) => (d ? { ...d, credits: r.credits } : d));
      } else if (r.payment.status === "pending") setPayment({ kind: "pending" });
      else setPayment({ kind: "failed" });
    } catch {
      setPayment({ kind: "pending" });
    }
  };

  // Coming back from Paystack's own page (back-up checkout).
  const [returnRef] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("reference") || params.get("trxref");
  });
  useEffect(() => {
    if (!returnRef) return;
    window.history.replaceState(null, "", window.location.pathname);
    verifyCreditPayment(returnRef)
      .then((r) => {
        if (r.payment.added) {
          setPayment({ kind: "added" });
          if (r.credits) setData((d) => (d ? { ...d, credits: r.credits } : d));
        } else setPayment({ kind: r.payment.status === "pending" ? "pending" : "failed" });
      })
      .catch(() => setPayment({ kind: "pending" }));
  }, [returnRef]);

  // The card in the middle of the carousel is the selected package.
  const onScroll = () => {
    const track = trackRef.current;
    if (!track || !data) return;
    const cards = [...track.children];
    const middle = track.scrollLeft + track.clientWidth / 2;
    let best = 0;
    let bestGap = Infinity;
    cards.forEach((c, i) => {
      const gap = Math.abs(c.offsetLeft + c.clientWidth / 2 - middle);
      if (gap < bestGap) {
        bestGap = gap;
        best = i;
      }
    });
    if (best !== active) {
      setActive(best);
      setSelectedId(data.packages[best]?.id);
    }
  };

  const scrollTo = (i) => {
    const track = trackRef.current;
    const card = track?.children[i];
    if (!card) return;
    track.scrollTo({ left: card.offsetLeft - (track.clientWidth - card.clientWidth) / 2, behavior: "smooth" });
  };

  const select = (i) => {
    setSelectedId(data.packages[i].id);
    setActive(i);
    scrollTo(i);
  };

  const pay = async (cur) => {
    if (!selected || starting) return;
    setStarting(true);
    setPayError("");
    try {
      const r = await startCreditCheckout(selected.id, cur, true);
      let result;
      try {
        if (!r.accessCode) throw Object.assign(new Error(), { code: "POPUP_UNAVAILABLE" });
        result = await openPaystackPopup(r.accessCode, r.reference);
      } catch (err) {
        if (err.code !== "POPUP_UNAVAILABLE") throw err;
        const page = await startCreditCheckout(selected.id, cur, false);
        if (!isPaystackUrl(page.authorizationUrl)) throw new Error("Unexpected payment page.", { cause: err });
        window.location.assign(page.authorizationUrl);
        return;
      }
      setStarting(false);
      setChoosingCurrency(false);
      if (result.status === "success") checkPayment(result.reference);
      else
        verifyCreditPayment(result.reference)
          .then((v) => {
            if (v.payment.added) {
              setPayment({ kind: "added" });
              if (v.credits) setData((d) => (d ? { ...d, credits: v.credits } : d));
            }
          })
          .catch(() => {});
    } catch (e) {
      setPayError(e.response?.data?.message || "Couldn’t start the payment. Please try again.");
      setStarting(false);
    }
  };

  const onContinue = () => {
    const currencies = data?.currencies?.length ? data.currencies : ["NGN"];
    if (currencies.length > 1) {
      setPayError("");
      setChoosingCurrency(true);
    } else pay("NGN");
  };

  if (error) {
    return (
      <div className="cs-page">
        <p className="cs-muted" role="alert">
          {error}{" "}
          <button type="button" className="cs-link" onClick={load}>
            Try again
          </button>
        </p>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="cs-page">
        <p className="cs-muted" role="status">
          <Loader2 size={16} className="cs-spin" aria-hidden="true" /> Loading…
        </p>
      </div>
    );
  }

  const { credits, packages, rates } = data;
  const selected = packages.find((p) => p.id === selectedId) || packages[0];
  const total = selected.credits + selected.bonus;
  const aiReviews = Math.floor(selected.credits / rates.ai);
  const callMinutes = Math.floor(total / rates.call);
  const splitReviews = Math.floor(selected.credits / 2 / rates.ai);
  const splitMinutes = Math.floor(selected.credits / 2 / rates.call) + Math.floor(selected.bonus / rates.call);

  return (
    <div className="cs-page">
      <header className="cs-top">
        <button type="button" className="cs-icon-btn" onClick={() => navigate(-1)} aria-label="Back">
          <ChevronLeft size={22} />
        </button>
        <h1 className="cs-title">Credit Store</h1>
        <button
          type="button"
          className="cs-icon-btn cs-history"
          onClick={() => navigate("/app/credits/purchases")}
          aria-label="Purchases"
        >
          <History size={20} />
        </button>
      </header>

      {payment && (
        <div className={`cs-banner cs-banner-${payment.kind}`} role="status">
          {payment.kind === "checking" && (
            <>
              <Loader2 size={16} className="cs-spin" aria-hidden="true" />
              <span>Confirming your payment…</span>
            </>
          )}
          {payment.kind === "added" && <span>Your credits have been added.</span>}
          {payment.kind === "pending" && <span>We haven’t received confirmation of your payment yet.</span>}
          {payment.kind === "failed" && <span>Your payment didn’t go through.</span>}
          {payment.kind !== "checking" && (
            <button type="button" className="cs-banner-close" onClick={() => setPayment(null)} aria-label="Dismiss">
              <X size={16} />
            </button>
          )}
        </div>
      )}

      <section className="cs-balance" aria-label="Your credits">
        <div className="cs-balance-head">
          <span className="cs-eyebrow">LOQUIEX CREDITS</span>
          <Coins size={24} className="cs-crown" aria-hidden="true" />
        </div>
        <div className="cs-balance-main">
          <strong className="cs-balance-amount">{formatCredits(credits.balance)} credits</strong>
          <dl className="cs-rates">
            <dt>AI Feedback</dt>
            <dd>{rates.ai} credits/min</dd>
            <dt>Group Calls</dt>
            <dd>{rates.call} credits/min</dd>
          </dl>
        </div>
        {credits.availableUntil && (
          <div className="cs-balance-foot">
            <div>
              <span className="cs-eyebrow">AVAILABLE UNTIL</span>
              <strong>{formatCreditDate(credits.availableUntil)}</strong>
            </div>
            <span className="cs-days-left">
              {credits.daysLeft} {credits.daysLeft === 1 ? "day" : "days"} left
            </span>
          </div>
        )}
      </section>

      <section className="cs-section">
        <h2 className="cs-h2">Choose your package</h2>
        <p className="cs-sub">Swipe to explore available credit packages.</p>
        <div className="cs-track" ref={trackRef} onScroll={onScroll}>
          {packages.map((p, i) => {
            const isSel = p.id === selected.id;
            return (
              <article key={p.id} className={`cs-pkg ${isSel ? "is-selected" : ""}`}>
                <div className="cs-pkg-top">
                  <span className="cs-pill">{validityPill(p)}</span>
                  <span className={`cs-tag ${p.tag === "RECOMMENDED" ? "is-rec" : ""}`}>{p.tag}</span>
                </div>
                <h3 className="cs-pkg-name">{p.name}</h3>
                <div className="cs-pkg-price">
                  <strong>{money(p.prices.NGN, "NGN")}</strong>
                  <span>{usdLabel(p.prices.USD)}</span>
                </div>
                {p.extraDays > 0 && (
                  <p className="cs-pkg-extra">
                    And if life gets busy, you have an extra {p.extraDays} days to use any remaining credits, at your own
                    pace.
                  </p>
                )}
                <div className="cs-pkg-row">
                  <span>Credits included</span>
                  <strong>{formatCredits(p.credits)}</strong>
                </div>
                <div className="cs-bonus">
                  {p.bonus > 0 ? (
                    <>
                      <p className="cs-bonus-title">
                        <Gift size={18} aria-hidden="true" /> {formatCredits(p.bonus)} bonus credits
                      </p>
                      <p className="cs-bonus-sub">{extraCallMinutes(Math.floor(p.bonus / rates.call))}</p>
                    </>
                  ) : (
                    <p className="cs-bonus-none">
                      No bonus credits with this package. Bonus rewards start from the Growth package. Swipe to explore.
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  className={`cs-btn ${isSel ? "" : "cs-btn-outline"}`}
                  onClick={() => select(i)}
                  aria-pressed={isSel}
                >
                  {isSel ? "Selected" : "Select package"}
                </button>
              </article>
            );
          })}
        </div>
        <div className="cs-dots" role="tablist" aria-label="Packages">
          {packages.map((p, i) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={i === active}
              aria-label={p.name}
              className={`cs-dot ${i === active ? "is-active" : ""}`}
              onClick={() => select(i)}
            />
          ))}
        </div>
      </section>

      <section className="cs-section">
        <h2 className="cs-h2">Your selected package</h2>
        <div className="cs-card cs-summary">
          <div className="cs-summary-head">
            <strong>{selected.name}</strong>
            <div className="cs-summary-price">
              <strong>{money(selected.prices.NGN, "NGN")}</strong>
              <span>{usdLabel(selected.prices.USD)}</span>
            </div>
          </div>
          <div className="cs-line">
            <span>Package validity</span>
            <strong>{selected.days} days</strong>
          </div>
          {selected.extraDays > 0 && (
            <>
              <div className="cs-line">
                <span>Extra time to use your credits</span>
                <strong>{selected.extraDays} additional days</strong>
              </div>
              <p className="cs-line-note">
                If you get busy, you have a little more time to use any credits left in your balance.
              </p>
            </>
          )}
          <div className="cs-line">
            <span>Regular credits</span>
            <strong>{formatCredits(selected.credits)}</strong>
          </div>
          {/* Sheriff 2026-12-17: bonus row shows 0 when there's no bonus. */}
          <div className="cs-line">
            <span>Bonus Group Call credits</span>
            <strong>{formatCredits(selected.bonus)}</strong>
          </div>
          {selected.bonus > 0 && (
            <div className="cs-line">
              <span>Extra personal call time</span>
              <strong>{formatCredits(Math.floor(selected.bonus / rates.call))} minutes</strong>
            </div>
          )}
          <div className="cs-line cs-total">
            <span>Total credits</span>
            <strong>{formatCredits(total)}</strong>
          </div>
        </div>
      </section>

      <section className="cs-section">
        <h2 className="cs-h2">What your credits can do</h2>
        <div className="cs-can">
          <div className="cs-card cs-can-tile">
            <Mic size={20} className="cs-can-icon" aria-hidden="true" />
            <span className="cs-eyebrow">AI FEEDBACK</span>
            <strong className="cs-can-num">{formatCredits(aiReviews)}</strong>
            <span className="cs-can-unit">1-minute reviews</span>
            <span className="cs-can-rate">{rates.ai} credits per minute</span>
            <span className="cs-can-note">If all your credits are used on AI Feedback.</span>
          </div>
          <div className="cs-card cs-can-tile">
            <Users size={20} className="cs-can-icon" aria-hidden="true" />
            <span className="cs-eyebrow">GROUP CALLS</span>
            <strong className="cs-can-num">{formatCredits(callMinutes)}</strong>
            <span className="cs-can-unit">Personal call minutes</span>
            <span className="cs-can-rate">{rates.call} credits per minute</span>
            <span className="cs-can-note">If all your credits are used on Group Calls.</span>
          </div>
        </div>

        <div className="cs-card cs-split">
          <p className="cs-split-title">
            <PieChart size={20} aria-hidden="true" /> Prefer to split your credits?
          </p>
          <p className="cs-split-text">
            You can use your regular credits across AI Feedback and Group Calls in any combination. Bonus credits are
            reserved for Group Calls and are used first.
          </p>
          <span className="cs-eyebrow cs-split-label">EXAMPLE: 50/50 SPLIT</span>
          <div className="cs-line">
            <span>AI Feedback</span>
            <strong>{formatCredits(splitReviews)} reviews</strong>
          </div>
          <div className="cs-line">
            <span>Group Calls</span>
            <strong>{formatCredits(splitMinutes)} minutes</strong>
          </div>
          <p className="cs-line-note">
            Illustrative split using half of your regular credits for each service, with bonus credits added to Group
            Calls.
          </p>
        </div>

        <div className="cs-card cs-own">
          <p className="cs-split-title">
            <Info size={20} aria-hidden="true" /> You are only charged for your own time.
          </p>
          <p className="cs-split-text">
            For example, if you spend 30 minutes in a call with 20 other participants, only your 30 minutes are
            deducted from your credits. Each participant pays for their own time.
          </p>
        </div>
      </section>

      {payError && !choosingCurrency && (
        <p className="cs-error" role="alert">
          {payError}
        </p>
      )}
      <button
        type="button"
        className="cs-btn cs-continue"
        onClick={onContinue}
        disabled={starting || data.available === false}
      >
        {starting ? "Opening secure payment…" : `Continue to payment · ${money(selected.prices.NGN, "NGN")}`}
      </button>

      {choosingCurrency && (
        <div
          className="cs-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !starting) setChoosingCurrency(false);
          }}
        >
          <section className="cs-dialog" role="dialog" aria-modal="true" aria-label="Pay in">
            <button
              type="button"
              className="cs-dialog-close"
              aria-label="Close"
              onClick={() => setChoosingCurrency(false)}
              disabled={starting}
            >
              <X size={20} />
            </button>
            <div className="cs-currency" role="radiogroup" aria-label="Pay in">
              {data.currencies.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={currency === c}
                  className={`cs-chip ${currency === c ? "is-active" : ""}`}
                  onClick={() => setCurrency(c)}
                >
                  {c === "NGN" ? "Naira (₦)" : "Dollars ($)"}
                </button>
              ))}
            </div>
            {payError && (
              <p className="cs-error" role="alert">
                {payError}
              </p>
            )}
            <button type="button" className="cs-btn" onClick={() => pay(currency)} disabled={starting}>
              {starting
                ? "Opening secure payment…"
                : `Continue to payment · ${currency === "USD" ? usdLabel(selected.prices.USD) : money(selected.prices.NGN, "NGN")}`}
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
