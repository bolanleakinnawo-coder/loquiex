// Round 43 (Sheriff): Feed tab: Updates and Join the Conversation.
// Round 47: the filter icon opens All, Wins, Speaking Partners, Discussions;
// the post button floats at the bottom of the screen (ClubApp).
import { useCallback, useEffect, useRef, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import api from "../../api/axios";
import ClubPost, { UpdateCard } from "./ClubPost";
import { errorText } from "./clubUtils";

const FILTERS = [
  ["all", "All"],
  ["win", "Wins"],
  ["partner", "Speaking Partners"],
  ["discussion", "Discussions"],
];

export default function ClubFeed({ update, onOpenPost, onError }) {
  const [filter, setFilter] = useState("all");
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);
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

  useEffect(() => {
    if (!menuOpen) return undefined;
    const close = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [menuOpen]);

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
      </div>

      <section className="cl-convo" aria-labelledby="cl-convo-title">
        <div className="cl-convo-head">
          <div>
            <h2 id="cl-convo-title" className="cl-section-title cl-section-title-sm">
              Join the Conversation
            </h2>
            <p className="cl-convo-sub">Share, celebrate, and connect.</p>
          </div>
          <div className="cl-menu cl-filter-menu" ref={menuRef}>
            <button
              type="button"
              className="cl-filter-pill"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
            >
              <SlidersHorizontal size={13} aria-hidden="true" />
              Filter
            </button>
            {menuOpen && (
              <div className="cl-menu-pop" role="menu">
                {FILTERS.map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={filter === id}
                    className={filter === id ? "is-active" : ""}
                    onClick={() => {
                      setMenuOpen(false);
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
            )}
          </div>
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
