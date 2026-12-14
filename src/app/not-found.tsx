import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <p className="font-mono text-sm text-muted">404</p>
      <h1 className="text-2xl font-semibold">페이지를 찾을 수 없습니다</h1>
      <p className="text-muted">SELECT * FROM pages WHERE path = 이 주소 → 0행</p>
      <Link href="/" className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background">
        워크스페이스로 돌아가기
      </Link>
    </main>
  );
}
