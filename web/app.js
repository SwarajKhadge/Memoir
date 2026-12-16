const STORAGE_TASKS = "memoir_tasks_v1";
const STORAGE_LOGS = "memoir_logs_v1";
const STORAGE_CFG = "memoir_cfg_v1";
const STORAGE_QUEUE = "memoir_offline_queue_v1";

const isAndroid = typeof window.AndroidBridge !== "undefined";

let state = {
  view: "today",
  tasks: JSON.parse(localStorage.getItem(STORAGE_TASKS) || "[]"),
  logs: JSON.parse(localStorage.getItem(STORAGE_LOGS) || "[]"),
  cfg: JSON.parse(localStorage.getItem(STORAGE_CFG) || JSON.stringify({
    apiUrl: "",
    token: "",
    quietStart: "23:00",
    quietEnd: "07:00",
    choreTime: "20:30",
    snoozeHrs: 4
  })),
  queue: JSON.parse(localStorage.getItem(STORAGE_QUEUE) || "[]"),
};

function saveLocal() {
  localStorage.setItem(STORAGE_TASKS, JSON.stringify(state.tasks));
  localStorage.setItem(STORAGE_LOGS, JSON.stringify(state.logs));
  localStorage.setItem(STORAGE_CFG, JSON.stringify(state.cfg));
  localStorage.setItem(STORAGE_QUEUE, JSON.stringify(state.queue));
  if (isAndroid) {
    try { window.AndroidBridge.syncSchedule(JSON.stringify(state.tasks.filter(t => t.status === "active"))); } catch (_) {}
  }
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  setTimeout(() => el.classList.add("hidden"), 2600);
}

async function apiFetch(path, options = {}) {
  if (!state.cfg.apiUrl) return null;
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (state.cfg.token) headers["Authorization"] = `Bearer ${state.cfg.token}`;
  const res = await fetch(`${state.cfg.apiUrl.replace(/\/$/, "")}${path}`, { ...options, headers });
  if (!res.ok) throw new Error(`API ${res.status}`);
  return res.json();
}

async function syncWithCloud() {
  const pill = document.getElementById("sync-pill");
  if (!state.cfg.apiUrl) {
    pill.textContent = "Local";
    return;
  }
  try {
    pill.textContent = "Syncing...";
    // Flush offline queue first
    while (state.queue.length > 0) {
      const item = state.queue[0];
      await apiFetch(item.path, { method: item.method, body: JSON.stringify(item.body) });
      state.queue.shift();
    }
    const data = await apiFetch("/api/sync");
    if (data && data.tasks) {
      state.tasks = data.tasks;
      state.logs = data.logs || [];
      saveLocal();
    }
    pill.textContent = "Synced";
  } catch (e) {
    pill.textContent = "Offline";
  }
}

function queueOrSend(path, method, body) {
  if (!state.cfg.apiUrl) return;
  apiFetch(path, { method, body: JSON.stringify(body) }).catch(() => {
    state.queue.push({ path, method, body });
    saveLocal();
  });
}

// Splash Screen Sequence (Ribbon fold -> Making life simpler. -> App)
window.addEventListener("DOMContentLoaded", () => {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

  setTimeout(() => {
    document.getElementById("splash").classList.add("fade-out");
    document.getElementById("app").classList.remove("hidden");
    setTimeout(() => document.getElementById("splash").remove(), 480);
  }, 1450);

  if (isAndroid) {
    document.getElementById("android-test-box").classList.remove("hidden");
  }

  render();
  syncWithCloud();

  // Check if launched from an Android notification tap
  const params = new URLSearchParams(location.search);
  const targetTask = params.get("verify_task");
  if (targetTask) {
    const task = state.tasks.find(t => t.id === targetTask);
    if (task) openProofModal(task);
  }
});

