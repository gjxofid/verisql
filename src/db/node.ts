// Node용 DuckDB (테스트·평가 러너 전용). 브라우저 코드에서 import하지 않는다.

import { DuckDBInstance, type DuckDBConnection } from "@duckdb/node-api";
import type { Database, QueryResult, TableInfo } from "@/agent/types";
import { normalizeCell } from "./normalize";
import { listTablesVia } from "./schema";

export class NodeDatabase implements Database {
  private constructor(private readonly conn: DuckDBConnection) {}

  static async create(): Promise<NodeDatabase> {
    const inst = await DuckDBInstance.create(":memory:");
    return new NodeDatabase(await inst.connect());
  }

  /** 내부용: 검사 없이 실행 (데이터 적재) */
  async exec(sql: string): Promise<void> {
    await this.conn.run(sql);
  }

  async query(sql: string): Promise<QueryResult> {
    const reader = await this.conn.runAndReadAll(sql);
    const names = reader.columnNames();
    const types = reader.columnTypes().map(String);
    const columns = names.map((name, i) => ({ name, type: types[i] }));
    const rows = reader.getRowObjectsJson().map((r) => {
      const out: QueryResult["rows"][number] = {};
      columns.forEach((c) => (out[c.name] = normalizeCell(r[c.name], c.type)));
      return out;
    });
    return { columns, rows };
  }

  async listTables(): Promise<TableInfo[]> {
    return listTablesVia(this);
  }
}

