// 데모용 가상 데이터: 가상의 베이커리 체인 "구름베이커리"의 2026년 상반기 주문.
// 시드를 고정해 브라우저·테스트·평가 러너가 항상 같은 데이터를 만든다.
// 일부러 넣은 함정: 주문 합계(total_amount)에 배달비 포함, 환불 주문, 할인된 단가.
// → "매출" 정의가 애매해 되묻기가 필요하고, 1:N 조인 중복 집계가 일어나기 쉽다.

export type ColType = "INTEGER" | "VARCHAR" | "DATE" | "TIMESTAMP";
export type Value = string | number | null;

export interface TableData {
  name: string;
  columns: { name: string; type: ColType }[];
  rows: Value[][];
}

export interface Dataset {
  id: string;
  title: string;
  description: string;
  tables: TableData[];
  /** 조직(본사)이 정한 지표 기준. 데모에서는 코드로 정의한다. */
  definitions: { term: string; meaning: string }[];
}

/** 시드 고정 난수 (mulberry32) */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STORES: [string, string, string][] = [
  ["강남점", "서울", "2023-03-02"],
  ["홍대점", "서울", "2023-08-15"],
  ["잠실점", "서울", "2024-05-01"],
  ["판교점", "경기", "2024-02-10"],
  ["수원점", "경기", "2025-01-20"],
  ["일산점", "경기", "2025-06-01"],
  ["서면점", "부산", "2024-09-09"],
  ["해운대점", "부산", "2026-03-02"], // 3월 개점: 1~2월 주문 없음
];

const PRODUCTS: [string, string, number][] = [
  ["버터 크루아상", "빵", 4200],
  ["소금빵", "빵", 3500],
  ["바게트", "빵", 4800],
  ["식빵", "빵", 5500],
  ["단팥빵", "빵", 2800],
  ["치즈 베이글", "빵", 4000],
  ["딸기 생크림 케이크", "케이크", 32000],
  ["초코 케이크", "케이크", 29000],
  ["치즈 케이크 조각", "케이크", 6800],
  ["아메리카노", "음료", 4500],
  ["카페라테", "음료", 5200],
  ["밀크티", "음료", 5800],
];

const CHANNELS = ["매장", "포장", "배달"] as const;
const DELIVERY_FEE = 3000;

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export function generateBakeryDataset(seed = 20260101): Dataset {
  const r = rng(seed);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];

  const stores: Value[][] = STORES.map(([name, region, opened], i) => [i + 1, name, region, opened]);
  const products: Value[][] = PRODUCTS.map(([name, cat, price], i) => [i + 1, name, cat, price]);

  const orders: Value[][] = [];
  const items: Value[][] = [];
  let orderId = 1000;

  const start = Date.UTC(2026, 0, 1);
  const end = Date.UTC(2026, 5, 30);
  for (let day = start; day <= end; day += 86_400_000) {
    const d = new Date(day);
    const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    const weekend = d.getUTCDay() === 0 || d.getUTCDay() === 6;
    STORES.forEach(([, , opened], si) => {
      if (date < opened) return;
      const base = si < 3 ? 3 : 2; // 서울 매장이 조금 더 바쁨
      const n = base + Math.floor(r() * 3) + (weekend ? 1 : 0);
      for (let k = 0; k < n; k++) {
        orderId++;
        const channel = pick(CHANNELS);
        const hour = 8 + Math.floor(r() * 13);
        const ts = `${date} ${pad(hour)}:${pad(Math.floor(r() * 60))}:00`;
        const status = r() < 0.04 ? "refunded" : "completed";
        const lineCount = 1 + Math.floor(r() * 3);
        const used = new Set<number>();
        let subtotal = 0;
        for (let l = 0; l < lineCount; l++) {
          let p = Math.floor(r() * PRODUCTS.length);
          while (used.has(p)) p = (p + 1) % PRODUCTS.length;
          used.add(p);
          const qty = PRODUCTS[p][1] === "케이크" && p < 8 ? 1 : 1 + Math.floor(r() * 3);
          const discounted = r() < 0.15;
          const unit = discounted ? Math.round((PRODUCTS[p][2] * 0.9) / 100) * 100 : PRODUCTS[p][2];
          subtotal += qty * unit;
          items.push([orderId, p + 1, qty, unit]);
        }
        const fee = channel === "배달" ? DELIVERY_FEE : 0;
        orders.push([orderId, si + 1, ts, channel, status, fee, subtotal + fee]);
      }
    });
  }

  return {
    id: "bakery",
    title: "구름베이커리 (가상) 2026년 상반기 주문",
    description: "가상의 베이커리 체인 8개 지점의 주문 데이터. 코드로 생성한 가상 데이터입니다.",
    definitions: [
      { term: "매출", meaning: "상품 판매액 = order_items의 qty × unit_price 합계. 배달비는 포함하지 않는다." },
      { term: "환불", meaning: "status가 'refunded'인 주문은 매출·주문 수에서 모두 제외한다." },
      { term: "기간", meaning: "질문에 기간이 없으면 데이터 전체 기간(2026년 1~6월)." },
    ],
    tables: [
      {
        name: "stores",
        columns: [
          { name: "store_id", type: "INTEGER" },
          { name: "store_name", type: "VARCHAR" },
          { name: "region", type: "VARCHAR" },
          { name: "opened_on", type: "DATE" },
        ],
        rows: stores,
      },
      {
        name: "products",
        columns: [
          { name: "product_id", type: "INTEGER" },
          { name: "product_name", type: "VARCHAR" },
          { name: "category", type: "VARCHAR" },
          { name: "list_price", type: "INTEGER" },
        ],
        rows: products,
      },
      {
        name: "orders",
        columns: [
          { name: "order_id", type: "INTEGER" },
          { name: "store_id", type: "INTEGER" },
          { name: "ordered_at", type: "TIMESTAMP" },
          { name: "channel", type: "VARCHAR" },
          { name: "status", type: "VARCHAR" },
          { name: "delivery_fee", type: "INTEGER" },
          { name: "total_amount", type: "INTEGER" },
        ],
        rows: orders,
      },
      {
        name: "order_items",
        columns: [
          { name: "order_id", type: "INTEGER" },
          { name: "product_id", type: "INTEGER" },
          { name: "qty", type: "INTEGER" },
          { name: "unit_price", type: "INTEGER" },
        ],
        rows: items,
      },
    ],
  };
}

function sqlValue(v: Value): string {
  if (v === null) return "NULL";
  if (typeof v === "number") return String(v);
  return `'${v.replace(/'/g, "''")}'`;
}

/** 데이터셋을 적재하는 SQL 문 목록 (DuckDB 브라우저·Node 공통) */
export function datasetToSql(ds: Dataset, batch = 500): string[] {
  const out: string[] = [];
  for (const t of ds.tables) {
    const cols = t.columns.map((c) => `"${c.name}" ${c.type}`).join(", ");
    out.push(`DROP TABLE IF EXISTS "${t.name}"`, `CREATE TABLE "${t.name}" (${cols})`);
    for (let i = 0; i < t.rows.length; i += batch) {
      const values = t.rows
        .slice(i, i + batch)
        .map((row) => `(${row.map(sqlValue).join(", ")})`)
        .join(",\n");
      out.push(`INSERT INTO "${t.name}" VALUES ${values}`);
    }
  }
  return out;
}
