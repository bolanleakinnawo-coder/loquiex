// Credit Store > history icon: the credit packages bought.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, Loader2 } from "lucide-react";
import { formatCreditDate, formatCredits, loadPurchases } from "../lib/credits";
import { money } from "../lib/learn";
import "../styles/CreditStore.css";

export default function CreditPurchases() {
  const navigate = useNavigate();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");

  const fetchRows = () =>
    loadPurchases()
      .then((r) => {
        setRows(r);
        setError("");
      })
      .catch((e) => setError(e.response?.data?.message || "Couldn't load your purchases."));
  const load = () => {
    setError("");
    fetchRows();
  };
  useEffect(() => {
    fetchRows();
  }, []);

  return (
    <div className="cs-page">
      <header className="cs-top">
        <button type="button" className="cs-icon-btn" onClick={() => navigate("/app/credits")} aria-label="Back">
          <ChevronLeft size={22} />
        </button>
        <h1 className="cs-title">Purchases</h1>
      </header>
      {error && (
        <p className="cs-muted" role="alert">
          {error}{" "}
          <button type="button" className="cs-link" onClick={load}>
            Try again
          </button>
        </p>
      )}
      {!rows && !error && (
        <p className="cs-muted" role="status">
          <Loader2 size={16} className="cs-spin" aria-hidden="true" /> Loading…
        </p>
      )}
      {rows && rows.length === 0 && <p className="cs-muted">No purchases yet.</p>}
      {rows && rows.length > 0 && (
        <div className="cs-card cs-purchases">
          {rows.map((p) => (
            <div key={p.reference} className="cs-purchase">
              <div>
                <strong>{p.name}</strong>
                <span>{formatCreditDate(p.paidAt)}</span>
              </div>
              <div className="cs-purchase-amount">
                <strong>{money(p.amount, p.currency)}</strong>
                <span>{formatCredits(p.credits + p.bonus)} credits</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
