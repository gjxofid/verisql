// /api/llm 요청 검사. 서버가 "아무 요청이나 대신 보내주는 중계기"가 되지 않도록
// 메시지 형식·크기·턴 수를 제한한다. 모델·프롬프트·도구는 서버가 고정한다.

import type { Block, Message } from "@/agent/types";

export const LIMITS = {
  maxMessages: 40,
  maxBodyBytes: 300_000,
  // 질문(최대 2,000자) + 지표 기준 블록
  maxTextChars: 4_000,
  maxOutputTokens: 2_048,
};

/** 사용할 수 있는 모델 (환경변수 LLM_MODEL은 이 중에서만) */
export const ALLOWED_MODELS = ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5-5"] as const;
export const DEFAULT_MODEL = "claude-sonnet-5-5";

export function resolveModel(env: string | undefined): string {
  return env && (ALLOWED_MODELS as readonly string[]).includes(env) ? env : DEFAULT_MODEL;
}

export class BadRequest extends Error {}

function isBlock(b: unknown): b is Block {
  if (!b || typeof b !== "object") return false;
  const x = b as Record<string, unknown>;
  switch (x.type) {
    case "text":
      return typeof x.text === "string";
    case "tool_use":
      return typeof x.id === "string" && typeof x.name === "string" && !!x.input && typeof x.input === "object";
    case "tool_result":
      return typeof x.tool_use_id === "string" && typeof x.content === "string";
    default:
      return false;
  }
}

export function parseMessages(raw: string): Message[] {
  if (raw.length > LIMITS.maxBodyBytes) throw new BadRequest("요청이 너무 큽니다.");
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new BadRequest("JSON 형식이 아닙니다.");
  }
  const messages = (body as { messages?: unknown })?.messages;
  if (!Array.isArray(messages) || messages.length === 0) throw new BadRequest("messages가 필요합니다.");
  if (messages.length > LIMITS.maxMessages) throw new BadRequest("대화가 너무 깁니다. 새 대화를 시작하세요.");

  messages.forEach((m, i) => {
    const msg = m as Message;
    const expected = i % 2 === 0 ? "user" : "assistant";
    if (msg?.role !== expected) throw new BadRequest("메시지 순서가 올바르지 않습니다.");
    if (typeof msg.content === "string") {
      // 사용자가 직접 입력한 질문 글자 수 제한
      if (msg.role === "user" && msg.content.length > LIMITS.maxTextChars) {
        throw new BadRequest(`질문은 ${LIMITS.maxTextChars}자 이하로 입력하세요.`);
      }
      if (!msg.content.trim()) throw new BadRequest("빈 메시지가 있습니다.");
    } else if (!Array.isArray(msg.content) || !msg.content.every(isBlock)) {
      throw new BadRequest("메시지 내용 형식이 올바르지 않습니다.");
    }
  });
  if (messages[messages.length - 1].role !== "user") throw new BadRequest("마지막 메시지는 user여야 합니다.");
  return messages as Message[];
}
