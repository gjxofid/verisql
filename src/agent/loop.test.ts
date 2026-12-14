import { beforeAll, describe, expect, it } from "vitest";
import { NodeDatabase } from "@/db/node";
import { datasetToSql, generateBakeryDataset } from "@/data/demoDataset";
import { SCRIPTED_DEMO } from "@/data/scriptedDemo";
import { ScriptedLLM } from "./llm";
import { runAgent, withClarification, withQuestion } from "./loop";
import type { AgentEvent, LLMResponse } from "./types";

let db: NodeDatabase;

beforeAll(async () => {
  db = await NodeDatabase.create();
  for (const sql of datasetToSql(generateBakeryDataset())) await db.exec(sql);
});

const q = (text: string) => withQuestion([], text);

const submit = (id: string, input: Record<string, unknown>): LLMResponse => ({
  stop_reason: "tool_use",
  content: [{ type: "tool_use", id, name: "submit_answer", input }],
});

describe("데모 데이터", () => {
  it("시드가 같으면 같은 데이터", () => {
    expect(JSON.stringify(generateBakeryDataset())).toBe(JSON.stringify(generateBakeryDataset()));
  });

  it("4개 테이블이 적재되고 함정이 들어 있다", async () => {
    const tables = await db.listTables();
    expect(tables.map((t) => t.name).sort()).toEqual(["order_items", "orders", "products", "stores"]);
    const r = await db.query(
      "SELECT COUNT(*) FILTER (WHERE status='refunded') AS refunded, COUNT(*) FILTER (WHERE delivery_fee>0) AS delivered FROM orders",
    );
    expect(r.rows[0].refunded).toBeGreaterThan(0);
    expect(r.rows[0].delivered).toBeGreaterThan(0);
    // 주문 합계 = 상품 합 + 배달비 (데이터 생성 불변식)
    const inv = await db.query(`SELECT COUNT(*) AS bad FROM orders o
      JOIN (SELECT order_id, SUM(qty*unit_price) AS s FROM order_items GROUP BY order_id) i USING (order_id)
      WHERE o.total_amount <> i.s + o.delivery_fee`);
    expect(inv.rows[0].bad).toBe(0);
  });
});

describe("각본 데모: 검증 실패 → 수정 → 통과", () => {
  it("1차 제출은 합계 검사에서 실패하고 2차에 통과한다", async () => {
    const events: AgentEvent[] = [];
    const run = await runAgent({
      db,
      llm: new ScriptedLLM(SCRIPTED_DEMO),
      messages: q("지점별 판매액"),
      onEvent: (e) => events.push(e),
    });
    expect(run.outcome.status).toBe("answered");
    const attempts = run.outcome.attempts;
    expect(attempts).toHaveLength(2);
    expect(attempts[0].passed).toBe(false);
    expect(attempts[0].validations.find((v) => !v.ok)?.id).toBe("total");
    expect(attempts[1].passed).toBe(true);
    expect(attempts[1].result?.rows).toHaveLength(8);
    expect(events.at(-1)?.type).toBe("done");
    // 실패 사유가 다음 LLM 호출에 전달됐는지
    const last = run.messages.findLast((m) => m.role === "user" && Array.isArray(m.content));
    expect(JSON.stringify(run.messages)).toContain("[total]");
    expect(last).toBeDefined();
  });

  it("루프가 없으면(1회 제출) 실패로 끝난다", async () => {
    const run = await runAgent({
      db,
      llm: new ScriptedLLM(SCRIPTED_DEMO),
      messages: q("지점별 판매액"),
      config: { maxSubmits: 1 },
    });
    expect(run.outcome.status).toBe("failed");
  });

  it("합계 검사를 끄면 틀린 1차 답이 그대로 통과한다 (검증기의 효과)", async () => {
    const run = await runAgent({
      db,
      llm: new ScriptedLLM(SCRIPTED_DEMO),
      messages: q("지점별 판매액"),
      config: { validators: ["execution"] },
    });
    expect(run.outcome.status).toBe("answered");
    expect(run.outcome.attempts).toHaveLength(1);
  });
});

