"use client";
// "AI에게 보낸 내용": 이번 대화에서 AI에게 전달된 내용을 원문 그대로 보여준다.
// 대화 기록(history)이 곧 서버로 보낸 요청 본문이므로, 여기 없는 것은 보내지 않은 것이다.

import { Send } from "lucide-react";
import { ledgerItems } from "@/agent/ledger";
import { useWorkspace } from "@/store/workspace";

export function DataLedger() {
  const { history, mode } = useWorkspace();
  const items = ledgerItems(history);
  if (!items.length) return null;
  const chars = items.reduce((n, i) => n + i.content.length, 0);

  return (
    <section aria-labelledby="ledger-title" className="rounded-md border border-border p-3" data-testid="ledger">
      <h2 id="ledger-title" className="flex items-center gap-2 text-sm font-medium">
        <Send size={14} aria-hidden /> AI에게 보낸 내용
        <span className="text-xs font-normal text-muted">
          {items.length}건 · {chars.toLocaleString()}자
        </span>
      </h2>
      <p className="mt-1 text-xs text-muted">
        {mode === "scripted"
          ? "각본 데모라 실제로는 아무 곳에도 보내지 않았습니다. 실제 AI 모드였다면 아래 내용이 전송됩니다."
          : "이번 대화에서 AI에게 전송된 데이터 전부입니다 (고정된 작업 지시문 제외)."}{" "}
        <strong className="font-medium text-foreground">최종 결과 표는 보내지 않습니다.</strong> 원본 파일도 보내지
        않습니다. 단, 샘플 행·탐색 결과·검산 메시지에는 실제 데이터 일부(몇 행, 합계 등)가 들어갑니다.
      </p>
      <ol className="mt-2 flex flex-col gap-1">
        {items.map((it, i) => (
          <li key={i}>
            <details className="text-xs">
              <summary className="cursor-pointer">
                {i + 1}. {it.kind} <span className="text-muted">({it.content.length.toLocaleString()}자)</span>
              </summary>
              <pre className="mt-1 max-h-60 overflow-auto rounded bg-surface p-2 font-mono whitespace-pre-wrap">
                {it.content}
              </pre>
            </details>
          </li>
        ))}
      </ol>
    </section>
  );
}
