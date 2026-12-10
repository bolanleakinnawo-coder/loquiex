// Learn (Sheriff's design, Dec 2026): tabs All / Explore / Save Money /
// My Library, launch discount countdown, Featured for you, Explore
// Resources and Bundles. Resources are made in Admin > Learn.
// Until 19 Dec 2026 only the testers in Admin > Club see this page; everyone
// else keeps seeing the coming soon card.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Check, Library as LibraryIcon, Loader2, X } from "lucide-react";
import LearnComingSoon from "../Components/learn/LearnComingSoon";
import { PlainCover } from "../Components/learn/ResourceView";
import useBookCheckout from "../Components/learn/useBookCheckout";
import { OFFER_FALLBACK_ENDS_AT } from "../data/learn";
import {
  isLearnLaunched,
  loadLearn,
  loadLearnAccess,
  money,
  splitTimeLeft,
} from "../lib/learn";
import { syncPendingPayments } from "../data/plans";
import "../styles/Learn.css";

const TABS = [
  { id: "all", label: "All" },
  { id: "explore", label: "Explore" },
  { id: "savemoney", label: "Save Money" },
  { id: "library", label: "My Library" },
];

const NUMBER_WORDS = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const pad = (n) => String(n).padStart(2, "0");

export default function Learn() {
  const [open, setOpen] = useState(() => (isLearnLaunched() ? true : null));
  useEffect(() => {
    if (open !== null) return;
    loadLearnAccess()
      .then(setOpen)
      .catch(() => setOpen(false));
  }, [open]);
  const onLaunch = useCallback(() => setOpen(true), []);
  if (open === null) return <div className="learn-content lx-page" />;
  if (!open) return <LearnComingSoon onLaunch={onLaunch} />;
  return <LearnShop />;
}

function Countdown({ endsAt, offset, onEnded }) {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + offset), 1000);
    return () => clearInterval(t);
  }, [offset]);
  const left = new Date(endsAt).getTime() - now;
  useEffect(() => {
    if (left <= 0) onEnded();
  }, [left, onEnded]);
  if (left <= 0) return null;
  const t = splitTimeLeft(left);
  const end = new Date(endsAt);
  const date = end.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lagos" });
  const time = end
    .toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Africa/Lagos" })
    .toUpperCase();
  return (
    <section className="lr-countdown" aria-labelledby="lr-countdown-title">
      <p id="lr-countdown-title" className="lr-eyebrow">Launch discount ends in</p>
      <div className="lr-count" role="timer">
        {[
          [t.days, "Days"],
          [t.hours, "Hours"],
          [t.minutes, "Minutes"],
          [t.seconds, "Seconds"],
        ].map(([v, label], i) => (
          <div className="lr-count-unit" key={label}>
            {i > 0 && <span className="lr-count-sep" aria-hidden="true">:</span>}
            <div>
              <strong>{pad(v)}</strong>
              <span>{label}</span>
            </div>
          </div>
        ))}
      </div>
      <p className="lr-count-date">
        {date} · {time} WAT
      </p>
    </section>
  );
}

function Cover({ resource, className = "" }) {
  return resource.cover ? (
    <img className={className} src={resource.cover} alt="" />
  ) : (
    <PlainCover title={resource.title} className={className} />
  );
}

function percentOff(p) {
  if (!p || !p.full || p.now >= p.full) return 0;
  return Math.round(((p.full - p.now) / p.full) * 100);
}

function ProgressRow({ item, onRead }) {
  const started = item.furthestPage > 0;
  return (
    <article className="lx-progress-card">
      <div className="lx-progress-top">
        {item.cover ? (
          <img className="lr-lib-cover" src={item.cover} alt="" />
        ) : (
          <PlainCover title={item.title} className="lr-lib-cover" />
        )}
        <div className="lx-progress-info">
          <h3>{item.title}</h3>
          <p>
            {!item.ready ? "Getting your book ready" : item.completedAt ? "Finished" : `${item.percent}% completed`}
          </p>
          <div
            className="lx-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={item.percent}
            aria-label={`${item.title} progress`}
          >
            <span style={{ width: `${item.percent}%` }} />
          </div>
        </div>
      </div>
      <button type="button" className="lx-cta lx-cta-block" onClick={() => onRead(item.bookId)}>
        {item.completedAt ? "Read again" : started ? "Continue reading" : "Start reading"}
      </button>
    </article>
  );
}

