"use client";
// 결과 + 근거 패널: 차트/표, 해석 한 줄, 검증 배지, SQL, 시도 기록.

import { useState } from "react";
import { CheckCircle2, ChevronDown, XCircle } from "lucide-react";
import type { Attempt, QueryResult } from "@/agent/types";
import { useWorkspace } from "@/store/workspace";
import { ResultChart } from "./ResultChart";

export function ResultPanel() {
  const { outcome, running, usage, mode } = useWorkspace();
  const attempts = outcome?.attempts ?? [];
  const shown: Attempt | undefined =
    outcome?.status === "answered" ? outcome.attempt : attempts[attempts.length - 1];

  if (!shown) {
    return (
      <div className="flex h-full min-h-64 items-center justify-center rounded-md border border-dashed border-border p-8 text-center text-sm text-muted">
        {running ? "결과를 기다리는 중…" : "왼쪽에서 질문을 실행하면 결과와 근거가 여기에 표시됩니다."}
      </div>
    );
  }

  const passed = shown.passed;
  return (
    <div className="flex flex-col gap-4" data-testid="result">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${
            passed
              ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
              : "bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-300"
          }`}
          data-testid="verdict"
        >
          {passed ? <CheckCircle2 size={13} aria-hidden /> : <XCircle size={13} aria-hidden />}
          {passed
            ? attempts.length > 1
              ? `수정 후 검증 통과 (${attempts.length}회 시도)`
              : "검증 통과"
            : "검증 실패 — 결과를 믿지 마세요"}
        </span>
        {mode === "scripted" && <span className="text-xs text-muted">각본 데모 결과</span>}
        {usage && usage.llmCalls > 0 && mode === "live" && (
          <span className="text-xs text-muted">
            LLM {usage.llmCalls}회 · 입력 {usage.input_tokens.toLocaleString()} / 출력{" "}
            {usage.output_tokens.toLocaleString()} 토큰
          </span>
        )}
      </div>

      <p className="text-base">{shown.submission.interpretation}</p>

      {shown.result && (
        <>
          {shown.submission.chart.type !== "table" && (
            <ResultChart result={shown.result} chart={shown.submission.chart} />
          )}
          <ResultTable result={shown.result} />
        </>
      )}

      <Evidence attempt={shown} attempts={attempts} />
    </div>
  );
}

function ResultTable({ result }: { result: QueryResult }) {
  const max = 100;
  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <table className="w-full text-sm">
        <thead className="bg-surface text-left">
          <tr>
            {result.columns.map((c) => (
              <th key={c.name} scope="col" className="px-3 py-2 font-mono text-xs font-medium">
                {c.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {result.rows.slice(0, max).map((r, i) => (
            <tr key={i} className="border-t border-border">
              {result.columns.map((c) => {
                const v = r[c.name];
                return (
                  <td key={c.name} className={`px-3 py-1.5 ${typeof v === "number" ? "text-right tabular-nums" : ""}`}>
                    {v === null ? <span className="text-muted">NULL</span> : typeof v === "number" ? v.toLocaleString() : String(v)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {result.rows.length > max && (
        <p className="border-t border-border px-3 py-2 text-xs text-muted">
          {result.rows.length.toLocaleString()}행 중 {max}행 표시
        </p>
      )}
    </div>
  );
}

function Evidence({ attempt, attempts }: { attempt: Attempt; attempts: Attempt[] }) {
  const [open, setOpen] = useState(true);
  return (
    <section className="rounded-md border border-border">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between px-3 py-2 text-sm font-medium"
      >
        어떻게 계산했나요?
        <ChevronDown size={16} className={`transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open && (
        <div className="flex flex-col gap-3 border-t border-border p-3">
          <ul className="flex flex-wrap gap-1.5" aria-label="검증 결과">
            {attempt.validations.map((v) => (
              <li
                key={v.id}
                title={v.message}
                className={`rounded border px-2 py-0.5 font-mono text-xs ${
                  v.ok ? "border-border text-muted" : "border-red-300 text-red-700 dark:border-red-800 dark:text-red-400"
                }`}
              >
                {v.ok ? "✓" : "✗"} {v.id}
              </li>
            ))}
          </ul>
          <pre className="overflow-x-auto rounded bg-surface p-3 font-mono text-xs leading-relaxed">
            {attempt.submission.sql}
          </pre>
          {attempts.length > 1 && (
            <div>
              <h3 className="mb-1 text-xs font-medium text-muted">시도 기록</h3>
              <ol className="flex flex-col gap-2">
                {attempts.map((a, i) => (
                  <li key={i} className="text-xs">
                    <span className={a.passed ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}>
                      {i + 1}차 {a.passed ? "통과" : "실패"}
                    </span>
                    {!a.passed && (
                      <span className="text-muted">
                        {" "}
                        — {a.validations.filter((v) => !v.ok).map((v) => v.message).join(" ")}
                      </span>
                    )}
                    {a !== attempt && (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-muted">SQL 보기</summary>
                        <pre className="mt-1 overflow-x-auto rounded bg-surface p-2 font-mono">{a.submission.sql}</pre>
                      </details>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
