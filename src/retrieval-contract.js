// 检索契约：所有问答链路共用的版本、层级、阶段与 trace 形状。
//
// 以前 tier/stage 是散落在 retrieveForChat 里的字符串：curated / deck /
// curated+deck / curated+stream / curated+events / curated+chat_reports …
// 调权重时没人说得清一次回答到底走了哪几条路。现在统一从这里取常量，
// 并把每次检索走过/跳过的路写进 trace，回答可复盘、评测可对比。

export const RETRIEVAL_VERSION = "retrieval-v1-20261110";

export const TIER = Object.freeze({
  CURATED: "curated",
  DECK: "deck",
  CURATED_DECK: "curated+deck",
  CURATED_STREAM: "curated+stream",
  CURATED_EVENTS: "curated+events",
  CURATED_CHAT_REPORTS: "curated+chat_reports"
});

export const STAGE = Object.freeze({
  NO_ENTITY: "no_entity",
  EMPTY: "empty",
  ERROR: "error",
  PHRASE: "phrase",
  DECK: "deck",
  DECK_SQL: "deck+sql",
  SYNONYM: "synonym",
  BIGRAM: "bigram",
  STREAM: "stream",
  EVENTS: "events",
  CHAT_REPORTS: "chat_reports",
  PHRASE_FTS: "phrase+fts"
});

// 契约里的硬限制。改任何一项都要附带一次评测（scripts/eval_retrieval.mjs）。
export const RETRIEVAL_LIMITS = Object.freeze({
  deckTopK: 14,
  sqlLimit: 24,
  finalHits: 12,
  mmrKeep: 5,
  chatReportCap: 3,
  minRowsBeforeEscalation: 2
});

export function makeTrace({ terms = [], tier, stage, found = false, paths = [], counts = {}, ms = 0 } = {}) {
  return {
    version: RETRIEVAL_VERSION,
    canonical_only: true,
    terms: Array.isArray(terms) ? terms : [],
    tier: tier || null,
    stage: stage || null,
    found: !!found,
    paths: Array.isArray(paths) ? paths : [],
    counts: counts || {},
    ms: Number(ms) || 0
  };
}
