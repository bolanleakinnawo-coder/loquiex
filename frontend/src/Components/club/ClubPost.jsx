// Round 43: one post in the Club feed (Sheriff's part 9), plus the Updates
// card (part 2). Heart = react, "N comments" opens the Post conversation page.
import { useEffect, useRef, useState } from "react";
import { Copy, Handshake, Heart, MoreHorizontal, PartyPopper, Users } from "lucide-react";
import api from "../../api/axios";
import { errorText, timeAgo } from "./clubUtils";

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

// Round 48 (Sheriff): three reactions, like WhatsApp. Tap Reactions to
// pick one; pick the same one again to take it off.
const REACTIONS = [
  ["like", "Like", Heart],
  ["celebrate", "Celebrate", PartyPopper],
  ["support", "Support", Handshake],
];

function useReactions(post, onError) {
  const [state, setState] = useState(() => {
    const mine = post.myReaction || (post.reacted ? "like" : null);
    // Older server: no per-reaction counts, so they all count as Like.
    const counts = post.reactionCounts || { like: post.reactions || 0, celebrate: 0, support: 0 };
    return { mine, reactions: post.reactions, counts };
  });
  const [busy, setBusy] = useState(false);
  const pick = async (type) => {
    if (busy) return;
    setBusy(true);
    const before = state;
    const next = before.mine === type ? null : type;
    const delta = (next ? 1 : 0) - (before.mine ? 1 : 0);
    const counts = { ...before.counts };
    if (before.mine) counts[before.mine] = Math.max(0, (counts[before.mine] || 0) - 1);
    if (next) counts[next] = (counts[next] || 0) + 1;
    setState({ mine: next, reactions: before.reactions + delta, counts });
    try {
      const { data } = await api.post(`/api/club/posts/${post.id}/react`, { type });
      setState({
        mine: data.myReaction ?? (data.reacted ? type : null),
        reactions: data.reactions,
        counts: data.reactionCounts || counts,
      });
    } catch (error) {
      onError?.(error);
      setState(before);
    } finally {
      setBusy(false);
    }
  };
  return [state, pick];
}

function ReactionButton({ post, onError }) {
  const [react, pick] = useReactions(post, onError);
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  // Like WhatsApp: the icons of the reactions people used, most used first.
  const used = REACTIONS.filter(([id]) => (react.counts?.[id] || 0) > 0).sort(
    (a, b) => (react.counts[b[0]] || 0) - (react.counts[a[0]] || 0),
  );
  return (
    <div className="cl-react-wrap" ref={ref}>
      <button
        type="button"
        className={`cl-react${react.mine ? " is-on" : ""}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        Reactions
        <span className="cl-react-sum">
          {used.length === 0 ? (
            <Heart className="cl-react-heart" size={14} aria-hidden="true" />
          ) : (
            used.map(([id, , RIcon]) => (
              <RIcon
                key={id}
                className={`cl-react-ic cl-react-ic-${id}`}
                size={14}
                fill={id === "like" ? "currentColor" : "none"}
                aria-hidden="true"
              />
            ))
          )}
          <span>{react.reactions}</span>
        </span>
      </button>
      {open && (
        <div className="cl-react-pop" role="menu">
          {REACTIONS.map(([id, label, RIcon]) => (
            <button
              key={id}
              type="button"
              role="menuitemradio"
              aria-checked={react.mine === id}
              className={`cl-react-opt${react.mine === id ? " is-on" : ""}`}
              onClick={() => {
                setOpen(false);
                pick(id);
              }}
            >
              <RIcon size={22} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Round 44 (Sheriff): "N comments" opens the Post conversation page
// instead of listing the comments inside the card.
function PostFooter({ post, onError, onOpenComments }) {
  return (
    <div className="cl-post-foot">
      <ReactionButton post={post} onError={onError} />
      {onOpenComments ? (
        <button type="button" className="cl-comments-btn" onClick={() => onOpenComments(post)}>
          Comments {post.comments}
        </button>
      ) : (
        <span className="cl-comments-btn">Comments {post.comments}</span>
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
