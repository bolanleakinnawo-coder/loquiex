// Round 43 (Sheriff): Community Feed tab: Updates, Loquiex Leaderboard and
// Join the Conversation (filters All, Wins, Speaking Partners, Discussions).
import { useCallback, useEffect, useState } from "react";
import { ChevronRight, Plus, Trophy } from "lucide-react";
import api from "../../api/axios";
import ClubPost, { UpdateCard } from "./ClubPost";
import { errorText } from "./clubUtils";

const FILTERS = [
  ["all", "All"],
  ["win", "Wins"],
  ["partner", "Speaking Partners"],
  ["discussion", "Discussions"],
];

export default function ClubFeed({ update, onOpenLeaderboard, onCreate, onOpenPost, onError }) {
  const [filter, setFilter] = useState("all");
  const [posts, setPosts] = useState(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);

  const fetchPosts = useCallback(
    (kind) =>
      api
        .get("/api/club/posts", { params: { kind } })
        .then(({ data }) => {
          setPosts(data.posts || []);
          setMore(Boolean(data.more));
        })
        .catch((e) => {
          onError?.(e);
          setError(errorText(e, "Could not load posts."));
          setPosts([]);
        }),
    [onError],
  );

  const load = (kind) => {
    setPosts(null);
    setError("");
    fetchPosts(kind);
  };

  useEffect(() => {
    fetchPosts(filter);
  }, [filter, fetchPosts]);

  const loadMore = async () => {
    if (!posts?.length) return;
    setLoadingMore(true);
    try {
      const { data } = await api.get("/api/club/posts", {
        params: { kind: filter, before: posts[posts.length - 1].createdAt },
      });
      setPosts((list) => [...list, ...(data.posts || [])]);
      setMore(Boolean(data.more));
    } catch (e) {
      onError?.(e);
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="cl-feed-grid">
      <div className="cl-side">
        {update && (
          <section className="cl-section">
            <h2 className="cl-section-title cl-section-title-sm">Updates</h2>
            <UpdateCard post={update} onError={onError} onOpenComments={onOpenPost} />
          </section>
        )}
        <section className="cl-section">
          <h2 className="cl-section-title cl-section-title-sm">Loquiex Leaderboard</h2>
          <button type="button" className="cl-board-link" onClick={onOpenLeaderboard}>
            <span className="cl-board-icon">
              <Trophy size={22} aria-hidden="true" />
            </span>
            <span>See who&apos;s leading this week</span>
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </section>
      </div>

      <section className="cl-convo" aria-labelledby="cl-convo-title">
        <div className="cl-convo-head">
          <h2 id="cl-convo-title" className="cl-section-title cl-section-title-sm">
            Join the Conversation
          </h2>
          <button type="button" className="cl-plus" aria-label="Create a post" onClick={onCreate}>
            <Plus size={20} />
          </button>
        </div>
        <div className="cl-filters" role="tablist" aria-label="Filter posts">
          {FILTERS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={filter === id}
              className={filter === id ? "is-active" : ""}
              onClick={() => {
                if (id === filter) return;
                setPosts(null);
                setError("");
                setFilter(id);
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {posts === null && <p className="cl-muted">Loading posts…</p>}
        {error && (
          <p className="cl-empty">
            {error}{" "}
            <button type="button" className="cl-link" onClick={() => load(filter)}>
              Try again
            </button>
          </p>
        )}
        {posts && !error && posts.length === 0 && <p className="cl-empty">No posts yet.</p>}
        <div className="cl-post-list">
          {(posts || []).map((post) => (
            <ClubPost
              key={post.id}
              post={post}
              onError={onError}
              onOpenComments={onOpenPost}
              onRemoved={(id) => setPosts((list) => list.filter((p) => p.id !== id))}
            />
          ))}
        </div>
        {more && (
          <button type="button" className="cl-link cl-more-posts" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? "Loading…" : "See more posts"}
          </button>
        )}
      </section>
    </div>
  );
}
