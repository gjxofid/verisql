"use client";
// 워크스페이스 상태. 화면 여러 곳(타임라인, 결과, 근거 패널)이 같은 실행 상태를 본다.

import { create } from "zustand";
import { HttpLLM, ScriptedLLM } from "@/agent/llm";
import { runAgent, withClarification, withQuestion } from "@/agent/loop";
import type { AgentEvent, AgentOutcome, LLM, Message, TableInfo } from "@/agent/types";
import { datasetToSql, generateBakeryDataset } from "@/data/demoDataset";
import { SCRIPTED_DEMO, SCRIPTED_QUESTION } from "@/data/scriptedDemo";
import type { BrowserDatabase } from "@/db/browser";

export type Mode = "scripted" | "live";

interface Usage {
  input_tokens: number;
  output_tokens: number;
  llmCalls: number;
}

interface WorkspaceState {
  dbStatus: "idle" | "loading" | "ready" | "error";
  dbError: string | null;
  tables: TableInfo[];
  mode: Mode;
  question: string;
  running: boolean;
  events: AgentEvent[];
  outcome: AgentOutcome | null;
  usage: Usage | null;
  /** 이어지는 대화 (되묻기 응답, 후속 질문) */
  history: Message[];
  init(): Promise<void>;
  setMode(mode: Mode): void;
  ask(question: string): Promise<void>;
  answerClarification(answer: string): Promise<void>;
  reset(): void;
  stop(): void;
}

let dbPromise: Promise<BrowserDatabase> | null = null;
let controller: AbortController | null = null;
// 각본 데모는 질문 하나에 대한 응답 묶음이라, 되묻기 이어가기에도 같은 인스턴스를 쓴다
let activeLLM: LLM | null = null;

async function getDb(): Promise<BrowserDatabase> {
  dbPromise ??= (async () => {
    const { BrowserDatabase } = await import("@/db/browser");
    const db = await BrowserDatabase.create();
    for (const sql of datasetToSql(generateBakeryDataset())) await db.exec(sql);
    return db;
  })();
  return dbPromise;
}

export const useWorkspace = create<WorkspaceState>((set, get) => {
  async function execute(messages: Message[], llm: LLM) {
    const db = await getDb();
    controller = new AbortController();
    activeLLM = llm;
    set({ running: true, outcome: null });
    const run = await runAgent({
      db,
      llm,
      messages,
      signal: controller.signal,
      onEvent: (e) => set((s) => ({ events: [...s.events, e] })),
    });
    set((s) => ({
      running: false,
      outcome: run.outcome,
      history: run.messages,
      usage: s.usage
        ? {
            input_tokens: s.usage.input_tokens + run.usage.input_tokens,
            output_tokens: s.usage.output_tokens + run.usage.output_tokens,
            llmCalls: s.usage.llmCalls + run.usage.llmCalls,
          }
        : run.usage,
    }));
  }

  return {
    dbStatus: "idle",
    dbError: null,
    tables: [],
    mode: "scripted",
    question: SCRIPTED_QUESTION,
    running: false,
    events: [],
    outcome: null,
    usage: null,
    history: [],

    async init() {
      if (get().dbStatus !== "idle") return;
      set({ dbStatus: "loading" });
      try {
        const db = await getDb();
        set({ dbStatus: "ready", tables: await db.listTables() });
      } catch (e) {
        dbPromise = null;
        set({ dbStatus: "error", dbError: e instanceof Error ? e.message : String(e) });
      }
    },

    setMode(mode) {
      if (get().running) return;
      set({ mode, question: mode === "scripted" ? SCRIPTED_QUESTION : "", history: [], events: [], outcome: null });
    },

    async ask(question) {
      const { mode, running, history } = get();
      if (running || !question.trim()) return;
      // 각본 데모는 매번 새 대화로 시작한다 (각본이 한 질문 기준이라)
      const base = mode === "scripted" ? [] : history;
      set({ question, events: [] });
      const llm = mode === "scripted" ? new ScriptedLLM(SCRIPTED_DEMO, 700) : new HttpLLM();
      await execute(withQuestion(base, question), llm);
    },

    async answerClarification(answer) {
      const { outcome, history, running } = get();
      if (running || outcome?.status !== "clarify" || !activeLLM) return;
      set((s) => ({ events: [...s.events, { type: "text", text: `사용자 선택: ${answer}` }] }));
      await execute(withClarification(history, outcome.toolUseId, answer), activeLLM);
    },

    reset() {
      if (get().running) return;
      set({ history: [], events: [], outcome: null, usage: null });
    },

    stop() {
      controller?.abort();
    },
  };
});
