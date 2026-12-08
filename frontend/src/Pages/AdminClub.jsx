// Round 43 (Sheriff): Admin > Club.
// Access: tester emails (only they see the real Club) and the launch-day
//         switch "Open the Club to everyone".
// Challenges: create the challenges shown on the Accountability tab.
// Updates: post the updates shown at the top of the Community Feed.
//          Round 44: the founder's saved picture (add, change, remove) and
//          account email (her comments show the picture + "Founder, Loquiex").
// Posts: remove posts that break the community rules (reported ones first).
import { useCallback, useEffect, useState } from "react";
import api from "../api/axios";
import "./Admin.css";
import "./AdminRound14.css";

const TABS = [
  ["access", "Access"],
  ["challenges", "Challenges"],
  ["updates", "Updates"],
  ["posts", "Posts"],
];

const msg = (e, fallback) => e?.response?.data?.message || fallback;

function when(date) {
  return new Date(date).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export default function AdminClub() {
  const [tab, setTab] = useState("access");
  return (
    <section className="adm-section">
      <header className="adm-head">
        <div>
          <p className="admin-overview-eyebrow">Admin dashboard</p>
          <h1>Club</h1>
          <p className="adm-sub">Loquiex Club access, challenges, updates and posts.</p>
        </div>
      </header>
      <div className="adm-tabs" role="tablist" aria-label="Club">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? "active" : ""}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "access" && <Access />}
      {tab === "challenges" && <Challenges />}
      {tab === "updates" && <Updates />}
      {tab === "posts" && <Posts />}
    </section>
  );
}