function LearnShop() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.id === params.get("tab")) ? params.get("tab") : "all";
  const returnRef = params.get("reference") || params.get("trxref");

  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [offset, setOffset] = useState(0);
  const [offerOver, setOfferOver] = useState(false);

  const setTab = (id) => {
    const next = new URLSearchParams(params);
    if (id === "all") next.delete("tab");
    else next.set("tab", id);
    next.delete("reference");
    next.delete("trxref");
    setParams(next, { replace: true });
  };

  const refresh = useCallback(async () => {
    try {
      const d = await loadLearn();
      setOffset(new Date(d.offer.serverNow).getTime() - Date.now());
      setData(d);
      setLoadError("");
    } catch (e) {
      setLoadError(e.response?.data?.message || "We couldn’t load Learn. Please try again.");
    }
  }, []);

  const onAdded = useCallback((library) => setData((d) => (d ? { ...d, library } : d)), []);
  const { payment, setPayment, checkPayment } = useBookCheckout({ onAdded });

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh();
    syncPendingPayments().then((applied) => {
      if (applied.some((p) => p.kind === "book")) refresh();
    });
  }, [refresh]);

  // Back from Paystack's own page: confirm the payment with the server.
  useEffect(() => {
    if (!returnRef) return;
    checkPayment(returnRef);
    const next = new URLSearchParams(params);
    next.delete("reference");
    next.delete("trxref");
    next.set("tab", "library");
    setParams(next, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const onOfferEnded = useCallback(() => {
    setOfferOver(true);
    refresh();
  }, [refresh]);

  const resources = useMemo(() => data?.resources || [], [data]);
  const byId = useMemo(() => Object.fromEntries(resources.map((r) => [r.id, r])), [resources]);
  const library = data?.library || [];
  const saved = data?.saved || [];
  const offerActive = data ? data.offer.active && !offerOver : false;
  const endsAt = data?.offer.endsAt || OFFER_FALLBACK_ENDS_AT;

  const featured = resources.find((r) => r.placements.includes("featured"));
  const explore = resources.filter((r) => r.placements.includes("explore"));
  const bundles = resources
    .filter((r) => r.placements.includes("savemoney") || r.placements.includes("collections"))
    .sort((a, b) => Number(b.placements.includes("collections")) - Number(a.placements.includes("collections")));
  const paidSingles = resources.filter((r) => !r.bundle && !r.free).map((r) => r.id);

  const open = (id) => navigate(`/app/learn/r/${id}`);
  const read = (bookId) => navigate(`/app/learn/read/${bookId}`);

  const pill = (r) =>
    r.free ? <span className="lr-tag">Free</span> : r.sale ? <span className="lr-tag">Launch offer</span> : null;

  const includedText = (r) => {
    const n = r.includes.length;
    if (n >= 3 && paidSingles.length === n && paidSingles.every((id) => r.includes.includes(id))) {
      return `Includes all ${NUMBER_WORDS[n] || n} paid resources.`;
    }
    return r.includes.map((id) => byId[id]?.title || "").filter(Boolean).join(" + ");
  };

  return (
    <div className="learn-content lx-page lr-learn">
      <header className="learn-header">
        <h1 className="learn-title">Learn</h1>
        <p className="learn-subtitle">Build the skills to communicate better.</p>
      </header>

      <div className="learn-categories lr-tabs" role="tablist" aria-label="Learn sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={`learn-chip ${tab === t.id ? "active" : ""}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {payment && (
        <div className={`lx-banner lx-banner-${payment.kind}`} role="status">
          {payment.kind === "checking" && (
            <>
              <Loader2 size={18} className="lx-spin" aria-hidden="true" />
              <span>Confirming your payment…</span>
            </>
          )}
          {payment.kind === "added" && (
            <>
              <Check size={18} aria-hidden="true" />
              <span>
                <strong>{byId[payment.productId]?.title || "Your resource"}</strong> is in your library. Happy reading!
              </span>
            </>
          )}
          {payment.kind === "pending" && (
            <>
              <span>We haven’t received confirmation of your payment yet.</span>
              <button type="button" className="lx-link" onClick={() => checkPayment(payment.reference)}>
                Check again
              </button>
            </>
          )}
          {payment.kind === "failed" && (
            <span>Your payment didn’t go through, so you weren’t charged. You can try again.</span>
          )}
          {payment.kind !== "checking" && (
            <button type="button" className="lx-banner-close" aria-label="Dismiss" onClick={() => setPayment(null)}>
              <X size={16} />
            </button>
          )}
        </div>
      )}

      {loadError && (
        <div className="lx-banner lx-banner-failed" role="alert">
          <span>{loadError}</span>
          <button type="button" className="lx-link" onClick={refresh}>
            Try again
          </button>
        </div>
      )}

      {tab === "all" && offerActive && <Countdown endsAt={endsAt} offset={offset} onEnded={onOfferEnded} />}

      {tab === "all" && featured && (
        <section className="lr-section" aria-labelledby="lr-featured-title">
          <h2 id="lr-featured-title" className="lr-h2">Featured for you</h2>
          <article className="lr-featured">
            <Cover resource={featured} className="lr-featured-cover" />
            <div className="lr-featured-body">
              {pill(featured)}
              <h3 className="lr-featured-title">{featured.title}</h3>
              {featured.subtitle && <p className="lr-text">{featured.subtitle}</p>}
              <div className="lr-featured-price">
                <strong>{featured.free ? "Free" : money(featured.prices.NGN.now)}</strong>
                {!featured.free && featured.prices.NGN.now < featured.prices.NGN.full && (
                  <>
                    <s>{money(featured.prices.NGN.full)}</s>
                    <span className="lr-tag">{percentOff(featured.prices.NGN)}% off</span>
                  </>
                )}
              </div>
              <button type="button" className="lx-cta lx-cta-block lr-cta" onClick={() => open(featured.id)}>
                Explore Collection
              </button>
            </div>
          </article>
        </section>
      )}

      {(tab === "all" || tab === "explore") && explore.length > 0 && (
        <section className="lr-section" aria-labelledby="lr-explore-title">
          <h2 id="lr-explore-title" className="lr-h2">Explore Resources</h2>
          <p className="lr-text">Find a resource that addresses what you want to improve.</p>
          <div className="lr-grid">
            {explore.map((r) => (
              <article key={r.id} className="lr-card">
                <Cover resource={r} className="lr-card-cover" />
                <div className="lr-card-body">
                  {pill(r)}
                  <h3 className="lr-card-title">{r.title}</h3>
                  {r.subtitle && <p className="lr-text">{r.subtitle}</p>}
                  <div className="lr-card-price">
                    <strong>{r.free ? "Free" : money(r.prices.NGN.now)}</strong>
                    {!r.free && r.prices.NGN.now < r.prices.NGN.full && <s>{money(r.prices.NGN.full)}</s>}
                  </div>
                  <button type="button" className="lx-cta lx-cta-block lr-cta" onClick={() => open(r.id)}>
                    Get Access
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {(tab === "all" || tab === "savemoney") && bundles.length > 0 && (
        <section className="lr-section" aria-labelledby="lr-bundles-title">
          <h2 id="lr-bundles-title" className="lr-h2">Bundles (save money)</h2>
          <p className="lr-text">A little more learning, for less.</p>
          <div className="lr-bundles">
            {bundles.map((r) => {
              const best = r.placements.includes("collections");
              const p = r.prices.NGN;
              const save = p.full - p.now;
              const items = r.includes.map((id) => byId[id]).filter(Boolean);
              return (
                <article key={r.id} className="lr-bundle">
                  <div className="lr-bundle-top">
                    {best ? (
                      <span className="lr-tag">Best value</span>
                    ) : save > 0 ? (
                      <span className="lr-tag">Save {money(save)}</span>
                    ) : (
                      <span />
                    )}
                    <span className="lr-bundle-meta">
                      {best && save > 0 ? `Save ${money(save)}` : `${r.includes.length} resources`}
                    </span>
                  </div>
                  <h3 className="lr-bundle-title">{r.title}</h3>
                  {r.subtitle && <p className="lr-text">{r.subtitle}</p>}
                  {items.length > 0 && (
                    <div className={`lr-bundle-covers ${items.length > 2 ? "is-many" : ""}`}>
                      {items.map((it) => (
                        <Cover key={it.id} resource={it} className="lr-bundle-cover" />
                      ))}
                    </div>
                  )}
                  <p className="lr-text">{includedText(r)}</p>
                  <div className="lr-bundle-foot">
                    <div className="lr-bundle-price">
                      {p.now < p.full && <s>{money(p.full)}</s>}
                      <strong>{money(p.now)}</strong>
                      {best && p.now < p.full && <span className="lr-text">Launch price</span>}
                    </div>
                    <button type="button" className="lx-cta lr-cta" onClick={() => open(r.id)}>
                      Get Collection
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {tab === "library" && (
        <section className="lr-section" aria-labelledby="lr-lib-title">
          <h2 id="lr-lib-title" className="lr-h2">My Library</h2>
          {!data && !loadError ? (
            <p className="lx-muted" role="status">
              Loading My Library…
            </p>
          ) : library.length === 0 && saved.length === 0 ? (
            <div className="lx-empty">
              <LibraryIcon size={28} aria-hidden="true" />
              <h3>Your learning journey starts here</h3>
              <p>Access everything you've purchased, started or completed.</p>
              <button type="button" className="lx-cta" onClick={() => setTab("all")}>
                Explore Learn
              </button>
            </div>
          ) : (
            <>
              {library.length > 0 && (
                <div className="lx-progress-grid">
                  {library.map((item) => (
                    <ProgressRow key={item.bookId} item={item} onRead={read} />
                  ))}
                </div>
              )}
              {saved.length > 0 && (
                <>
                  <h3 className="lr-h3">Saved</h3>
                  <div className="lr-grid">
                    {saved.map((r) => (
                      <article key={r.id} className="lr-card">
                        <Cover resource={r} className="lr-card-cover" />
                        <div className="lr-card-body">
                          <h3 className="lr-card-title">{r.title}</h3>
                          <button type="button" className="lx-cta lx-cta-block lr-cta" onClick={() => open(r.id)}>
                            Get Access
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
