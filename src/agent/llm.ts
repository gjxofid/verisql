// LLM 어댑터들. 모두 같은 LLM 인터페이스를 구현한다.

import type { LLM, LLMResponse, Message } from "./types";

/** 정해진 응답을 순서대로 돌려준다. 테스트와 "각본 데모"에 쓴다. */
export class ScriptedLLM implements LLM {
  private i = 0;
  readonly received: Message[][] = [];
  constructor(
    private readonly script: LLMResponse[],
    private readonly delayMs = 0,
  ) {}
  async complete(messages: Message[], signal?: AbortSignal): Promise<LLMResponse> {
    this.received.push(structuredClone(messages));
    if (this.delayMs) await sleep(this.delayMs, signal);
    const next = this.script[this.i++];
    if (!next) throw new Error("각본의 응답이 모두 소진되었습니다.");
    return structuredClone(next);
  }
}

/** 브라우저 → /api/llm 서버 중계. 메시지만 보내고, 프롬프트·도구·모델은 서버가 고정한다. */
export class HttpLLM implements LLM {
  constructor(private readonly endpoint = "/api/llm") {}
  async complete(messages: Message[], signal?: AbortSignal): Promise<LLMResponse> {
    const res = await fetch(this.endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages }),
      signal,
    });
    const body = (await res.json().catch(() => null)) as (LLMResponse & { error?: string }) | null;
    if (!res.ok || !body) throw new Error(body?.error ?? `서버 오류 (${res.status})`);
    return body;
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new Error("중단됨"));
    });
  });
}