function Access() {
  const [settings, setSettings] = useState(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .get("/api/admin/club/settings")
      .then(({ data }) => setSettings(data))
      .catch((e) => setError(msg(e, "Could not load Club settings.")));
  }, []);

  const call = async (fn) => {
    setBusy(true);
    setError("");
    try {
      const { data } = await fn();
      setSettings((s) => ({ ...s, ...data }));
      return true;
    } catch (e) {
      setError(msg(e, "Could not save."));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async (event) => {
    event.preventDefault();
    if (!value.trim()) return;
    if (await call(() => api.post("/api/admin/club/testers", { email: value }))) setValue("");
  };

  return (
    <>
      {error && (
        <p className="admin-overview-error" role="alert">
          {error}
        </p>
      )}
      {settings && (
        <>
          <article className="adm-card">
            <div className="adm-email-top">
              <div className="adm-email-title">
                <strong>Open the Club to everyone</strong>
                <span>
                  {settings.openToAll
                    ? "On: every member sees the Loquiex Club."
                    : "Off: only the tester emails below see the Club. Everyone else sees the Club coming soon page."}
                </span>
                <span>{settings.members} joined so far</span>
              </div>
              <label className="adm-switch">
                <input
                  type="checkbox"
                  checked={settings.openToAll}
                  disabled={busy}
                  onChange={(e) => call(() => api.put("/api/admin/club/open", { openToAll: e.target.checked }))}
                />
                <span className="adm-switch-track" aria-hidden="true" />
                <span className="adm-sr">{settings.openToAll ? "On" : "Off"}</span>
              </label>
            </div>
          </article>
          <article className="adm-card">
            <form className="adm-form" onSubmit={add}>
              <label className="adm-field">
                <span>Tester email</span>
                <input type="email" value={value} onChange={(e) => setValue(e.target.value)} />
              </label>
              <button type="submit" className="adm-primary" disabled={busy || !value.trim()}>
                Add email
              </button>
            </form>
          </article>
          <article className="adm-card adm-list">
            {settings.testers.length === 0 ? (
              <p className="adm-empty">No tester emails yet.</p>
            ) : (
              <ul>
                {settings.testers.map((email) => (
                  <li key={email}>
                    {email}
                    <button
                      type="button"
                      className="adm-text-btn"
                      disabled={busy}
                      onClick={() => call(() => api.delete("/api/admin/club/testers", { data: { email } }))}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </article>
        </>
      )}
    </>
  );
}

function Challenges() {
  const [list, setList] = useState(null);
  const [title, setTitle] = useState("");
  const [startDate, setStartDate] = useState("");
  const [totalDays, setTotalDays] = useState("30");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api
      .get("/api/admin/club/challenges")
      .then(({ data }) => setList(data.challenges || []))
      .catch((e) => setError(msg(e, "Could not load challenges.")));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const create = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post("/api/admin/club/challenges", { title, startDate, totalDays: Number(totalDays) });
      setTitle("");
      setStartDate("");
      setTotalDays("30");
      load();
    } catch (e) {
      setError(msg(e, "Could not create the challenge."));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (c) => {
    if (!window.confirm(`Delete "${c.title}" and all its check-ins?`)) return;
    setBusy(true);
    try {
      await api.delete(`/api/admin/club/challenges/${c.id}`);
      load();
    } catch (e) {
      setError(msg(e, "Could not delete the challenge."));
    } finally {
      setBusy(false);
    }
  };

  const status = (c) =>
    c.day < 1 ? `Starts ${c.startDate}` : c.day > c.totalDays ? "Finished" : `Running: day ${c.day} of ${c.totalDays}`;

  return (
    <>
      {error && (
        <p className="admin-overview-error" role="alert">
          {error}
        </p>
      )}
      <article className="adm-card">
        <form className="adm-form" onSubmit={create}>
          <label className="adm-field">
            <span>Title</span>
            <input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="30 Days of Better Speaking" />
          </label>
          <label className="adm-field">
            <span>Start date</span>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>
          <label className="adm-field">
            <span>Total days</span>
            <input type="number" min="1" max="366" value={totalDays} onChange={(e) => setTotalDays(e.target.value)} />
          </label>
          <button type="submit" className="adm-primary" disabled={busy || !title.trim() || !startDate || !totalDays}>
            Create challenge
          </button>
        </form>
        <p className="adm-sub">The running challenge shows on the Accountability tab. Day 1 is the start date.</p>
      </article>
      <article className="adm-card adm-list">
        {list === null ? (
          <p className="adm-empty">Loading…</p>
        ) : list.length === 0 ? (
          <p className="adm-empty">No challenges yet.</p>
        ) : (
          <ul>
            {list.map((c) => (
              <li key={c.id}>
                <span>
                  <strong>{c.title}</strong>
                  <br />
                  {status(c)} · {c.committed} committed
                </span>
                <button type="button" className="adm-text-btn" disabled={busy} onClick={() => remove(c)}>
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </article>
    </>
  );
}

function Founder() {
  const [founder, setFounder] = useState(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [inputKey, setInputKey] = useState(0);

  useEffect(() => {
    api
      .get("/api/admin/club/founder")
      .then(({ data }) => {
        setFounder(data);
        setEmail(data.email || "");
      })
      .catch((e) => setError(msg(e, "Could not load the founder settings.")));
  }, []);

  const call = async (fn, done) => {
    setBusy(true);
    setError("");
    setNote("");
    try {
      const { data } = await fn();
      setFounder(data);
      setNote(done);
    } catch (e) {
      setError(msg(e, "Could not save."));
    } finally {
      setBusy(false);
      setInputKey((k) => k + 1);
    }
  };

  const upload = (file) => {
    if (!file) return;
    const data = new FormData();
    data.append("photo", file);
    call(() => api.post("/api/admin/club/founder/photo", data), "Picture saved.");
  };

  if (!founder) {
    return error ? (
      <p className="admin-overview-error" role="alert">
        {error}
      </p>
    ) : null;
  }

  return (
    <article className="adm-card">
      <div className="adm-email-title">
        <strong>Founder profile picture</strong>
        <span>Shown on every update, and beside the founder&apos;s comments and replies in the Club.</span>
      </div>
      <div className="adm-founder-photo">
        {founder.photoUrl ? (
          <img src={founder.photoUrl} alt="Founder profile picture" />
        ) : (
          <span>No picture</span>
        )}
        <label className="adm-primary adm-file-btn">
          {founder.photoUrl ? "Change picture" : "Add picture"}
          <input
            key={inputKey}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={busy}
            onChange={(e) => upload(e.target.files?.[0])}
          />
        </label>
        {founder.photoUrl && (
          <button
            type="button"
            className="adm-text-btn"
            disabled={busy}
            onClick={() => call(() => api.delete("/api/admin/club/founder/photo"), "Picture removed.")}
          >
            Remove picture
          </button>
        )}
      </div>
      <form
        className="adm-form"
        onSubmit={(e) => {
          e.preventDefault();
          call(() => api.put("/api/admin/club/founder/email", { email }), "Email saved.");
        }}
      >
        <label className="adm-field">
          <span>Founder&apos;s account email (her comments and replies show the picture and &quot;Founder, Loquiex&quot;)</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
        </label>
        <button type="submit" className="adm-primary" disabled={busy || email.trim() === (founder.email || "")}>
          Save email
        </button>
      </form>
      {note && <p className="adm-sub">{note}</p>}
      {error && (
        <p className="admin-overview-error" role="alert">
          {error}
        </p>
      )}
    </article>
  );
}

function Updates() {
  const [list, setList] = useState(null);
  // Round 45: kind = Club announcement or Important community update
  // (members get a notification for the kind they left on).
  const [form, setForm] = useState({ authorName: "", authorRole: "", title: "", text: "", kind: "announcement" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api
      .get("/api/admin/club/updates")
      .then(({ data }) => setList(data.updates || []))
      .catch((e) => setError(msg(e, "Could not load updates.")));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const post = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = new FormData();
      Object.entries(form).forEach(([k, v]) => data.append(k, v));
      await api.post("/api/admin/club/updates", data);
      setForm((f) => ({ ...f, title: "", text: "" }));
      load();
    } catch (e) {
      setError(msg(e, "Could not post the update."));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (u) => {
    if (!window.confirm(`Remove the update "${u.title}"?`)) return;
    setBusy(true);
    try {
      await api.delete(`/api/admin/club/posts/${u.id}`);
      load();
    } catch (e) {
      setError(msg(e, "Could not remove the update."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Founder />
      {error && (
        <p className="admin-overview-error" role="alert">
          {error}
        </p>
      )}
      <article className="adm-card">
        <form className="adm-form" onSubmit={post}>
          <label className="adm-field">
            <span>Name</span>
            <input value={form.authorName} maxLength={60} onChange={set("authorName")} placeholder="Azimah" />
          </label>
          <label className="adm-field">
            <span>Role</span>
            <input value={form.authorRole} maxLength={80} onChange={set("authorRole")} placeholder="Founder & Community Lead" />
          </label>
          <label className="adm-field">
            <span>Title</span>
            <input value={form.title} maxLength={160} onChange={set("title")} placeholder="A place to grow together" />
          </label>
          <label className="adm-field">
            <span>Update</span>
            <textarea rows={4} value={form.text} maxLength={2000} onChange={set("text")} />
          </label>
          <fieldset className="adm-field adm-kind">
            <span>Send as</span>
            <label>
              <input type="radio" name="club-update-kind" value="announcement" checked={form.kind === "announcement"} onChange={set("kind")} />
              Club announcement
            </label>
            <label>
              <input type="radio" name="club-update-kind" value="important" checked={form.kind === "important"} onChange={set("kind")} />
              Important community update
            </label>
          </fieldset>
          <button
            type="submit"
            className="adm-primary"
            disabled={busy || !form.authorName.trim() || !form.title.trim() || !form.text.trim()}
          >
            Post update
          </button>
        </form>
        <p className="adm-sub">
          The newest update shows under Updates on the Community Feed. Members are notified on the Club Notifications
          page and on their phone (if they allowed phone notifications).
        </p>
      </article>
      <article className="adm-card adm-list">
        {list === null ? (
          <p className="adm-empty">Loading…</p>
        ) : list.length === 0 ? (
          <p className="adm-empty">No updates yet.</p>
        ) : (
          <ul>
            {list.map((u) => (
              <li key={u.id}>
                <span>
                  <strong>{u.title}</strong> · {u.authorName} · {u.important ? "Important community update" : "Club announcement"}
                  <br />
                  {when(u.createdAt)} · {u.reactions} reactions · {u.comments} comments
                </span>
                <button type="button" className="adm-text-btn" disabled={busy} onClick={() => remove(u)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </article>
    </>
  );
}

const KIND = { win: "Win", discussion: "Discussion", partner: "Speaking Partner" };

function Posts() {
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api
      .get("/api/admin/club/posts")
      .then(({ data }) => setList(data.posts || []))
      .catch((e) => setError(msg(e, "Could not load posts.")));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const remove = async (p) => {
    if (!window.confirm("Remove this post from the Club?")) return;
    setBusy(true);
    try {
      await api.delete(`/api/admin/club/posts/${p.id}`);
      setList((l) => l.filter((x) => x.id !== p.id));
    } catch (e) {
      setError(msg(e, "Could not remove the post."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {error && (
        <p className="admin-overview-error" role="alert">
          {error}
        </p>
      )}
      <article className="adm-card adm-list">
        {list === null ? (
          <p className="adm-empty">Loading…</p>
        ) : list.length === 0 ? (
          <p className="adm-empty">No posts yet.</p>
        ) : (
          <ul>
            {list.map((p) => (
              <li key={p.id}>
                <span>
                  <strong>
                    {p.name} · {KIND[p.kind]}
                  </strong>{" "}
                  {p.reports > 0 && <em>· Reported {p.reports}×</em>}
                  <br />
                  {p.email} · {when(p.createdAt)}
                  <br />
                  {p.text}
                  {p.code && ` (code ${p.code})`}
                </span>
                <button type="button" className="adm-text-btn" disabled={busy} onClick={() => remove(p)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </article>
    </>
  );
}
