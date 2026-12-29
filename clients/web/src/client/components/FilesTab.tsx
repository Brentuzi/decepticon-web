import { useEffect, useState } from "react";
import type { WorkspaceFileEntry } from "../../shared/types.js";
import { api } from "../api.js";
import type { Lang } from "../i18n.js";
import { MarkdownView } from "./MarkdownView.js";

interface Props {
  lang: Lang;
  engagementSlug?: string;
  demoMode: boolean;
}

export function FilesTab({ lang, engagementSlug, demoMode }: Props) {
  const [currentDir, setCurrentDir] = useState<string>("");
  const [entries, setEntries] = useState<WorkspaceFileEntry[]>([]);
  const [selectedFile, setSelectedFile] = useState<{ path: string; content: string } | null>(null);
  const [rawView, setRawView] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const loadDir = async (dir = "") => {
    if (!engagementSlug) {
      setEntries([]);
      return;
    }
    setError(null);
    try {
      const res = await api.listFiles(engagementSlug, dir);
      setCurrentDir(dir);
      setEntries(res.files);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to browse workspace");
    }
  };

  const openFile = async (relPath: string) => {
    if (!engagementSlug) return;
    setError(null);
    try {
      const file = await api.readFile(engagementSlug, relPath);
      setSelectedFile(file);
      setRawView(!relPath.toLowerCase().endsWith(".md"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to read file");
    }
  };

  useEffect(() => {
    setSelectedFile(null);
    void loadDir("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engagementSlug, demoMode]);

  if (!engagementSlug) {
    return (
      <div className="page-scroll">
        <div className="panel">
          {lang === "ru"
            ? "Выберите или создайте операцию (Engagement), чтобы просматривать её находки (findings/FIND-*.md), отчёты и файлы."
            : "Select or create an engagement first to browse its findings/FIND-*.md, reports, and artifacts."}
        </div>
      </div>
    );
  }

  const parentDir = currentDir.includes("/")
    ? currentDir.slice(0, currentDir.lastIndexOf("/"))
    : "";

  const downloadCurrent = () => {
    if (!selectedFile) return;
    const blob = new Blob([selectedFile.content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = selectedFile.path.split("/").pop() || "artifact.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  const isMarkdown = selectedFile?.path.toLowerCase().endsWith(".md");

  return (
    <div style={{ display: "flex", width: "100%", height: "100%", overflow: "hidden" }}>
      <aside className="sidebar-col" style={{ width: 290 }}>
        <div className="col-header">
          <span>
            /{engagementSlug}
            {currentDir ? `/${currentDir}` : ""}
          </span>
          {currentDir && (
            <button className="btn btn-sm" onClick={() => void loadDir(parentDir)}>
              ↑ Up
            </button>
          )}
        </div>

        <div style={{ padding: "8px 8px 0", display: "flex", gap: 4, flexWrap: "wrap" }}>
          <button className="btn btn-sm" onClick={() => void loadDir("")}>
            root
          </button>
          <button className="btn btn-sm" onClick={() => void loadDir("findings")}>
            findings/
          </button>
          <button className="btn btn-sm" onClick={() => void loadDir("report")}>
            report/
          </button>
          <button className="btn btn-sm" onClick={() => void loadDir("plan")}>
            plan/
          </button>
          <a
            className="btn btn-sm btn-primary"
            style={{ width: "100%", marginTop: 4, textDecoration: "none", justifyContent: "center" }}
            href={`/api/engagements/${encodeURIComponent(engagementSlug)}/archive`}
          >
            ⬇ {lang === "ru" ? "Скачать архив (.tar.gz)" : "Download Archive (.tar.gz)"}
          </a>
        </div>

        <div className="thread-list">
          {entries.map((e) => (
            <button
              key={e.path}
              className={`thread-item ${selectedFile?.path === e.path ? "active" : ""}`}
              onClick={() => (e.type === "dir" ? void loadDir(e.path) : void openFile(e.path))}
            >
              <div className="thread-title">
                {e.type === "dir" ? "📁 " : "📄 "}
                {e.name}
              </div>
              {e.size !== undefined && <div className="thread-meta">{e.size} bytes</div>}
            </button>
          ))}
        </div>
      </aside>

      <section className="page-scroll" style={{ display: "flex", flexDirection: "column" }}>
        {error && (
          <div style={{ padding: 10, background: "var(--accent-soft)", color: "#fca5a5" }}>
            {error}
          </div>
        )}
        {!selectedFile ? (
          <div className="panel" style={{ color: "var(--text-dim)" }}>
            {lang === "ru"
              ? "Выберите файл слева (например, findings/FIND-001-*.md или plan/roe.json) для просмотра и скачивания."
              : "Select a file on the left (e.g., findings/FIND-001-*.md or plan/roe.json) to view or download."}
          </div>
        ) : (
          <div className="panel" style={{ flex: 1, display: "flex", flexDirection: "column" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 12,
                gap: 8,
              }}
            >
              <strong style={{ fontFamily: "var(--mono)" }}>{selectedFile.path}</strong>
              <div style={{ display: "flex", gap: 6 }}>
                {isMarkdown && (
                  <button className="btn btn-sm" onClick={() => setRawView((v) => !v)}>
                    {rawView ? "Rendered" : "Raw"}
                  </button>
                )}
                <button className="btn btn-sm" onClick={downloadCurrent}>
                  ⬇ {lang === "ru" ? "Скачать" : "Download"}
                </button>
              </div>
            </div>
            {isMarkdown && !rawView ? (
              <div style={{ overflowY: "auto", flex: 1 }}>
                <MarkdownView content={selectedFile.content} />
              </div>
            ) : (
              <pre className="pre-code" style={{ maxHeight: "none", flex: 1 }}>
                {selectedFile.content}
              </pre>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
