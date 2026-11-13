// 极简 D1 桩：只按 SQL 关键字路由到测试里预置的行，验证接口形状与写行为，
// 不模拟真实 SQL 语义（真实 SQL 由生产/本地 dev 的端到端测试覆盖）。
export function fakeDb(rules) {
  const writes = [];
  const db = {
    prepared: [],
    prepare(sql) {
      db.prepared.push(sql);
      let binds = [];
      const step = {
        bind(...vals) { binds = vals; return step; },
        async first() {
          for (const r of rules) if (r.sql.test(sql)) return typeof r.first === "function" ? r.first(sql, binds) : (r.first || null);
          return null;
        },
        async all() {
          for (const r of rules) if (r.sql.test(sql)) return { results: typeof r.all === "function" ? r.all(sql, binds) : (r.all || []) };
          return { results: [] };
        },
        async run() {
          writes.push({ sql, binds });
          return { meta: { changes: 1, last_row_id: 1 } };
        }
      };
      return step;
    },
    writes
  };
  return db;
}

export function fakeKv(store = {}) {
  return {
    store,
    async get(k) { return store[k] === undefined ? null : store[k]; },
    async put(k, v) { store[k] = v; },
    async delete(k) { delete store[k]; }
  };
}

export const jsonOut = (data, status = 200) => ({
  status,
  ok: status < 400,
  async json() { return data; },
  async text() { return JSON.stringify(data); }
});
export const errOut = (code, status, extra = {}) => ({
  status,
  ok: false,
  async json() { return Object.assign({ error: code }, extra); },
  async text() { return JSON.stringify({ error: code }); }
});
