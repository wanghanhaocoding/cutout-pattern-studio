/**
 * 任务引擎专用轻量 SQLite 数据库（仅存 task_job / task_log / task_config 三张表）
 *
 * 独立拆出后不再依赖原项目的 Temu 商品库（product-db.mjs）。
 * 支持通过 TASK_DB_PATH（或兼容旧环境变量 TEMU_DB_PATH）指定测试数据库路径。
 */

import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const DB_PATH = process.env.TASK_DB_PATH || process.env.TEMU_DB_PATH
  ? path.resolve(process.env.TASK_DB_PATH || process.env.TEMU_DB_PATH)
  : path.join(process.cwd(), 'data', 'tasks.db');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');

export { DB_PATH };
