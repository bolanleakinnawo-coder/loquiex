// Round 44 (Sheriff's "Post conversation" design): tapping "N comments"
// opens this page. The post at the top, "Replies and comments" with the
// count, each comment with Like and Reply, replies indented under the
// comment, and the "Share your thoughts..." bar at the bottom.
// The founder (Admin > Club) shows her saved picture and "Founder, Loquiex";
// the person who wrote the post shows "Author".
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Heart, Send, X } from "lucide-react";
import api from "../../api/axios";
import ClubPost, { Avatar, PostMenu, UpdateCard } from "./ClubPost";
import { errorText, me, timeAgo } from "./clubUtils";

function CommentItem({ comment, onReply, onLike, reply = false }) {
  return (
    <div className={`cl-cv-item${reply ? " is-reply" : ""}`}>
      <Avatar person={comment.author} size="xs" />
      <div className="cl-cv-main">
        <p className="cl-cv-meta">
          <strong>{comment.author.name}</strong>
          {comment.tag && <span className="cl-cv-tag"> · {comment.tag}</span>}
          <span className="cl-cv-time">{timeAgo(comment.createdAt)}</span>
        </p>
        <p className="cl-cv-text">{comment.text}</p>
        <div className="cl-cv-actions">
          <button
            type="button"
            className={comment.liked ? "is-on" : ""}
            aria-pressed={comment.liked}
            onClick={() => onLike(comment)}
          >
            <Heart size={14} fill={comment.liked ? "currentColor" : "none"} aria-hidden="true" />
            {comment.likes > 0 ? `${comment.likes} ${comment.likes === 1 ? "like" : "likes"}` : "Like"}
          </button>
          <button type="button" className="cl-cv-reply" onClick={() => onReply(comment)}>
            Reply
          </button>
        </div>
      </div>
    </div>
  );
}

export default function ClubConversation({ post: startPost, onBack, onRemoved, onError }) {
  // From a notification only the id is known until the post loads.
  const [post, setPost] = useState(startPost.kind ? startPost : null);
  const [missing, setMissing] = useState(false);
  const [list, setList] = useState(null);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef(null);
  const person = me();

  useEffect(() => {
    api
      .get(`/api/club/posts/${startPost.id}`)
      .then(({ data }) => setPost(data.post))
      .catch((e) => {
        onError?.(e);
        if (e?.response?.status === 404) setMissing(true);
      });
    api
      .get(`/api/club/posts/${startPost.id}/comments`)
      .then(({ data }) => setList(data.comments || []))
      .catch((e) => {
        onError?.(e);
        setError(errorText(e, "Could not load comments."));
        setList([]);
      });
  }, [startPost.id, onError]);

  const top = (list || []).filter((c) => !c.parent);
  const repliesOf = (id) => (list || []).filter((c) => c.parent === id);

  const like = async (comment) => {
    const flip = (c) =>
      c.id === comment.id ? { ...c, liked: !c.liked, likes: c.likes + (c.liked ? -1 : 1) } : c;
    setList((l) => l.map(flip));
    try {
      const { data } = await api.post(`/api/club/comments/${comment.id}/like`);
      setList((l) => l.map((c) => (c.id === comment.id ? { ...c, liked: data.liked, likes: data.likes } : c)));
    } catch (e) {
      onError?.(e);
      setList((l) => l.map(flip));
    }
  };

  const startReply = (comment) => {
    setReplyTo(comment);
    inputRef.current?.focus();
  };

  const send = async (event) => {
    event.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post(`/api/club/posts/${post.id}/comments`, {
        text: text.trim(),
        ...(replyTo && { parent: replyTo.id }),
      });
      setList((l) => [...(l || []), data.comment]);
      setPost((p) => ({ ...p, comments: data.comments }));
      setText("");
      setReplyTo(null);
    } catch (e) {
      onError?.(e);
      setError(errorText(e, "Could not post your comment."));
    } finally {
      setBusy(false);
    }
  };

  if (!post) {
    return (
      <div className="cl-cv">
        <div className="cl-topbar">
          <button type="button" className="cl-icon-btn" aria-label="Back" onClick={onBack}>
            <ArrowLeft size={22} />
          </button>
          <h1>Post conversation</h1>
          <span />
        </div>
        <p className="cl-muted">{missing ? "This post is no longer available." : "Loading…"}</p>
      </div>
    );
  }

  return (
    <div className="cl-cv">
      <div className="cl-topbar">
        <button type="button" className="cl-icon-btn" aria-label="Back" onClick={onBack}>
          <ArrowLeft size={22} />
        </button>
        <h1>Post conversation</h1>
        <div className="cl-cv-menu">
          {post.kind !== "update" && <PostMenu post={post} onRemoved={onRemoved} onError={onError} icon={22} />}
        </div>
      </div>

      {post.kind === "update" ? (
        <UpdateCard post={post} onError={onError} />
      ) : (
        <ClubPost post={post} onError={onError} hideMenu />
      )}

      <div className="cl-cv-head">
        <h2 className="cl-section-title cl-section-title-sm">Replies and comments</h2>
        <span className="cl-cv-count">{post.comments || 0}</span>
      </div>

      {list === null && <p className="cl-muted">Loading…</p>}
      {list && top.length === 0 && !error && <p className="cl-empty">No comments yet.</p>}
      <div className="cl-cv-list">
        {top.map((c) => (
          <div className="cl-cv-thread" key={c.id}>
            <CommentItem comment={c} onReply={startReply} onLike={like} />
            {repliesOf(c.id).length > 0 && (
              <div className="cl-cv-replies">
                {repliesOf(c.id).map((r) => (
                  <CommentItem key={r.id} comment={r} onReply={startReply} onLike={like} reply />
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      {error && <p className="cl-error">{error}</p>}

      <form className="cl-cv-bar" onSubmit={send}>
        {replyTo && (
          <p className="cl-cv-replying">
            Replying to {replyTo.author.name}
            <button type="button" aria-label="Cancel reply" onClick={() => setReplyTo(null)}>
              <X size={14} />
            </button>
          </p>
        )}
        <div className="cl-cv-bar-row">
          <Avatar person={person} size="xs" />
          <input
            ref={inputRef}
            value={text}
            maxLength={500}
            onChange={(e) => setText(e.target.value)}
            placeholder="Share your thoughts..."
            aria-label="Share your thoughts"
          />
          <button type="submit" className="cl-cv-send" aria-label="Send" disabled={busy || !text.trim()}>
            <Send size={20} />
          </button>
        </div>
      </form>
    </div>
  );
}
