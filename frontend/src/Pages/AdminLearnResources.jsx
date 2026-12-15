// Admin > Learn (Sheriff's Create Resource and Edit product listing designs,
// Dec 2026): the founder creates and edits the resources on the Learn page.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Bold,
  BookOpen,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Copy,
  Eye,
  FileText,
  GripVertical,
  ImagePlus,
  Italic,
  Layers,
  List,
  ListOrdered,
  Minus,
  Plus,
  Sparkles,
  Trash2,
  Underline,
  Upload,
  X,
} from "lucide-react";
import api from "../api/axios";
import ResourceView, { PlainCover } from "../Components/learn/ResourceView";
import { FORMAT_LABELS, money } from "../lib/learn";
import "./Admin.css";
import "./AdminRound14.css";
import "../styles/Learn.css";
import "./AdminLearn.css";

const FORMATS = [
  ["template", "Template", FileText],
  ["guide", "Guide", BookOpen],
  ["workbook", "Workbook", ClipboardList],
];

const PLACEMENTS = [
  ["explore", "Explore Resources", FileText],
  ["featured", "Featured for You", Sparkles],
  ["collections", "Complete Collections", Layers],
  ["savemoney", "Save Money", Layers],
];

const EMPTY = {
  title: "",
  subtitle: "",
  format: "template",
  placements: [],
  cover: { url: "", key: "" },
  descriptionHtml: "",
  previews: [],
  forYou: "",
  notForYou: "",
  closingHtml: "",
  priceNGN: "",
  priceUSD: "",
  discountPct: "",
  includes: [],
  status: "draft",
};

const msg = (e, fallback) => e?.response?.data?.message || fallback;
const num = (v) => (v === "" || v == null ? null : Number(String(v).replace(/[^\d.]/g, "")));

function fromServer(r) {
  return {
    ...EMPTY,
    ...r,
    forYou: (r.forYou || []).join("\n"),
    notForYou: (r.notForYou || []).join("\n"),
    priceNGN: r.priceNGN ? String(r.priceNGN) : r.priceNGN === 0 ? "0" : "",
    priceUSD: r.priceUSD ? String(r.priceUSD) : "",
    discountPct: r.discountPct ? String(r.discountPct) : "",
  };
}

// Sales prices from the discount, as the server works them out
// (naira to the nearest ₦100, dollars to the cent).
function salePrices(f) {
  const full = num(f.priceNGN) || 0;
  const pct = full ? Math.min(90, Math.max(0, Math.round(num(f.discountPct) || 0))) : 0;
  if (!pct) return { pct: 0, ngn: null, usd: null };
  return {
    pct,
    ngn: Math.round((full * (100 - pct)) / 100 / 100) * 100,
    usd: Math.round((num(f.priceUSD) || 0) * (100 - pct)) / 100,
  };
}

// What the app would show, worked out from the form (for Preview).
function asResource(f, offerActive = true) {
  const full = num(f.priceNGN) || 0;
  const sp = salePrices(f);
  const sale = sp.ngn;
  const onSale = offerActive && sale != null && sale < full;
  const fullUSD = num(f.priceUSD) || 0;
  const saleUSD = sp.usd;
  return {
    id: f.slug || "preview",
    title: f.title || "Resource title",
    subtitle: f.subtitle,
    format: f.format,
    placements: f.placements,
    cover: f.cover?.url || "",
    free: !full,
    sale: onSale,
    discountPct: onSale ? sp.pct : 0,
    prices: {
      NGN: { full, now: onSale ? sale : full },
      USD: { full: fullUSD, now: onSale && saleUSD != null ? saleUSD : fullUSD },
    },
    descriptionHtml: f.descriptionHtml,
    previews: f.previews,
    forYou: String(f.forYou || "").split("\n").map((x) => x.trim()).filter(Boolean),
    notForYou: String(f.notForYou || "").split("\n").map((x) => x.trim()).filter(Boolean),
    closingHtml: f.closingHtml,
    books: [],
  };
}

