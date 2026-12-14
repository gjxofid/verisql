"use client";
// 브라우저 DuckDB-WASM 구현. 라이브러리는 동적 import로 불러와 첫 화면 번들에서 뺀다.

import type { AsyncDuckDB, AsyncDuckDBConnection } from "@duckdb/duckdb-wasm";
import type { Cell, ColumnInfo, Database, QueryResult, TableInfo } from "@/agent/types";
import { isNumericType } from "./normalize";
import { listTablesVia } from "./schema";

/** Arrow 타입 이름 → 에이전트에게 보여줄 SQL 타입 이름 */
export function arrowTypeToSql(t: string): string {
  if (/^Int8$/.test(t)) return "TINYINT";
  if (/^Int16$/.test(t)) return "SMALLINT";
  if (/^Int32$/.test(t)) return "INTEGER";
  if (/^Int64$/.test(t)) return "BIGINT";
  if (/^Uint/.test(t)) return "UBIGINT";
  if (/^Float(16|32)$/.test(t)) return "FLOAT";
  if (/^Float64$/.test(t)) return "DOUBLE";
  if (/^Decimal/.test(t)) return "DOUBLE";
  if (/^(Large)?Utf8$/.test(t)) return "VARCHAR";
  if (/^Bool$/.test(t)) return "BOOLEAN";
  if (/^Date/.test(t)) return "DATE";
  if (/^Timestamp/.test(t)) return "TIMESTAMP";
  return t.toUpperCase();
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

/** Arrow 값 정규화: 날짜·시각은 ISO 문자열, 큰 정수는 숫자 */
export function arrowValue(v: unknown, arrowType: string): Cell {
  if (v === null || v === undefined) return null;
  const sqlType = arrowTypeToSql(arrowType);
  if (sqlType === "DATE" || sqlType === "TIMESTAMP") {
    let ms: number;
    if (v instanceof Date) ms = v.getTime();
    else if (typeof v === "bigint") {
      // Timestamp<MICROSECOND|NANOSECOND|SECOND> 단위 보정
      const unit = /NANOSECOND/.test(arrowType) ? 1e6 : /MICROSECOND/.test(arrowType) ? 1e3 : /SECOND>/.test(arrowType) && !/MILLI/.test(arrowType) ? 1e-3 : 1;
      ms = Number(v) / unit;
    } else ms = Number(v);
    const d = new Date(ms);
    const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    return sqlType === "DATE" ? date : `${date} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  }
  if (typeof v === "bigint") return Number(v);
  if (isNumericType(sqlType)) return typeof v === "number" ? v : Number(v);
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  return String(v);
}

export class BrowserDatabase implements Database {
  private constructor(
    private readonly db: AsyncDuckDB,
    private readonly conn: AsyncDuckDBConnection,
  ) {}

  static async create(): Promise<BrowserDatabase> {
    const duckdb = await import("@duckdb/duckdb-wasm");
    const base = `${window.location.origin}/duckdb`;
    const worker = new Worker(`${base}/duckdb-browser-eh.worker.js`);
    const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
    await db.instantiate(`${base}/duckdb-eh.wasm`);
    await db.open({
      query: { castBigIntToDouble: true, castDecimalToDouble: true },
    });
    const conn = await db.connect();
    return new BrowserDatabase(db, conn);
  }

  /** 내부용: 검사 없이 실행 (데이터 적재) */
  async exec(sql: string): Promise<void> {
    await this.conn.query(sql);
  }

  async query(sql: string): Promise<QueryResult> {
    const table = await this.conn.query(sql);
    const fields = table.schema.fields.map((f) => ({ name: f.name, arrow: String(f.type) }));
    const columns: ColumnInfo[] = fields.map((f) => ({ name: f.name, type: arrowTypeToSql(f.arrow) }));
    const rows = table.toArray().map((r) => {
      const obj = r.toJSON() as Record<string, unknown>;
      const out: QueryResult["rows"][number] = {};
      for (const f of fields) out[f.name] = arrowValue(obj[f.name], f.arrow);
      return out;
    });
    return { columns, rows };
  }

  async listTables(): Promise<TableInfo[]> {
    return listTablesVia(this);
  }

  async close(): Promise<void> {
    await this.conn.close();
    await this.db.terminate();
  }
}