// Universal Quick-Add
document.getElementById("quick-add-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = document.getElementById("quick-add-input");
  const title = input.value.trim();
  if (!title) return;
  const now = new Date().toISOString();
  const task = {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    title,
    notes: "",
    task_type: "quick_hit",
    horizon_tier: "throughout",
    due_at: null,
    interval_days: null,
    proof_type: "none",
    proof_config_json: "{}",
    snooze_count: 0,
    max_snoozes: 2,
    is_rollover: 0,
    status: "active",
    created_at: now,
    updated_at: now,
  };
  state.tasks.unshift(task);
  saveLocal();
  queueOrSend("/api/tasks", "POST", task);
  input.value = "";
  render();
  showToast("Added to Today");
});

// Tabs
document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    state.view = btn.dataset.view;
    render();
  });
});

function isTodayTask(t) {
  if (t.status !== "active") return false;
  if (t.is_rollover) return true;
  if (t.task_type === "quick_hit") return true;
  if (!t.due_at) return t.horizon_tier === "throughout" || t.horizon_tier === "current_task";
  const diffDays = (new Date(t.due_at).getTime() - Date.now()) / 86400000;
  return diffDays <= 1;
}

function render() {
  const container = document.getElementById("view-container");
  const active = state.tasks.filter(t => t.status === "active");

  if (state.view === "today") {
    const rollovers = active.filter(t => t.is_rollover);
    const today = active.filter(t => isTodayTask(t) && !t.is_rollover);
    let html = "";
    if (rollovers.length) {
      html += `<div class="sec-label">Roll Over (Priority)</div>` + rollovers.map(taskCardHtml).join("");
    }
    html += `<div class="sec-label">Today's Tasks (${today.length})</div>`;
    html += today.length ? today.map(taskCardHtml).join("") : `<div class="empty-state">Clear for today. Add anything small above.</div>`;
    container.innerHTML = html;
  } else if (state.view === "radar") {
    const future = active.filter(t => !isTodayTask(t));
    container.innerHTML = `<div class="sec-label">Horizon &amp; Decay Radar (${future.length})</div>` +
      (future.length ? future.map(taskCardHtml).join("") : `<div class="empty-state">Nothing waiting on the horizon.</div>`);
  } else if (state.view === "routines") {
    const checkers = active.filter(t => t.task_type === "anchor" || t.task_type === "decay");
    container.innerHTML = `<div class="sec-label">Routine Checkers &amp; Cycles (${checkers.length})</div>` +
      (checkers.length ? checkers.map(taskCardHtml).join("") : `<div class="empty-state">Tap any task to turn it into an Anchor or Decay Cycle.</div>`);
  } else if (state.view === "log") {
    const completed = state.tasks.filter(t => t.status === "completed");
    container.innerHTML = `<div class="sec-label">Memoir Proof Log (${state.logs.length + completed.length})</div>` +
      (state.logs.length
        ? state.logs.map(l => `<div class="task-card"><div class="task-main"><div class="task-title">${escapeHtml(l.title || "Verified Task")}</div><div class="task-meta"><span class="pill">${l.proof_type}</span><span>${escapeHtml(l.text_value || String(l.numeric_value || "Verified"))}</span><span>${new Date(l.completed_at).toLocaleString()}</span></div></div></div>`).join("")
        : `<div class="empty-state">Completed tasks and IRL proofs will archive here.</div>`);
  }

  container.querySelectorAll(".check-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const task = state.tasks.find(t => t.id === btn.dataset.id);
      if (task) handleCompleteTap(task);
    });
  });

  container.querySelectorAll(".task-main").forEach(el => {
    el.addEventListener("click", () => {
      const task = state.tasks.find(t => t.id === el.dataset.id);
      if (task) openScrutiny(task);
    });
  });
}

function taskCardHtml(t) {
  const locked = t.proof_type && t.proof_type !== "none";
  const tierLabel = t.is_rollover ? "rollover" : t.horizon_tier;
  const dueStr = t.due_at ? new Date(t.due_at).toLocaleDateString([], { month: "short", day: "numeric" }) : "";
  return `
    <div class="task-card ${t.is_rollover ? "rollover" : ""}">
      <button class="check-btn ${locked ? "locked" : ""}" data-id="${t.id}" title="${locked ? "Requires IRL Proof" : "Complete"}">${locked ? "•" : ""}</button>
      <div class="task-main" data-id="${t.id}">
        <div class="task-title">${escapeHtml(t.title)}</div>
        <div class="task-meta">
          <span class="pill ${tierLabel}">${tierLabel.replace("_", " ")}</span>
          <span class="pill">${t.task_type.replace("_", " ")}</span>
          ${locked ? `<span class="pill">${t.proof_type}</span>` : ""}
          ${dueStr ? `<span>Due ${dueStr}</span>` : ""}
        </div>
      </div>
    </div>
  `;
}