describe("검증기", () => {
  it("실행 오류를 돌려주고 재시도를 허용한다", async () => {
    const run = await runAgent({
      db,
      llm: new ScriptedLLM([
        submit("a", { sql: "SELECT nope FROM orders", interpretation: "x", chart: { type: "table" } }),
        submit("b", { sql: "SELECT COUNT(*) AS n FROM orders", interpretation: "x", chart: { type: "table" } }),
      ]),
      messages: q("주문 수"),
    });
    expect(run.outcome.status).toBe("answered");
    expect(run.outcome.attempts[0].validations[0]).toMatchObject({ id: "execution", ok: false });
  });

  it("빈 결과는 실패, expect_empty면 통과", async () => {
    const sql = "SELECT * FROM orders WHERE channel = 'drone'";
    const run = await runAgent({
      db,
      llm: new ScriptedLLM([
        submit("a", { sql, interpretation: "x", chart: { type: "table" } }),
        submit("b", { sql, interpretation: "x", chart: { type: "table" }, expect_empty: true }),
      ]),
      messages: q("드론 배달"),
    });
    expect(run.outcome.attempts[0].validations.find((v) => v.id === "empty")?.ok).toBe(false);
    expect(run.outcome.status).toBe("answered");
  });

  it("조인 폭발과 NULL 열, 음수, 차트 열 누락을 잡는다", async () => {
    const run = await runAgent({
      db,
      llm: new ScriptedLLM([
        submit("a", {
          sql: "SELECT o.order_id, NULL::INTEGER AS x, -1 AS amount FROM orders o, stores s",
          interpretation: "x",
          chart: { type: "bar", x: "order_id", y: ["missing"] },
          non_negative_columns: ["amount"],
        }),
      ]),
      messages: q("x"),
      config: { maxSubmits: 1 },
    });
    const failed = run.outcome.attempts[0].validations.filter((v) => !v.ok).map((v) => v.id);
    expect(failed).toEqual(expect.arrayContaining(["size", "fanout", "nulls", "range", "chart"]));
  });

  it("위험한 SQL은 탐색 단계에서 막히고 루프는 계속된다", async () => {
    const run = await runAgent({
      db,
      llm: new ScriptedLLM([
        {
          stop_reason: "tool_use",
          content: [{ type: "tool_use", id: "x", name: "run_sql", input: { sql: "DROP TABLE orders" } }],
        },
        submit("b", { sql: "SELECT COUNT(*) AS n FROM orders", interpretation: "x", chart: { type: "table" } }),
      ]),
      messages: q("x"),
    });
    expect(run.outcome.status).toBe("answered");
    expect(JSON.stringify(run.messages)).toContain("조회문만 실행할 수 있습니다");
    expect((await db.listTables()).some((t) => t.name === "orders")).toBe(true);
  });
});

describe("되묻기와 한도", () => {
  it("ask_user에서 멈추고, 사용자 답을 채워 이어간다", async () => {
    const llm = new ScriptedLLM([
      {
        stop_reason: "tool_use",
        content: [
          {
            type: "tool_use",
            id: "ask1",
            name: "ask_user",
            input: { question: "매출을 어떻게 계산할까요?", options: ["주문 합계", "상품 판매액"] },
          },
        ],
      },
      submit("b", { sql: "SELECT SUM(total_amount) AS s FROM orders", interpretation: "x", chart: { type: "table" } }),
    ]);
    const first = await runAgent({ db, llm, messages: q("매출") });
    expect(first.outcome).toMatchObject({ status: "clarify", toolUseId: "ask1", options: ["주문 합계", "상품 판매액"] });
    if (first.outcome.status !== "clarify") throw new Error();

    const resumed = withClarification(first.messages, first.outcome.toolUseId, "주문 합계");
    const second = await runAgent({ db, llm, messages: resumed });
    expect(second.outcome.status).toBe("answered");
    expect(JSON.stringify(llm.received[1])).toContain("사용자의 선택: 주문 합계");
  });

  it("되묻기를 끄면 에이전트에게 오류로 알린다", async () => {
    const llm = new ScriptedLLM([
      {
        stop_reason: "tool_use",
        content: [{ type: "tool_use", id: "a", name: "ask_user", input: { question: "?", options: ["a", "b"] } }],
      },
      submit("b", { sql: "SELECT 1 AS one", interpretation: "x", chart: { type: "table" } }),
    ]);
    const run = await runAgent({ db, llm, messages: q("x"), config: { allowClarify: false } });
    expect(run.outcome.status).toBe("answered");
  });

  it("후속 질문은 직전 tool_result 메시지에 덧붙어 user가 연달아 오지 않는다", async () => {
    const first = await runAgent({
      db,
      llm: new ScriptedLLM([submit("a", { sql: "SELECT 1 AS one", interpretation: "x", chart: { type: "table" } })]),
      messages: q("첫 질문"),
    });
    const next = withQuestion(first.messages, "후속 질문");
    expect(next).toHaveLength(first.messages.length);
    const roles = next.map((m) => m.role);
    expect(roles.every((r, i) => r === (i % 2 === 0 ? "user" : "assistant"))).toBe(true);
    expect(JSON.stringify(next.at(-1))).toContain("후속 질문");
  });

  it("LLM 호출 한도를 넘으면 실패", async () => {
    const explore: LLMResponse = {
      stop_reason: "tool_use",
      content: [{ type: "tool_use", id: "g", name: "get_schema", input: {} }],
    };
    const run = await runAgent({
      db,
      llm: new ScriptedLLM([explore, explore, explore]),
      messages: q("x"),
      config: { maxTurns: 3 },
    });
    expect(run.outcome).toMatchObject({ status: "failed" });
    expect(run.usage.llmCalls).toBe(3);
  });

  it("도구 없이 끝내면 실패", async () => {
    const run = await runAgent({
      db,
      llm: new ScriptedLLM([{ stop_reason: "end_turn", content: [{ type: "text", text: "모르겠어요" }] }]),
      messages: q("x"),
    });
    expect(run.outcome.status).toBe("failed");
  });
});
