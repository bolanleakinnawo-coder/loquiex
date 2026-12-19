// Reads a book the member owns as a scrollable PDF and saves how far they
// got (furthest page / total pages = "% completed") to the server, so
// Continue learning and My Learning show it on every device.
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Download, Loader2 } from "lucide-react";
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { BOOKS } from "../data/learn";
import { downloadBook, loadLearn, saveReadingProgress } from "../lib/learn";
import "../styles/Learn.css";
import "../styles/BookReader.css";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export default function BookReader() {
  const { bookId } = useParams();
  const navigate = useNavigate();
  // Built-in books have their title here; resources made in Admin get theirs
  // from the library.
  const book = { shortTitle: BOOKS[bookId]?.shortTitle || "" };
  const [title, setTitle] = useState(book.shortTitle);

  const [status, setStatus] = useState({ kind: "loading", percent: 0 });
  const [doc, setDoc] = useState(null);
  const [page, setPage] = useState(1);
  const [furthest, setFurthest] = useState(0);
  const [rendering, setRendering] = useState(false);
  const [pagesRendered, setPagesRendered] = useState(false);
  const [pdfBytes, setPdfBytes] = useState(null);
  const canvasRefs = useRef([]);
  const pageRefs = useRef([]);
  const wrapRef = useRef(null);
  const saveTimer = useRef(null);
  const pending = useRef(null);
  const [width, setWidth] = useState(0);

  // Load the member's place in the book, then the book itself.
  useEffect(() => {
    let alive = true;
    let loaded = null;
    (async () => {
      try {
        const learn = await loadLearn();
        const item = learn.library.find((i) => i.bookId === bookId);
        if (!item) {
          if (alive) setStatus({ kind: "not-owned" });
          return;
        }
        if (alive && item.title) setTitle(item.title);
        if (!item.ready) {
          if (alive) setStatus({ kind: "not-ready" });
          return;
        }
        const bytes = await downloadBook(bookId, (percent) => {
          if (alive) setStatus({ kind: "loading", percent });
        });
        if (alive) setPdfBytes(new Uint8Array(bytes));
        loaded = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
        if (!alive) return;
        const start = Math.min(Math.max(item.lastPage || 1, 1), loaded.numPages);
        setDoc(loaded);
        setFurthest(item.furthestPage || 0);
        setPage(start);
        setPagesRendered(false);
        setStatus({ kind: "ready" });
      } catch (e) {
        if (!alive) return;
        const code = e.response?.status;
        setStatus({
          kind: code === 403 ? "not-owned" : code === 409 ? "not-ready" : "error",
        });
      }
    })();
    return () => {
      alive = false;
      loaded?.destroy();
    };
  }, [bookId]);

  // Fit all pages to the reading area.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [status.kind]);

  useEffect(() => {
    if (!doc || !width) return undefined;
    const tasks = [];
    let cancelled = false;
    setRendering(true);
    const renderPages = async () => {
      try {
        for (let index = 0; index < doc.numPages; index += 1) {
          if (cancelled) return;
          const pdfPage = await doc.getPage(index + 1);
          const canvas = canvasRefs.current[index];
          if (!canvas) throw new Error(`Missing canvas for page ${index + 1}.`);
          const base = pdfPage.getViewport({ scale: 1 });
          const scale = Math.min(width, 900) / base.width;
          const ratio = window.devicePixelRatio || 1;
          const viewport = pdfPage.getViewport({ scale: scale * ratio });
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          canvas.style.width = `${viewport.width / ratio}px`;
          canvas.style.height = `${viewport.height / ratio}px`;
          const task = pdfPage.render({ canvasContext: canvas.getContext("2d"), viewport });
          tasks.push(task);
          await task.promise;
        }
        if (!cancelled) setPagesRendered(true);
      } catch (error) {
        if (!cancelled && error.name !== "RenderingCancelledException") {
          console.error("Book page rendering failed:", error);
          setStatus({ kind: "error" });
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    };
    renderPages();
    return () => {
      cancelled = true;
      tasks.forEach((task) => task.cancel());
    };
  }, [doc, width]);

  const flush = useCallback(() => {
    clearTimeout(saveTimer.current);
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    saveReadingProgress(bookId, p.page, p.total).catch(() => {
      pending.current = pending.current || p; // try again on the next turn
    });
  }, [bookId]);

  // Save the page reached by scrolling, and flush it when leaving.
  useEffect(() => {
    if (!doc) return;
    pending.current = { page, total: doc.numPages };
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flush, 800);
  }, [doc, page, flush]);

  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && flush();
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      flush();
    };
  }, [flush]);

  useEffect(() => {
    if (!doc || !pagesRendered) return undefined;
    let frame = 0;
    const updatePageFromScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const marker = window.innerHeight * 0.42;
        let closestPage = 1;
        let closestDistance = Infinity;
        pageRefs.current.slice(0, doc.numPages).forEach((element, index) => {
          if (!element) return;
          const rect = element.getBoundingClientRect();
          const distance =
            marker < rect.top ? rect.top - marker : marker > rect.bottom ? marker - rect.bottom : 0;
          if (distance < closestDistance) {
            closestDistance = distance;
            closestPage = index + 1;
          }
        });
        setPage(closestPage);
        setFurthest((furthestPage) => Math.max(furthestPage, closestPage));
      });
    };
    window.addEventListener("scroll", updatePageFromScroll, { passive: true });
    updatePageFromScroll();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", updatePageFromScroll);
    };
  }, [doc, pagesRendered]);

  useEffect(() => {
    if (doc && pagesRendered) {
      pageRefs.current[page - 1]?.scrollIntoView({ block: "start" });
    }
  }, [doc, pagesRendered]);

  const total = doc?.numPages || 0;
  const percent = total ? Math.min(100, Math.round((Math.max(furthest, page) / total) * 100)) : 0;
  const back = () => navigate("/app/learn?tab=library");
  const download = () => {
    if (!pdfBytes) return;
    const fileName = `${title || "Book"}`.replace(/[\\/:*?"<>|]+/g, "").trim() || "Book";
    const url = URL.createObjectURL(new Blob([pdfBytes], { type: "application/pdf" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${fileName}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="learn-content lx-page br-page">
      <header className="br-head">
        <button type="button" className="br-back" onClick={back} aria-label="Back to My Learning">
          <ArrowLeft size={18} />
        </button>
        <div className="br-head-text">
          <h1>{title || "Book"}</h1>
          {status.kind === "ready" && (
            <p>
              {percent}% completed · Page {page} of {total}
            </p>
          )}
        </div>
        {status.kind === "ready" && (
          <button type="button" className="br-download" onClick={download} aria-label="Download book to your device">
            <Download size={18} />
            <span>Download</span>
          </button>
        )}
      </header>

      {status.kind === "ready" && (
        <div className="lx-bar br-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="Reading progress">
          <span style={{ width: `${percent}%` }} />
        </div>
      )}


      {status.kind === "loading" && (
        <div className="br-state" role="status">
          <Loader2 size={22} className="lx-spin" aria-hidden="true" />
          <p>Opening your book{status.percent ? `… ${status.percent}%` : "…"}</p>
        </div>
      )}

      {status.kind === "not-owned" && (
        <div className="br-state">
          <p>This book isn’t in your library yet.</p>
          <button type="button" className="lx-cta" onClick={() => navigate("/app/learn?tab=explore")}>
            See the books
          </button>
        </div>
      )}

      {status.kind === "not-ready" && (
        <div className="br-state">
          <p>
            We’re getting your book ready. We’ll send you a notification as
            soon as you can start reading.
          </p>
          <button type="button" className="lx-cta lx-cta-outline" onClick={back}>
            Back to My Learning
          </button>
        </div>
      )}

      {status.kind === "error" && (
        <div className="br-state">
          <p>We couldn’t open the book. Check your connection and try again.</p>
          <button type="button" className="lx-cta" onClick={() => window.location.reload()}>
            Try again
          </button>
        </div>
      )}

      {status.kind === "ready" && (
        <div className="br-pages" ref={wrapRef}>
          {Array.from({ length: total }, (_, index) => (
            <div
              className="br-sheet"
              key={index + 1}
              ref={(element) => {
                pageRefs.current[index] = element;
              }}
            >
              <canvas
                ref={(element) => {
                  canvasRefs.current[index] = element;
                }}
                className={rendering ? "is-rendering" : ""}
                aria-label={`Page ${index + 1} of ${total}`}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
