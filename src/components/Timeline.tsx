"use client";
// 에이전트 실행 타임라인: 도구 호출 → 결과 → 검증 → 재시도를 단계별로 보여준다.

import { AnimatePresence, motion } from "motion/react";
import { CheckCircle2, CircleAlert, Loader2, MessageCircleQuestion, Wrench, XCircle } from "lucide-react";
import type { AgentEvent } from "@/agent/types";
import { useWorkspace } from "@/store/workspace";
import { checkLabel } from "./checkLabels";

const TOOL_LABEL: Record<string, string> = {
  get_schema: "스키마 확인",
  sample_rows: "샘플 행 확인",
  run_sql: "탐색 쿼리",
  submit_answer: "답 제출",
  ask_user: "사용자에게 질문",
};

interface Step {
  key: string;
  icon: React.ReactNode;
  title: string;
  detail?: string;
  tone: "normal" | "ok" | "fail" | "muted";
}

function toSteps(events: AgentEvent[]): Step[] {
  const steps: Step[] = [];
  const results = new Map<string, Extract<AgentEvent, { type: "tool_result" }>>();
  for (const e of events) if (e.type === "tool_result") results.set(e.id, e);

  events.forEach((e, i) => {
    if (e.type === "text") {
      steps.push({ key: `t${i}`, icon: null, title: e.text, tone: "muted" });
    } else if (e.type === "tool_call" && e.name !== "submit_answer") {
      const r = results.get(e.id);
      steps.push({
        key: e.id,
        icon: e.name === "ask_user" ? <MessageCircleQuestion size={15} /> : <Wrench size={15} />,
        title: TOOL_LABEL[e.name] ?? e.name,
        detail: r ? r.summary : "실행 중…",
        tone: r?.isError ? "fail" : "normal",
      });
    } else if (e.type === "attempt") {
      const failed = e.attempt.validations.filter((v) => !v.ok);
      steps.push({
        key: `a${e.index}`,
        icon: e.attempt.passed ? <CheckCircle2 size={15} /> : <XCircle size={15} />,
        title: `${e.index}차 답 — ${e.attempt.passed ? "검산 통과" : "검산 실패"}`,
        detail: e.attempt.passed ? e.attempt.submission.interpretation : failed.map(checkLabel).join(", "),
        tone: e.attempt.passed ? "ok" : "fail",
      });
    }
  });
  return steps;
}

const TONE: Record<Step["tone"], string> = {
  normal: "text-foreground",
  ok: "text-emerald-700 dark:text-emerald-400",
  fail: "text-red-700 dark:text-red-400",
  muted: "text-muted",
};

export function Timeline() {
  const { events, running, outcome, answerClarification } = useWorkspace();
  const steps = toSteps(events);
  if (!steps.length && !running && !outcome) return null;

  return (
    <section aria-label="실행 과정" className="flex flex-col gap-2">
      <h2 className="text-sm font-medium">실행 과정</h2>
      <ol className="flex flex-col gap-2" aria-live="polite" data-testid="timeline">
        <AnimatePresence initial={false}>
          {steps.map((st) => (
            <motion.li
              key={st.key}
              layout="position"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className={`flex gap-2 text-sm ${TONE[st.tone]}`}
            >
              <span className="mt-0.5 w-4 shrink-0" aria-hidden>
                {st.icon}
              </span>
              <div className="min-w-0">
                <p className={st.tone === "muted" ? "text-xs leading-relaxed" : "font-medium"}>{st.title}</p>
                {st.detail && <p className="text-xs break-words text-muted">{st.detail}</p>}
              </div>
            </motion.li>
          ))}
        </AnimatePresence>
        {running && (
          <li className="flex items-center gap-2 text-xs text-muted" role="status">
            <Loader2 size={14} className="animate-spin" aria-hidden /> 에이전트가 생각하는 중…
          </li>
        )}
      </ol>

      {outcome?.status === "clarify" && !running && (
        <div className="rounded-md border border-accent p-3" role="group" aria-label="에이전트의 질문">
          <p className="mb-2 text-sm font-medium">{outcome.question}</p>
          <div className="flex flex-wrap gap-2">
            {outcome.options.map((o) => (
              <button
                key={o}
                onClick={() => void answerClarification(o)}
                className="rounded-md border border-border px-3 py-1.5 text-sm hover:border-foreground"
              >
                {o}
              </button>
            ))}
          </div>
        </div>
      )}
      {outcome?.status === "failed" && !running && (
        <p className="flex gap-2 text-sm text-red-700 dark:text-red-400" role="alert">
          <CircleAlert size={15} className="mt-0.5 shrink-0" aria-hidden />
          {outcome.reason}
        </p>
      )}
    </section>
  );
}
