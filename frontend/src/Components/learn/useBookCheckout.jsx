// Buying a Learn resource: the "You pay" pop-up, Paystack and the check that
// the payment arrived. Used by the Learn page and the product page.
import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";
import {
  isPaystackUrl,
  openPaystackPopup,
  preloadPaystack,
} from "../../lib/paystackPopup";
import { money, startBookCheckout, verifyBookPayment } from "../../lib/learn";

export default function useBookCheckout({ currencies = ["NGN"], available = true, onAdded }) {
  const [buying, setBuying] = useState(null); // resource card
  const [currency, setCurrency] = useState("NGN");
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const [payment, setPayment] = useState(null);

  useEffect(() => {
    preloadPaystack();
  }, []);

  const checkPayment = useCallback(
    async (reference) => {
      setPayment({ kind: "checking", reference });
      try {
        const r = await verifyBookPayment(reference);
        if (r.payment.added) {
          setPayment({ kind: "added", productId: r.payment.productId });
          onAdded?.(r.library, r.payment.productId);
        } else if (r.payment.status === "pending") {
          setPayment({ kind: "pending", reference });
        } else {
          setPayment({ kind: "failed", reference });
        }
      } catch {
        setPayment({ kind: "pending", reference });
      }
    },
    [onAdded],
  );

  const openBuy = (resource) => {
    setError("");
    setCurrency(currencies.includes(currency) ? currency : "NGN");
    setBuying(resource);
  };

  const goToPayment = async () => {
    if (!buying || starting) return;
    setStarting(true);
    setError("");
    try {
      const r = await startBookCheckout(buying.id, currency, true);
      let result;
      try {
        if (!r.accessCode) throw Object.assign(new Error(), { code: "POPUP_UNAVAILABLE" });
        result = await openPaystackPopup(r.accessCode, r.reference);
      } catch (err) {
        if (err.code !== "POPUP_UNAVAILABLE") throw err;
        const page = await startBookCheckout(buying.id, currency, false);
        if (!isPaystackUrl(page.authorizationUrl)) throw new Error("Unexpected payment page.", { cause: err });
        window.location.assign(page.authorizationUrl);
        return;
      }
      setStarting(false);
      setBuying(null);
      if (result.status === "success") {
        checkPayment(result.reference);
      } else {
        verifyBookPayment(result.reference)
          .then((v) => {
            if (v.payment.added) {
              setPayment({ kind: "added", productId: v.payment.productId });
              onAdded?.(v.library, v.payment.productId);
            }
          })
          .catch(() => {});
      }
    } catch (e) {
      setError(e.response?.data?.message || "Couldn’t start the payment. Please try again.");
      setStarting(false);
    }
  };

  useEffect(() => {
    if (!buying) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape" && !starting) setBuying(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [buying, starting]);

  const price = buying?.prices?.[currency];

  const dialog = buying ? (
    <div
      className="learn-notify-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !starting) setBuying(null);
      }}
    >
      <section className="learn-notify-dialog lx-buy" role="dialog" aria-modal="true" aria-labelledby="lx-buy-title">
        <button className="learn-notify-close" type="button" aria-label="Close" onClick={() => setBuying(null)} disabled={starting}>
          <X size={20} />
        </button>
        <div className="lx-buy-head">
          {buying.cover ? <img className="lr-buy-cover" src={buying.cover} alt="" /> : <span className="lr-buy-cover lr-plain-cover" aria-hidden="true">{buying.title}</span>}
          <div>
            <h2 id="lx-buy-title">{buying.title}</h2>
          </div>
        </div>
        {currencies.length > 1 && (
          <div className="lx-currency" role="radiogroup" aria-label="Pay in">
            {currencies.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={currency === c} className={`learn-chip ${currency === c ? "active" : ""}`} onClick={() => setCurrency(c)}>
                {c === "NGN" ? "Naira (₦)" : "Dollars ($)"}
              </button>
            ))}
          </div>
        )}
        {price && (
          <div className="lx-buy-total">
            <span>You pay</span>
            <strong>{money(price.now, currency)}</strong>
            {price.now < price.full && <s>{money(price.full, currency)}</s>}
          </div>
        )}
        <p className="lx-muted">
          One payment, yours to keep. It goes straight into My Library and you can read it on any device.
        </p>
        {error && (
          <p className="learn-notify-error" role="alert">
            {error}
          </p>
        )}
        <button type="button" className="lx-cta lx-cta-block" onClick={goToPayment} disabled={starting || available === false}>
          {starting ? "Opening secure payment…" : "Pay now"}
        </button>
        {available === false && <p className="lx-muted">Payments aren’t available right now. Please try again later.</p>}
        <p className="lx-secure">Secure payment by Paystack</p>
      </section>
    </div>
  ) : null;

  return { openBuy, dialog, payment, setPayment, checkPayment };
}
