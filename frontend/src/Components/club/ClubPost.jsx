// Round 43: one post in the Club feed (Sheriff's part 9), plus the Updates
// card (part 2). Heart = react, "N comments" opens the comments.
import { useEffect, useRef, useState } from "react";
import { Copy, Heart, MoreHorizontal, Users } from "lucide-react";
import api from "../../api/axios";
import { errorText, plural, timeAgo } from "./clubUtils";

const KIND_LABEL = { win: "Win", discussion: "Discussion", partner: "Speaking Partner" };

export function Avatar({ person, size = "md" }) {
  const [broken, setBroken] = useState(false);
  if (person?.photo && !broken) {
    return <img className={`cl-avatar cl-avatar-${size}`} src={person.photo} alt="" onError={() => setBroken(true)} />;
  }
  return (
    <span className={`cl-avatar cl-avatar-${size}`} aria-hidden="true">
      {person?.initial || "?"}
    </span>
  );
}

function useReactions(post, onError) {
  const [state, setState] = useState({ reacted: post.reacted, reactions: post.reactions });
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    const before = state;
    setState({ reacted: !before.reacted, reactions: before.reactions + (before.reacted ? -1 : 1) });
    try {
      const { data } = await api.post(`/api/club/posts/${post.id}/react`);
      setState({ reacted: data.reacted, reactions: data.reactions });
    } catch (error) {
      onError?.(error);
      setState(before);
    } finally {
      setBusy(false);
    }
  };
  return [state, toggle];
}

function PostFooter({ post, onError }) {
  const [react, toggle] = useReactions(post, onError);
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(post.comments);
  return (
    <>
      <div className="cl-post-foot">
        <button
          type="button"
          className={`cl-react${react.reacted ? " is-on" : ""}`}
          onClick={toggle}
          aria-pressed={react.reacted}
        >
          <span className="cl-react-icon">
            <Heart size={15} fill={react.reacted ? "currentColor" : "none"} />
          </span>
          {plural(react.reactions, "reaction", "reactions")}
        </button>
        <button type="button" className="cl-comments-btn" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {plural(count, "comment", "comments")}
        </button>
      </div>
      {open && <Comments postId={post.id} onCount={setCount} onError={onError} />}
    </>
  );
}

function Comments({ postId, onCount, onError }) {
  const [list, setList] = useState(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .get(`/api/club/posts/${postId}/comments`)
      .then(({ data }) => setList(data.comments || []))
      .catch((e) => {
        onError?.(e);
        setError(errorText(e, "Could not load comments."));
        setList([]);
      });
  }, [postId, onError]);

  const send = async (event) => {
    event.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post(`/api/club/posts/${postId}/comments`, { text: text.trim() });
      setList((l) => [...(l || []), data.comment]);
      onCount(data.comments);
      setText("");
    } catch (e) {
      onError?.(e);
      setError(errorText(e, "Could not post your comment."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="cl-comments">
      {list === null && <p className="cl-muted">Loading…</p>}
      {(list || []).map((c) => (
        <div className="cl-comment" key={c.id}>
          <Avatar person={c.author} size="xs" />
          <div>
            <p className="cl-comment-meta">
              <strong>{c.author.name}</strong> · {timeAgo(c.createdAt)}
            </p>
            <p className="cl-comment-text">{c.text}</p>
          </div>
        </div>
      ))}
      <form className="cl-comment-form" onSubmit={send}>
        <input
          value={text}
          maxLength={500}
          onChange={(e) => setText(e.target.value)}
          placeholder="Write a comment..."
          aria-label="Write a comment"
        />
        <button type="submit" className="cl-btn cl-btn-sm" disabled={busy || !text.trim()}>
          Send
        </button>
      </form>
      {error && <p className="cl-error">{error}</p>}
    </div>
  );
}

function CodeBox({ code }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="cl-code">
      <p className="cl-code-head">
        <Users size={18} aria-hidden="true" /> Group Practice
      </p>
      <p className="cl-code-label">GROUP PRACTICE CODE</p>
      <div className="cl-code-row">
        <strong>{code}</strong>
        <button type="button" className="cl-copy" onClick={copy}>
          <Copy size={15} aria-hidden="true" /> {copied ? "Copied" : "Copy code"}
        </button>
      </div>
    </div>
  );
}

function PostMenu({ post, onRemoved, onError }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  const run = async () => {
    setOpen(false);
    try {
      if (post.mine) {
        await api.delete(`/api/club/posts/${post.id}`);
        onRemoved?.(post.id);
      } else {
        await api.post(`/api/club/posts/${post.id}/report`);
        setNote("Reported. Thank you.");
      }
    } catch (e) {
      onError?.(e);
      setNote(errorText(e, "Something went wrong. Please try again."));
    }
  };

  return (
    <div className="cl-menu" ref={ref}>
      <button type="button" className="cl-icon-btn cl-more" aria-label="More" onClick={() => setOpen((v) => !v)}>
        <MoreHorizontal size={20} />
      </button>
      {open && (
        <div className="cl-menu-pop" role="menu">
          <button type="button" role="menuitem" onClick={run}>
            {post.mine ? "Delete post" : "Report post"}
          </button>
        </div>
      )}
      {note && <span className="cl-menu-note">{note}</span>}
    </div>
  );
}

export default function ClubPost({ post, onRemoved, onError }) {
  return (
    <article className="cl-post">
      <header className="cl-post-head">
        <Avatar person={post.author} />
        <div className="cl-post-who">
          <strong>{post.author.name}</strong>
          <span>
            <em>{KIND_LABEL[post.kind]}</em> · {timeAgo(post.createdAt)}
          </span>
        </div>
        <PostMenu post={post} onRemoved={onRemoved} onError={onError} />
      </header>
      <p className="cl-post-text">{post.text}</p>
      {post.kind === "partner" && post.code && <CodeBox code={post.code} />}
      <PostFooter post={post} onError={onError} />
    </article>
  );
}

export function UpdateCard({ post, onError }) {
  return (
    <article className="cl-post cl-update">
      <header className="cl-update-head">
        <Avatar person={post.author} size="lg" />
        <div className="cl-post-who">
          <strong>{post.author.name}</strong>
          {post.authorRole && <span>{post.authorRole}</span>}
          <span className="cl-faint">{timeAgo(post.createdAt)}</span>
        </div>
      </header>
      <div className="cl-update-body">
        {post.title && <h3>{post.title}</h3>}
        <p className="cl-post-text">{post.text}</p>
      </div>
      <PostFooter post={post} onError={onError} />
    </article>
  );
}
