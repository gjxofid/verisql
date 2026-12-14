// 에이전트 루프: LLM 호출 → 도구 실행 → (제출 시) 검증 → 실패 사유 전달 → 재시도.
// DB와 LLM을 주입받으므로 브라우저와 Node 평가 러너에서 같은 코드가 돈다.

import type {
  AgentConfig,
  AgentEvent,
  AgentOutcome,
  AgentRun,
  AnswerSubmission,
  Attempt,
  Block,
  ChartType,
  Database,
  LLM,
  Message,
  QueryResult,
  TableInfo,
  ToolResultBlock,
  ToolUseBlock,
} from "./types";
import { DEFAULT_CONFIG } from "./types";
import { assertReadOnly } from "./sqlGuard";
import { errorText, MAX_RESULT_ROWS, runValidators } from "./validators";

const PREVIEW_ROWS = 20;
const CHART_TYPES: ChartType[] = ["bar", "line", "scatter", "table"];

export interface RunOptions {
  db: Database;
  llm: LLM;
  messages: Message[];
  config?: Partial<AgentConfig>;
  onEvent?: (e: AgentEvent) => void;
  signal?: AbortSignal;
}

/** 새 질문을 대화에 붙인다 */
export function withQuestion(history: Message[], question: string): Message[] {
  const last = history[history.length - 1];
  // 직전 실행이 tool_result로 끝났으면 같은 user 메시지에 질문을 덧붙인다 (user가 연달아 오면 안 됨)
  if (last?.role === "user") {
    const prev = typeof last.content === "string" ? [{ type: "text" as const, text: last.content }] : last.content;
    return [...history.slice(0, -1), { role: "user", content: [...prev, { type: "text", text: question }] }];
  }
  return [...history, { role: "user", content: question }];
}

/** clarify로 멈춘 대화에 사용자의 선택을 tool_result로 채워 넣는다 */
export function withClarification(messages: Message[], toolUseId: string, answer: string): Message[] {
  const last = messages[messages.length - 1];
  if (!last || last.role !== "user" || typeof last.content === "string") {
    throw new Error("되묻기 응답을 붙일 위치가 없습니다.");
  }
  const content = last.content.map((b) =>
    b.type === "tool_result" && b.tool_use_id === toolUseId
      ? { ...b, content: `사용자의 선택: ${answer}` }
      : b,
  );
  return [...messages.slice(0, -1), { role: "user", content }];
}

function tableText(r: QueryResult, limit: number): string {
  const head = r.columns.map((c) => `${c.name}:${c.type}`).join(" | ");
  const body = r.rows
    .slice(0, limit)
    .map((row) => r.columns.map((c) => String(row[c.name])).join(" | "))
    .join("\n");
  return `${head}\n${body}`;
}

function schemaText(tables: TableInfo[]): string {
  return tables
    .map(
      (t) =>
        `${t.name} (${t.rowCount}행)\n` + t.columns.map((c) => `  - ${c.name}: ${c.type}`).join("\n"),
    )
    .join("\n");
}

/** LLM이 보낸 submit_answer 입력을 안전하게 해석 */
export function parseSubmission(input: Record<string, unknown>): AnswerSubmission {
  const chartIn = (input.chart ?? {}) as Record<string, unknown>;
  const type = CHART_TYPES.includes(chartIn.type as ChartType) ? (chartIn.type as ChartType) : "table";
  const strArr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : undefined);
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);
  return {
    sql: String(input.sql ?? ""),
    interpretation: String(input.interpretation ?? ""),
    chart: { type, x: str(chartIn.x), y: strArr(chartIn.y) },
    measure_column: str(input.measure_column),
    total_check_sql: str(input.total_check_sql),
    non_negative_columns: strArr(input.non_negative_columns),
    expect_empty: input.expect_empty === true,
  };
}