function handleCompleteTap(task) {
  if (task.proof_type && task.proof_type !== "none") {
    openProofModal(task);
  } else {
    completeTask(task, {});
  }
}

function completeTask(task, proofPayload) {
  const now = new Date().toISOString();
  if (task.proof_type !== "none") {
    state.logs.unshift({
      id: String(Date.now()),
      task_id: task.id,
      title: task.title,
      completed_at: now,
      proof_type: task.proof_type,
      ...proofPayload,
    });
  }
  if (task.task_type === "decay" && task.interval_days) {
    task.due_at = new Date(Date.now() + task.interval_days * 86400000).toISOString();
    task.snooze_count = 0;
    task.is_rollover = 0;
    task.last_completed_at = now;
  } else {
    task.status = "completed";
    task.is_rollover = 0;
    task.last_completed_at = now;
  }
  saveLocal();
  queueOrSend(`/api/tasks/${task.id}/complete`, "POST", proofPayload);
  render();
  showToast(task.task_type === "decay" ? "Cycle reset" : "Completed");
}

// Scrutiny Modal
function openScrutiny(t) {
  document.getElementById("edit-id").value = t.id;
  document.getElementById("edit-title").value = t.title;
  document.getElementById("edit-type").value = t.task_type;
  document.getElementById("edit-proof").value = t.proof_type;
  document.getElementById("edit-due").value = t.due_at ? t.due_at.slice(0, 16) : "";
  document.getElementById("edit-interval").value = t.interval_days || "";
  const cfg = JSON.parse(t.proof_config_json || "{}");
  document.getElementById("edit-proof-hint").value = cfg.hint || "";
  document.getElementById("edit-notes").value = t.notes || "";
  document.getElementById("scrutiny-modal").classList.remove("hidden");
}

document.getElementById("scrutiny-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const id = document.getElementById("edit-id").value;
  const task = state.tasks.find(t => t.id === id);
  if (!task) return;
  task.title = document.getElementById("edit-title").value.trim();
  task.task_type = document.getElementById("edit-type").value;
  task.proof_type = document.getElementById("edit-proof").value;
  const dueVal = document.getElementById("edit-due").value;
  task.due_at = dueVal ? new Date(dueVal).toISOString() : null;
  const intVal = document.getElementById("edit-interval").value;
  task.interval_days = intVal ? Number(intVal) : null;
  task.proof_config_json = JSON.stringify({ hint: document.getElementById("edit-proof-hint").value.trim() });
  task.notes = document.getElementById("edit-notes").value.trim();
  task.updated_at = new Date().toISOString();

  saveLocal();
  queueOrSend(`/api/tasks/${id}`, "PATCH", {
    title: task.title,
    task_type: task.task_type,
    proof_type: task.proof_type,
    due_at: task.due_at,
    interval_days: task.interval_days,
    proof_config: { hint: document.getElementById("edit-proof-hint").value.trim() },
    notes: task.notes,
  });
  document.getElementById("scrutiny-modal").classList.add("hidden");
  render();
  showToast("Task updated");
});

document.getElementById("btn-delete-task").addEventListener("click", () => {
  const id = document.getElementById("edit-id").value;
  state.tasks = state.tasks.filter(t => t.id !== id);
  saveLocal();
  queueOrSend(`/api/tasks/${id}`, "DELETE", {});
  document.getElementById("scrutiny-modal").classList.add("hidden");
  render();
  showToast("Deleted");
});

