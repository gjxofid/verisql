import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "verisql — 결과를 스스로 검증하는 AI 데이터 분석",
  description: "브라우저 안 DuckDB로 SQL을 실행하고, 코드로 된 검증기로 결과를 확인·수정하는 데이터 분석 에이전트 (포트폴리오 프로젝트)",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="min-h-full flex flex-col font-sans">{children}</body>
    </html>
  );
}
