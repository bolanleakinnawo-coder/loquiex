// Round 43: one post in the Club feed (Sheriff's part 9), plus the Updates
// card (part 2). Heart = react, "N comments" opens the Post conversation page.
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

// Round 44 (Sheriff): "N comments" opens the Post conversation page
// instead of listing the comments inside the card.
function PostFooter({ post, onError, onOpenComments }) {
  const [react, toggle] = useReactions(post, onError);
  return (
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
      {onOpenComments ? (
        <button type="button" className="cl-comments-btn" onClick={() => onOpenComments(post)}>
          {plural(post.comments, "comment", "comments")}
        </button>
      ) : (
        <span className="cl-comments-btn">{plural(post.comments, "comment", "comments")}</span>
      )}
    </div>
  );
}

export function CodeBox({ code }) {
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

export function PostMenu({ post, onRemoved, onError, icon = 20 }) {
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
        <MoreHorizontal size={icon} />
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

export default function ClubPost({ post, onRemoved, onError, onOpenComments, hideMenu = false }) {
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
        {!hideMenu && <PostMenu post={post} onRemoved={onRemoved} onError={onError} />}
      </header>
      <p className="cl-post-text">{post.text}</p>
      {post.kind === "partner" && post.code && <CodeBox code={post.code} />}
      <PostFooter post={post} onError={onError} onOpenComments={onOpenComments} />
    </article>
  );
}

export function UpdateCard({ post, onError, onOpenComments }) {
  return (
    <article className="cl-post cl-update">
      <header className="cl-update-head">
        <Avatar person={post.author} size="md" />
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
      <PostFooter post={post} onError={onError} onOpenComments={onOpenComments} />
    </article>
  );
}
