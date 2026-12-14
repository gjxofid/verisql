import { describe, expect, it } from "vitest";
import { assertReadOnly, UnsafeSqlError } from "./sqlGuard";

describe("assertReadOnly", () => {
  it.each([
    "SELECT 1",
    "select * from orders;",
    "WITH t AS (SELECT 1 AS x) SELECT x FROM t",
    "SELECT 'drop table x; delete' AS note",
    'SELECT "update" FROM t',
    "SELECT load_time FROM t -- delete everything",
  ])("허용: %s", (sql) => {
    expect(() => assertReadOnly(sql)).not.toThrow();
  });

  it.each([
    "",
    "DROP TABLE orders",
    "SELECT 1; DROP TABLE orders",
    "INSERT INTO orders VALUES (1)",
    "SELECT * FROM read_csv('https://evil.example/x.csv')",
    "SELECT * FROM READ_PARQUET('a.parquet')",
    "SELECT * FROM glob('*')",
    "WITH x AS (SELECT 1) DELETE FROM orders",
    "PRAGMA database_list",
    "ATTACH 'x.db'",
    "SELECT /* */ 1; SET threads=1",
  ])("차단: %s", (sql) => {
    expect(() => assertReadOnly(sql)).toThrow(UnsafeSqlError);
  });

  it("끝의 세미콜론은 제거한다", () => {
    expect(assertReadOnly("SELECT 1;  ")).toBe("SELECT 1");
  });
});