export default function AdminLearnResources() {
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null); // null | "new" | resource
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [busy, setBusy] = useState(false);

  const move = (index, step) => {
    const next = [...list];
    const [row] = next.splice(index, 1);
    next.splice(index + step, 0, row);
    setList(next);
    api
      .put("/api/admin/learn-resources/order", { slugs: next.map((r) => r.slug) })
      .then(() => setError(""))
      .catch((e) => {
        setError(msg(e, "Could not save the order."));
        load();
      });
  };

  const remove = (slug) => {
    setBusy(true);
    api
      .delete(`/api/admin/learn-resources/${slug}`)
      .then(() => {
        setConfirmDelete(null);
        load();
      })
      .catch((e) => setError(msg(e, "Could not delete the resource.")))
      .finally(() => setBusy(false));
  };

  const load = useCallback(() => {
    api
      .get("/api/admin/learn-resources")
      .then(({ data }) => {
        setList(data.resources);
        setError("");
      })
      .catch((e) => setError(msg(e, "Could not load resources.")));
  }, []);

  useEffect(load, [load]);

  if (editing) {
    return (
      <ResourceForm
        initial={editing === "new" ? null : editing}
        all={list || []}
        onClose={() => {
          setEditing(null);
          load();
        }}
      />
    );
  }

  return (
    <section className="adm-section">
      <header className="adm-head">
        <div>
          <p className="admin-overview-eyebrow">Admin dashboard</p>
          <h1>Learn</h1>
        </div>
        <button type="button" className="adm-primary" onClick={() => setEditing("new")}>
          <Plus size={16} aria-hidden="true" /> Create Resource
        </button>
      </header>
      {error && <p className="adm-warn">{error}</p>}
      {!list && !error && <p className="adm-sub">Loading…</p>}
      {list && list.length === 0 && <p className="adm-empty">No resources yet.</p>}
      {list && list.length > 0 && (
        <div className="lra-list">
          {list.map((r, i) => (
            <article key={r.slug} className="lra-row">
              {r.cover?.url ? <img src={r.cover.url} alt="" className="lra-row-cover" /> : <PlainCover title={r.title} className="lra-row-cover" />}
              <div className="lra-row-main">
                <div className="lra-row-title">
                  <strong>{r.title}</strong>
                  <span className={`lra-status ${r.status === "published" ? "is-live" : ""}`}>
                    {r.status === "published" ? "Published" : "Draft"}
                  </span>
                </div>
                <p>
                  {FORMAT_LABELS[r.format]} · {r.priceNGN ? money(r.priceNGN) : "Free"}
                  {r.discountPct ? ` · ${r.discountPct}% off` : ""} · {r.owners} in libraries
                  {!r.bundle && !r.file ? " · No PDF" : ""}
                </p>
                <p>{r.placements.map((p) => PLACEMENTS.find(([id]) => id === p)?.[1]).filter(Boolean).join(", ")}</p>
              </div>
              <div className="lra-row-actions">
                <div className="lra-row-move">
                  <button type="button" aria-label={`Move ${r.title} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                    <ChevronUp size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${r.title} down`}
                    disabled={i === list.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <ChevronDown size={16} aria-hidden="true" />
                  </button>
                </div>
                <button type="button" className="adm-text-btn" onClick={() => setEditing(r)}>
                  Edit
                </button>
                <button type="button" className="adm-text-btn lra-delete" onClick={() => setConfirmDelete(r.slug)}>
                  Delete
                </button>
              </div>
              {confirmDelete === r.slug && (
                <div className="lra-confirm" role="alert">
                  <span>Delete {r.title}?</span>
                  <button type="button" className="adm-text-btn" onClick={() => setConfirmDelete(null)} disabled={busy}>
                    Cancel
                  </button>
                  <button type="button" className="adm-text-btn lra-delete" onClick={() => remove(r.slug)} disabled={busy}>
                    Delete
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

/* ---------- Rich text editor (bold, italic, underline, lists, size) ---------- */

function RichEditor({ value, onChange, placeholder, label }) {
  const ref = useRef(null);
  const [size, setSize] = useState(3);
  useEffect(() => {
    if (ref.current && ref.current.innerHTML !== value) ref.current.innerHTML = value || "";
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const run = (cmd, arg) => {
    ref.current?.focus();
    document.execCommand(cmd, false, arg);
    onChange(ref.current?.innerHTML || "");
  };
  const resize = (step) => {
    const next = Math.min(7, Math.max(1, size + step));
    setSize(next);
    run("fontSize", String(next));
  };
  const tools = [
    ["bold", Bold, "Bold"],
    ["italic", Italic, "Italic"],
    ["underline", Underline, "Underline"],
    ["insertUnorderedList", List, "Bulleted list"],
    ["insertOrderedList", ListOrdered, "Numbered list"],
  ];
  return (
    <div className="lra-editor">
      <div className="lra-tools" role="toolbar" aria-label={`${label} formatting`}>
        {tools.map(([cmd, Icon, name]) => (
          <button key={cmd} type="button" aria-label={name} onMouseDown={(e) => e.preventDefault()} onClick={() => run(cmd)}>
            <Icon size={16} />
          </button>
        ))}
        <span className="lra-tools-sep" aria-hidden="true" />
        <button type="button" aria-label="Smaller text" onMouseDown={(e) => e.preventDefault()} onClick={() => resize(-1)}>
          <Minus size={16} />
        </button>
        <button type="button" aria-label="Bigger text" onMouseDown={(e) => e.preventDefault()} onClick={() => resize(1)}>
          <Plus size={16} />
        </button>
      </div>
      <div
        ref={ref}
        className="lra-editable lr-rich"
        contentEditable
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        data-placeholder={placeholder}
        onInput={(e) => onChange(e.currentTarget.innerHTML)}
        suppressContentEditableWarning
      />
    </div>
  );
}

/* ---------- Uploads ---------- */

async function uploadImage(file) {
  const form = new FormData();
  form.append("file", file);
  const { data } = await api.post("/api/admin/learn-resources/images", form);
  return data;
}

// A preview PDF becomes one image per page (first 20 pages).
async function pdfToImages(file, onPage) {
  const pdfjs = await import("pdfjs-dist");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const count = Math.min(doc.numPages, 20);
  for (let i = 1; i <= count; i += 1) {
    const page = await doc.getPage(i);
    const viewport = page.getViewport({ scale: 1200 / page.getViewport({ scale: 1 }).width });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
    const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.85));
    await onPage(new File([blob], `page-${i}.jpg`, { type: "image/jpeg" }), i);
  }
}

/* ---------- The form ---------- */

function ResourceForm({ initial, all, onClose }) {
  const isEdit = Boolean(initial);
  const [f, setF] = useState(() => (initial ? fromServer(initial) : { ...EMPTY }));
  const [pdf, setPdf] = useState(null); // chosen resource PDF (uploaded on save)
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(false);
  const [dragFrom, setDragFrom] = useState(null);
  const coverInput = useRef(null);
  const previewInput = useRef(null);
  const pdfInput = useRef(null);

  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const togglePlacement = (id) =>
    set("placements", f.placements.includes(id) ? f.placements.filter((p) => p !== id) : [...f.placements, id]);
  const isBundle = f.placements.includes("collections") || f.placements.includes("savemoney");
  const others = all.filter((r) => r.slug !== f.slug && !r.bundle);

  const onCover = async (file) => {
    if (!file) return;
    setBusy("cover");
    setError("");
    try {
      const img = await uploadImage(file);
      set("cover", img);
    } catch (e) {
      setError(msg(e, "Could not upload the cover."));
    } finally {
      setBusy("");
    }
  };

  const onPreviewFiles = async (files) => {
    if (!files?.length) return;
    setBusy("previews");
    setError("");
    try {
      for (const file of files) {
        if (file.type === "application/pdf") {
          await pdfToImages(file, async (img) => {
            const up = await uploadImage(img);
            setF((s) => ({ ...s, previews: [...s.previews, { ...up, caption: "" }] }));
          });
        } else {
          const up = await uploadImage(file);
          setF((s) => ({ ...s, previews: [...s.previews, { ...up, caption: "" }] }));
        }
      }
    } catch (e) {
      setError(msg(e, "Could not upload the preview pages."));
    } finally {
      setBusy("");
    }
  };

  const movePreview = (from, to) => {
    if (from == null || from === to) return;
    setF((s) => {
      const next = [...s.previews];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return { ...s, previews: next };
    });
  };

  const save = async (status) => {
    setBusy(status);
    setError("");
    try {
      const body = { ...f, status, includes: isBundle ? f.includes : [] };
      const { data } = isEdit || f.slug
        ? await api.put(`/api/admin/learn-resources/${f.slug}`, body)
        : await api.post("/api/admin/learn-resources", body);
      const slug = data.resource.slug;
      setF(fromServer(data.resource));
      if (pdf && !isBundle) {
        const form = new FormData();
        form.append("file", pdf);
        await api.post(`/api/admin/learn/books/${slug}/file`, form);
      }
      onClose();
    } catch (e) {
      setError(msg(e, "Could not save the resource."));
    } finally {
      setBusy("");
    }
  };

  const card = asResource(f);
  const published = f.status === "published";

  return (
    <section className="adm-section lra-form">
      <p className="lra-brand">LOQUIEX ADMIN</p>
      <header className="lra-head">
        <div>
          <h1>{isEdit ? "Edit product listing" : "Create Resource"}</h1>
          <p className="lra-help">
            {isEdit ? "Manage how this resource appears on Learn." : "Set up a new resource for the Learn tab."}
          </p>
        </div>
        {isEdit ? (
          <span className={`lra-status ${published ? "is-live" : ""}`}>{published ? "Published" : "Draft"}</span>
        ) : (
          <button type="button" className="lra-icon-btn" aria-label="Close" onClick={onClose}>
            <X size={22} />
          </button>
        )}
      </header>
      {isEdit && (
        <div className="lra-top-actions">
          <button type="button" className="lra-btn" onClick={onClose}>
            <ArrowLeft size={16} aria-hidden="true" /> Back
          </button>
          <button type="button" className="lra-btn" onClick={() => setPreview(true)}>
            <Eye size={16} aria-hidden="true" /> Preview
          </button>
          <button type="button" className="lra-btn lra-btn-primary" disabled={Boolean(busy)} onClick={() => save(f.status)}>
            Save changes
          </button>
        </div>
      )}

      <div className="lra-block">
        <h2>01. Basic Information</h2>
        <label className="lra-field">
          <span>Resource title</span>
          <input value={f.title} maxLength={140} onChange={(e) => set("title", e.target.value)} placeholder="What Do I Say?" />
        </label>
        <label className="lra-field">
          <span>Subtitle</span>
          <input value={f.subtitle} maxLength={300} onChange={(e) => set("subtitle", e.target.value)} placeholder="Find the words to express yourself clearly." />
        </label>
        <h3>Resource format</h3>
        <div className="lra-tiles">
          {FORMATS.map(([id, label, Icon]) => (
            <button key={id} type="button" className={`lra-tile ${f.format === id ? "is-on" : ""}`} aria-pressed={f.format === id} onClick={() => set("format", id)}>
              <Icon size={18} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
        <h3>Listing placement</h3>
        <div className="lra-tiles lra-tiles-4">
          {PLACEMENTS.map(([id, label, Icon]) => (
            <button key={id} type="button" className={`lra-tile ${f.placements.includes(id) ? "is-on" : ""}`} aria-pressed={f.placements.includes(id)} onClick={() => togglePlacement(id)}>
              <Icon size={18} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
        <p className="lra-help">Choose the resource format and where it will appear on the Learn page.</p>
        {isBundle && (
          <div className="lra-field">
            <span>Included resources</span>
            {others.length === 0 ? (
              <p className="lra-help">No resources yet.</p>
            ) : (
              <div className="lra-checks">
                {others.map((r) => (
                  <label key={r.slug} className="lra-check">
                    <input
                      type="checkbox"
                      checked={f.includes.includes(r.slug)}
                      onChange={(e) =>
                        set("includes", e.target.checked ? [...f.includes, r.slug] : f.includes.filter((x) => x !== r.slug))
                      }
                    />
                    {r.title}
                  </label>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="lra-block">
        <h2>02. Resource Cover</h2>
        <input ref={coverInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => onCover(e.target.files?.[0])} />
        {f.cover?.url ? (
          <div className="lra-cover">
            <img src={f.cover.url} alt="" />
            <button type="button" className="lra-btn" disabled={busy === "cover"} onClick={() => coverInput.current?.click()}>
              Replace
            </button>
          </div>
        ) : (
          <button type="button" className="lra-drop" disabled={busy === "cover"} onClick={() => coverInput.current?.click()}>
            <ImagePlus size={26} aria-hidden="true" />
            <strong>{busy === "cover" ? "Uploading…" : "Upload cover image"}</strong>
            <span>PNG, JPG or WEBP</span>
          </button>
        )}
        {!isBundle && (
          <div className="lra-field">
            <span>Resource file (PDF)</span>
            <input ref={pdfInput} type="file" accept="application/pdf" hidden onChange={(e) => setPdf(e.target.files?.[0] || null)} />
            <div className="lra-file">
              <FileText size={18} aria-hidden="true" />
              <span>{pdf ? pdf.name : initial?.file ? initial.file.name || "PDF uploaded" : "No PDF yet"}</span>
              <button type="button" className="lra-btn" onClick={() => pdfInput.current?.click()}>
                <Upload size={15} aria-hidden="true" /> {pdf || initial?.file ? "Replace" : "Upload PDF"}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="lra-block">
        <h2>03. About This Resource</h2>
        <div className="lra-field">
          <span>Description</span>
          <RichEditor label="Description" value={f.descriptionHtml} onChange={(v) => set("descriptionHtml", v)} placeholder="Write your full product description here..." />
        </div>
        <p className="lra-help">Rich text editor with formatting and font-size controls.</p>
      </div>

      <div className="lra-block">
        <h2>04. Resource Preview</h2>
        <p className="lra-help">Upload preview pages</p>
        <input
          ref={previewInput}
          type="file"
          accept="image/png,image/jpeg,image/webp,application/pdf"
          multiple
          hidden
          onChange={(e) => {
            onPreviewFiles([...(e.target.files || [])]);
            e.target.value = "";
          }}
        />
        <button type="button" className="lra-drop" disabled={busy === "previews"} onClick={() => previewInput.current?.click()}>
          <Copy size={24} aria-hidden="true" />
          <strong>{busy === "previews" ? "Uploading…" : "Upload preview images or PDF"}</strong>
          <span>Add multiple pages for customers to preview.</span>
        </button>
        <div className="lra-pages">
          {f.previews.map((p, i) => (
            <div
              key={`${p.url}-${i}`}
              className="lra-page"
              draggable
              onDragStart={() => setDragFrom(i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                movePreview(dragFrom, i);
                setDragFrom(null);
              }}
            >
              <img src={p.url} alt="" />
              <input
                aria-label={`Page ${i + 1} caption`}
                value={p.caption}
                maxLength={80}
                placeholder={`Page ${i + 1}`}
                onChange={(e) =>
                  setF((s) => ({ ...s, previews: s.previews.map((x, j) => (j === i ? { ...x, caption: e.target.value } : x)) }))
                }
              />
              <div className="lra-page-actions">
                <GripVertical size={16} aria-hidden="true" />
                <button type="button" aria-label={`Remove page ${i + 1}`} onClick={() => setF((s) => ({ ...s, previews: s.previews.filter((_, j) => j !== i) }))}>
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          ))}
          <button type="button" className="lra-page lra-page-add" onClick={() => previewInput.current?.click()}>
            <Plus size={20} aria-hidden="true" />
            Add page
          </button>
        </div>
      </div>

      <div className="lra-block">
        <h2>05. Who Is This For?</h2>
        <label className="lra-field">
          <span className="lra-help">This resource will be useful if...</span>
          <textarea rows={4} value={f.forYou} onChange={(e) => set("forYou", e.target.value)} placeholder="Add audience descriptions. One item per line." />
        </label>
        <label className="lra-field">
          <span className="lra-help">This is not for you if...</span>
          <textarea rows={4} value={f.notForYou} onChange={(e) => set("notForYou", e.target.value)} placeholder="Add exclusions. One item per line." />
        </label>
      </div>

      <div className="lra-block">
        <h2>06. Closing Message</h2>
        <RichEditor label="Closing message" value={f.closingHtml} onChange={(v) => set("closingHtml", v)} placeholder="Write the final persuasive message and purchase invitation." />
      </div>

      <div className="lra-block">
        <h2>07. Pricing</h2>
        <p className="lra-help">Set the original price and discounted selling price in both currencies.</p>
        <div className="lra-prices">
          {[
            ["priceNGN", "Original Price (₦)", "₦"],
            ["priceUSD", "Original Price ($)", "$"],
          ].map(([k, label, sym]) => (
            <label key={k} className="lra-field">
              <span>{label}</span>
              <div className="lra-money">
                <i aria-hidden="true">{sym}</i>
                <input inputMode="decimal" value={f[k]} onChange={(e) => set(k, e.target.value.replace(/[^\d.]/g, ""))} placeholder={sym === "₦" ? "14,900" : "10.00"} />
              </div>
            </label>
          ))}
        </div>
        <div className="lra-prices">
          <label className="lra-field">
            <span>Discount (%)</span>
            <div className="lra-money">
              <input
                inputMode="numeric"
                value={f.discountPct}
                onChange={(e) => set("discountPct", e.target.value.replace(/[^\d]/g, "").slice(0, 2))}
                placeholder="20"
              />
              <i aria-hidden="true">%</i>
            </div>
          </label>
          <div className="lra-field">
            <span>Sales Price</span>
            <p className="lra-sale">
              {salePrices(f).ngn != null ? `${money(salePrices(f).ngn)} / ${money(salePrices(f).usd, "USD")}` : "No discount"}
            </p>
          </div>
        </div>
        <p className="lra-help">
          Enter Naira and dollar prices independently. Original price is the displayed crossed-out price when a discount applies.
        </p>
      </div>

      {isEdit && (
        <div className="lra-block">
          <h2>Listing preview</h2>
          <div className="lra-listing">
            <div className="lra-listing-head">
              <strong>How it appears on Learn</strong>
              <span className="lra-status">Preview</span>
            </div>
            <article className="lr-card lra-listing-card">
              {card.cover ? <img className="lr-card-cover" src={card.cover} alt="" /> : <PlainCover title={card.title} className="lr-card-cover" />}
              <div className="lr-card-body">
                {card.free ? <span className="lr-tag">Free</span> : null}
                <h3 className="lr-card-title">{card.title}</h3>
                {card.subtitle && <p className="lr-text">{card.subtitle}</p>}
                <div className="lr-card-price">
                  <strong>{card.free ? "Free" : money(card.prices.NGN.now)}</strong>
                  {card.sale && (
                    <span className="lr-was">
                      <s>{money(card.prices.NGN.full)}</s>
                      <span className="lr-tag">
                        {card.discountPct}% off
                      </span>
                    </span>
                  )}
                </div>
                <span className="lx-cta lx-cta-block lr-cta">Get Access</span>
              </div>
            </article>
            <p className="lra-help">This preview reflects the listing card, not the full product detail page.</p>
            <button type="button" className="lra-btn lra-btn-wide" onClick={() => setPreview(true)}>
              <Eye size={16} aria-hidden="true" /> Open full preview
            </button>
          </div>
        </div>
      )}

      <div className="lra-block">
        <h2>08. Final Actions</h2>
        {error && (
          <p className="adm-warn" role="alert">
            {error}
          </p>
        )}
        <div className="lra-final">
          <button type="button" className="lra-btn" onClick={() => setPreview(true)}>
            <Eye size={18} aria-hidden="true" /> Preview
          </button>
          <button type="button" className="lra-btn" disabled={Boolean(busy)} onClick={() => save("draft")}>
            {busy === "draft" ? "Saving…" : "Save as Draft"}
          </button>
        </div>
        <button type="button" className="lra-publish" disabled={Boolean(busy)} onClick={() => save("published")}>
          {busy === "published" ? "Publishing…" : isEdit && published ? "Save changes" : "Publish Resource"}
        </button>
      </div>

      {preview && (
        <div className="lra-preview" role="dialog" aria-modal="true" aria-label="Preview">
          <div className="lra-preview-inner">
            <ResourceView resource={card} onBack={() => setPreview(false)} onToggleSave={() => {}} onGet={() => {}} />
          </div>
        </div>
      )}
    </section>
  );
}
