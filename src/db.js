'use strict';

// 数据层：线上用 PostgreSQL（Render Postgres 等，DATABASE_URL），
// 本地/测试用 @electric-sql/pglite（嵌入式 PostgreSQL，无需安装数据库服务）。
// 原来的 node:sqlite 已弃用，便于部署到有持久化托管数据库的免费平台。

const path = require('node:path');
const fs = require('node:fs');
const { TOPICS, QUESTIONS } = require('./seed-data');

let driver = null;
let driverInfo = '';
let initPromise = null;

async function openPgPool(connectionString) {
  const { Pool } = require('pg');
  const tryOpen = async (extra) => {
    const pool = new Pool({ connectionString, max: 8, ...extra });
    try {
      await pool.query('SELECT 1');
      return pool;
    } catch (err) {
      try { await pool.end(); } catch { /* ignore */ }
      throw err;
    }
  };
  try {
    return await tryOpen({ ssl: { rejectUnauthorized: false } });
  } catch (err) {
    // 部分托管/自建 Postgres 不开 SSL；再试一次不带 SSL
    if (/ssl/i.test(String(err.message || err))) return tryOpen({});
    throw err;
  }
}

async function initDriver() {
  if (driver) return driver;
  if (process.env.DATABASE_URL) {
    const pool = await openPgPool(process.env.DATABASE_URL);
    driver = {
      query: (text, params = []) => pool.query(text, params),
      close: () => pool.end(),
    };
    driverInfo = 'PostgreSQL（DATABASE_URL）';
  } else {
    const { PGlite } = require('@electric-sql/pglite');
    const memory = process.env.GAOSHU_PGDATA === ':memory:';
    let pgl;
    if (memory) {
      pgl = new PGlite();
    } else {
      const rel = process.env.GAOSHU_PGDATA || path.join('data', 'pgdata');
      const dir = path.resolve(__dirname, '..', rel);
      fs.mkdirSync(dir, { recursive: true });
      pgl = new PGlite(dir);
    }
    await pgl.query('SELECT 1');
    driver = {
      query: (text, params = []) => pgl.query(text, params),
      close: () => pgl.close(),
    };
    driverInfo = memory
      ? 'PostgreSQL（PGlite 内存库）'
      : `PostgreSQL（PGlite 本地文件 ${process.env.GAOSHU_PGDATA || 'data/pgdata'}）`;
  }
  return driver;
}

async function query(text, params = []) {
  const d = await initDriver();
  return d.query(text, params);
}

async function one(text, params = []) {
  const r = await query(text, params);
  return r.rows[0] || null;
}

