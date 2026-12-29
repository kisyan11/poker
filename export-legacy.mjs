#!/usr/bin/env node
// 回滚工具：把增量落库（entities/meta）导回旧格式 app 单行，供 perf16 及更早版本读取。
// 用法：先停服务端并备份 data/game.sqlite，再在本目录运行 node export-legacy.mjs
// 数据目录与服务端一致：RIVER_DATA 环境变量或 ./data。
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const store = process.env.RIVER_DATA || join(root, "data");
const db = new DatabaseSync(join(store, "game.sqlite"));
const meta = db.prepare("SELECT key,value FROM meta").all();
if (!meta.some((r) => r.key === "__schema")) {
  console.log("未检测到增量落库格式（meta.__schema），app 行即为当前数据，无需导出。");
  process.exit(0);
}
const COLLECTIONS = { user: "users", room: "rooms", club: "clubs", message: "messages", session: "sessions", recent: "recent" };
const state = { users: {}, sessions: {}, clubs: {}, rooms: {}, messages: {}, revision: 0, recent: {} };
for (const r of meta) if (r.key !== "__schema") state[r.key] = JSON.parse(r.value);
for (const r of db.prepare("SELECT kind,id,value FROM entities").all()) {
  const coll = COLLECTIONS[r.kind];
  if (coll) state[coll][r.id] = JSON.parse(r.value);
}
db.exec("BEGIN IMMEDIATE");
try {
  db.prepare("INSERT OR REPLACE INTO app (id,value) VALUES (1,?)").run(JSON.stringify(state));
  // 清掉增量表：之后无论旧版继续跑还是再升级 perf17，都以 app 行为准重新迁移，避免读到过期 entities。
  db.exec("DELETE FROM entities; DELETE FROM meta;");
  db.exec("COMMIT");
} catch (e) {
  db.exec("ROLLBACK");
  throw e;
}
console.log(
  "已导出到 app 行：users=" + Object.keys(state.users).length +
  " rooms=" + Object.keys(state.rooms).length +
  " clubs=" + Object.keys(state.clubs).length +
  " revision=" + state.revision +
  "。增量表已清空，现在可换回旧版 server.mjs 启动；再升级 perf17 会以 app 行为准重新迁移。"
);
db.close();
