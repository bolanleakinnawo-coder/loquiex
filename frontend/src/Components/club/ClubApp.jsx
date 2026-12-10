// Round 43 (Sheriff): the real Loquiex Club, built from Sheriff's screens.
// Not joined yet: the community block with "Join Loquiex Club".
// Joined: the Club header (members) and the tabs Community Feed,
// Accountability and Events. All numbers come from the server.
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Bell, CalendarDays, Plus, Users } from "lucide-react";
import api from "../../api/axios";
import communityPhoto from "../../assets/club-community.png";
import ClubFeed from "./ClubFeed";
import ClubAccountability from "./ClubAccountability";
import ClubLeaderboard from "./ClubLeaderboard";
import ClubConversation from "./ClubConversation";
import { ClubNotifications, ClubNotificationSettings } from "./ClubNotifications";
import { ClubComposer, CreatePostSheet } from "./ClubComposer";
import { Avatar } from "./ClubPost";
import { errorText } from "./clubUtils";
import "../../styles/ClubApp.css";

const TABS = [
  ["feed", "Feed"],
  ["accountability", "Accountability"],
  ["leaderboard", "Leaderboard"],
  ["events", "Events"],
];

export default function ClubApp({ onClosed }) {
  // Round 45: a phone notification opens /app/club?post=ID (that post's
  // conversation) or /app/club?view=notifications.
  const [params, setParams] = useSearchParams();
  const linkPost = params.get("post");
  const linkView = params.get("view");
  const [home, setHome] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [tab, setTab] = useState("feed");
  // Round 47: unread Club notifications, shown as a badge on the bell.
  const [unread, setUnread] = useState(0);
  // main | win | discussion | partner | post | notifications | notif-settings
  const [view, setView] = useState(() =>
    linkPost && /^[a-f0-9]{24}$/i.test(linkPost) ? "post" : linkView === "notifications" ? "notifications" : "main",
  );
  const [openPost, setOpenPost] = useState(() => (linkPost ? { id: linkPost } : null)); // Round 44
  const [postFrom, setPostFrom] = useState("main");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [feedKey, setFeedKey] = useState(0);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState("");

  const handleError = useCallback(
    (error) => {
      if (error?.response?.data?.code === "CLUB_CLOSED") onClosed?.();
    },
    [onClosed],
  );

  const fetchHome = useCallback(
    () =>
      api
      .get("/api/club/home")
      .then(({ data }) => setHome(data))
      .catch((error) => {
        handleError(error);
        setLoadError(errorText(error, "Could not load the Club."));
      }),
    [handleError],
  );

  const loadHome = () => {
    setLoadError("");
    fetchHome();
  };

  useEffect(() => {
    fetchHome();
  }, [fetchHome]);

  useEffect(() => {
    window.scrollTo?.(0, 0);
  }, [view, tab]);

  const joined = Boolean(home?.joined);
  useEffect(() => {
    if (!joined || view !== "main") return undefined;
    let alive = true;
    api
      .get("/api/club/notifications", { params: { filter: "unread" } })
      .then(({ data }) => alive && setUnread(Number(data.unread) || 0))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [joined, view]);

  // Clear the notification link once it has been used.
  useEffect(() => {
    if (linkPost || linkView) setParams({}, { replace: true });
  }, [linkPost, linkView, setParams]);

  const openConversation = (post, from = "main") => {
    setOpenPost(post);
    setPostFrom(from);
    setView("post");
  };

  const join = async () => {
    setJoining(true);
    setJoinError("");
    try {
      await api.post("/api/club/join");
      loadHome();
    } catch (error) {
      handleError(error);
      setJoinError(errorText(error, "Could not join the Club. Please try again."));
    } finally {
      setJoining(false);
    }
  };

  if (!home) {
    return (
      <div className="learn-content club-page cl-page">
        {loadError && (
          <p className="cl-empty">
            {loadError}{" "}
            <button type="button" className="cl-link" onClick={loadHome}>
              Try again
            </button>
          </p>
        )}
      </div>
    );
  }

  if (!home.joined) {
    return (
      <div className="learn-content club-page cl-page">
        {/* Sheriff: the title sits outside the box, and the picture has no background. */}
        <header className="learn-header">
          <h1 id="cl-intro-title" className="learn-title">
            Loquiex Club
          </h1>
          <p className="learn-subtitle">Many voices. One community.</p>
        </header>
        <section className="cl-card cl-intro" aria-labelledby="cl-intro-title">
          <div className="cl-intro-main">
            <p className="cl-intro-text">
              Connect with people who are learning to express themselves better. Share your thoughts,
              practise together and keep growing.
            </p>
            <div className="cl-intro-count">
              <p>
                <Users size={22} aria-hidden="true" />
                <strong>{Number(home.memberCount || 0).toLocaleString("en-US")}</strong>
              </p>
              <span>People have joined the community</span>
            </div>
          </div>
          <img className="cl-intro-photo" src={communityPhoto} alt="" />
          <div className="cl-intro-cta">
            <h2 className="cl-intro-room">There&apos;s room for your voice here.</h2>
            <p className="cl-intro-text">
              Ask questions, celebrate your progress, find a speaking partner and build the habit of
              communicating with confidence.
            </p>
            {joinError && <p className="cl-error">{joinError}</p>}
            <button type="button" className="cl-btn cl-btn-wide" onClick={join} disabled={joining}>
              {joining ? "Joining..." : "Join Loquiex Club"}
            </button>
            <p className="cl-intro-free">Free access for Loquiex members</p>
          </div>
        </section>
      </div>
    );
  }

  if (view === "post" && openPost) {
    return (
      <div className="learn-content club-page cl-page">
        <ClubConversation
          key={openPost.id}
          post={openPost}
          onBack={() => {
            setView(postFrom);
            setFeedKey((k) => k + 1);
          }}
          onRemoved={() => {
            setView("main");
            setFeedKey((k) => k + 1);
          }}
          onError={handleError}
        />
      </div>
    );
  }

  if (view === "notifications") {
    return (
      <div className="learn-content club-page cl-page">
        <ClubNotifications
          onBack={() => setView("main")}
          onSettings={() => setView("notif-settings")}
          onOpenPost={(post) => openConversation(post, "notifications")}
          onError={handleError}
        />
      </div>
    );
  }

  if (view === "notif-settings") {
    return (
      <div className="learn-content club-page cl-page">
        <ClubNotificationSettings onBack={() => setView("notifications")} onError={handleError} />
      </div>
    );
  }

  if (view === "win" || view === "discussion" || view === "partner") {
    return (
      <div className="learn-content club-page cl-page">
        <ClubComposer
          kind={view}
          onCancel={() => setView("main")}
          onError={handleError}
          onPublished={() => {
            setView("main");
            setTab("feed");
            setFeedKey((k) => k + 1);
          }}
        />
      </div>
    );
  }

  return (
    <div className="learn-content club-page cl-page">
      {/* Round 44 (Sheriff): no box; title and subtitle as on the other tabs; bell only. */}
      <header className="learn-header cl-head">
        <div className="cl-head-top">
          <div>
            <h1 className="learn-title">Loquiex Club</h1>
            <p className="learn-subtitle">Many voices. One community.</p>
          </div>
          <button
            type="button"
            className="cl-icon-btn cl-bell"
            aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
            onClick={() => setView("notifications")}
          >
            <Bell size={22} />
            {unread > 0 && <span className="cl-bell-badge">{unread > 99 ? "99+" : unread}</span>}
          </button>
        </div>
        <div className="cl-members">
          <span className="cl-stack" aria-hidden="true">
            {(home.preview || []).map((p, i) => (
              <Avatar key={i} person={p} size="xs" />
            ))}
            <span className="cl-avatar cl-avatar-xs cl-avatar-plus">+</span>
          </span>
          <span>
            <strong>{Number(home.memberCount || 0).toLocaleString("en-US")}</strong>{" "}
            {home.memberCount === 1 ? "member" : "members"}
          </span>
        </div>
        <div className="cl-tabs" role="tablist" aria-label="Club sections">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={tab === id ? "is-active" : ""}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {tab === "feed" && (
        <ClubFeed
          key={feedKey}
          update={home.update}
          onCreate={() => setSheetOpen(true)}
          onOpenPost={(post) => openConversation(post)}
          onError={handleError}
        />
      )}

      {tab === "accountability" && <ClubAccountability onBack={() => setTab("feed")} onError={handleError} />}

      {tab === "leaderboard" && <ClubLeaderboard onBack={() => setTab("feed")} onError={handleError} />}

      {tab === "events" && (
        <div className="club-stage cl-events">
          <section className="club-card" aria-labelledby="cl-events-title">
            <CalendarDays className="club-card-icon" size={36} strokeWidth={1.6} aria-hidden="true" />
            <h2 id="cl-events-title" className="club-card-title">
              Events coming soon
            </h2>
          </section>
        </div>
      )}

      {tab === "feed" && (
        <button type="button" className="cl-fab" aria-label="Create a post" onClick={() => setSheetOpen(true)}>
          <Plus size={24} />
        </button>
      )}

      {sheetOpen && (
        <CreatePostSheet
          onClose={() => setSheetOpen(false)}
          onPick={(kind) => {
            setSheetOpen(false);
            setView(kind);
          }}
        />
      )}
    </div>
  );
}
