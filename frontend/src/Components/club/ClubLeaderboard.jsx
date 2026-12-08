// Round 46 (Sheriff): the Loquiex Leaderboard in the Club is the same
// leaderboard as the Home tab: every Loquiex member ranked by current
// streak (ties go to whoever spoke longer during that streak).
// "Your position" is the member's real place on Loquiex.
// This week / This month count only practice in that period (Sheriff's
// screenshot); All time is exactly the Home leaderboard.
import { useEffect, useState } from "react";
import { ArrowLeft, Crown, Flame, Mic } from "lucide-react";
import api from "../../api/axios";
import { Avatar } from "./ClubPost";
import { errorText } from "./clubUtils";

// Same format as the Home leaderboard: 1h 05m 09s, 4m 07s, 38s.
function speakingTime(value) {
  const total = Math.max(0, Math.round(Number(value) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (n) => String(n).padStart(2, "0");
  if (hours > 0) return `${hours}h ${pad(minutes)}m ${pad(seconds)}s`;
  if (minutes > 0) return `${minutes}m ${pad(seconds)}s`;
  return `${seconds}s`;
}

const RANGES = [
  ["week", "This week", "See who's putting in the practice this week."],
  ["month", "This month", "See who's putting in the practice this month."],
  ["all", "All time", "See who's putting in the practice."],
];

const days = (n) => `${n} day${n === 1 ? "" : "s"}`;

function Stats({ row }) {
  return (
    <span className="cl-lb-stats">
      <span>
        <Flame size={14} aria-hidden="true" />
        {days(row.streak)}
      </span>
      <span>
        <Mic size={14} aria-hidden="true" />
        {speakingTime(row.seconds)}
      </span>
    </span>
  );
}

export default function ClubLeaderboard({ onBack, onError }) {
  const [range, setRange] = useState("week");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    api
      .get("/api/club/leaderboard", { params: { range } })
      .then(({ data: d }) => alive && setData(d))
      .catch((e) => {
        onError?.(e);
        if (alive) setError(errorText(e, "Could not load the leaderboard."));
      });
    return () => {
      alive = false;
    };
  }, [range, onError]);

  const rows = data?.rows || [];
  const podium = [rows[1], rows[0], rows[2]];
  const rest = rows.slice(3);
  const me = data?.me;

  return (
    <section className="cl-lb" aria-labelledby="cl-board-title">
      <div className="cl-topbar">
        <button type="button" className="cl-icon-btn" aria-label="Back" onClick={onBack}>
          <ArrowLeft size={22} />
        </button>
        <h1 id="cl-board-title">Loquiex Leaderboard</h1>
        <span />
      </div>
      <p className="cl-help">{RANGES.find((r) => r[0] === range)[2]}</p>
      <div className="cl-seg" role="tablist" aria-label="Leaderboard period">
        {RANGES.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={range === id}
            className={range === id ? "is-active" : ""}
            onClick={() => {
              if (id === range) return;
              setData(null);
              setError("");
              setRange(id);
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {!data && !error && <p className="cl-muted">Loading…</p>}
      {error && <p className="cl-empty">{error}</p>}
      {data && rows.length === 0 && <p className="cl-empty">No practice stats to show yet. Be the first to practise!</p>}

      <div className="cl-lb-grid">
        <div className="cl-lb-col">
          {rows.length > 0 && (
            <div className="cl-lb-podium">
              {podium.map((row, i) =>
                row ? (
                  <div key={row.rank} className={`cl-lb-spot cl-lb-spot-${row.rank}${row.me ? " is-me" : ""}`}>
                    <span className="cl-lb-crown" aria-hidden="true">
                      {row.rank === 1 && <Crown size={16} />}
                    </span>
                    <span className="cl-lb-ring">
                      <Avatar person={row} size="md" />
                      <span className="cl-lb-badge">{row.rank}</span>
                    </span>
                    <strong>{row.me ? "You" : row.name}</strong>
                    <span className="cl-lb-spot-streak">
                      <Flame size={14} aria-hidden="true" />
                      {days(row.streak)}
                    </span>
                    <span className="cl-lb-spot-time">{speakingTime(row.seconds)}</span>
                  </div>
                ) : (
                  <div key={`empty-${i}`} className="cl-lb-spot is-empty" />
                ),
              )}
            </div>
          )}

          {data && (
            <div className="cl-lb-mine">
              <span className="cl-lb-mine-rank">{me ? `#${me.rank}` : "–"}</span>
              <span className="cl-lb-mine-label">Your position</span>
              {me ? <Stats row={me} /> : <span className="cl-lb-mine-none">Not ranked yet</span>}
            </div>
          )}
        </div>

        {rest.length > 0 && (
          <div className="cl-lb-col">
            <h2 className="cl-section-title cl-section-title-sm">Rankings</h2>
            <ol className="cl-lb-list">
              {rest.map((row) => (
                <li key={row.rank} className={row.me ? "is-me" : ""}>
                  <span className="cl-lb-n">{row.rank}</span>
                  <Avatar person={row} size="xs" />
                  <span className="cl-lb-name">{row.me ? "You" : row.name}</span>
                  <Stats row={row} />
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </section>
  );
}
