package com.memoir.app

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import org.json.JSONArray
import java.time.Instant

object AlarmScheduler {

    private const val PREFS = "memoir_alarms"
    private const val KEY_JSON = "tasks_json"

    fun syncFromWeb(ctx: Context, tasksJson: String) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_JSON, tasksJson).apply()
        rescheduleAll(ctx)
    }

    fun rescheduleAll(ctx: Context) {
        val raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_JSON, "[]") ?: "[]"
        val arr = JSONArray(raw)
        for (i in 0 until arr.length()) {
            val obj = arr.getJSONObject(i)
            val id = obj.getString("id")
            val title = obj.getString("title")
            val channel = obj.optString("horizon_tier", "throughout")
            val dueAt = obj.optString("due_at", "")
            if (dueAt.isNotEmpty() && dueAt != "null") {
                try {
                    val triggerAt = Instant.parse(dueAt).toEpochMilli()
                    if (triggerAt > System.currentTimeMillis()) {
                        scheduleExact(ctx, id, title, channel, triggerAt)
                    }
                } catch (_: Exception) {}
            }
        }
    }

    fun scheduleExact(ctx: Context, taskId: String, title: String, channelId: String, triggerAtMs: Long, subtitle: String? = null) {
        val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val intent = Intent(ctx, AlarmFireReceiver::class.java).apply {
            putExtra("task_id", taskId)
            putExtra("title", title)
            putExtra("channel_id", channelId)
            if (subtitle != null) putExtra("subtitle", subtitle)
        }
        val pi = PendingIntent.getBroadcast(
            ctx,
            taskId.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
    }
}
