// Product page for one Learn resource: opens from Get Access on Learn.
import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Check, Loader2, X } from "lucide-react";
import ResourceView from "../Components/learn/ResourceView";
import useBookCheckout from "../Components/learn/useBookCheckout";
import { claimFreeResource, loadResource, setSaved } from "../lib/learn";
import "../styles/Learn.css";

export default function LearnResource() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    loadResource(slug)
      .then((d) => {
        setData(d);
        setError("");
      })
      .catch((e) => {
        if (e.response?.data?.code === "LEARN_CLOSED") navigate("/app/learn", { replace: true });
        else setError(e.response?.data?.message || "Couldn't load this resource. Please try again.");
      });
  }, [slug, navigate]);

  useEffect(load, [load]);

  const onAdded = useCallback((library) => setData((d) => (d ? { ...d, library } : d)), []);
  const { openBuy, dialog, payment, setPayment, checkPayment } = useBookCheckout({
    currencies: data?.currencies?.length ? data.currencies : ["NGN"],
    available: data?.available,
    onAdded,
  });

  if (error) {
    return (
      <div className="learn-content lx-page">
        <div className="lx-banner lx-banner-failed" role="alert">
          <span>{error}</span>
          <button type="button" className="lx-link" onClick={load}>
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="learn-content lx-page">
        <p className="lx-muted" role="status">
          <Loader2 size={16} className="lx-spin" aria-hidden="true" /> Loading…
        </p>
      </div>
    );
  }

  const r = data.resource;
  const ownedIds = new Set((data.library || []).map((i) => i.bookId));
  const owned = r.books.every((b) => ownedIds.has(b));

  const onGet = async () => {
    if (!r.free) return openBuy(r);
    setBusy(true);
    try {
      const res = await claimFreeResource(r.id);
      setData((d) => ({ ...d, library: res.library }));
      setPayment({ kind: "added", productId: r.id });
    } catch (e) {
      setError(e.response?.data?.message || "Couldn't add this to your library. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const toggleSave = async () => {
    const next = !data.saved;
    setData((d) => ({ ...d, saved: next }));
    try {
      await setSaved(r.id, next);
    } catch {
      setData((d) => ({ ...d, saved: !next }));
    }
  };

  const read = () => {
    const first = r.books.find((b) => ownedIds.has(b));
    if (r.books.length > 1) navigate("/app/learn?tab=library");
    else navigate(`/app/learn/read/${first}`);
  };

  return (
    <div className="learn-content lx-page lr-product">
      {payment && (
        <div className={`lx-banner lx-banner-${payment.kind}`} role="status">
          {payment.kind === "checking" && (
            <>
              <Loader2 size={18} className="lx-spin" aria-hidden="true" />
              <span>Confirming your payment…</span>
            </>
          )}
          {payment.kind === "added" && (
            <>
              <Check size={18} aria-hidden="true" />
              <span>
                <strong>{r.title}</strong> is in your library. Happy reading!
              </span>
            </>
          )}
          {payment.kind === "pending" && (
            <>
              <span>We haven’t received confirmation of your payment yet.</span>
              <button type="button" className="lx-link" onClick={() => checkPayment(payment.reference)}>
                Check again
              </button>
            </>
          )}
          {payment.kind === "failed" && <span>Your payment didn’t go through, so you weren’t charged. You can try again.</span>}
          {payment.kind !== "checking" && (
            <button type="button" className="lx-banner-close" aria-label="Dismiss" onClick={() => setPayment(null)}>
              <X size={16} />
            </button>
          )}
        </div>
      )}
      <ResourceView
        resource={r}
        onBack={() => navigate("/app/learn")}
        saved={data.saved}
        onToggleSave={toggleSave}
        owned={owned}
        onGet={onGet}
        onRead={read}
        busy={busy}
      />
      {dialog}
    </div>
  );
}
