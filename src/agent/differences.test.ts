// README "일반 AI 채팅과의 차이" 표의 주장을 코드로 확인하는 테스트.
import { beforeAll, describe, expect, it } from "vitest";
import { NodeDatabase } from "@/db/node";
import { datasetToSql, generateBakeryDataset } from "@/data/demoDataset";
import { SCRIPTED_DEMO } from "@/data/scriptedDemo";
import { ScriptedLLM } from "./llm";
import { runAgent, withQuestion } from "./loop";
import { ledgerItems } from "./ledger";
import { addSessionDefinition, questionWithDefinitions, type Definition } from "./definitions";

let db: NodeDatabase;
beforeAll(async () => {
  db = await NodeDatabase.create();
  for (const sql of datasetToSql(generateBakeryDataset())) await db.exec(sql);
});

describe("AI에게 보내는 내용", () => {
  it("최종 결과 표의 값과 원본 전체는 AI에게 보내지 않는다", async () => {
    const run = await runAgent({ db, llm: new ScriptedLLM(SCRIPTED_DEMO), messages: withQuestion([], "지점별 판매액") });
    if (run.outcome.status !== "answered") throw new Error("통과해야 함");
    const sent = ledgerItems(run.messages).map((i) => i.content).join("\n");
    // 최종 결과의 지점별 금액은 전송 내용에 없다
    for (const row of run.outcome.attempt.result!.rows) {
      expect(sent).not.toContain(String(row.sales));
    }
    // 원본 주문(5,063행)의 주문 번호가 대량으로 들어가지 않는다
    const orderIds = sent.match(/\b1\d{3,4}\b/g) ?? [];
    expect(orderIds.length).toBeLessThan(50);
    expect(sent).toContain("orders (5063행)");
  });

  it("전송 기록은 사용자 → AI 방향만 담는다 (AI 응답 제외)", () => {
    const items = ledgerItems([
      { role: "user", content: "질문" },
      { role: "assistant", content: [{ type: "tool_use", id: "a", name: "get_schema", input: {} }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "a", content: "stores (8행)" }] },
    ]);
    expect(items.map((i) => i.kind)).toEqual(["질문", "표 구조 (표·열 이름, 행 수)"]);
    expect(ledgerItems([{ role: "user", content: "[지표 기준 — 반드시 따를 것]\n- 매출: x\n\n[질문]\nq" }])[0].kind).toBe("질문 + 지표 기준");
  });
});

describe("지표 기준", () => {
  const org: Definition[] = [{ term: "매출", meaning: "qty × unit_price, 배달비 제외", source: "org" }];

  it("같은 질문이면 누가 물어도 같은 기준 문구가 AI에게 간다", () => {
    const a = questionWithDefinitions("지점별 매출", org);
    const b = questionWithDefinitions("지점별 매출", org);
    expect(a).toBe(b);
    expect(a).toContain("[지표 기준");
    expect(a).toContain("매출: qty × unit_price, 배달비 제외");
  });

  it("기준이 없으면 질문만 보낸다", () => {
    expect(questionWithDefinitions("q", [])).toBe("q");
  });

  it("되묻기 답은 이번 대화 기준으로 쌓이고, 같은 질문은 교체된다", () => {
    let d = addSessionDefinition(org, "주문 수에 포장 포함?", "포함");
    d = addSessionDefinition(d, "주문 수에 포장 포함?", "제외");
    expect(d).toHaveLength(2);
    expect(d[1]).toMatchObject({ source: "session", meaning: "제외" });
    expect(questionWithDefinitions("x", d)).toContain("(이번 대화에서 사용자가 선택)");
  });
});

describe("검산 생략은 통과와 구분된다", () => {
  it("합계 검산을 제출하지 않으면 skipped로 표시", async () => {
    const run = await runAgent({
      db,
      llm: new ScriptedLLM([
        {
          stop_reason: "tool_use",
          content: [
            {
              type: "tool_use",
              id: "s",
              name: "submit_answer",
              input: { sql: "SELECT channel, COUNT(*) AS n FROM orders GROUP BY channel", interpretation: "x", chart: { type: "bar", x: "channel", y: ["n"] } },
            },
          ],
        },
      ]),
      messages: withQuestion([], "채널별 주문 수"),
    });
    const total = run.outcome.attempts[0].validations.find((v) => v.id === "total");
    expect(total).toMatchObject({ ok: true, skipped: true });
  });
});
