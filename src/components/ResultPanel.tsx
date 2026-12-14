"use client";
// 결과 + 근거: 표·차트, 적용한 기준, 쉬운 말 검산 결과, (전문가용) SQL, 시도 기록.

import { CheckCircle2, MinusCircle, XCircle } from "lucide-react";
import type { Attempt, QueryResult, ValidationResult } from "@/agent/types";
import { useWorkspace } from "@/store/workspace";
import { ResultChart } from "./ResultChart";
import { checkLabel, checkState } from "./checkLabels";
import { DataLedger } from "./DataLedger";

export function ResultPanel() {
  const { outcome, running, usage, mode } = useWorkspace();
  const attempts = outcome?.attempts ?? [];
  const shown: Attempt | undefined =
    outcome?.status === "answered" ? outcome.attempt : attempts[attempts.length - 1];

  if (!shown) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex min-h-64 items-center justify-center rounded-md border border-dashed border-border p-8 text-center text-sm text-muted">
          {running ? "결과를 기다리는 중…" : "왼쪽에서 질문을 실행하면 결과와 검산 내역이 여기에 표시됩니다."}
        </div>
        <DataLedger />
      </div>
    );
  }

  const passed = shown.passed;
  const skipped = shown.validations.filter((v) => v.skipped).length;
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
              ? `오류를 찾아 고친 뒤 검산 통과 (${attempts.length}회 시도)`
              : "검산 통과"
            : "검산 실패 — 이 숫자를 그대로 쓰지 마세요"}
        </span>
        {mode === "scripted" && <span className="text-xs text-muted">각본 데모 결과</span>}
        {usage && usage.llmCalls > 0 && mode === "live" && (
          <span className="text-xs text-muted">
            AI 호출 {usage.llmCalls}회 · 입력 {usage.input_tokens.toLocaleString()} / 출력{" "}
            {usage.output_tokens.toLocaleString()} 토큰
          </span>
        )}
      </div>

      <div>
        <p className="text-xs text-muted">이렇게 계산했어요</p>
        <p className="text-base">{shown.submission.interpretation}</p>
      </div>

      {shown.result && (
        <>
          {shown.submission.chart.type !== "table" && (
            <ResultChart result={shown.result} chart={shown.submission.chart} />
          )}
          <ResultTable result={shown.result} />
        </>
      )}

      <section aria-labelledby="checks-title" className="rounded-md border border-border p-3">
        <h2 id="checks-title" className="mb-2 text-sm font-medium">
          검산 결과
          {skipped > 0 && <span className="ml-2 text-xs font-normal text-muted">생략 {skipped}개</span>}
        </h2>
        <Checks validations={shown.validations} />
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-muted">SQL 보기 (전문가용)</summary>
          <pre className="mt-2 overflow-x-auto rounded bg-surface p-3 font-mono text-xs leading-relaxed">
            {shown.submission.sql}
          </pre>
        </details>
      </section>

      {attempts.length > 1 && <AttemptHistory attempts={attempts} shown={shown} />}

      <DataLedger />
    </div>
  );
}

function Checks({ validations }: { validations: ValidationResult[] }) {
  return (
    <ul className="grid gap-1.5 sm:grid-cols-2" data-testid="checks">
      {validations.map((v) => {
        const state = checkState(v);
        return (
          <li key={v.id} className="flex gap-2 text-sm">
            {state === "ok" ? (
              <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-label="통과" />
            ) : state === "fail" ? (
              <XCircle size={16} className="mt-0.5 shrink-0 text-red-700 dark:text-red-400" aria-label="실패" />
            ) : (
              <MinusCircle size={16} className="mt-0.5 shrink-0 text-muted" aria-label="생략" />
            )}
            <div>
              <span className={state === "skipped" ? "text-muted" : ""}>{checkLabel(v)}</span>
              {state === "fail" && <p className="text-xs text-muted">{v.message}</p>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function AttemptHistory({ attempts, shown }: { attempts: Attempt[]; shown: Attempt }) {
  return (
    <section className="rounded-md border border-border p-3">
      <h2 className="mb-2 text-sm font-medium">고친 과정</h2>
      <ol className="flex flex-col gap-2 text-sm">
        {attempts.map((a, i) => {
          const failed = a.validations.filter((v) => !v.ok);
          return (
            <li key={i}>
              <span className={a.passed ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}>
                {i + 1}차 {a.passed ? "통과" : "실패"}
              </span>
              {!a.passed && <span className="text-muted"> — {failed.map(checkLabel).join(", ")}</span>}
              {a.passed && <span className="text-muted"> — {a.submission.interpretation}</span>}
              {a !== shown && (
                <details className="mt-1 text-xs">
                  <summary className="cursor-pointer text-muted">자세히 (전문가용)</summary>
                  <p className="mt-1 text-muted">{failed.map((v) => v.message).join(" ")}</p>
                  <pre className="mt-1 overflow-x-auto rounded bg-surface p-2 font-mono">{a.submission.sql}</pre>
                </details>
              )}
            </li>
          );
        })}
      </ol>
    </section>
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
                    {v === null ? <span className="text-muted">빈 값</span> : typeof v === "number" ? v.toLocaleString() : String(v)}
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
