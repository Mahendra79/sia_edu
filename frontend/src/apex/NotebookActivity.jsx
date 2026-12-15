import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Copy } from "lucide-react";

import { SkeletonBlock, SkeletonText } from "../components/Skeleton";

/** Turns a notebook into headings, notes and code blocks, in the order they appear. */
function readNotebook(notebook) {
  return notebook.cells.flatMap((cell) => {
    const text = [cell.source].flat().join("").trim();
    if (!text) return [];
    if (cell.cell_type === "code") return [{ type: "code", text }];
    if (cell.cell_type !== "markdown") return [];
    return text
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => {
        const heading = line.match(/^(#+)\s+(.*)$/);
        if (!heading) return { type: "note", text: line };
        return { type: heading[1].length > 2 ? "title" : "section", text: heading[2] };
      });
  });
}

function CodeBlock({ code, label }) {
  const [result, setResult] = useState("");
  const codeRef = useRef(null);

  useEffect(() => {
    if (!result) return undefined;
    const timer = setTimeout(() => setResult(""), 2000);
    return () => clearTimeout(timer);
  }, [result]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setResult("Copied");
    } catch {
      // The browser blocked copying: select the code so it can be copied by hand.
      window.getSelection().selectAllChildren(codeRef.current);
      setResult("Selected");
    }
  };

  const Icon = result === "Copied" ? Check : Copy;
  return (
    <div className="ax-code">
      <pre tabIndex={0} aria-label={`Code: ${label}`}>
        <code ref={codeRef}>{code}</code>
      </pre>
      <button type="button" className="ax-code-copy" onClick={copy} aria-label={`${result || "Copy"}: ${label}`}>
        <Icon size={16} aria-hidden="true" /> <span aria-live="polite">{result || "Copy"}</span>
      </button>
    </div>
  );
}

const TAGS = { section: "h3", title: "h4", note: "p" };

/** An uploaded notebook, opened on the page so its codes can be copied. */
export default function NotebookActivity({ activity }) {
  const [open, setOpen] = useState(false);
  const [blocks, setBlocks] = useState(null);
  const [failed, setFailed] = useState(false);

  const toggle = async () => {
    setOpen(!open);
    if (open || blocks) return;
    setFailed(false);
    try {
      const response = await fetch(activity.url);
      if (!response.ok) throw new Error(`Notebook request failed: ${response.status}`);
      setBlocks(readNotebook(await response.json()));
    } catch {
      setFailed(true);
    }
  };

  const panelId = `ax-notebook-${activity.id}`;
  return (
    <li>
      <button type="button" className="ax-activity" aria-expanded={open} aria-controls={panelId} onClick={toggle}>
        <span className="ax-kind is-colab">Codes</span>
        <span className="ax-activity-text">
          <strong>{activity.title}</strong>
          {activity.description ? <span>{activity.description}</span> : null}
        </span>
        <span className="ax-activity-go">
          {open ? "Hide codes" : "View codes"} <ChevronDown size={18} aria-hidden="true" />
        </span>
      </button>
      <div id={panelId} className="ax-notebook" hidden={!open}>
        {failed ? (
          <p role="alert">Could not load the codes. Reload the page and try again.</p>
        ) : !blocks ? (
          <div role="status" aria-label="Loading codes">
            <SkeletonText width="40%" style={{ height: "1.3rem" }} />
            <SkeletonBlock height="150px" radius="12px" style={{ marginTop: "0.9rem" }} />
            <SkeletonBlock height="150px" radius="12px" style={{ marginTop: "0.9rem" }} />
          </div>
        ) : (
          blocks.map((block, index) => {
            if (block.type === "code") {
              const label = blocks.slice(0, index).findLast(({ type }) => type === "title")?.text || "setup";
              return <CodeBlock key={index} code={block.text} label={label} />;
            }
            const Tag = TAGS[block.type];
            return <Tag key={index}>{block.text}</Tag>;
          })
        )}
      </div>
    </li>
  );
}
