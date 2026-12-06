// Round 43 (Sheriff): the + menu (Create a post) and the three post screens:
// Share a win (our earlier Share a Win design, without the review note),
// Start a discussion and Find a speaking partner. Each shows
// "<name> / Posting to Loquiex Club". Sheriff's words, word for word.
import { useEffect, useState } from "react";
import { ArrowLeft, ChevronRight, ClipboardPaste, MessagesSquare, Trophy, Users } from "lucide-react";
import api from "../../api/axios";
import "../../Pages/Profile.css";
import { Avatar } from "./ClubPost";
import { errorText, me } from "./clubUtils";

const RULES_LONG =
  "Please keep Loquiex Club respectful. Spam, offensive language, harassment and inappropriate content are not allowed. Posts that violate these rules may be removed by the Loquiex team.";
const RULES_SHORT =
  "Keep the conversation respectful. Spam, harassment, offensive language and inappropriate content are not allowed.";

const OPTIONS = [
  ["win", Trophy, "Share a win", "Celebrate a milestone or something you're proud of"],
  ["discussion", MessagesSquare, "Start a discussion", "Ask a question, share an opinion or start a conversation"],
  ["partner", Users, "Find a speaking partner", "Connect with someone to practise speaking together"],
];

export function CreatePostSheet({ onClose, onPick }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="cl-sheet-backdrop" onClick={onClose}>
      <div
        className="cl-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cl-sheet-title"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="cl-sheet-grip" aria-hidden="true" />
        <h2 id="cl-sheet-title" className="cl-sheet-title">
          Create a post
        </h2>
        <p className="cl-sheet-sub">What would you like to share?</p>
        <div className="cl-sheet-list">
          {OPTIONS.map(([kind, Icon, title, text]) => (
            <button key={kind} type="button" className="cl-sheet-option" onClick={() => onPick(kind)}>
              <span className="cl-sheet-icon">
                <Icon size={24} aria-hidden="true" />
              </span>
              <span className="cl-sheet-text">
                <strong>{title}</strong>
                <span>{text}</span>
              </span>
              <ChevronRight size={22} aria-hidden="true" />
            </button>
          ))}
        </div>
        <p className="cl-rules">{RULES_LONG}</p>
      </div>
    </div>
  );
}

function Poster() {
  const person = me();
  return (
    <div className="cl-poster">
      <Avatar person={person} size="lg" />
      <div>
        <strong>{person.name}</strong>
        <span>Posting to Loquiex Club</span>
      </div>
    </div>
  );
}