export async function runAgent(opts: RunOptions): Promise<AgentRun> {
  const config: AgentConfig = { ...DEFAULT_CONFIG, ...opts.config };
  const { db, llm, onEvent, signal } = opts;
  const emit = (e: AgentEvent) => onEvent?.(e);
  const messages: Message[] = [...opts.messages];
  const attempts: Attempt[] = [];
  const usage = { input_tokens: 0, output_tokens: 0, llmCalls: 0 };
  let tablesCache: TableInfo[] | null = null;
  const tables = async () => (tablesCache ??= await db.listTables());

  const finish = (outcome: AgentOutcome): AgentRun => {
    emit({ type: "done", outcome });
    return { outcome, messages, usage };
  };

  for (let turn = 0; turn < config.maxTurns; turn++) {
    if (signal?.aborted) return finish({ status: "failed", reason: "사용자가 중단했습니다.", attempts });
    emit({ type: "thinking", turn });

    let res;
    try {
      res = await llm.complete(messages, signal);
    } catch (e) {
      return finish({ status: "failed", reason: `LLM 호출 실패: ${errorText(e)}`, attempts });
    }
    usage.llmCalls++;
    usage.input_tokens += res.usage?.input_tokens ?? 0;
    usage.output_tokens += res.usage?.output_tokens ?? 0;
    messages.push({ role: "assistant", content: res.content });

    for (const b of res.content) if (b.type === "text" && b.text.trim()) emit({ type: "text", text: b.text });
    const toolUses = res.content.filter((b): b is ToolUseBlock => b.type === "tool_use");
    if (toolUses.length === 0) {
      return finish({
        status: "failed",
        reason: "에이전트가 답을 제출하지 않고 끝냈습니다.",
        attempts,
      });
    }

    const results: ToolResultBlock[] = [];
    let terminal: AgentOutcome | null = null;

    for (const tu of toolUses) {
      // 종료가 정해진 뒤 남은 도구 호출은 실행하지 않고 결과만 채운다(대화 형식 유지)
      if (terminal) {
        results.push({ type: "tool_result", tool_use_id: tu.id, content: "실행하지 않음", is_error: true });
        continue;
      }
      emit({ type: "tool_call", id: tu.id, name: tu.name, input: tu.input });
      const reply = (content: string, isError = false, summary = content) => {
        results.push({ type: "tool_result", tool_use_id: tu.id, content, is_error: isError || undefined });
        emit({ type: "tool_result", id: tu.id, name: tu.name, summary, isError });
      };

      try {
        switch (tu.name) {
          case "get_schema": {
            const t = await tables();
            reply(schemaText(t), false, `테이블 ${t.length}개`);
            break;
          }
          case "sample_rows": {
            const name = String(tu.input.table ?? "");
            const t = await tables();
            if (!t.some((x) => x.name === name)) {
              reply(`없는 테이블입니다: ${name}. 있는 테이블: ${t.map((x) => x.name).join(", ")}`, true);
              break;
            }
            const limit = Math.min(10, Math.max(1, Number(tu.input.limit) || 5));
            const r = await db.query(`SELECT * FROM "${name.replace(/"/g, '""')}" LIMIT ${limit}`);
            reply(tableText(r, limit), false, `${name} ${r.rows.length}행 미리보기`);
            break;
          }
          case "run_sql": {
            const sql = assertReadOnly(String(tu.input.sql ?? ""));
            const r = await db.query(sql);
            reply(
              `전체 ${r.rows.length}행 중 처음 ${Math.min(PREVIEW_ROWS, r.rows.length)}행\n${tableText(r, PREVIEW_ROWS)}`,
              false,
              `${r.rows.length}행`,
            );
            break;
          }
          case "submit_answer": {
            const sub = parseSubmission(tu.input);
            const attempt = await evaluate(sub, db, await tables(), config);
            attempts.push(attempt);
            emit({ type: "attempt", index: attempts.length, attempt });
            const failed = attempt.validations.filter((v) => !v.ok);
            if (attempt.passed) {
              reply("검증 통과. 결과를 사용자에게 보여줬습니다.", false, "검증 통과");
              terminal = { status: "answered", attempt, attempts };
            } else if (attempts.length >= config.maxSubmits) {
              reply(
                `검증 실패, 제출 횟수를 모두 썼습니다:\n${failed.map((v) => `- ${v.message}`).join("\n")}`,
                true,
                "검증 실패 (시도 소진)",
              );
              terminal = {
                status: "failed",
                reason: `${config.maxSubmits}번 제출했지만 검증을 통과하지 못했습니다.`,
                attempts,
              };
            } else {
              reply(
                `검증 실패 (${attempts.length}/${config.maxSubmits}회). 원인을 고쳐 다시 제출하세요:\n${failed
                  .map((v) => `- [${v.id}] ${v.message}`)
                  .join("\n")}`,
                true,
                `검증 실패: ${failed.map((v) => v.id).join(", ")}`,
              );
            }
            break;
          }
          case "ask_user": {
            const question = String(tu.input.question ?? "");
            const options = Array.isArray(tu.input.options)
              ? tu.input.options.filter((o): o is string => typeof o === "string").slice(0, 4)
              : [];
            if (!config.allowClarify) {
              reply("이 실행에서는 되묻기를 쓸 수 없습니다. 가장 합리적인 해석으로 진행하고 interpretation에 밝히세요.", true);
              break;
            }
            if (!question || options.length < 2) {
              reply("ask_user에는 질문과 선택지 2개 이상이 필요합니다.", true);
              break;
            }
            // 사용자의 답은 withClarification으로 채워진다
            results.push({ type: "tool_result", tool_use_id: tu.id, content: "" });
            emit({ type: "tool_result", id: tu.id, name: tu.name, summary: "사용자 답변 대기", isError: false });
            terminal = { status: "clarify", question, options, toolUseId: tu.id, attempts };
            break;
          }
          default:
            reply(`알 수 없는 도구입니다: ${tu.name}`, true);
        }
      } catch (e) {
        reply(`오류: ${errorText(e)}`, true);
      }
    }

    messages.push({ role: "user", content: results as Block[] });
    if (terminal) return finish(terminal);
  }

  return finish({
    status: "failed",
    reason: `LLM 호출 한도(${config.maxTurns}회) 안에 답을 내지 못했습니다.`,
    attempts,
  });
}

/** 제출된 SQL을 실행하고 검증한다. 실행 오류도 하나의 검증 실패로 기록한다. */
export async function evaluate(
  sub: AnswerSubmission,
  db: Database,
  tables: TableInfo[],
  config: AgentConfig,
): Promise<Attempt> {
  let result: QueryResult;
  try {
    const sql = assertReadOnly(sub.sql);
    result = await db.query(sql);
  } catch (e) {
    return {
      submission: sub,
      result: null,
      validations: [{ id: "execution", ok: false, message: `실행 실패: ${errorText(e)}` }],
      passed: false,
    };
  }
  const validations = await runValidators(result, sub, db, tables, config.validators);
  if (result.rows.length > MAX_RESULT_ROWS) result = { ...result, rows: result.rows.slice(0, MAX_RESULT_ROWS) };
  return { submission: sub, result, validations, passed: validations.every((v) => v.ok) };
}
