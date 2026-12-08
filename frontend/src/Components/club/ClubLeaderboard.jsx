// Round 43 (Sheriff part 10): Loquiex Leaderboard. Minutes of practice
// recorded on Loquiex by Club members (this week from Monday, this month
// from the 1st, or all time), from the server.
import { useEffect, useState } from "react";
import { ArrowLeft, Info } from "lucide-react";
import api from "../../api/axios";
import { Avatar } from "./ClubPost";
import { errorText } from "./clubUtils";

const RANGES = [
  ["week", "This week", "See who's putting in the practice this week."],
  ["month", "This month", "See who's putting in the practice this month."],
  ["all", "All time", "See who's putting in the practice."],
];

const ordinal = (n) => (n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);

export default function ClubLeaderboard({ onBack, onError }) {
  const [range, setRange] = useState("week");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [info, setInfo] = useState(false);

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
  const top = [rows[1], rows[0], rows[2]];
  const rest = rows.slice(3);
  const subtitle = RANGES.find((r) => r[0] === range)[2];

  return (
    <section className="cl-card cl-board" aria-labelledby="cl-board-title">
      <div className="cl-topbar">
        <button type="button" className="cl-icon-btn" aria-label="Back" onClick={onBack}>
          <ArrowLeft size={22} />
        </button>
        <h1 id="cl-board-title">Loquiex Leaderboard</h1>
        <button
          type="button"
          className="cl-icon-btn"
          aria-label="About the leaderboard"
          aria-expanded={info}
          onClick={() => setInfo((v) => !v)}
        >
          <Info size={20} />
        </button>
      </div>
      <p className="cl-help">{subtitle}</p>
      {info && <p className="cl-info">Ranked by minutes of practice recorded on Loquiex by Club members.</p>}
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
      {data && rows.length === 0 && <p className="cl-empty">No practice yet.</p>}

      <div className="cl-board-grid">
      {rows.length > 0 && (
        <div className="cl-podium-card">
          <p className="cl-eyebrow">TOP PRACTICERS</p>
          <div className="cl-podium">
            {top.map((row, i) =>
              row ? (
                <div key={row.rank} className={`cl-podium-spot${row.rank === 1 ? " is-first" : ""}`}>
                  <span className="cl-podium-rank">{ordinal(row.rank)}</span>
                  <Avatar person={row} size={row.rank === 1 ? "xl" : "lg"} />
                  <strong>{row.name}</strong>
                  <span className="cl-podium-min">{row.minutes} min</span>
                </div>
              ) : (
                <div key={`empty-${i}`} className="cl-podium-spot" />
              ),
            )}
          </div>
        </div>
      )}

      {rest.length > 0 && (
        <div className="cl-board-rank">
          <h2 className="cl-section-title cl-section-title-sm">Rankings</h2>
          <ol className="cl-rank-list">
            {rest.map((row) => (
              <li key={row.rank}>
                <span className="cl-rank-n">{row.rank}</span>
                <Avatar person={row} size="md" />
                <span className="cl-rank-name">{row.name}</span>
                <span className="cl-rank-min">{row.minutes} min</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {data && (
        <div className="cl-mine">
          <strong>Your position</strong>
          <p>
            <span>{data.me.rank ? `#${data.me.rank} · You` : "You"}</span>
            <span>{data.me.minutes} min</span>
          </p>
        </div>
      )}
      </div>
    </section>
  );
}