function TopBar({ title, onCancel }) {
  return (
    <div className="cl-topbar">
      <button type="button" className="cl-icon-btn" aria-label="Back" onClick={onCancel}>
        <ArrowLeft size={22} />
      </button>
      <h1>{title}</h1>
      <button type="button" className="cl-cancel" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}

export function ClubComposer({ kind, onCancel, onPublished, onError }) {
  const limit = kind === "partner" ? 100 : 280;
  const [text, setText] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const publish = async (event) => {
    event.preventDefault();
    if (!text.trim()) {
      setError(
        kind === "win"
          ? "Type your win first, then tap Share my win."
          : kind === "partner"
            ? "Write a short note first."
            : "Write something first.",
      );
      return;
    }
    if (kind === "partner" && !code.trim()) {
      setError("Enter your Group Practice code.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.post("/api/club/posts", { kind, text: text.trim(), code: code.trim() });
      onPublished();
    } catch (e) {
      onError?.(e);
      setError(errorText(e, "Could not publish. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  const paste = async () => {
    try {
      const value = await navigator.clipboard.readText();
      if (value) setCode(value.trim().slice(0, 20));
    } catch {
      setError("Paste isn't allowed here. Type your code instead.");
    }
  };

  const textarea = (placeholder, id) => (
    <>
      <textarea
        id={id}
        className="cl-textarea"
        value={text}
        maxLength={limit}
        rows={6}
        placeholder={placeholder}
        onChange={(e) => {
          setText(e.target.value);
          setError("");
        }}
      />
      <span className="cl-count">
        {text.length}/{limit}
      </span>
    </>
  );

  if (kind === "win") {
    // Sheriff: exactly our earlier Share a Win page (Profile > Share a Win),
    // with only two things added: the "<name> / Posting to Loquiex Club" line
    // and the community guideline. The "every submission is reviewed" note
    // is removed (Club wins are not approved one by one).
    return (
      <div className="profile-content pf-win-page cl-win-page">
        <button type="button" className="pf-back pf-back-link" onClick={onCancel}>
          <ArrowLeft size={18} /> Loquiex Club
        </button>

        <header className="pf-page-header">
          <h1>Share a Win</h1>
          <p>Your communication journey deserves to be celebrated.</p>
        </header>

        <Poster />

        <section className="pf-panel pf-win-hero">
          <span className="pf-row-icon pf-win-hero-icon">
            <Trophy size={26} />
          </span>
          <span className="pf-win-hero-text">
            <h2>What&apos;s a communication win you&apos;re celebrating today?</h2>
            <p>Big or small, tell us about the moment.</p>
          </span>
        </section>

        <form className="pf-win-form" onSubmit={publish}>
          <label className="pf-win-label" htmlFor="cl-win-text">
            Your win
          </label>
          <textarea
            id="cl-win-text"
            className="pf-win-textarea"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError("");
            }}
            maxLength={limit}
            rows={5}
            placeholder='E.g. "I finally spoke up in a meeting at work."'
          />
          <span className="pf-win-count">
            {text.length}/{limit}
          </span>
          {error && <p className="form-error">{error}</p>}
          <button type="submit" className="pf-win-submit" disabled={busy}>
            {busy ? "Sharing..." : "Share my win"}
          </button>
        </form>

        <p className="cl-rules cl-win-rules">{RULES_SHORT}</p>
      </div>
    );
  }

  if (kind === "discussion") {
    return (
      <form className="cl-compose" onSubmit={publish}>
        <TopBar title="Start a discussion" onCancel={onCancel} />
        <Poster />
        <label className="cl-label cl-label-lg" htmlFor="cl-disc-text">
          What&apos;s on your mind?
        </label>
        <p className="cl-help">Ask a question, share an opinion, or start a conversation.</p>
        {textarea("Write something...", "cl-disc-text")}
        {error && <p className="cl-error">{error}</p>}
        <button type="submit" className="cl-btn cl-btn-wide" disabled={busy}>
          {busy ? "Publishing..." : "Publish discussion"}
        </button>
        <p className="cl-rules">{RULES_SHORT}</p>
      </form>
    );
  }

  return (
    <form className="cl-compose" onSubmit={publish}>
      <TopBar title="Find a speaking partner" onCancel={onCancel} />
      <Poster />
      <label className="cl-label cl-label-lg" htmlFor="cl-partner-text">
        Add a note
      </label>
      <p className="cl-help">
        Tell members your practice topic, whether the session is ongoing or scheduled, and the time.
      </p>
      {textarea("Write a short note...", "cl-partner-text")}
      <hr className="cl-rule" />
      <label className="cl-label cl-label-lg" htmlFor="cl-partner-code">
        Your Group Practice Code
      </label>
      <div className="cl-code-input">
        <input
          id="cl-partner-code"
          value={code}
          maxLength={20}
          autoCapitalize="characters"
          autoComplete="off"
          placeholder="Enter or paste your code"
          onChange={(e) => {
            setCode(e.target.value);
            setError("");
          }}
        />
        <button type="button" onClick={paste}>
          <ClipboardPaste size={18} aria-hidden="true" /> Paste
        </button>
      </div>
      {error && <p className="cl-error">{error}</p>}
      <button type="submit" className="cl-btn cl-btn-wide" disabled={busy}>
        {busy ? "Publishing..." : "Publish invitation"}
      </button>
      <p className="cl-rules">
        Share your Group Practice code so members can join an ongoing session or prepare for one you&apos;ve
        scheduled.
      </p>
    </form>
  );
}