async function many(text, params = []) {
  const r = await query(text, params);
  return r.rows;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    pass_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    exam_date TEXT,
    daily_new INTEGER NOT NULL DEFAULT 10,
    daily_review INTEGER NOT NULL DEFAULT 25,
    diagnostic_done INTEGER NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    current_subject TEXT NOT NULL DEFAULT 'math'
  )`,
  `CREATE TABLE IF NOT EXISTS user_subject_state (
    user_id INTEGER NOT NULL,
    subject TEXT NOT NULL,
    diagnostic_done INTEGER NOT NULL DEFAULT 0,
    exam_date TEXT,
    diagnostic_plan TEXT,
    diagnostic_started_at BIGINT,
    PRIMARY KEY (user_id, subject)
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS topics (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    sort INTEGER NOT NULL,
    subject TEXT NOT NULL DEFAULT 'math'
  )`,
  `CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY,
    topic_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    stem TEXT NOT NULL,
    options TEXT,
    accept TEXT,
    answer TEXT NOT NULL,
    explanation TEXT NOT NULL,
    difficulty INTEGER NOT NULL DEFAULT 1,
    freq INTEGER NOT NULL DEFAULT 2,
    subject TEXT NOT NULL DEFAULT 'math'
  )`,
  `CREATE TABLE IF NOT EXISTS user_questions (
    user_id INTEGER NOT NULL,
    question_id TEXT NOT NULL,
    box INTEGER NOT NULL DEFAULT 0,
    interval_days DOUBLE PRECISION NOT NULL DEFAULT 0,
    due_at BIGINT NOT NULL DEFAULT 0,
    reps INTEGER NOT NULL DEFAULT 0,
    lapses INTEGER NOT NULL DEFAULT 0,
    times_seen INTEGER NOT NULL DEFAULT 0,
    last_result INTEGER,
    last_confidence TEXT,
    last_attempt_at BIGINT,
    PRIMARY KEY (user_id, question_id)
  )`,
  `CREATE TABLE IF NOT EXISTS attempts (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    question_id TEXT NOT NULL,
    topic_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    answer TEXT,
    correct INTEGER NOT NULL,
    confidence TEXT NOT NULL,
    elapsed_ms INTEGER NOT NULL DEFAULT 0,
    mode TEXT NOT NULL DEFAULT 'daily',
    was_new INTEGER NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    day TEXT NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS idx_attempts_user_day ON attempts (user_id, day)',
  'CREATE INDEX IF NOT EXISTS idx_attempts_user_question ON attempts (user_id, question_id)',
  'CREATE INDEX IF NOT EXISTS idx_uq_user ON user_questions (user_id)',
  // ── 老库迁移：多科目（高数 / 德法）──
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS current_subject TEXT NOT NULL DEFAULT 'math'`,
  `ALTER TABLE user_subject_state ADD COLUMN IF NOT EXISTS exam_date TEXT`,
  `ALTER TABLE user_subject_state ADD COLUMN IF NOT EXISTS diagnostic_plan TEXT`,
  `ALTER TABLE user_subject_state ADD COLUMN IF NOT EXISTS diagnostic_started_at BIGINT`,
  `ALTER TABLE topics ADD COLUMN IF NOT EXISTS subject TEXT NOT NULL DEFAULT 'math'`,
  `ALTER TABLE questions ADD COLUMN IF NOT EXISTS subject TEXT NOT NULL DEFAULT 'math'`,
  'CREATE INDEX IF NOT EXISTS idx_topics_subject ON topics (subject)',
  'CREATE INDEX IF NOT EXISTS idx_questions_subject ON questions (subject)',
];

// ── 同步种子数据（可重复执行，题库更新后重启即生效）──
async function seed() {
  const upsertTopicSql = `INSERT INTO topics (id, name, sort, subject) VALUES ($1, $2, $3, $4)
    ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, sort = EXCLUDED.sort, subject = EXCLUDED.subject`;
  for (let i = 0; i < TOPICS.length; i++) {
    const t = TOPICS[i];
    await query(upsertTopicSql, [t.id, t.name, i + 1, t.subject || 'math']);
  }

  const upsertQuestionSql = `INSERT INTO questions
      (id, topic_id, kind, stem, options, accept, answer, explanation, difficulty, freq, subject)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
    ON CONFLICT (id) DO UPDATE SET
      topic_id = EXCLUDED.topic_id, kind = EXCLUDED.kind, stem = EXCLUDED.stem,
      options = EXCLUDED.options, accept = EXCLUDED.accept, answer = EXCLUDED.answer,
      explanation = EXCLUDED.explanation, difficulty = EXCLUDED.difficulty, freq = EXCLUDED.freq,
      subject = EXCLUDED.subject`;
  for (const q of QUESTIONS) {
    await query(upsertQuestionSql, [
      q.id,
      q.topic,
      q.kind,
      q.stem,
      (q.kind === 'choice' || q.kind === 'multi') ? JSON.stringify(q.options) : null,
      q.kind === 'fill' ? JSON.stringify(q.accept) : null,
      String(q.answer),
      q.explanation || '',
      q.difficulty || 1,
      q.freq || 2,
      q.subject || 'math',
    ]);
  }

  // 清理已从种子题库移除的章节/题目（换教材、调范围时用）
  const keepQuestionIds = QUESTIONS.map((q) => q.id);
  const qMarks = keepQuestionIds.map((_, i) => `$${i + 1}`).join(',');
  await query(`DELETE FROM questions WHERE id NOT IN (${qMarks})`, keepQuestionIds);
  await query('DELETE FROM user_questions WHERE question_id NOT IN (SELECT id FROM questions)');
  await query('DELETE FROM attempts WHERE question_id NOT IN (SELECT id FROM questions)');
  const keepTopicIds = TOPICS.map((t) => t.id);
  const tMarks = keepTopicIds.map((_, i) => `$${i + 1}`).join(',');
  await query(`DELETE FROM topics WHERE id NOT IN (${tMarks})`, keepTopicIds);
}

/** 初始化数据库（建表 + 同步题库），服务器启动前调用一次 */
function initDb() {
  if (!initPromise) {
    initPromise = (async () => {
      await initDriver();
      for (const sql of SCHEMA) await query(sql);
      // 老账号：原先全局的“摸底已完成 / 考试日期”迁到高数科目下（之后每个科目各自记日期）
      await query(
        `INSERT INTO user_subject_state (user_id, subject, diagnostic_done, exam_date)
         SELECT id, 'math', diagnostic_done, exam_date FROM users
         WHERE diagnostic_done = 1 OR exam_date IS NOT NULL
         ON CONFLICT (user_id, subject) DO UPDATE SET
           diagnostic_done = GREATEST(user_subject_state.diagnostic_done, EXCLUDED.diagnostic_done),
           exam_date = COALESCE(user_subject_state.exam_date, EXCLUDED.exam_date)`
      );
      await seed();
      return driverInfo;
    })();
  }
  return initPromise;
}

async function closeDb() {
  if (driver && typeof driver.close === 'function') {
    try { await driver.close(); } catch { /* ignore */ }
  }
  driver = null;
  initPromise = null;
}

function getDriverInfo() {
  return driverInfo;
}

const DAY = 24 * 60 * 60 * 1000;
const TZ = 'Asia/Shanghai';
const dayFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
});

/** 时间戳 → 上海时区 YYYY-MM-DD */
function dayStr(ts = Date.now()) {
  return dayFmt.format(new Date(ts));
}

/** YYYY-MM-DD → 当天 0 点（上海）时间戳 */
function dayStartTs(day) {
  return Date.parse(`${day}T00:00:00+08:00`);
}

/** 日期字符串加 n 天 */
function addDays(day, n) {
  return dayStr(dayStartTs(day) + n * DAY);
}

/** 两个日期字符串之间相差的天数（to - from） */
function diffDays(fromDay, toDay) {
  return Math.round((dayStartTs(toDay) - dayStartTs(fromDay)) / DAY);
}

module.exports = {
  query, one, many, initDb, closeDb, getDriverInfo,
  DAY, dayStr, dayStartTs, addDays, diffDays,
};
