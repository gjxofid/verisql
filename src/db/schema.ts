import type { Database, TableInfo } from "@/agent/types";

/** information_schema로 테이블 목록을 만든다 (브라우저 구현과 공유) */
export async function listTablesVia(db: Pick<Database, "query">): Promise<TableInfo[]> {
  const cols = await db.query(
    `SELECT table_name, column_name, data_type FROM information_schema.columns
     WHERE table_schema = 'main' ORDER BY table_name, ordinal_position`,
  );
  const map = new Map<string, TableInfo>();
  for (const r of cols.rows) {
    const name = String(r.table_name);
    if (!map.has(name)) map.set(name, { name, columns: [], rowCount: 0 });
    map.get(name)!.columns.push({ name: String(r.column_name), type: String(r.data_type) });
  }
  for (const t of map.values()) {
    const c = await db.query(`SELECT COUNT(*) AS n FROM "${t.name.replace(/"/g, '""')}"`);
    t.rowCount = Number(c.rows[0]?.n ?? 0);
  }
  return [...map.values()];
}
