// Round 39/41 (Sheriff): the layout shared by the Privacy policy and the
// Terms and conditions pages. The words come from plain text files in data/,
// which are Sheriff's text exactly as sent. This only turns that text into
// headings, lists, a table and paragraphs; it never changes a word.
import { useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import brandLogo from "../assets/landing/loquiex-logo.png";
import "../styles/PublicLanding.css";
import "../styles/LegalPage.css";

// Headings in the text that have no number in front of them.
const PLAIN_SUBHEADINGS = new Set([
  "Account Deletion and Restoration",
  "30-Day Account Restoration Period",
  "Account Restoration Period",
]);

function lineType(line, isFirst) {
  if (isFirst) return "title";
  if (line.includes("\t")) return "row";
  if (line.startsWith("* ")) return "bullet";
  if (/^\d+\.\d+\s/.test(line)) return "h3";
  if (/^\d+\.\s/.test(line)) return /[.:]$/.test(line) ? "number" : "h2";
  if (PLAIN_SUBHEADINGS.has(line)) return "h3";
  return "p";
}

// Plain text -> blocks. Lines next to each other that are list items become
// one list.
function toBlocks(text) {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  // Lines with tabs (Provider / Purpose) become a table; the first is the header.
  const blocks = [];
  lines.forEach((line, i) => {
    const type = lineType(line, i === 0);
    const last = blocks[blocks.length - 1];
    if (type === "row") {
      const cells = line.split("\t").map((c) => c.trim());
      if (last && last.type === "table") last.rows.push(cells);
      else blocks.push({ type: "table", head: cells, rows: [] });
    } else if (type === "bullet" || type === "number") {
      const listType = type === "bullet" ? "ul" : "ol";
      const item = type === "bullet" ? line.slice(2) : line.replace(/^\d+\.\s/, "");
      if (last && last.type === listType) last.items.push(item);
      else blocks.push({ type: listType, items: [item] });
    } else {
      blocks.push({ type, text: line });
    }
  });
  return blocks;
}


// The email address and website become links (the words stay the same).
function withLinks(text) {
  const parts = text.split(/(loquiexapp@gmail\.com|https:\/\/loquiex\.app)/);
  return parts.map((part, i) => {
    if (part === "loquiexapp@gmail.com") {
      return (
        <a key={i} href="mailto:loquiexapp@gmail.com">
          {part}
        </a>
      );
    }
    if (part === "https://loquiex.app") {
      return (
        <a key={i} href="https://loquiex.app">
          {part}
        </a>
      );
    }
    return part;
  });
}

export default function LegalPage({ text, pageTitle }) {
  const blocks = useMemo(() => toBlocks(text), [text]);
  useEffect(() => {
    const previous = document.title;
    document.title = `${pageTitle} | Loquiex`;
    window.scrollTo(0, 0);
    return () => {
      document.title = previous;
    };
  }, [pageTitle]);

  return (
    <div className="lp legal">
      <header className="legal-nav">
        <div className="lp-wrap legal-nav-inner">
          <Link to="/" className="lp-logo" aria-label="Loquiex home">
            <img src={brandLogo} alt="Loquiex" />
          </Link>
          <Link to="/" className="legal-back">
            <ArrowLeft size={16} aria-hidden="true" />
            Back to Loquiex
          </Link>
        </div>
      </header>

      <main className="lp-wrap legal-main">
        <article className="legal-card">
          {blocks.map((b, i) => {
            if (b.type === "title") return <h1 key={i}>{b.text}</h1>;
            if (b.type === "h2") return <h2 key={i}>{b.text}</h2>;
            if (b.type === "h3") return <h3 key={i}>{b.text}</h3>;
            if (b.type === "ul" || b.type === "ol") {
              const List = b.type;
              return (
                <List key={i}>
                  {b.items.map((item, j) => (
                    <li key={j}>{withLinks(item)}</li>
                  ))}
                </List>
              );
            }
            if (b.type === "table") {
              return (
                <div key={i} className="legal-table-wrap">
                  <table className="legal-table">
                    <thead>
                      <tr>
                        {b.head.map((c, j) => (
                          <th key={j}>{c}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {b.rows.map((r, j) => (
                        <tr key={j}>
                          {r.map((c, k) => (
                            <td key={k}>{c}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            }
            return <p key={i}>{withLinks(b.text)}</p>;
          })}
        </article>
      </main>

      <footer className="legal-footer">
        <div className="lp-wrap">
          <p>© {new Date().getFullYear()} Loquiex. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}
