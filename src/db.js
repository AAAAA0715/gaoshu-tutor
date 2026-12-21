'use strict';

const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const { TOPICS, QUESTIONS } = require('./seed-data');

const dataDir = path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });
const dbFile = process.env.GAOSHU_DB || path.join(dataDir, 'gaoshu.db');
fs.mkdirSync(path.dirname(dbFile), { recursive: true });

const db = new DatabaseSync(dbFile);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA busy_timeout = 3000;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  pass_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  exam_date TEXT,
  daily_new INTEGER NOT NULL DEFAULT 10,
  daily_review INTEGER NOT NULL DEFAULT 25,
  diagnostic_done INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  topic_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  stem TEXT NOT NULL,
  options TEXT,
  accept TEXT,
  answer TEXT NOT NULL,
  explanation TEXT NOT NULL,
  difficulty INTEGER NOT NULL DEFAULT 1,
  freq INTEGER NOT NULL DEFAULT 2
);

CREATE TABLE IF NOT EXISTS user_questions (
  user_id INTEGER NOT NULL,
  question_id TEXT NOT NULL,
  box INTEGER NOT NULL DEFAULT 0,
  interval_days REAL NOT NULL DEFAULT 0,
  due_at INTEGER NOT NULL DEFAULT 0,
  reps INTEGER NOT NULL DEFAULT 0,
  lapses INTEGER NOT NULL DEFAULT 0,
  times_seen INTEGER NOT NULL DEFAULT 0,
  last_result INTEGER,
  last_confidence TEXT,
  last_attempt_at INTEGER,
  PRIMARY KEY (user_id, question_id)
);

CREATE TABLE IF NOT EXISTS attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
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
  created_at INTEGER NOT NULL,
  day TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_attempts_user_day ON attempts (user_id, day);
CREATE INDEX IF NOT EXISTS idx_attempts_user_question ON attempts (user_id, question_id);
CREATE INDEX IF NOT EXISTS idx_uq_user ON user_questions (user_id);
`);

// 旧库迁移：补 freq 列
const questionCols = db.prepare('PRAGMA table_info(questions)').all().map((c) => c.name);
if (!questionCols.includes('freq')) {
  db.exec('ALTER TABLE questions ADD COLUMN freq INTEGER NOT NULL DEFAULT 2');
}

// ── 同步种子数据（可重复执行，题库更新后重启即生效）──
const upsertTopic = db.prepare(
  `INSERT INTO topics (id, name, sort) VALUES (?, ?, ?)
   ON CONFLICT(id) DO UPDATE SET name = excluded.name, sort = excluded.sort`
);
const upsertQuestion = db.prepare(
  `INSERT INTO questions (id, topic_id, kind, stem, options, accept, answer, explanation, difficulty, freq)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
   ON CONFLICT(id) DO UPDATE SET
     topic_id = excluded.topic_id, kind = excluded.kind, stem = excluded.stem,
     options = excluded.options, accept = excluded.accept, answer = excluded.answer,
     explanation = excluded.explanation, difficulty = excluded.difficulty, freq = excluded.freq`
);

db.exec('BEGIN');
try {
  TOPICS.forEach((t, i) => upsertTopic.run(t.id, t.name, i + 1));
  for (const q of QUESTIONS) {
    upsertQuestion.run(
      q.id,
      q.topic,
      q.kind,
      q.stem,
      q.kind === 'choice' ? JSON.stringify(q.options) : null,
      q.kind === 'fill' ? JSON.stringify(q.accept) : null,
      q.kind === 'choice' ? String(q.answer) : String(q.answer),
      q.explanation,
      q.difficulty || 1,
      q.freq || 2
    );
  }
  db.exec('COMMIT');
} catch (err) {
  db.exec('ROLLBACK');
  throw err;
}

// 清理已从种子题库移除的章节/题目（换教材、调范围时用，避免旧题残留）
const keepQuestionIds = QUESTIONS.map((q) => q.id);
const keepTopicIds = TOPICS.map((t) => t.id);
const qMarks = keepQuestionIds.map(() => '?').join(',');
const tMarks = keepTopicIds.map(() => '?').join(',');
db.exec('BEGIN');
try {
  db.prepare(`DELETE FROM questions WHERE id NOT IN (${qMarks})`).run(...keepQuestionIds);
  db.prepare('DELETE FROM user_questions WHERE question_id NOT IN (SELECT id FROM questions)').run();
  db.prepare('DELETE FROM attempts WHERE question_id NOT IN (SELECT id FROM questions)').run();
  db.prepare(`DELETE FROM topics WHERE id NOT IN (${tMarks})`).run(...keepTopicIds);
  db.exec('COMMIT');
} catch (err) {
  db.exec('ROLLBACK');
  throw err;
}

const DAY = 24 * 60 * 60 * 1000;
const TZ = 'Asia/Shanghai';
const dayFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit'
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

module.exports = { db, dbFile, DAY, dayStr, dayStartTs, addDays, diffDays };
