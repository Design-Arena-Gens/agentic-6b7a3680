/* eslint-disable @next/next/no-img-element */
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clsx } from "clsx";

type Task = {
  id: string;
  title: string;
  notes: string;
  isUrgent: boolean;
  isImportant: boolean;
  createdAt: string;
  status: "pending" | "active" | "done";
};

type QuadrantKey = "do" | "schedule" | "delegate" | "eliminate";

type BlueprintState = {
  instructionalRuleset: {
    raw: string;
    markdown: string;
    updatedAt: string | null;
  };
  knowledgeCompendium: {
    raw: string;
    chunks: KcsChunk[];
    format: "json" | "jsonl";
    updatedAt: string | null;
  };
};

type KcsChunk = {
  id: string;
  chunkIndex: number;
  content: string;
  wordCount: number;
  metadata: {
    title: string;
    summary: string;
    createdAt: string;
  };
};

const TASK_STORAGE_KEY = "agentic-matrix/tasks";
const BLUEPRINT_STORAGE_KEY = "agentic-matrix/blueprint";

const createId = () =>
  typeof window !== "undefined" &&
  typeof window.crypto !== "undefined" &&
  "randomUUID" in window.crypto
    ? window.crypto.randomUUID()
    : Math.random().toString(36).slice(2, 11);

const quadrantConfig: Record<
  QuadrantKey,
  {
    title: string;
    description: string;
    color: string;
    match: (task: Task) => boolean;
  }
> = {
  do: {
    title: "Do Now",
    description: "Critical and time-sensitive actions; execute immediately.",
    color: "from-urgent/90 to-urgent/70",
    match: (task) => task.isUrgent && task.isImportant
  },
  schedule: {
    title: "Schedule",
    description: "High impact but flexible timing; block focused time.",
    color: "from-focus/90 to-focus/70",
    match: (task) => !task.isUrgent && task.isImportant
  },
  delegate: {
    title: "Delegate",
    description: "Urgent requests that can be handed off or templated.",
    color: "from-caution/90 to-caution/70",
    match: (task) => task.isUrgent && !task.isImportant
  },
  eliminate: {
    title: "Eliminate",
    description: "Low leverage distractions; archive or decline.",
    color: "from-schedule/80 to-schedule/60",
    match: (task) => !task.isUrgent && !task.isImportant
  }
};

const heuristics = {
  urgencyIndicators: [
    "today",
    "tonight",
    "tomorrow",
    "urgent",
    "now",
    "asap",
    "immediately",
    "deadline",
    "due",
    "soon"
  ],
  importanceIndicators: [
    "strategy",
    "strategic",
    "vision",
    "milestone",
    "key",
    "north star",
    "impact",
    "launch",
    "deliverable",
    "proposal",
    "research",
    "architecture",
    "roadmap"
  ]
};

function autoClassifier(input: string) {
  const normalized = input.toLowerCase();
  const urgentScore = heuristics.urgencyIndicators.reduce(
    (score, indicator) =>
      normalized.includes(indicator) ? score + 1 : score,
    0
  );
  const importantScore = heuristics.importanceIndicators.reduce(
    (score, indicator) =>
      normalized.includes(indicator) ? score + 1 : score,
    0
  );

  return {
    isUrgent: urgentScore > 0,
    isImportant: importantScore > 0 || urgentScore > 1
  };
}

function convertToMarkdown(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) return "";

  const lines = trimmed.split(/\r?\n/).map((line) => line.trim());
  const formatted: string[] = [];

  lines.forEach((line, index) => {
    if (line === "") {
      if (formatted[formatted.length - 1] !== "") {
        formatted.push("");
      }
      return;
    }

    if (/^(?:[-*+]|\d+\.)\s+/.test(line)) {
      formatted.push(line);
      return;
    }

    if (index === 0) {
      formatted.push(`# ${line}`);
      formatted.push("");
      return;
    }

    formatted.push(line);
  });

  return formatted.join("\n");
}

