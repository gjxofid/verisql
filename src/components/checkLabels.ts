// 검증기 결과를 비전문가용 문장으로. 기술적 사유는 "자세히"에만 보여준다.

import type { ValidationResult, ValidatorId } from "@/agent/types";

const LABELS: Record<ValidatorId, { ok: string; fail: string; skipped?: string }> = {
  execution: { ok: "계산 오류 없음", fail: "계산 중 오류가 났어요" },
  size: { ok: "결과 크기 적정", fail: "결과가 너무 커서 요약이 필요해요" },
  empty: { ok: "빈 결과 아님", fail: "결과가 비어 있어요. 조건이 맞는지 확인이 필요해요" },
  fanout: { ok: "같은 데이터를 여러 번 세지 않음", fail: "같은 데이터가 여러 번 세어졌을 수 있어요" },
  total: {
    ok: "항목별 합계 = 전체 합계",
    fail: "항목별 합계가 전체 합계와 달라요",
    skipped: "합계 검산 생략 (이 질문에는 적용하지 않음)",
  },
  nulls: { ok: "빈 값 비율 정상", fail: "빈 값이 너무 많아요", skipped: "빈 값 검사 생략 (결과 없음)" },
  range: { ok: "음수·이상값 없음", fail: "있을 수 없는 값이 있어요" },
  chart: { ok: "차트 항목 확인", fail: "차트가 결과와 맞지 않아요", skipped: "표로 표시 (차트 검사 없음)" },
};

export type CheckState = "ok" | "fail" | "skipped";

export function checkState(v: ValidationResult): CheckState {
  if (v.skipped) return "skipped";
  return v.ok ? "ok" : "fail";
}

export function checkLabel(v: ValidationResult): string {
  const l = LABELS[v.id];
  const state = checkState(v);
  if (state === "skipped") return l.skipped ?? `${l.ok} (생략)`;
  return state === "ok" ? l.ok : l.fail;
}
