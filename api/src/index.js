const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,Authorization",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });
}

function uid() {
  return crypto.randomUUID();
}

function nowIso() {
  return new Date().toISOString();
}

function computeHorizonTier(task) {
  if (task.is_rollover) return "rollover";
  if (task.task_type === "routine" || task.task_type === "anchor") return "routine_check";
  if (!task.due_at) return task.horizon_tier || "throughout";

  const diffMs = new Date(task.due_at).getTime() - Date.now();
  const diffDays = diffMs / (1000 * 60 * 60 * 24);

  if (diffDays <= 0.085) return "current_task"; // <= 2 hours
  if (diffDays <= 1) return task.horizon_tier === "current_task" ? "current_task" : "throughout";
  if (diffDays < 7) return "urgent";
  if (diffDays <= 14) return "final_call";
  if (diffDays <= 25) return "attention";
  if (diffDays <= 60) return "take_a_note";
  return "gentle_reminder";
}

function authorized(request, env) {
  if (!env.API_TOKEN) return true;
  const auth = request.headers.get("Authorization") || "";
  return auth === `Bearer ${env.API_TOKEN}`;
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (!authorized(request, env)) return json({ error: "Unauthorized" }, 401);

    const url = new URL(request.url);
    const path = url.pathname;

    try {
      // Health
      if (path === "/api/health" && request.method === "GET") {
        return json({ ok: true, service: "memoir-api", ts: nowIso() });
      }

      // List active & recent tasks + config
      if (path === "/api/sync" && request.method === "GET") {
        const { results: tasks } = await env.DB.prepare(
          "SELECT * FROM tasks WHERE status != 'archived' ORDER BY is_rollover DESC, due_at ASC, created_at DESC"
        ).all();
        const { results: logs } = await env.DB.prepare(
          "SELECT p.*, t.title FROM proof_logs p JOIN tasks t ON p.task_id = t.id ORDER BY p.completed_at DESC LIMIT 50"
        ).all();
        const { results: routines } = await env.DB.prepare(
          "SELECT r.*, t.title FROM routine_entries r JOIN tasks t ON r.task_id = t.id ORDER BY r.logged_at DESC LIMIT 50"
        ).all();
        const { results: cfgRows } = await env.DB.prepare("SELECT * FROM app_config").all();
        const config = {};
        for (const row of cfgRows) config[row.key] = JSON.parse(row.value_json);

        return json({ tasks, logs, routines, config, synced_at: nowIso() });
      }

      // Universal Quick-Add or Full Task Create
      if (path === "/api/tasks" && request.method === "POST") {
        const body = await request.json();
        const id = body.id || uid();
        const ts = nowIso();
        const task = {
          id,
          title: (body.title || "").trim(),
          notes: body.notes || "",
          task_type: body.task_type || "quick_hit",
          horizon_tier: body.horizon_tier || "throughout",
          due_at: body.due_at || null,
          window_start: body.window_start || null,
          window_end: body.window_end || null,
          interval_days: body.interval_days ? Number(body.interval_days) : null,
          warning_days: body.warning_days ? Number(body.warning_days) : 3,
          proof_type: body.proof_type || "none",
          proof_config_json: JSON.stringify(body.proof_config || {}),
          snooze_count: 0,
          max_snoozes: body.max_snoozes ?? 2,
          is_rollover: body.is_rollover ? 1 : 0,
          status: "active",
        };
        if (!task.title) return json({ error: "Title is required" }, 400);
        task.horizon_tier = computeHorizonTier(task);

        await env.DB.prepare(
          `INSERT OR IGNORE INTO tasks (id, title, notes, task_type, horizon_tier, due_at, window_start, window_end, interval_days, warning_days, proof_type, proof_config_json, snooze_count, max_snoozes, is_rollover, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          task.id, task.title, task.notes, task.task_type, task.horizon_tier,
          task.due_at, task.window_start, task.window_end, task.interval_days,
          task.warning_days, task.proof_type, task.proof_config_json,
          task.snooze_count, task.max_snoozes, task.is_rollover, task.status, ts, ts
        ).run();

        const created = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first();
        return json({ task: created }, 201);
      }

      // Lazy Scrutiny / Update Task
      const taskMatch = path.match(/^\/api\/tasks\/([^/]+)$/);
      if (taskMatch && request.method === "PATCH") {
        const id = taskMatch[1];
        const existing = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first();
        if (!existing) return json({ error: "Not found" }, 404);
        const body = await request.json();
        const merged = { ...existing, ...body };
        if (body.proof_config) merged.proof_config_json = JSON.stringify(body.proof_config);
        merged.horizon_tier = body.horizon_tier || computeHorizonTier(merged);
        const ts = nowIso();

        await env.DB.prepare(
          `UPDATE tasks SET title=?, notes=?, task_type=?, horizon_tier=?, due_at=?, window_start=?, window_end=?, interval_days=?, warning_days=?, proof_type=?, proof_config_json=?, max_snoozes=?, is_rollover=?, status=?, updated_at=? WHERE id=?`
        ).bind(
          merged.title, merged.notes, merged.task_type, merged.horizon_tier,
          merged.due_at, merged.window_start, merged.window_end, merged.interval_days,
          merged.warning_days, merged.proof_type, merged.proof_config_json,
          merged.max_snoozes, merged.is_rollover ? 1 : 0, merged.status, ts, id
        ).run();

        const updated = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first();
        return json({ task: updated });
      }

      if (taskMatch && request.method === "DELETE") {
        await env.DB.prepare("DELETE FROM tasks WHERE id = ?").bind(taskMatch[1]).run();
        return json({ deleted: true });
      }

      // Complete Task with IRL Proof
      const completeMatch = path.match(/^\/api\/tasks\/([^/]+)\/complete$/);
      if (completeMatch && request.method === "POST") {
        const id = completeMatch[1];
        const task = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first();
        if (!task) return json({ error: "Not found" }, 404);
        const body = await request.json().catch(() => ({}));
        const ts = nowIso();

        if (task.proof_type !== "none") {
          await env.DB.prepare(
            `INSERT INTO proof_logs (id, task_id, completed_at, proof_type, text_value, numeric_value, media_url, geo_lat, geo_lng)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            uid(), id, ts, task.proof_type,
            body.text_value || null,
            body.numeric_value !== undefined && body.numeric_value !== null ? Number(body.numeric_value) : null,
            body.media_url || null,
            body.geo_lat || null,
            body.geo_lng || null
          ).run();
        }

        // Decay cycle resets from actual completion time
        if (task.task_type === "decay" && task.interval_days) {
          const nextDue = new Date(Date.now() + task.interval_days * 86400000).toISOString();
          await env.DB.prepare(
            `UPDATE tasks SET due_at=?, snooze_count=0, is_rollover=0, last_completed_at=?, updated_at=?, horizon_tier=? WHERE id=?`
          ).bind(nextDue, ts, ts, computeHorizonTier({ ...task, due_at: nextDue, is_rollover: 0 }), id).run();
        } else {
          await env.DB.prepare(
            `UPDATE tasks SET status='completed', is_rollover=0, last_completed_at=?, updated_at=? WHERE id=?`
          ).bind(ts, ts, id).run();
        }

        const updated = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first();
        return json({ task: updated });
      }

      // 2-Swipe Snooze Budget Endpoint
      const snoozeMatch = path.match(/^\/api\/tasks\/([^/]+)\/snooze$/);
      if (snoozeMatch && request.method === "POST") {
        const id = snoozeMatch[1];
        const task = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first();
        if (!task) return json({ error: "Not found" }, 404);

        const nextSnooze = (task.snooze_count || 0) + 1;
        let nextTier = task.horizon_tier;
        if (nextSnooze > (task.max_snoozes ?? 2) && task.horizon_tier === "attention") {
          nextTier = "final_call";
        }
        const ts = nowIso();
        await env.DB.prepare(
          "UPDATE tasks SET snooze_count=?, horizon_tier=?, updated_at=? WHERE id=?"
        ).bind(nextSnooze, nextTier, ts, id).run();

        const updated = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first();
        return json({ task: updated, escalated: nextTier !== task.horizon_tier });
      }

      // Mark Roll Over (from Completion Check "No")
      const rolloverMatch = path.match(/^\/api\/tasks\/([^/]+)\/rollover$/);
      if (rolloverMatch && request.method === "POST") {
        const id = rolloverMatch[1];
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        tomorrow.setHours(8, 0, 0, 0);
        const ts = nowIso();

        await env.DB.prepare(
          "UPDATE tasks SET is_rollover=1, horizon_tier='rollover', due_at=?, updated_at=? WHERE id=?"
        ).bind(tomorrow.toISOString(), ts, id).run();

        const updated = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first();
        return json({ task: updated });
      }

      // Log Routine Check
      const routineMatch = path.match(/^\/api\/routines\/([^/]+)\/log$/);
      if (routineMatch && request.method === "POST") {
        const id = routineMatch[1];
        const body = await request.json();
        const ts = nowIso();
        await env.DB.prepare(
          "INSERT INTO routine_entries (id, task_id, logged_at, checklist_json, recorded_value, notes) VALUES (?, ?, ?, ?, ?, ?)"
        ).bind(
          uid(), id, ts,
          JSON.stringify(body.checklist || []),
          body.recorded_value || null,
          body.notes || null
        ).run();
        await env.DB.prepare("UPDATE tasks SET last_completed_at=?, updated_at=? WHERE id=?").bind(ts, ts, id).run();
        return json({ logged: true, logged_at: ts });
      }

      // Update Config
      if (path === "/api/config" && request.method === "PATCH") {
        const body = await request.json();
        for (const [k, v] of Object.entries(body)) {
          await env.DB.prepare(
            "INSERT INTO app_config (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json"
          ).bind(k, JSON.stringify(v)).run();
        }
        return json({ ok: true });
      }

      return json({ error: "Not found" }, 404);
    } catch (err) {
      return json({ error: err.message }, 500);
    }
  },

  // Nightly Rollover Sweep (runs 00:00 IST / 18:30 UTC)
  async scheduled(event, env) {
    const ts = nowIso();
    await env.DB.prepare(
      `UPDATE tasks
       SET is_rollover = 1, horizon_tier = 'rollover', updated_at = ?
       WHERE status = 'active'
         AND task_type IN ('quick_hit', 'due', 'errand')
         AND due_at IS NOT NULL
         AND due_at < ?`
    ).bind(ts, ts).run();
  },
};
