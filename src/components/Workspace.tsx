"use client";

import { useEffect, useState } from "react";
import { Database, Loader2, Play, RotateCcw, Square } from "lucide-react";
import { useWorkspace, type Mode } from "@/store/workspace";
import { Timeline } from "./Timeline";
import { ResultPanel } from "./ResultPanel";

const LIVE_EXAMPLES = [
  "지점별 상반기 매출을 보여줘",
  "월별 배달 주문 수 추이",
  "카테고리별 판매 수량 상위 3개 상품",
];

export function Workspace() {
  const s = useWorkspace();
  const init = useWorkspace((x) => x.init);

  useEffect(() => {
    void init();
  }, [init]);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center justify-between border-b border-border px-5 py-3">
        <div className="flex items-baseline gap-3">
          <span className="font-mono text-lg font-semibold">verisql</span>
          <span className="text-sm text-muted">결과를 스스로 검증하는 AI 데이터 분석</span>
        </div>
        <span className="rounded border border-border px-2 py-0.5 text-xs text-muted">
          프로토타입 · 가상 데이터
        </span>
      </header>

      <div className="grid flex-1 grid-cols-1 lg:grid-cols-[minmax(360px,440px)_1fr]">
        <aside className="flex flex-col gap-4 border-b border-border p-5 lg:border-r lg:border-b-0">
          <DataStatus />
          <ModeSwitch mode={s.mode} disabled={s.running} onChange={s.setMode} />
          <Definitions />
          <QuestionForm key={s.mode} />
          <Timeline />
        </aside>
        <main className="min-w-0 p-5">
          <ResultPanel />
        </main>
      </div>
    </div>
  );
}

function DataStatus() {
  const { dbStatus, dbError, tables } = useWorkspace();
  return (
    <section aria-label="데이터" className="rounded-md border border-border bg-surface p-3 text-sm">
      <div className="mb-1 flex items-center gap-2 font-medium">
        <Database size={15} aria-hidden />
        구름베이커리(가상) 2026년 상반기 주문
      </div>
      {dbStatus === "loading" || dbStatus === "idle" ? (
        <p className="flex items-center gap-2 text-muted" role="status">
          <Loader2 size={14} className="animate-spin" aria-hidden />
          브라우저 안에서 DuckDB를 불러오는 중…
        </p>
      ) : dbStatus === "error" ? (
        <p className="text-red-600 dark:text-red-400" role="alert">
          DuckDB를 불러오지 못했습니다: {dbError}
        </p>
      ) : (
        <ul className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs text-muted" data-testid="tables">
          {tables.map((t) => (
            <li key={t.name}>
              {t.name} <span className="opacity-70">{t.rowCount.toLocaleString()}행</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs text-muted">
        원본 파일과 최종 결과는 이 브라우저 밖으로 보내지 않습니다. AI에게 보낸 내용은 결과 아래에서 그대로 확인할 수
        있습니다.
      </p>
    </section>
  );
}

function Definitions() {
  const { definitions, mode } = useWorkspace();
  return (
    <section aria-labelledby="defs-title" className="text-sm">
      <h2 id="defs-title" className="mb-1 font-medium">
        지표 기준
      </h2>
      <p className="mb-2 text-xs text-muted">
        {mode === "scripted"
          ? "각본 데모는 미리 쓴 응답이라 기준을 반영하지 않습니다."
          : "본사가 정한 기준을 질문마다 AI에게 함께 보내, 누가 물어도 같은 기준으로 계산합니다."}
      </p>
      <ul className="flex flex-col gap-1" data-testid="definitions">
        {definitions.map((d) => (
          <li key={`${d.source}-${d.term}`} className="flex gap-2 text-xs">
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 ${
                d.source === "org" ? "bg-surface text-foreground" : "border border-accent text-foreground"
              }`}
            >
              {d.source === "org" ? "본사" : "이번 대화"}
            </span>
            <span>
              <strong className="font-medium">{d.term}</strong> <span className="text-muted">{d.meaning}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ModeSwitch({ mode, disabled, onChange }: { mode: Mode; disabled: boolean; onChange: (m: Mode) => void }) {
  const opts: { value: Mode; label: string; hint: string }[] = [
    { value: "scripted", label: "각본 데모", hint: "미리 쓴 LLM 응답으로 검증 루프 재현 (실제 LLM 아님)" },
    { value: "live", label: "실제 LLM", hint: "서버를 거쳐 Claude API 호출" },
  ];
  return (
    <fieldset disabled={disabled}>
      <legend className="sr-only">실행 모드</legend>
      <div className="grid grid-cols-2 gap-1 rounded-md border border-border p-1 text-sm">
        {opts.map((o) => (
          <label
            key={o.value}
            className={`cursor-pointer rounded px-3 py-1.5 text-center has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${
              mode === o.value ? "bg-foreground text-background" : "text-muted hover:text-foreground"
            }`}
          >
            <input
              type="radio"
              name="mode"
              value={o.value}
              checked={mode === o.value}
              onChange={() => onChange(o.value)}
              className="sr-only"
            />
            {o.label}
          </label>
        ))}
      </div>
      <p className="mt-1 text-xs text-muted">{opts.find((o) => o.value === mode)?.hint}</p>
    </fieldset>
  );
}

function QuestionForm() {
  const { mode, running, dbStatus, ask, stop, reset, history, question } = useWorkspace();
  const [text, setText] = useState(question);
  const ready = dbStatus === "ready";
  const scripted = mode === "scripted";

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void ask(text);
      }}
    >
      <label htmlFor="question" className="text-sm font-medium">
        질문
      </label>
      <textarea
        id="question"
        rows={3}
        value={text}
        maxLength={2000}
        readOnly={scripted}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void ask(text);
          }
        }}
        placeholder="예: 지점별 상반기 매출을 보여줘"
        className="resize-none rounded-md border border-border bg-background p-2 text-sm read-only:bg-surface read-only:text-muted focus:outline-2 focus:outline-accent"
      />
      {scripted ? (
        <p className="text-xs text-muted">각본 데모는 이 질문 하나만 재생합니다.</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {LIVE_EXAMPLES.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => setText(ex)}
              className="rounded-full border border-border px-2.5 py-1 text-xs text-muted hover:border-foreground hover:text-foreground"
            >
              {ex}
            </button>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        {running ? (
          <button
            type="button"
            onClick={stop}
            className="flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm"
          >
            <Square size={14} aria-hidden /> 중단
          </button>
        ) : (
          <button
            type="submit"
            disabled={!ready || !text.trim()}
            className="flex items-center gap-1.5 rounded-md bg-foreground px-3 py-2 text-sm font-medium text-background disabled:opacity-40"
          >
            <Play size={14} aria-hidden /> {scripted ? "각본 재생" : "분석"}
          </button>
        )}
        {!scripted && history.length > 0 && !running && (
          <button
            type="button"
            onClick={() => {
              reset();
              setText("");
            }}
            className="flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm text-muted"
          >
            <RotateCcw size={14} aria-hidden /> 새 대화
          </button>
        )}
      </div>
    </form>
  );
}
