// Round 43 (Sheriff): Accountability tab, from Sheriff's "before / after
// submitting check-in" screens. Challenges are created in Admin > Club.
// A member's first check-in counts them as Committed.
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, ChevronRight, CircleCheck, ImagePlus, Target, Upload } from "lucide-react";
import api from "../../api/axios";
import { Avatar } from "./ClubPost";
import { errorText } from "./clubUtils";

function startedLabel(startDate) {
  const d = new Date(`${startDate}T12:00:00Z`);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
}

const remaining = (n) => `${n} ${n === 1 ? "day" : "days"} remaining`;

export default function ClubAccountability({ onBack, onError }) {
  const [challenge, setChallenge] = useState(undefined);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .get("/api/club/challenge")
      .then(({ data }) => setChallenge(data.challenge || null))
      .catch((e) => {
        onError?.(e);
        setError(errorText(e, "Could not load the challenge."));
        setChallenge(null);
      });
  }, [onError]);

  return (
    <section className="cl-card cl-acc" aria-labelledby="cl-acc-title">
      <div className="cl-acc-top">
        <button type="button" className="cl-icon-btn" aria-label="Back" onClick={onBack}>
          <ArrowLeft size={22} />
        </button>
        <h2 id="cl-acc-title">Accountability Circle</h2>
      </div>

      {challenge === undefined && <p className="cl-muted">Loading…</p>}
      {error && <p className="cl-empty">{error}</p>}
      {challenge === null && !error && <p className="cl-empty">No active challenge right now.</p>}
      {challenge && <Challenge challenge={challenge} onChange={setChallenge} onError={onError} />}
    </section>
  );
}

function Challenge({ challenge: c, onChange, onError }) {
  const submitted = c.today?.submitted;
  return (
    <>
      <span className="cl-pill cl-pill-active">ACTIVE CHALLENGE</span>
      <h3 className="cl-acc-title">{c.title}</h3>
      <p className="cl-faint">Created by Loquiex · Started {startedLabel(c.startDate)}</p>
      <hr className="cl-rule" />

      <h4 className="cl-acc-h">Challenge overview</h4>
      <div className="cl-stats">
        <div>
          <strong>{c.totalDays}</strong>
          <span>Total days</span>
        </div>
        <div>
          <strong>{c.committed}</strong>
          <span>Committed</span>
        </div>
        <div>
          <strong>{c.daysLeft}</strong>
          <span>Days left</span>
        </div>
      </div>
      <hr className="cl-rule" />

      <div className="cl-acc-cols">
      <div className="cl-acc-col">
      <div className="cl-acc-row">
        <h4 className="cl-acc-h">Daily check-in</h4>
        <span className={`cl-pill ${submitted ? "cl-pill-done" : "cl-pill-pending"}`}>
          {submitted ? "Submitted" : "Pending"}
        </span>
      </div>

      <div className="cl-checkin">
        <div className="cl-checkin-top">
          <div>
            <p className="cl-eyebrow">TODAY&apos;S CHECK-IN</p>
            <p className="cl-checkin-day">Day {c.day}</p>
            <p className="cl-faint">{remaining(c.daysLeft)}</p>
          </div>
          <span className={`cl-target${submitted ? " is-done" : ""}`} aria-hidden="true">
            {submitted ? <CircleCheck size={40} strokeWidth={1.6} /> : <Target size={40} strokeWidth={1.6} />}
          </span>
        </div>
        <hr className="cl-rule" />
        {submitted ? <Submitted c={c} /> : <CheckInForm c={c} onChange={onChange} onError={onError} />}
      </div>
      </div>

      <hr className="cl-rule cl-acc-split" />
      <div className="cl-acc-col">
        <Progress c={c} />
      </div>
      </div>
    </>
  );
}

