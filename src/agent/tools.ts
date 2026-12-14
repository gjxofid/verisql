// 에이전트 도구 정의와 시스템 프롬프트.
// 서버 중계(/api/llm)가 이 값을 고정해서 보내므로, 브라우저가 프롬프트·도구를 바꿀 수 없다.

export const TOOL_DEFINITIONS = [
  {
    name: "get_schema",
    description: "로드된 모든 테이블의 이름, 열 이름·타입, 행 수를 돌려준다. 분석을 시작할 때 먼저 호출한다.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "sample_rows",
    description: "테이블의 처음 몇 행을 본다. 값의 형식(날짜, 대소문자, 코드값)을 확인할 때 쓴다.",
    input_schema: {
      type: "object",
      properties: {
        table: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 10 },
      },
      required: ["table"],
      additionalProperties: false,
    },
  },
  {
    name: "run_sql",
    description:
      "탐색용 조회문을 실행하고 처음 20행과 전체 행 수를 돌려준다. 값 분포나 중간 결과 확인용이며 최종 답은 submit_answer로 제출한다.",
    input_schema: {
      type: "object",
      properties: { sql: { type: "string", description: "DuckDB SQL SELECT 문 하나" } },
      required: ["sql"],
      additionalProperties: false,
    },
  },
  {
    name: "submit_answer",
    description:
      "최종 SQL을 제출한다. 제출하면 코드로 된 검증기가 결과를 검사하고, 실패하면 사유를 돌려준다. 사유를 읽고 고쳐서 다시 제출한다.",
    input_schema: {
      type: "object",
      properties: {
        sql: { type: "string", description: "최종 결과를 만드는 DuckDB SELECT 문" },
        interpretation: {
          type: "string",
          description: "질문을 어떻게 해석했는지 한국어 한 문장 (지표 정의, 필터, 기간 포함)",
        },
        chart: {
          type: "object",
          properties: {
            type: { type: "string", enum: ["bar", "line", "scatter", "table"] },
            x: { type: "string", description: "x축 열 이름 (table이면 생략)" },
            y: { type: "array", items: { type: "string" }, description: "y축 숫자 열 이름들" },
          },
          required: ["type"],
          additionalProperties: false,
        },
        measure_column: {
          type: "string",
          description: "그룹별로 합산 가능한 측정값 열. 합계 검사에 쓰인다.",
        },
        total_check_sql: {
          type: "string",
          description:
            "그룹 없이 같은 측정값의 전체 합을 계산하는 독립 SELECT 문(1행 1열). 결과가 모든 그룹을 포함하고 측정값이 합산 가능한 경우에만 제출한다.",
        },
        non_negative_columns: {
          type: "array",
          items: { type: "string" },
          description: "음수가 나오면 안 되는 결과 열",
        },
        expect_empty: { type: "boolean", description: "빈 결과가 정답일 때만 true" },
      },
      required: ["sql", "interpretation", "chart"],
      additionalProperties: false,
    },
  },
  {
    name: "ask_user",
    description:
      "질문의 지표 정의나 범위가 스키마만으로 정할 수 없을 만큼 애매할 때 사용자에게 선택지를 묻는다. 추측으로 진행하지 않는다.",
    input_schema: {
      type: "object",
      properties: {
        question: { type: "string" },
        options: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 4 },
      },
      required: ["question", "options"],
      additionalProperties: false,
    },
  },
] as const;

export type ToolName = (typeof TOOL_DEFINITIONS)[number]["name"];

export const SYSTEM_PROMPT = `너는 verisql의 데이터 분석 에이전트다. 사용자의 데이터는 브라우저 안 DuckDB에 테이블로 로드되어 있다.

작업 순서
1. get_schema로 테이블 구조를 확인한다. 필요하면 sample_rows와 run_sql로 값의 형식과 분포를 확인한다.
2. 사용자 메시지에 [지표 기준]이 있으면 조직이 정한 정의이므로 그대로 따른다. 기준에 없는 말의 정의가 애매하면(예: 후보 열이나 계산법이 둘 이상이고 결과가 달라짐) ask_user로 선택지를 묻는다. 기준이나 대화에서 이미 정한 정의는 다시 묻지 않는다.
3. submit_answer로 최종 SQL을 제출한다. 검증 실패 사유가 오면 원인을 고쳐 다시 제출한다. 같은 SQL을 그대로 다시 내지 않는다.

SQL 규칙
- DuckDB 문법의 SELECT 문 하나만 쓴다. 로드된 테이블만 조회한다.
- 결과 열 이름은 짧은 영문 snake_case 별칭으로 붙인다.
- 1:N 조인 뒤에 상위(1쪽) 테이블의 값을 SUM하면 중복 집계된다. 필요하면 먼저 집계한 뒤 조인한다.
- 정렬이 의미 있으면 ORDER BY를 넣는다.

submit_answer 규칙
- interpretation: 적용한 지표 정의, 필터, 기간을 포함한 한국어 한 문장. 전문 용어 대신 쉬운 말로 쓴다.
- chart: 범주 비교는 bar, 시간 추이는 line, 두 숫자의 관계는 scatter, 그 밖에는 table.
- 결과가 모든 그룹을 포함하고 측정값이 합산 가능하면 measure_column과 total_check_sql(같은 필터로 그룹 없이 계산한 전체 합)을 함께 낸다. 상위 N개만 남기거나 평균·비율 같은 합산 불가능한 값이면 생략한다.
- 금액·수량처럼 음수가 될 수 없는 열은 non_negative_columns에 넣는다.

사용자에게 보이는 글은 한국어로 짧게 쓴다.`;
