// Round 14 (Sheriff): Admin > Emails. The automatic emails (sent through
// Resend). Each one can be switched on or off, and its subject and text
// edited. {name} and the other words in curly brackets are filled in for
// each member.
import { useEffect, useState } from "react";
import { Mail } from "lucide-react";
import api from "../api/axios";
import "./Admin.css";
import "./AdminRound14.css";

const WORDS = {
  welcome: ["{name}", "{support}"],
  trial_started: ["{name}", "{date}", "{time}", "{support}"],
  trial_ending: ["{name}", "{date}", "{time}", "{support}"],
  trial_ended: ["{name}", "{date}", "{time}", "{support}"],
  sub_confirmed: ["{name}", "{plan}", "{date}", "{renewal}", "{start}", "{method}", "{support}"],
  payment_success: ["{name}", "{item}", "{amount}", "{reference}", "{date}", "{renewal}", "{start}", "{method}", "{support}"],
  payment_failed: ["{name}", "{item}", "{amount}", "{reference}", "{date}", "{support}"],
  sub_expiring: ["{name}", "{plan}", "{date}", "{support}"],
  sub_expired: ["{name}", "{plan}", "{date}", "{support}"],
  account_deleted: ["{name}", "{date}", "{support}"],
  team_invite: ["{admin}", "{team}", "{plan}", "{support}"],
};

function EmailCard({ email, onSaved }) {
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState(email.subject);
  const [body, setBody] = useState(email.body);
  // Round 22 (Sheriff): optional brand button with its own text and link.
  const [buttonOn, setButtonOn] = useState(email.button.on);
  const [buttonLabel, setButtonLabel] = useState(email.button.label);
  const [buttonLink, setButtonLink] = useState(email.button.link);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const save = async (patch) => {
    setBusy(true);
    setNote("");
    try {
      const { data } = await api.put(`/api/admin/emails/${email.key}`, patch);
      onSaved(data.email);
      if (!("enabled" in patch)) {
        setNote("Saved.");
        // Round 32 (Sheriff): the email closes after saving.
        setOpen(false);
      }
    } catch (err) {
      setNote(err.response?.data?.message || "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  const buttonChanged =
    buttonOn !== email.button.on ||
    buttonLabel !== email.button.label ||
    buttonLink !== email.button.link;
  const changed = subject !== email.subject || body !== email.body || buttonChanged;
  const buttonReady =
    !buttonOn || (buttonLabel.trim() && (email.button.fixedLink || buttonLink.trim()));

  return (
    <article className={`adm-card adm-email${email.enabled ? "" : " is-off"}`}>
      <div className="adm-email-top">
        <span className="adm-history-icon" aria-hidden="true">
          <Mail size={16} />
        </span>
        <div className="adm-email-title">
          <strong>{email.label}</strong>
          <span>{email.when}</span>
          <span>
            {email.sentCount} sent
          </span>
        </div>
        <label className="adm-switch">
          <input
            type="checkbox"
            checked={email.enabled}
            disabled={busy}
            onChange={(e) => save({ enabled: e.target.checked })}
          />
          <span className="adm-switch-track" aria-hidden="true" />
          <span className="adm-sr">{email.enabled ? "On" : "Off"}</span>
        </label>
      </div>
      <button type="button" className="adm-text-btn" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        {open ? "Close" : "Edit email"}
      </button>
      {open && (
        <div className="adm-form">
          <label className="adm-field">
            <span>Subject</span>
            <input value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} />
          </label>
          <label className="adm-field">
            <span>Text</span>
            <textarea rows={7} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} />
            <small>
              You can use {WORDS[email.key].join(", ")}. Leave a blank line to start a new paragraph.
              {/* Round 24 (Sheriff) */}
              {" "}Type {"{button}"} on its own line to place the button there; otherwise it goes at the end.
            </small>
          </label>
          {/* Round 37: the restore button can't be switched off. */}
          {!email.button.alwaysOn && (
            <label className="adm-check">
              <input type="checkbox" checked={buttonOn} onChange={(e) => setButtonOn(e.target.checked)} />
              Add a button
            </label>
          )}
          {buttonOn && (
            <>
              <label className="adm-field">
                <span>Button text</span>
                <input value={buttonLabel} maxLength={60} onChange={(e) => setButtonLabel(e.target.value)} />
              </label>
              {email.button.fixedLink ? (
                <small className="adm-note">
                  {email.key === "account_deleted"
                    ? "The button opens each member's own restore link. It works for 30 days. {date} is the last day they can restore."
                    : "The button opens each team's own invitation link."}
                </small>
              ) : (
                <label className="adm-field">
                  <span>Button link</span>
                  <input
                    type="url"
                    inputMode="url"
                    value={buttonLink}
                    maxLength={500}
                    placeholder="https://loquiex.app/app/membership"
                    onChange={(e) => setButtonLink(e.target.value)}
                  />
                  <small>Paste a full link starting with https://</small>
                </label>
              )}
            </>
          )}
          <button
            type="button"
            className="adm-primary"
            disabled={busy || !changed || !subject.trim() || !body.trim() || !buttonReady}
            onClick={() =>
              save({ subject, body, button: { on: buttonOn, label: buttonLabel, link: buttonLink } })
            }
          >
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      )}
      {note && (
        <p className="adm-note" role="status">
          {note}
        </p>
      )}
    </article>
  );
}

export default function AdminEmails() {
  const [emails, setEmails] = useState(null);
  const [configured, setConfigured] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .get("/api/admin/emails")
      .then((r) => {
        setEmails(r.data.emails);
        setConfigured(r.data.configured);
      })
      .catch((e) => setError(e.response?.data?.message || "Could not load the emails."));
  }, []);

  return (
    <section className="adm-section">
      <header className="adm-head">
        <div>
          <p className="admin-overview-eyebrow">Admin dashboard</p>
          <h1>Emails</h1>
          <p className="adm-sub">Automatic emails. Switch each one on or off and edit its text.</p>
        </div>
      </header>
      {error && (
        <p className="admin-overview-error" role="alert">
          {error}
        </p>
      )}
      {!configured && (
        <p className="adm-warn" role="note">
          Emails can&apos;t be sent yet: set RESEND_API_KEY and EMAIL_FROM on Render.
        </p>
      )}
      {!emails && !error && (
        <p className="adm-empty" role="status">
          Loading…
        </p>
      )}
      <div className="adm-emails">
        {(emails || []).map((email) => (
          <EmailCard
            key={email.key}
            email={email}
            onSaved={(updated) =>
              setEmails((list) => list.map((x) => (x.key === updated.key ? updated : x)))
            }
          />
        ))}
      </div>
    </section>
  );
}