function CheckInForm({ c, onChange, onError }) {
  const input = useRef(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview]);

  const submit = async () => {
    if (!file) {
      setError("Choose your practice image first.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      form.append("evidence", file);
      const { data } = await api.post(`/api/club/challenge/${c.id}/checkin`, form);
      onChange(data.challenge);
    } catch (e) {
      onError?.(e);
      setError(errorText(e, "Could not submit your check-in. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p className="cl-checkin-q">Have you completed today&apos;s practice?</p>
      <p className="cl-help">
        Complete your speaking practice on Loquiex and share evidence of your progress below.
      </p>
      <button type="button" className="cl-upload" onClick={() => input.current?.click()}>
        {preview ? (
          <img src={preview} alt="Your practice evidence" className="cl-upload-preview" />
        ) : (
          <span className="cl-upload-icon">
            <ImagePlus size={26} aria-hidden="true" />
          </span>
        )}
        <strong>Upload practice evidence</strong>
        <span className="cl-help">
          When you finish practising on Loquiex, tap the Share button, download the image, then upload the image
          here.
        </span>
        <span className="cl-upload-pick">
          Choose image <Upload size={16} aria-hidden="true" />
        </span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const picked = e.target.files?.[0] || null;
          setFile(picked);
          setPreview(picked ? URL.createObjectURL(picked) : "");
          setError("");
        }}
      />
      {error && <p className="cl-error">{error}</p>}
      <button type="button" className="cl-btn cl-btn-light cl-btn-wide" onClick={submit} disabled={busy}>
        {busy ? "Submitting..." : "Submit check-in"}
      </button>
      <p className="cl-rules">Your submission will be visible to other challenge participants.</p>
    </>
  );
}

function Submitted({ c }) {
  return (
    <>
      <div className="cl-done">
        <p className="cl-done-title">
          <CircleCheck size={20} aria-hidden="true" /> Check-in completed!
        </p>
        <p>
          You&apos;ve successfully submitted your practice evidence for Day {c.day}. Keep showing up and building your
          speaking skills.
        </p>
      </div>
      <p className="cl-checkin-q">Your submitted evidence</p>
      <div className="cl-evidence">
        {c.today.imageUrl ? (
          <a href={c.today.imageUrl} target="_blank" rel="noreferrer" className="cl-evidence-thumb">
            <img src={c.today.imageUrl} alt={`Day ${c.day} practice evidence`} />
          </a>
        ) : (
          <span className="cl-evidence-thumb" />
        )}
        <div>
          <strong>Day {c.day} practice evidence</strong>
          <span>Submitted successfully</span>
          <span>Today</span>
        </div>
        <Check size={22} className="cl-evidence-check" aria-hidden="true" />
      </div>
      {!c.isLastDay && (
        <>
          <hr className="cl-rule" />
          <p className="cl-eyebrow">YOUR NEXT STEP</p>
          <p className="cl-checkin-q">Come back tomorrow for Day {c.day + 1}.</p>
          <p className="cl-help">Your next check-in will be available when the next challenge day begins.</p>
        </>
      )}
    </>
  );
}

function Progress({ c }) {
  const [all, setAll] = useState(false);
  const shown = all ? c.members : c.members.slice(0, 5);
  return (
    <>
      <div className="cl-acc-row">
        <h4 className="cl-acc-h">Member progress</h4>
        <span className="cl-faint">
          {c.committed} {c.committed === 1 ? "participant" : "participants"}
        </span>
      </div>
      <p className="cl-help">See how everyone is progressing through the challenge.</p>
      <ul className="cl-progress">
        {shown.map((m, i) => (
          <li key={i}>
            <Avatar person={m} size="md" />
            <div className="cl-progress-mid">
              <span>{m.name}</span>
              <span className="cl-bar">
                <span style={{ width: `${Math.min(100, (m.count / c.totalDays) * 100)}%` }} />
              </span>
            </div>
            <strong>
              {m.count}/{c.totalDays}
            </strong>
          </li>
        ))}
      </ul>
      {c.members.length > 5 && !all && (
        <button type="button" className="cl-link cl-see-all" onClick={() => setAll(true)}>
          See all participants <ChevronRight size={18} aria-hidden="true" />
        </button>
      )}
    </>
  );
}
