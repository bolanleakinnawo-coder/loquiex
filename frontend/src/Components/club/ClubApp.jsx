// Round 43 (Sheriff): the real Loquiex Club, built from Sheriff's screens.
// Not joined yet: the community block with "Join Loquiex Club".
// Joined: the Club header (members) and the tabs Community Feed,
// Accountability and Events. All numbers come from the server.
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, CalendarDays, Users, X } from "lucide-react";
import api from "../../api/axios";
import communityPhoto from "../../assets/club-community.jpg";
import ClubFeed from "./ClubFeed";
import ClubAccountability from "./ClubAccountability";
import ClubLeaderboard from "./ClubLeaderboard";
import { ClubComposer, CreatePostSheet } from "./ClubComposer";
import { Avatar } from "./ClubPost";
import { errorText } from "./clubUtils";
import "../../styles/ClubApp.css";

const TABS = [
  ["feed", "Community Feed"],
  ["accountability", "Accountability"],
  ["events", "Events"],
];

export default function ClubApp({ onClosed }) {
  const navigate = useNavigate();
  const [home, setHome] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [tab, setTab] = useState("feed");
  const [view, setView] = useState("main"); // main | leaderboard | win | discussion | partner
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
        <section className="cl-card cl-intro" aria-labelledby="cl-intro-title">
          <h1 id="cl-intro-title" className="cl-intro-title">
            Loquiex Club
          </h1>
          <p className="cl-intro-sub">Many voices. One community.</p>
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
          <img className="cl-intro-photo" src={communityPhoto} alt="" />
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
        </section>
      </div>
    );
  }

  if (view === "leaderboard") {
    return (
      <div className="learn-content club-page cl-page">
        <ClubLeaderboard onBack={() => setView("main")} onError={handleError} />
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
      <section className="cl-card cl-head" aria-label="Loquiex Club">
        <div className="cl-head-top">
          <div>
            <h1 className="cl-head-title">Loquiex Club</h1>
            <p className="cl-head-sub">Many voices. One community.</p>
          </div>
          <div className="cl-head-actions">
            <button
              type="button"
              className="cl-icon-btn"
              aria-label="Notifications"
              onClick={() => navigate("/app/profile", { state: { open: "notifications" } })}
            >
              <Bell size={22} />
            </button>
            <button type="button" className="cl-icon-btn" aria-label="Close" onClick={() => navigate("/app/home")}>
              <X size={22} />
            </button>
          </div>
        </div>
        <div className="cl-members">
          <span className="cl-stack" aria-hidden="true">
            {(home.preview || []).map((p, i) => (
              <Avatar key={i} person={p} size="sm" />
            ))}
            <span className="cl-avatar cl-avatar-sm cl-avatar-plus">+</span>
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
      </section>

      {tab === "feed" && (
        <ClubFeed
          key={feedKey}
          update={home.update}
          onOpenLeaderboard={() => setView("leaderboard")}
          onCreate={() => setSheetOpen(true)}
          onError={handleError}
        />
      )}

      {tab === "accountability" && <ClubAccountability onBack={() => setTab("feed")} onError={handleError} />}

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
