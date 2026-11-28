// Round 31 (Sheriff): Admin > Free Infinity. Emails added here get Loquiex
// Infinity free (no payment, no end date) once the account exists.
// Removing an email takes it away.
import { useEffect, useState } from "react";
import api from "../api/axios";
import "./Admin.css";
import "./AdminRound14.css";

export default function AdminFreeInfinity() {
  const [emails, setEmails] = useState([]);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .get("/api/admin/free-infinity")
      .then(({ data }) => setEmails(data.emails || []))
      .catch((e) => setError(e.response?.data?.message || "Could not load the list."));
  }, []);

  const add = async (event) => {
    event.preventDefault();
    if (!value.trim()) return;
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post("/api/admin/free-infinity", { email: value });
      setEmails(data.emails || []);
      setValue("");
    } catch (e) {
      setError(e.response?.data?.message || "Could not add the email.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (email) => {
    setBusy(true);
    setError("");
    try {
      const { data } = await api.delete("/api/admin/free-infinity", { data: { email } });
      setEmails(data.emails || []);
    } catch (e) {
      setError(e.response?.data?.message || "Could not remove the email.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="adm-section">
      <header className="adm-head">
        <div>
          <p className="admin-overview-eyebrow">Admin dashboard</p>
          <h1>Free Infinity</h1>
          <p className="adm-sub">These emails get Loquiex Infinity free once they create their account.</p>
        </div>
      </header>
      {error && (
        <p className="admin-overview-error" role="alert">
          {error}
        </p>
      )}
      <article className="adm-card">
        <form className="adm-form" onSubmit={add}>
          <label className="adm-field">
            <span>Email</span>
            <input type="email" value={value} onChange={(e) => setValue(e.target.value)} />
          </label>
          <button type="submit" className="adm-primary" disabled={busy || !value.trim()}>
            Add email
          </button>
        </form>
      </article>
      <article className="adm-card adm-list">
        {emails.length === 0 ? (
          <p className="adm-empty">No emails yet.</p>
        ) : (
          <ul>
            {emails.map((email) => (
              <li key={email}>
                {email}
                <button type="button" className="adm-text-btn" disabled={busy} onClick={() => remove(email)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </article>
    </section>
  );
}