function chunkKnowledge(raw: string): KcsChunk[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const paragraphs = trimmed
    .split(/\n{2,}/)
    .map((block) => block.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const chunks: KcsChunk[] = [];
  const MAX_WORDS = 140;
  let chunkIndex = 0;

  paragraphs.forEach((paragraph) => {
    const words = paragraph.split(" ");
    for (let i = 0; i < words.length; i += MAX_WORDS) {
      const slice = words.slice(i, i + MAX_WORDS).join(" ").trim();
      if (!slice) continue;
      const summary = slice.length > 220 ? `${slice.slice(0, 200)}…` : slice;

      chunks.push({
        id: createId(),
        chunkIndex: chunkIndex++,
        content: slice,
        wordCount: slice.split(" ").length,
        metadata: {
          title: `Chunk ${chunkIndex}`,
          summary,
          createdAt: new Date().toISOString()
        }
      });
    }
  });

  return chunks;
}

function exportFile(filename: string, data: string, mime: string) {
  const blob = new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export default function Home() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [taskInput, setTaskInput] = useState("");
  const [taskNotes, setTaskNotes] = useState("");
  const [isUrgent, setIsUrgent] = useState(false);
  const [isImportant, setIsImportant] = useState(true);
  const [status, setStatus] = useState<Task["status"]>("pending");

  const [blueprint, setBlueprint] = useState<BlueprintState>({
    instructionalRuleset: { raw: "", markdown: "", updatedAt: null },
    knowledgeCompendium: { raw: "", chunks: [], format: "json", updatedAt: null }
  });

  const uploadRef = useRef<HTMLInputElement | null>(null);
  const uploadIrRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const storedTasks = localStorage.getItem(TASK_STORAGE_KEY);
      if (storedTasks) {
        setTasks(JSON.parse(storedTasks));
      }
      const storedBlueprint = localStorage.getItem(BLUEPRINT_STORAGE_KEY);
      if (storedBlueprint) {
        setBlueprint(JSON.parse(storedBlueprint));
      }
    } catch (error) {
      console.error("Failed to load stored data", error);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem(TASK_STORAGE_KEY, JSON.stringify(tasks));
  }, [tasks]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem(BLUEPRINT_STORAGE_KEY, JSON.stringify(blueprint));
  }, [blueprint]);

  const handleTaskInput = useCallback(
    (value: string) => {
      setTaskInput(value);
      const { isUrgent: autoUrgent, isImportant: autoImportant } =
        autoClassifier(value);
      if (value.trim().length === 0) return;
      setIsUrgent(autoUrgent);
      setIsImportant(autoImportant);
    },
    [setTaskInput]
  );

  const addTask = useCallback(() => {
    if (!taskInput.trim()) return;

    const newTask: Task = {
      id: createId(),
      title: taskInput.trim(),
      notes: taskNotes.trim(),
      isUrgent,
      isImportant,
      status,
      createdAt: new Date().toISOString()
    };

    setTasks((prev) => [newTask, ...prev]);
    setTaskInput("");
    setTaskNotes("");
  }, [taskInput, taskNotes, isUrgent, isImportant, status]);

  const updateTask = useCallback((id: string, updates: Partial<Task>) => {
    setTasks((prev) => prev.map((task) => (task.id === id ? { ...task, ...updates } : task)));
  }, []);

  const removeTask = useCallback((id: string) => {
    setTasks((prev) => prev.filter((task) => task.id !== id));
  }, []);

  const tasksByQuadrant = useMemo(() => {
    return tasks.reduce<Record<QuadrantKey, Task[]>>(
      (acc, task) => {
        const quadrant =
          task.isUrgent && task.isImportant
            ? "do"
            : !task.isUrgent && task.isImportant
            ? "schedule"
            : task.isUrgent && !task.isImportant
            ? "delegate"
            : "eliminate";
        acc[quadrant].push(task);
        return acc;
      },
      {
        do: [],
        schedule: [],
        delegate: [],
        eliminate: []
      }
    );
  }, [tasks]);

  const handleInstructionalRulesetChange = useCallback(
    (value: string) => {
      setBlueprint((prev) => ({
        ...prev,
        instructionalRuleset: {
          raw: value,
          markdown: convertToMarkdown(value),
          updatedAt: new Date().toISOString()
        }
      }));
    },
    [setBlueprint]
  );

  const handleKcsChange = useCallback(
    (value: string) => {
      setBlueprint((prev) => ({
        ...prev,
        knowledgeCompendium: {
          ...prev.knowledgeCompendium,
          raw: value,
          chunks: chunkKnowledge(value),
          updatedAt: new Date().toISOString()
        }
      }));
    },
    [setBlueprint]
  );

  const exportInstructionalRuleset = useCallback(() => {
    const { markdown } = blueprint.instructionalRuleset;
    if (!markdown.trim()) return;
    exportFile(
      "instructional-ruleset.md",
      markdown,
      "text/markdown;charset=utf-8"
    );
  }, [blueprint.instructionalRuleset]);

  const exportKcs = useCallback(() => {
    const { chunks, format } = blueprint.knowledgeCompendium;
    if (!chunks.length) return;

    if (format === "json") {
      exportFile(
        "knowledge-compendium.json",
        JSON.stringify(
          {
            generatedAt: new Date().toISOString(),
            chunkCount: chunks.length,
            chunks
          },
          null,
          2
        ),
        "application/json;charset=utf-8"
      );
      return;
    }

    const jsonl = chunks
      .map((chunk) =>
        JSON.stringify({
          ...chunk,
          metadata: {
            ...chunk.metadata,
            generatedAt: new Date().toISOString()
          }
        })
      )
      .join("\n");
    exportFile(
      "knowledge-compendium.jsonl",
      jsonl,
      "application/json;charset=utf-8"
    );
  }, [blueprint.knowledgeCompendium]);

  const handleKcsUpload = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) return;

      const text = await file.text();
      let parsedRaw = "";
      let chunks: KcsChunk[] = [];
      try {
        if (file.name.endsWith(".jsonl")) {
          const lines = text.split(/\r?\n/).filter(Boolean);
          chunks = lines.map((line, index) => {
            const parsed = JSON.parse(line);
            return {
              id: parsed.id ?? createId(),
              chunkIndex: parsed.chunkIndex ?? index,
              content: parsed.content ?? "",
              wordCount: parsed.wordCount ?? parsed.content?.split(" ").length ?? 0,
              metadata: {
                title: parsed.metadata?.title ?? `Chunk ${index + 1}`,
                summary: parsed.metadata?.summary ?? "",
                createdAt: parsed.metadata?.createdAt ?? new Date().toISOString()
              }
            };
          });
          parsedRaw = chunks.map((chunk) => chunk.content).join("\n\n");
        } else {
          const data = JSON.parse(text);
          const importedChunks: KcsChunk[] = data.chunks ?? data;
          chunks = importedChunks.map((chunk, index) => ({
            id: chunk.id ?? createId(),
            chunkIndex: chunk.chunkIndex ?? index,
            content: chunk.content ?? "",
            wordCount: chunk.wordCount ?? chunk.content?.split(" ").length ?? 0,
            metadata: {
              title: chunk.metadata?.title ?? `Chunk ${index + 1}`,
              summary: chunk.metadata?.summary ?? "",
              createdAt: chunk.metadata?.createdAt ?? new Date().toISOString()
            }
          }));
          parsedRaw =
            data.raw ??
            chunks
              .map((chunk) => chunk.content)
              .join("\n\n");
        }

        setBlueprint((prev) => ({
          ...prev,
          knowledgeCompendium: {
            raw: parsedRaw,
            chunks,
            format: file.name.endsWith(".jsonl") ? "jsonl" : prev.knowledgeCompendium.format,
            updatedAt: new Date().toISOString()
          }
        }));
      } catch (error) {
        console.error("Failed to import knowledge base", error);
      } finally {
        event.target.value = "";
      }
    },
    [setBlueprint]
  );

  const handleIrUpload = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) return;
      const text = await file.text();
      handleInstructionalRulesetChange(text);
      event.target.value = "";
    },
    [handleInstructionalRulesetChange]
  );

  const activeDoNow = useMemo(
    () => tasksByQuadrant.do.filter((task) => task.status !== "done"),
    [tasksByQuadrant.do]
  );

  const immediateFocusTask = activeDoNow[0];

  return (
    <main className="flex min-h-screen flex-col gap-12 px-4 py-10 sm:px-8 lg:px-16">
      <header className="space-y-4">
        <p className="text-sm uppercase tracking-[0.3em] text-slate-500">
          Agentic Focus Console
        </p>
        <h1 className="text-4xl font-semibold tracking-tight md:text-5xl">
          Eisenhower Matrix & AI Blueprint Organizer
        </h1>
        <p className="max-w-3xl text-lg text-slate-600">
          Streamline execution with an Eisenhower matrix, maintain your Gemini
          Gems or Custom GPT personas, and keep knowledge assets structured for
          rapid deployment.
        </p>
        {immediateFocusTask && (
          <div className="rounded-xl border border-urgent/30 bg-white/70 px-4 py-3 shadow-soft backdrop-blur">
            <span className="text-xs font-semibold uppercase tracking-[0.2em] text-urgent">
              Immediate Focus
            </span>
            <p className="text-lg font-semibold text-ink">
              {immediateFocusTask.title}
            </p>
            {immediateFocusTask.notes && (
              <p className="text-sm text-slate-500">
                {immediateFocusTask.notes}
              </p>
            )}
          </div>
        )}
      </header>

      <section className="grid gap-10 lg:grid-cols-[1.15fr,0.85fr]">
        <div className="space-y-8">
          <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-soft">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-2xl font-semibold">Task Intake Console</h2>
                <p className="text-sm text-slate-500">
                  Enter tasks once, auto-classify urgency, fine-tune and deploy.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  className={clsx(
                    "rounded-full border px-3 py-1 text-xs font-medium uppercase tracking-wide transition",
                    isUrgent
                      ? "border-urgent bg-urgent/10 text-urgent"
                      : "border-slate-200 text-slate-500 hover:border-slate-300"
                  )}
                  onClick={() => setIsUrgent((value) => !value)}
                >
                  Urgent
                </button>
                <button
                  className={clsx(
                    "rounded-full border px-3 py-1 text-xs font-medium uppercase tracking-wide transition",
                    isImportant
                      ? "border-focus bg-focus/10 text-focus"
                      : "border-slate-200 text-slate-500 hover:border-slate-300"
                  )}
                  onClick={() => setIsImportant((value) => !value)}
                >
                  Important
                </button>
                <select
                  value={status}
                  onChange={(event) =>
                    setStatus(event.target.value as Task["status"])
                  }
                  className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium uppercase tracking-wide text-slate-500"
                >
                  <option value="pending">Pending</option>
                  <option value="active">In Play</option>
                  <option value="done">Complete</option>
                </select>
              </div>
            </div>

            <div className="mt-6 space-y-3">
              <input
                value={taskInput}
                onChange={(event) => handleTaskInput(event.target.value)}
                placeholder="Type the task to focus on"
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-base text-ink shadow-inner focus:border-ink"
              />
              <textarea
                value={taskNotes}
                onChange={(event) => setTaskNotes(event.target.value)}
                placeholder="Context, desired outcome, links…"
                rows={3}
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-ink shadow-inner focus:border-ink"
              />
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                onClick={addTask}
                className="rounded-full bg-ink px-5 py-2 text-sm font-semibold text-white transition hover:bg-ink/90"
              >
                Add Task to Matrix
              </button>
              <span className="text-xs text-slate-400">
                Smart classifier adapts urgency as you type.
              </span>
            </div>
          </section>

          <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-soft">
            <div className="mb-6 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-2xl font-semibold">Eisenhower Matrix</h2>
                <p className="text-sm text-slate-500">
                  Prioritize by urgency and importance to guard your focus.
                </p>
              </div>
            </div>

            <div className="relative mt-4 flex aspect-[3/4] w-full overflow-hidden rounded-[2.5rem] border border-slate-200">
              {(
                Object.entries(quadrantConfig) as [QuadrantKey, (typeof quadrantConfig)[QuadrantKey]][]
              ).map(([key, config]) => (
                <div
                  key={key}
                  className={clsx(
                    "flex flex-1 flex-col border-b border-slate-100 bg-gradient-to-br p-4 text-white last:border-b-0 md:p-5",
                    config.color
                  )}
                >
                  <header>
                    <p className="text-xs font-semibold uppercase tracking-[0.2em] opacity-80">
                      {config.title}
                    </p>
                    <h3 className="text-lg font-semibold leading-tight">
                      {config.description}
                    </h3>
                  </header>
                  <div className="mt-3 flex-1 space-y-3 overflow-y-auto rounded-2xl bg-white/15 p-3 backdrop-blur">
                    {tasksByQuadrant[key].length === 0 ? (
                      <p className="text-xs italic text-white/70">
                        No tasks assigned yet.
                      </p>
                    ) : (
                      tasksByQuadrant[key].map((task) => (
                        <article
                          key={task.id}
                          className={clsx(
                            "relative rounded-2xl border border-white/40 bg-white/80 p-3 text-sm text-ink shadow-soft transition",
                            task.status === "done" && "opacity-60 line-through"
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h4 className="font-semibold text-ink">
                                {task.title}
                              </h4>
                              {task.notes && (
                                <p className="text-xs text-slate-500">
                                  {task.notes}
                                </p>
                              )}
                            </div>
                            <button
                              onClick={() => removeTask(task.id)}
                              className="rounded-full border border-slate-200 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400 transition hover:text-ink"
                            >
                              Remove
                            </button>
                          </div>
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <button
                              onClick={() =>
                                updateTask(task.id, {
                                  status:
                                    task.status === "done" ? "pending" : "done"
                                })
                              }
                              className={clsx(
                                "rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-wide transition",
                                task.status === "done"
                                  ? "bg-ink text-white"
                                  : "bg-white text-ink"
                              )}
                            >
                              {task.status === "done" ? "Restore" : "Complete"}
                            </button>
                            <button
                              onClick={() =>
                                updateTask(task.id, { isUrgent: !task.isUrgent })
                              }
                              className="rounded-full bg-white/70 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-ink transition hover:bg-white"
                            >
                              {task.isUrgent ? "Mark Not Urgent" : "Mark Urgent"}
                            </button>
                            <button
                              onClick={() =>
                                updateTask(task.id, {
                                  isImportant: !task.isImportant
                                })
                              }
                              className="rounded-full bg-white/70 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-ink transition hover:bg-white"
                            >
                              {task.isImportant
                                ? "Mark Not Important"
                                : "Mark Important"}
                            </button>
                          </div>
                        </article>
                      ))
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        <aside className="space-y-8">
          <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-soft">
            <header className="mb-4 space-y-1">
              <h2 className="text-2xl font-semibold">
                Instructional Ruleset (IR)
              </h2>
              <p className="text-sm text-slate-500">
                Define persona behaviors and guardrails. Automatically rendered
                to Markdown for Gemini Gems or Custom GPT import.
              </p>
            </header>
            <textarea
              value={blueprint.instructionalRuleset.raw}
              onChange={(event) => handleInstructionalRulesetChange(event.target.value)}
              placeholder="Describe persona, tone, guardrails, escalation paths…"
              rows={12}
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-ink shadow-inner focus:border-ink"
            />
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button
                onClick={exportInstructionalRuleset}
                className="rounded-full bg-ink px-4 py-2 text-xs font-semibold uppercase tracking-wide text-white transition hover:bg-ink/90"
              >
                Export Markdown
              </button>
              <button
                onClick={() => uploadIrRef.current?.click()}
                className="rounded-full border border-slate-300 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500 transition hover:border-ink hover:text-ink"
              >
                Upload Text
              </button>
              <input
                ref={uploadIrRef}
                type="file"
                accept=".txt,.md,.markdown"
                className="hidden"
                onChange={handleIrUpload}
              />
              {blueprint.instructionalRuleset.updatedAt && (
                <span className="text-[11px] uppercase tracking-wide text-slate-400">
                  Updated {new Date(blueprint.instructionalRuleset.updatedAt).toLocaleString()}
                </span>
              )}
            </div>
            <details className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
              <summary className="cursor-pointer text-sm font-semibold text-ink">
                Markdown Preview
              </summary>
              <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap text-xs text-slate-500">
                {blueprint.instructionalRuleset.markdown || "Markdown preview will appear once you add your ruleset."}
              </pre>
            </details>
          </section>

          <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-soft">
            <header className="mb-4 space-y-1">
              <h2 className="text-2xl font-semibold">
                Knowledge Compendium Synthesis (KCS)
              </h2>
              <p className="text-sm text-slate-500">
                Capture knowledge, auto-chunk with metadata, and export to JSON
                or JSONL for embedding pipelines.
              </p>
            </header>
            <textarea
              value={blueprint.knowledgeCompendium.raw}
              onChange={(event) => handleKcsChange(event.target.value)}
              placeholder="Paste playbooks, frameworks, SOPs…"
              rows={12}
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-ink shadow-inner focus:border-ink"
            />
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <select
                value={blueprint.knowledgeCompendium.format}
                onChange={(event) =>
                  setBlueprint((prev) => ({
                    ...prev,
                    knowledgeCompendium: {
                      ...prev.knowledgeCompendium,
                      format: event.target.value as "json" | "jsonl"
                    }
                  }))
                }
                className="rounded-full border border-slate-300 bg-white px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500"
              >
                <option value="json">JSON Export</option>
                <option value="jsonl">JSONL Export</option>
              </select>
              <button
                onClick={exportKcs}
                className="rounded-full bg-ink px-4 py-2 text-xs font-semibold uppercase tracking-wide text-white transition hover:bg-ink/90"
              >
                Export Knowledge
              </button>
              <button
                onClick={() => uploadRef.current?.click()}
                className="rounded-full border border-slate-300 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500 transition hover:border-ink hover:text-ink"
              >
                Upload JSON/JSONL
              </button>
              <input
                ref={uploadRef}
                type="file"
                accept=".json,.jsonl"
                className="hidden"
                onChange={handleKcsUpload}
              />
              {blueprint.knowledgeCompendium.updatedAt && (
                <span className="text-[11px] uppercase tracking-wide text-slate-400">
                  Updated {new Date(blueprint.knowledgeCompendium.updatedAt).toLocaleString()}
                </span>
              )}
            </div>
            <div className="mt-5 space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="font-semibold uppercase tracking-wide">
                  Total Chunks
                </span>
                <span>{blueprint.knowledgeCompendium.chunks.length}</span>
              </div>
              <div className="grid gap-3 max-h-56 overflow-y-auto">
                {blueprint.knowledgeCompendium.chunks.map((chunk) => (
                  <article
                    key={chunk.id}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-ink">
                        {chunk.metadata.title}
                      </span>
                      <span className="text-[10px] uppercase tracking-wide text-slate-400">
                        {chunk.wordCount} words
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-3 text-xs text-slate-500">
                      {chunk.metadata.summary}
                    </p>
                  </article>
                ))}
                {blueprint.knowledgeCompendium.chunks.length === 0 && (
                  <p className="text-xs text-slate-400">
                    Chunks will appear as you enter knowledge content.
                  </p>
                )}
              </div>
            </div>
          </section>
        </aside>
      </section>
    </main>
  );
}
