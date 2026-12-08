// Round 45 (Sheriff's two designs): the Club bell opens Notifications.
// - Notifications: All / Unread, Mark all as read, one card per
//   notification (tap opens the post). The bell icon shows all Club
//   notifications (Sheriff: Club only, never Profile); the settings icon and the
//   "Your notifications, your choice" card open Notification settings.
// - Notification settings: the five Club notification kinds, Mute all
//   notifications and Save preferences.
import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  Bell,
  BellRing,
  Check,
  ChevronRight,
  Heart,
  Megaphone,
  MessageCircle,
  MessagesSquare,
  SlidersHorizontal,
  VolumeX,
} from "lucide-react";
import api from "../../api/axios";
import { Avatar } from "./ClubPost";
import { errorText, timeAgo } from "./clubUtils";

export function ClubNotifications({ onBack, onOpenPost, onSettings, onError }) {
  const [filter, setFilter] = useState("all");
  const [list, setList] = useState(null);
  const [error, setError] = useState("");

  const fetchList = useCallback(
    (which) =>
      api
        .get("/api/club/notifications", { params: { filter: which } })
        .then(({ data }) => setList(data.notifications || []))
        .catch((e) => {
          onError?.(e);
          setError(errorText(e, "Could not load notifications."));
          setList([]);
        }),
    [onError],
  );

  useEffect(() => {
    fetchList(filter);
  }, [filter, fetchList]);

  const pick = (which) => {
    if (which === filter) return;
    setList(null);
    setError("");
    setFilter(which);
  };

  const markAll = async () => {
    try {
      await api.post("/api/club/notifications/read-all");
      setList((l) => (filter === "unread" ? [] : (l || []).map((n) => ({ ...n, read: true }))));
    } catch (e) {
      onError?.(e);
      setError(errorText(e, "Could not mark them as read."));
    }
  };

  const open = (n) => {
    if (!n.read) api.post(`/api/club/notifications/${n.id}/read`).catch(() => {});
    if (n.post) onOpenPost({ id: n.post });
  };

  return (
    <div className="cl-nt">
      <div className="cl-nt-top">
        <button type="button" className="cl-icon-btn" aria-label="Back" onClick={onBack}>
          <ArrowLeft size={22} />
        </button>
        <h1 className="cl-nt-title">Notifications</h1>
        <div className="cl-nt-icons">
          <button
            type="button"
            className="cl-nt-square"
            aria-label="All Club notifications"
            onClick={() => {
              setList(null);
              setError("");
              if (filter === "all") fetchList("all");
              else setFilter("all");
            }}
          >
            <Bell size={20} />
          </button>
          <button type="button" className="cl-nt-square" aria-label="Notification settings" onClick={onSettings}>
            <SlidersHorizontal size={20} />
          </button>
        </div>
      </div>

      <button type="button" className="cl-nt-choice" onClick={onSettings}>
        <span className="cl-nt-choice-icon">
          <BellRing size={20} aria-hidden="true" />
        </span>
        <span className="cl-nt-choice-text">
          <strong>Your notifications, your choice</strong>
          <span>Choose what you want to hear about.</span>
          <em>Manage notification preferences</em>
        </span>
        <ChevronRight size={20} aria-hidden="true" />
      </button>

      <div className="cl-nt-bar">
        <div className="cl-nt-filters" role="tablist" aria-label="Show">
          {[
            ["all", "All"],
            ["unread", "Unread"],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={filter === id}
              className={filter === id ? "is-active" : ""}
              onClick={() => pick(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <button type="button" className="cl-nt-markall" onClick={markAll}>
          Mark all as read
        </button>
      </div>

      {list === null && <p className="cl-muted">Loading…</p>}
      {error && <p className="cl-error">{error}</p>}
      {list && !error && list.length === 0 && (
        <p className="cl-empty">{filter === "unread" ? "No unread notifications." : "No notifications yet."}</p>
      )}
      <div className="cl-nt-list">
        {(list || []).map((n) => (
          <button
            key={n.id}
            type="button"
            className={`cl-nt-item${n.read ? "" : " is-unread"}`}
            onClick={() => open(n)}
          >
            <Avatar person={n} size="md" />
            <span className="cl-nt-item-main">
              <span className="cl-nt-item-top">
                <strong>{n.name}</strong>
                <span>{timeAgo(n.createdAt)}</span>
              </span>
              <span className="cl-nt-item-title">{n.title}</span>
              {n.body && <span className="cl-nt-item-body">{n.body}</span>}
            </span>
            <span className="cl-nt-dot" aria-label={n.read ? undefined : "Unread"} />
          </button>
        ))}
      </div>
    </div>
  );
}

const KINDS = [
  ["posts", MessagesSquare, "New community posts", "When members share posts in the Club"],
  ["likes", Heart, "Likes on your posts", "When someone likes your post"],
  ["comments", MessageCircle, "Comments on your posts", "When someone comments on your post"],
  ["announcements", Megaphone, "Club announcements", "News from Azimah and the admin team"],
  ["important", BellRing, "Important community updates", "Important information about the Club"],
];

export function ClubNotificationSettings({ onBack, onError }) {
  const [settings, setSettings] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .get("/api/club/notify-settings")
      .then(({ data }) => setSettings(data.settings))
      .catch((e) => {
        onError?.(e);
        setError(errorText(e, "Could not load your settings."));
      });
  }, [onError]);

  const onCount = settings ? KINDS.filter(([k]) => settings[k]).length : 0;
  const allOff = settings && onCount === 0;

  const toggle = (key) => {
    setNote("");
    setSettings((s) => ({ ...s, [key]: !s[key] }));
  };

  const muteAll = () => {
    setNote("");
    setSettings(Object.fromEntries(KINDS.map(([k]) => [k, allOff])));
  };

  const save = async () => {
    setBusy(true);
    setError("");
    setNote("");
    try {
      const { data } = await api.put("/api/club/notify-settings", { settings });
      setSettings(data.settings);
      setNote("Preferences saved.");
    } catch (e) {
      onError?.(e);
      setError(errorText(e, "Could not save your settings."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="cl-nt">
      <div className="cl-ns-top">
        <button type="button" className="cl-nt-square" aria-label="Back" onClick={onBack}>
          <ArrowLeft size={20} />
        </button>
        <div>
          <h1 className="cl-nt-title">Notification settings</h1>
          <p className="cl-ns-sub">Personalise what you receive.</p>
        </div>
      </div>

      <div className="cl-nt-choice cl-ns-intro">
        <span className="cl-nt-choice-text">
          <strong>Stay in the loop your way</strong>
          <span>Turn off the notifications you don&apos;t want. You can change these anytime.</span>
        </span>
      </div>

      <div className="cl-ns-head">
        <h2 className="cl-section-title cl-section-title-sm">Choose your notifications</h2>
        {settings && <span className="cl-ns-pill">{onCount} ON</span>}
      </div>

      {error && <p className="cl-error">{error}</p>}
      {settings && (
        <>
          <div className="cl-ns-list">
            {KINDS.map(([key, Icon, title, text]) => (
              <button
                key={key}
                type="button"
                role="switch"
                aria-checked={settings[key]}
                className={`cl-ns-row${settings[key] ? " is-on" : ""}`}
                onClick={() => toggle(key)}
              >
                <span className="cl-ns-icon">
                  <Icon size={20} aria-hidden="true" />
                </span>
                <span className="cl-ns-text">
                  <strong>{title}</strong>
                  <span>{text}</span>
                </span>
                <span className="cl-ns-check" aria-hidden="true">
                  {settings[key] && <Check size={16} strokeWidth={3} />}
                </span>
              </button>
            ))}
            <button
              type="button"
              role="switch"
              aria-checked={allOff}
              className={`cl-ns-row cl-ns-mute${allOff ? " is-on" : ""}`}
              onClick={muteAll}
            >
              <span className="cl-ns-text">
                <strong>Mute all notifications</strong>
                <span>Switch off every category</span>
              </span>
              <VolumeX size={22} aria-hidden="true" />
            </button>
          </div>
          <button type="button" className="cl-btn cl-btn-wide" onClick={save} disabled={busy}>
            {busy ? "Saving..." : "Save preferences"}
          </button>
          {note && <p className="cl-ns-note">{note}</p>}
        </>
      )}
    </div>
  );
}