// IRL Proof Modal
function openProofModal(task) {
  document.getElementById("proof-task-id").value = task.id;
  document.getElementById("proof-title").textContent = task.title;
  const cfg = JSON.parse(task.proof_config_json || "{}");
  document.getElementById("proof-desc").textContent = cfg.hint || `IRL verification (${task.proof_type}) required to clear.`;
  const fields = document.getElementById("proof-fields");

  if (task.proof_type === "data") {
    fields.innerHTML = `<label>Value / Reading <input type="number" step="any" id="pf-num" required /></label>
                        <label>Note (optional) <input type="text" id="pf-text" /></label>`;
  } else if (task.proof_type === "note") {
    fields.innerHTML = `<label>Outcome Note (min 8 chars) <input type="text" id="pf-text" minlength="8" required /></label>`;
  } else if (task.proof_type === "photo") {
    fields.innerHTML = `<label>Live Camera Capture <input type="file" accept="image/*" capture="environment" id="pf-file" required /></label>`;
  } else if (task.proof_type === "scan") {
    fields.innerHTML = isAndroid
      ? `<button type="button" class="btn-ghost" onclick="window.AndroidBridge.startScanner('${task.id}', 'qr')">Launch QR / NFC Scanner</button><label>Scanned Code <input type="text" id="pf-text" required /></label>`
      : `<label>Tag / Barcode Value <input type="text" id="pf-text" required /></label>`;
  } else if (task.proof_type === "geo") {
    fields.innerHTML = `<label>Location Check <input type="text" id="pf-text" value="Current GPS verified" readonly /></label>`;
  }
  document.getElementById("proof-modal").classList.remove("hidden");
}

document.getElementById("proof-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const id = document.getElementById("proof-task-id").value;
  const task = state.tasks.find(t => t.id === id);
  if (!task) return;
  const payload = {
    text_value: document.getElementById("pf-text")?.value?.trim() || "Verified",
    numeric_value: document.getElementById("pf-num")?.value ? Number(document.getElementById("pf-num").value) : null,
  };
  document.getElementById("proof-modal").classList.add("hidden");
  completeTask(task, payload);
});

// Settings
document.getElementById("btn-settings").addEventListener("click", () => {
  document.getElementById("cfg-api-url").value = state.cfg.apiUrl || "";
  document.getElementById("cfg-token").value = state.cfg.token || "";
  document.getElementById("cfg-quiet-start").value = state.cfg.quietStart || "23:00";
  document.getElementById("cfg-quiet-end").value = state.cfg.quietEnd || "07:00";
  document.getElementById("cfg-chore-time").value = state.cfg.choreTime || "20:30";
  document.getElementById("cfg-snooze-hrs").value = state.cfg.snoozeHrs || 4;
  document.getElementById("settings-modal").classList.remove("hidden");
});

document.getElementById("settings-form").addEventListener("submit", (e) => {
  e.preventDefault();
  state.cfg = {
    apiUrl: document.getElementById("cfg-api-url").value.trim(),
    token: document.getElementById("cfg-token").value.trim(),
    quietStart: document.getElementById("cfg-quiet-start").value,
    quietEnd: document.getElementById("cfg-quiet-end").value,
    choreTime: document.getElementById("cfg-chore-time").value,
    snoozeHrs: Number(document.getElementById("cfg-snooze-hrs").value || 4),
  };
  saveLocal();
  document.getElementById("settings-modal").classList.add("hidden");
  syncWithCloud();
  showToast("Settings saved");
});

document.querySelectorAll("[data-test-ch]").forEach(btn => {
  btn.addEventListener("click", () => {
    if (isAndroid) window.AndroidBridge.testNotification(btn.dataset.testCh);
  });
});

document.querySelectorAll("[data-close]").forEach(btn => {
  btn.addEventListener("click", () => document.getElementById(btn.dataset.close).classList.add("hidden"));
});

// Android Bridge Callbacks
window.onAndroidQuickAdd = (title) => {
  document.getElementById("quick-add-input").value = title;
  document.getElementById("quick-add-form").dispatchEvent(new Event("submit"));
};

window.onScanResult = (code) => {
  const el = document.getElementById("pf-text");
  if (el) el.value = code;
};

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}
