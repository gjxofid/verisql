// "각본 데모": API 키 없이도 검증 루프가 도는 모습을 보여주기 위한 미리 쓴 LLM 응답.
// 실제 LLM 녹화가 아니므로 화면에 반드시 "각본"이라고 표시한다.
// 실제 실행 녹화가 생기면 같은 형식(LLMResponse[])으로 교체한다.

import type { LLMResponse } from "@/agent/types";

export const SCRIPTED_QUESTION = "지점별 상반기 상품 판매액을 보여줘 (환불 제외, 배달비 제외)";

const BUGGY_SQL = `SELECT s.store_name, SUM(o.total_amount - o.delivery_fee) AS sales
FROM orders o
JOIN order_items oi ON oi.order_id = o.order_id
JOIN stores s ON s.store_id = o.store_id
WHERE o.status = 'completed'
GROUP BY s.store_name
ORDER BY sales DESC`;

const FIXED_SQL = `SELECT s.store_name, SUM(oi.qty * oi.unit_price) AS sales
FROM orders o
JOIN order_items oi ON oi.order_id = o.order_id
JOIN stores s ON s.store_id = o.store_id
WHERE o.status = 'completed'
GROUP BY s.store_name
ORDER BY sales DESC`;

const TOTAL_SQL = `SELECT SUM(oi.qty * oi.unit_price) AS total
FROM order_items oi
JOIN orders o ON o.order_id = oi.order_id
WHERE o.status = 'completed'`;

export const SCRIPTED_DEMO: LLMResponse[] = [
  {
    stop_reason: "tool_use",
    content: [
      { type: "text", text: "테이블 구조부터 확인할게요." },
      { type: "tool_use", id: "s1", name: "get_schema", input: {} },
    ],
  },
  {
    stop_reason: "tool_use",
    content: [
      {
        type: "text",
        text: "주문 합계에서 배달비를 빼고, 환불 주문을 제외해 지점별로 합산하겠습니다.",
      },
      {
        type: "tool_use",
        id: "s2",
        name: "submit_answer",
        input: {
          sql: BUGGY_SQL,
          interpretation: "판매액 = 주문 합계 − 배달비, 환불 제외, 2026년 1~6월, 지점별",
          chart: { type: "bar", x: "store_name", y: ["sales"] },
          measure_column: "sales",
          total_check_sql: TOTAL_SQL,
          non_negative_columns: ["sales"],
        },
      },
    ],
  },
  {
    stop_reason: "tool_use",
    content: [
      {
        type: "text",
        text: "그룹 합이 전체 합보다 큽니다. orders를 order_items와 조인한 뒤 주문 단위 금액을 합쳐서 상품 줄 수만큼 중복 집계됐어요. 상품 줄 단위 금액(qty × unit_price)으로 고치겠습니다.",
      },
      {
        type: "tool_use",
        id: "s3",
        name: "submit_answer",
        input: {
          sql: FIXED_SQL,
          interpretation: "판매액 = 상품 수량 × 판매 단가 합계, 환불 제외, 배달비 제외, 2026년 1~6월, 지점별",
          chart: { type: "bar", x: "store_name", y: ["sales"] },
          measure_column: "sales",
          total_check_sql: TOTAL_SQL,
          non_negative_columns: ["sales"],
        },
      },
    ],
  },
];
