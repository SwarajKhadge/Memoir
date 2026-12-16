CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  notes TEXT DEFAULT '',
  task_type TEXT NOT NULL DEFAULT 'quick_hit',
  horizon_tier TEXT NOT NULL DEFAULT 'throughout',
  due_at TEXT,
  window_start TEXT,
  window_end TEXT,
  interval_days INTEGER,
  warning_days INTEGER DEFAULT 3,
  proof_type TEXT NOT NULL DEFAULT 'none',
  proof_config_json TEXT DEFAULT '{}',
  snooze_count INTEGER NOT NULL DEFAULT 0,
  max_snoozes INTEGER NOT NULL DEFAULT 2,
  is_rollover INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  last_completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS proof_logs (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  proof_type TEXT NOT NULL,
  text_value TEXT,
  numeric_value REAL,
  media_url TEXT,
  geo_lat REAL,
  geo_lng REAL,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS routine_entries (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  logged_at TEXT NOT NULL,
  checklist_json TEXT DEFAULT '[]',
  recorded_value TEXT,
  notes TEXT,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS notification_state (
  task_id TEXT PRIMARY KEY,
  active_channel TEXT NOT NULL,
  last_fired_at TEXT,
  next_fire_at TEXT,
  grace_resurface_at TEXT,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS app_config (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL
);

INSERT OR IGNORE INTO app_config (key, value_json) VALUES
  ('snooze_interval_hours', '4'),
  ('final_call_grace_minutes', '30'),
  ('urgent_grace_minutes', '15'),
  ('quiet_hours_start', '"23:00"'),
  ('quiet_hours_end', '"07:00"'),
  ('morning_brief_time', '"07:30"'),
  ('everyday_chore_time', '"20:30"');
