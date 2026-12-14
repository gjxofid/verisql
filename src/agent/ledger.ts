// 대화 기록에서 "AI에게 보낸 내용"(사용자 → AI 방향)만 뽑는다.
// 대화 기록이 곧 /api/llm 요청 본문이므로, 여기에 없는 데이터는 AI에게 가지 않는다.

import type { Message, ToolUseBlock } from "./types";

const KIND: Record<string, string> = {
  get_schema: "표 구조 (표·열 이름, 행 수)",
  sample_rows: "샘플 행",
  run_sql: "탐색 결과 (최대 20행)",
  submit_answer: "검산 결과 메시지",
  ask_user: "내가 고른 답",
};

export interface LedgerItem {
  kind: string;
  content: string;
}

/** 대화 기록에서 사용자 → AI 방향 내용만 뽑는다 */
export function ledgerItems(history: Message[]): LedgerItem[] {
  const toolNames = new Map<string, string>();
  const items: LedgerItem[] = [];
  for (const m of history) {
    if (m.role === "assistant") {
      if (Array.isArray(m.content)) {
        for (const b of m.content) if (b.type === "tool_use") toolNames.set(b.id, (b as ToolUseBlock).name);
      }
      continue;
    }
    if (typeof m.content === "string") {
      items.push({ kind: questionKind(m.content), content: m.content });
      continue;
    }
    for (const b of m.content) {
      if (b.type === "text") items.push({ kind: questionKind(b.text), content: b.text });
      else if (b.type === "tool_result" && b.content) {
        const name = toolNames.get(b.tool_use_id) ?? "";
        items.push({ kind: KIND[name] ?? name, content: b.content });
      }
    }
  }
  return items;
}


function questionKind(text: string): string {
  return text.startsWith("[지표 기준") ? "질문 + 지표 기준" : "질문";
}
