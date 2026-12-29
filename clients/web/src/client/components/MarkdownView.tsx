import React, { useState } from "react";

interface Props {
  content: string;
}

function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
      return (
        <code
          key={idx}
          style={{
            background: "var(--bg-muted)",
            color: "var(--text)",
            border: "1px solid var(--border)",
            padding: "1px 5px",
            borderRadius: 4,
            fontFamily: "var(--mono)",
            fontSize: "0.88em",
          }}
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length >= 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div style={{ position: "relative", margin: "8px 0" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "4px 10px",
          background: "var(--bg-muted)",
          border: "1px solid var(--border)",
          borderBottom: "none",
          borderRadius: "7px 7px 0 0",
          fontSize: 11,
          color: "var(--text-muted)",
          fontFamily: "var(--mono)",
        }}
      >
        <span>{lang || "text"}</span>
        <button type="button" className="btn btn-sm" onClick={handleCopy}>
          {copied ? "✓ Copied" : "Copy"}
        </button>
      </div>
      <pre
        className="pre-code"
        style={{ margin: 0, borderRadius: "0 0 7px 7px", maxHeight: 380 }}
      >
        {code}
      </pre>
    </div>
  );
}

/**
 * Lightweight, XSS-safe Markdown renderer (zero dangerouslySetInnerHTML).
 */
export function MarkdownView({ content }: Props) {
  const blocks: React.ReactNode[] = [];
  const lines = content.split(/\r?\n/);
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim().startsWith("```")) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      blocks.push(<CodeBlock key={`cb-${i}`} lang={lang} code={codeLines.join("\n")} />);
      continue;
    }

    const headingMatch = line.match(/^(#{1,3})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const sizes = [18, 15.5, 14];
      blocks.push(
        <div
          key={`h-${i}`}
          style={{
            fontSize: sizes[level - 1] ?? 14,
            fontWeight: 700,
            margin: "12px 0 6px",
            color: "var(--text)",
          }}
        >
          {renderInline(text)}
        </div>,
      );
      i++;
      continue;
    }

    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} style={{ margin: "6px 0", paddingLeft: 20 }}>
          {items.map((item, idx) => (
            <li key={idx} style={{ marginBottom: 4 }}>
              {renderInline(item)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith("```") &&
      !/^(#{1,3})\s+/.test(lines[i]) &&
      !/^\s*([-*]|\d+\.)\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    blocks.push(
      <p key={`p-${i}`} style={{ margin: "6px 0", lineHeight: 1.58 }}>
        {renderInline(paraLines.join(" "))}
      </p>,
    );
  }

  return <div>{blocks}</div>;
}
