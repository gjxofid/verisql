// LLM 중계. 브라우저는 메시지만 보내고, 모델·시스템 프롬프트·도구·출력 한도는 여기서 고정한다.
// TODO(8단계): 공유 저장소 기반 사용량 제한(IP당·하루 전체). 그 전까지는 공개 배포하지 않는다.

import Anthropic from "@anthropic-ai/sdk";
import { SYSTEM_PROMPT, TOOL_DEFINITIONS } from "@/agent/tools";
import type { LLMResponse } from "@/agent/types";
import { BadRequest, LIMITS, parseMessages, resolveModel } from "@/server/llmRequest";

export async function POST(request: Request) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return Response.json(
      { error: "서버에 ANTHROPIC_API_KEY가 설정되지 않았습니다. 각본 데모로 체험할 수 있습니다." },
      { status: 503 },
    );
  }

  let messages;
  try {
    messages = parseMessages(await request.text());
  } catch (e) {
    if (e instanceof BadRequest) return Response.json({ error: e.message }, { status: 400 });
    throw e;
  }

  const client = new Anthropic({ apiKey });
  try {
    const res = await client.messages.create({
      model: resolveModel(process.env.LLM_MODEL),
      max_tokens: LIMITS.maxOutputTokens,
      system: SYSTEM_PROMPT,
      tools: TOOL_DEFINITIONS as unknown as Anthropic.Tool[],
      messages: messages as Anthropic.MessageParam[],
    });
    const body: LLMResponse = {
      stop_reason: res.stop_reason,
      usage: { input_tokens: res.usage.input_tokens, output_tokens: res.usage.output_tokens },
      content: res.content.flatMap((b): LLMResponse["content"] =>
        b.type === "text"
          ? [{ type: "text" as const, text: b.text }]
          : b.type === "tool_use"
            ? [{ type: "tool_use" as const, id: b.id, name: b.name, input: b.input as Record<string, unknown> }]
            : [],
      ),
    };
    return Response.json(body);
  } catch (e) {
    const status = e instanceof Anthropic.APIError && e.status ? e.status : 502;
    const message =
      status === 429 ? "LLM 사용량 한도에 걸렸습니다. 잠시 후 다시 시도하세요." : "LLM 호출에 실패했습니다.";
    console.error("[api/llm]", e);
    return Response.json({ error: message }, { status: status >= 500 ? 502 : status });
  }
}
