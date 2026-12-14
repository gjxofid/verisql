"use client";
// 에이전트는 차트 종류와 열만 고르고, 그리기는 이 코드가 한다.

import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ChartSpec, QueryResult } from "@/agent/types";

const COLORS = ["#2563eb", "#d97706", "#059669", "#7c3aed"];

const compact = (v: unknown) =>
  typeof v === "number" ? new Intl.NumberFormat("ko-KR", { notation: "compact" }).format(v) : String(v);

export function ResultChart({ result, chart }: { result: QueryResult; chart: ChartSpec }) {
  if (!chart.x || !chart.y?.length) return null;
  const data = result.rows;
  const axis = { fontSize: 12, fill: "var(--muted)" };
  const common = (
    <>
      <CartesianGrid stroke="var(--border)" vertical={false} />
      <XAxis dataKey={chart.x} tick={axis} stroke="var(--border)" />
      <YAxis tick={axis} tickFormatter={compact} stroke="var(--border)" width={56} />
      <Tooltip
        formatter={(v) => (typeof v === "number" ? v.toLocaleString() : String(v))}
        contentStyle={{ background: "var(--background)", border: "1px solid var(--border)", fontSize: 12 }}
      />
    </>
  );

  return (
    <figure className="h-72 w-full" aria-label={`${chart.type} 차트: ${chart.y.join(", ")} / ${chart.x}`}>
      <ResponsiveContainer width="100%" height="100%">
        {chart.type === "line" ? (
          <LineChart data={data}>
            {common}
            {chart.y.map((y, i) => (
              <Line key={y} dataKey={y} stroke={COLORS[i % COLORS.length]} strokeWidth={2} dot={false} isAnimationActive={false} />
            ))}
          </LineChart>
        ) : chart.type === "scatter" ? (
          <ScatterChart>
            <CartesianGrid stroke="var(--border)" />
            <XAxis dataKey={chart.x} type="number" tick={axis} tickFormatter={compact} stroke="var(--border)" />
            <YAxis dataKey={chart.y[0]} type="number" tick={axis} tickFormatter={compact} stroke="var(--border)" width={56} />
            <Tooltip />
            <Scatter data={data} fill={COLORS[0]} isAnimationActive={false} />
          </ScatterChart>
        ) : (
          <BarChart data={data}>
            {common}
            {chart.y.map((y, i) => (
              <Bar key={y} dataKey={y} fill={COLORS[i % COLORS.length]} radius={[3, 3, 0, 0]} isAnimationActive={false} />
            ))}
          </BarChart>
        )}
      </ResponsiveContainer>
    </figure>
  );
}
