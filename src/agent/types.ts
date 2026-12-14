// 에이전트 핵심 타입. 화면·실행 환경(브라우저/Node)과 무관한 순수 타입만 둔다.

export type Cell = string | number | boolean | null;
export type Row = Record<string, Cell>;

export interface ColumnInfo {
  name: string;
  type: string;
}

export interface TableInfo {
  name: string;
  columns: ColumnInfo[];
  rowCount: number;
}

export interface QueryResult {
  columns: ColumnInfo[];
  rows: Row[];
}

/** 에이전트가 쓰는 DB. 브라우저(DuckDB-WASM)와 Node(평가 러너)가 각각 구현한다. */
export interface Database {
  listTables(): Promise<TableInfo[]>;
  query(sql: string): Promise<QueryResult>;
}

// ---- LLM 메시지 (Anthropic Messages API 형식의 최소 부분집합) ----

export interface TextBlock {
  type: "text";
  text: string;
}
export interface ToolUseBlock {
  type: "tool_use";
  id: string;
  name: string;
  input: Record<string, unknown>;
}
export interface ToolResultBlock {
  type: "tool_result";
  tool_use_id: string;
  content: string;
  is_error?: boolean;
}
export type Block = TextBlock | ToolUseBlock | ToolResultBlock;

export interface Message {
  role: "user" | "assistant";
  content: string | Block[];
}

export interface LLMResponse {
  content: (TextBlock | ToolUseBlock)[];
  stop_reason: string | null;
  usage?: { input_tokens: number; output_tokens: number };
}

/** 제공사 어댑터. 시스템 프롬프트·도구 정의는 어댑터 쪽(서버)에서 고정한다. */
export interface LLM {
  complete(messages: Message[], signal?: AbortSignal): Promise<LLMResponse>;
}

// ---- 검증 ----

export type ValidatorId =
  | "execution"
  | "size"
  | "empty"
  | "fanout"
  | "total"
  | "nulls"
  | "range"
  | "chart";

export interface ValidationResult {
  id: ValidatorId;
  ok: boolean;
  message: string;
  /** 이 답에는 해당하지 않아 실제로 검사하지 않음 (통과로 세지만 화면에는 "생략"으로 표시) */
  skipped?: boolean;
}

export type ChartType = "bar" | "line" | "scatter" | "table";

export interface ChartSpec {
  type: ChartType;
  x?: string;
  y?: string[];
}

export interface AnswerSubmission {
  sql: string;
  interpretation: string;
  chart: ChartSpec;
  measure_column?: string;
  total_check_sql?: string;
  non_negative_columns?: string[];
  expect_empty?: boolean;
}

export interface Attempt {
  submission: AnswerSubmission;
  result: QueryResult | null;
  validations: ValidationResult[];
  passed: boolean;
}

// ---- 실행 설정 (조건별 비교 실험에 쓰임) ----

export interface AgentConfig {
  /** submit_answer 최대 횟수. 1이면 "루프 없음" */
  maxSubmits: number;
  /** LLM 호출 최대 횟수 (탐색 포함) */
  maxTurns: number;
  /** 켜진 검증기. 꺼진 검증기는 실패해도 통과로 취급 */
  validators: ValidatorId[];
  /** ask_user 허용 여부 */
  allowClarify: boolean;
}

export const ALL_VALIDATORS: ValidatorId[] = [
  "execution",
  "size",
  "empty",
  "fanout",
  "total",
  "nulls",
  "range",
  "chart",
];

export const DEFAULT_CONFIG: AgentConfig = {
  maxSubmits: 3,
  maxTurns: 12,
  validators: ALL_VALIDATORS,
  allowClarify: true,
};

// ---- 타임라인 이벤트 ----

export type AgentEvent =
  | { type: "thinking"; turn: number }
  | { type: "text"; text: string }
  | { type: "tool_call"; id: string; name: string; input: Record<string, unknown> }
  | { type: "tool_result"; id: string; name: string; summary: string; isError: boolean }
  | { type: "attempt"; index: number; attempt: Attempt }
  | { type: "done"; outcome: AgentOutcome };

export type AgentOutcome =
  | { status: "answered"; attempt: Attempt; attempts: Attempt[] }
  | { status: "failed"; reason: string; attempts: Attempt[] }
  | {
      status: "clarify";
      question: string;
      options: string[];
      toolUseId: string;
      attempts: Attempt[];
    };

export interface AgentRun {
  outcome: AgentOutcome;
  /** 대화를 이어가기 위한 전체 메시지. clarify면 마지막 tool_result가 비어 있음 */
  messages: Message[];
  usage: { input_tokens: number; output_tokens: number; llmCalls: number };
}
