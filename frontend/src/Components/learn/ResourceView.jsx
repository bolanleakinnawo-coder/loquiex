// The product page for a Learn resource (Sheriff's design, Dec 2026).
// Used by the app (/app/learn/r/:slug) and by Admin > Learn > Preview.
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Bookmark, Check, ChevronLeft, ChevronRight, X } from "lucide-react";
import { FORMAT_LABELS, money } from "../../lib/learn";

export function PlainCover({ title, className = "" }) {
  return (
    <div className={`lr-plain-cover ${className}`} aria-hidden="true">
      <span>{title}</span>
    </div>
  );
}

function Html({ html }) {
  if (!html) return null;
  // Already cleaned on the server (formatting tags only).
  return <div className="lr-rich" dangerouslySetInnerHTML={{ __html: html }} />;
}

function PreviewViewer({ pages, start, onClose }) {
  const [i, setI] = useState(start);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") setI((n) => Math.min(pages.length - 1, n + 1));
      if (e.key === "ArrowLeft") setI((n) => Math.max(0, n - 1));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [pages.length, onClose]);
  const page = pages[i];
  return (
    <div className="lr-viewer" role="dialog" aria-modal="true" aria-label="Preview pages">
      <button type="button" className="lr-viewer-close" aria-label="Close" onClick={onClose}>
        <X size={22} />
      </button>
      <figure className="lr-viewer-page">
        <img src={page.url} alt={page.caption || `Page ${i + 1}`} />
        <figcaption>
          {page.caption ? `${page.caption} · ` : ""}
          {i + 1} / {pages.length}
        </figcaption>
      </figure>
      {pages.length > 1 && (
        <div className="lr-viewer-nav">
          <button type="button" aria-label="Previous page" disabled={i === 0} onClick={() => setI(i - 1)}>
            <ChevronLeft size={22} />
          </button>
          <button type="button" aria-label="Next page" disabled={i === pages.length - 1} onClick={() => setI(i + 1)}>
            <ChevronRight size={22} />
          </button>
        </div>
      )}
    </div>
  );
}

export default function ResourceView({
  resource: r,
  onBack,
  saved = false,
  onToggleSave,
  owned = false,
  onGet,
  onRead,
  busy = false,
}) {
  const [viewer, setViewer] = useState(null);
  const ngn = r.prices?.NGN || { full: 0, now: 0 };
  const priceText = r.free ? "Free" : money(ngn.now);
  const pct = r.discountPct || (ngn.full ? Math.round(((ngn.full - ngn.now) / ngn.full) * 100) : 0);
  const priceBlock = (
    <div className="lr-price-stack">
      <strong className="lr-price">{priceText}</strong>
      {!r.free && ngn.now < ngn.full && (
        <span className="lr-was">
          <s>{money(ngn.full)}</s>
          <span className="lr-tag">{pct}% off</span>
        </span>
      )}
    </div>
  );
  const cta = (label) =>
    owned ? (
      <button type="button" className="lx-cta lx-cta-block lr-cta" onClick={onRead}>
        <Check size={16} aria-hidden="true" /> Read now
      </button>
    ) : (
      <button type="button" className="lx-cta lx-cta-block lr-cta" onClick={onGet} disabled={busy}>
        {label}
      </button>
    );

  return (
    <article className="lr-page">
      <div className="lr-top">
        <button type="button" className="lr-back" onClick={onBack}>
          <ArrowLeft size={18} aria-hidden="true" /> Learn
        </button>
        <button
          type="button"
          className={`lr-save ${saved ? "is-on" : ""}`}
          aria-label={saved ? "Remove from My Library" : "Save to My Library"}
          aria-pressed={saved}
          onClick={onToggleSave}
        >
          <Bookmark size={20} aria-hidden="true" fill={saved ? "currentColor" : "none"} />
        </button>
      </div>

      <div className="lr-cover">
        {r.cover ? (
          <>
            <img className="lr-cover-blur" src={r.cover} alt="" aria-hidden="true" />
            <img className="lr-cover-img" src={r.cover} alt={`${r.title} cover`} />
          </>
        ) : (
          <PlainCover title={r.title} className="lr-cover-plain" />
        )}
      </div>

      <section className="lr-intro">
        <span className="lr-pill">{FORMAT_LABELS[r.format] || "Template"}</span>
        <h1 className="lr-title">{r.title}</h1>
        {r.subtitle && <p className="lr-sub">{r.subtitle}</p>}
        <div className="lr-price-row">
          {priceBlock}
          {!r.free && <span className="lr-muted">One-time purchase</span>}
        </div>
        {cta("Get this resource")}
        <p className="lr-small">Digital resource · Access after purchase</p>
      </section>

      {r.descriptionHtml && (
        <section className="lr-block lr-description">
          <Html html={r.descriptionHtml} />
        </section>
      )}

      {r.previews?.length > 0 && (
        <section className="lr-block">
          <div className="lr-block-head">
            <h2>Take a look inside</h2>
            <button type="button" className="lr-link" onClick={() => setViewer(0)}>
              Preview resource
            </button>
          </div>
          <p className="lr-muted">Explore selected pages before you purchase.</p>
          <div className="lr-previews">
            {r.previews.map((p, i) => (
              <button type="button" key={`${p.url}-${i}`} className="lr-preview" onClick={() => setViewer(i)}>
                <img src={p.url} alt="" loading="lazy" />
                {p.caption && <span>{p.caption}</span>}
              </button>
            ))}
          </div>
          <button type="button" className="lr-link lr-link-arrow" onClick={() => setViewer(0)}>
            View all preview pages <ArrowRight size={15} aria-hidden="true" />
          </button>
        </section>
      )}

      {r.forYou?.length > 0 && (
        <section className="lr-block">
          <h2>Is this for you?</h2>
          <p className="lr-muted">This resource will be particularly useful if you:</p>
          <ul className="lr-list">
            {r.forYou.map((t) => (
              <li key={t}>
                <Check size={16} aria-hidden="true" />
                <span>{t}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {r.notForYou?.length > 0 && (
        <section className="lr-block">
          <h2>This is not for you if:</h2>
          <ul className="lr-list lr-list-x">
            {r.notForYou.map((t) => (
              <li key={t}>
                <X size={16} aria-hidden="true" />
                <span>{t}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="lr-block lr-closing">
        <Html html={r.closingHtml} />
        <div className="lr-buy-box">
          <p className="lr-eyebrow">Get your copy</p>
          <div className="lr-price-row">
              {priceBlock}
            {!r.free && <span className="lr-muted">One-time purchase</span>}
          </div>
          {cta("Get your copy now")}
          <p className="lr-small">Secure payment · Digital access</p>
        </div>
      </section>

      {viewer != null && <PreviewViewer pages={r.previews} start={viewer} onClose={() => setViewer(null)} />}
    </article>
  );
}
