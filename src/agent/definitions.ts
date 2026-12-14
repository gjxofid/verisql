// 지표 기준: "매출"처럼 해석이 갈리는 말을 조직이 한 번 정해두면,
// 누가 언제 물어도 같은 기준으로 계산되도록 매 질문에 함께 전달한다.

export interface Definition {
  term: string;
  meaning: string;
  /** org: 조직(본사)이 정한 기준, session: 이번 대화에서 사용자가 고른 기준 */
  source: "org" | "session";
}

export const MAX_DEFINITIONS = 12;

/** LLM에 전달할 기준 블록. 기준이 없으면 질문만 보낸다. */
export function questionWithDefinitions(question: string, defs: Definition[]): string {
  if (!defs.length) return question;
  const lines = defs
    .slice(0, MAX_DEFINITIONS)
    .map((d) => `- ${d.term}: ${d.meaning}${d.source === "session" ? " (이번 대화에서 사용자가 선택)" : ""}`);
  return `[지표 기준 — 반드시 따를 것]\n${lines.join("\n")}\n\n[질문]\n${question}`;
}

/** 되묻기 답을 이번 대화의 기준으로 추가 (같은 질문이면 교체) */
export function addSessionDefinition(defs: Definition[], question: string, answer: string): Definition[] {
  const term = question.trim();
  return [...defs.filter((d) => !(d.source === "session" && d.term === term)), { term, meaning: answer, source: "session" }];
}
