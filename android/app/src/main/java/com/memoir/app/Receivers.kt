package com.memoir.app

import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.RemoteInput

class AlarmFireReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val taskId = intent.getStringExtra("task_id") ?: return
        val title = intent.getStringExtra("title") ?: "Memoir"
        val channelId = intent.getStringExtra("channel_id") ?: "attention"
        val subtitle = intent.getStringExtra("subtitle")
        NotificationHelper.showNotification(context, taskId, title, channelId, subtitle)
    }
}

class SnoozeDismissReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val taskId = intent.getStringExtra("task_id") ?: return
        val title = intent.getStringExtra("title") ?: "Memoir"
        val channelId = intent.getStringExtra("channel_id") ?: return

        val prefs = context.getSharedPreferences("memoir_snoozes", Context.MODE_PRIVATE)
        val count = prefs.getInt(taskId, 0) + 1

        when (channelId) {
            "attention" -> {
                prefs.edit().putInt(taskId, count).apply()
                val nextChannel = if (count >= 3) "final_call" else "attention"
                val sub = if (count == 2) "Last snooze — next moves to Final Call" else null
                val delayMs = 4L * 60 * 60 * 1000 // 4 hours
                AlarmScheduler.scheduleExact(context, taskId, title, nextChannel, System.currentTimeMillis() + delayMs, sub)
            }
            "final_call" -> {
                val delayMs = 30L * 60 * 1000 // 30m grace re-post
                AlarmScheduler.scheduleExact(context, taskId, title, "final_call", System.currentTimeMillis() + delayMs, "IRL verification required")
            }
            "urgent", "rollover", "completion_check" -> {
                val delayMs = 15L * 60 * 1000 // 15m grace re-post
                AlarmScheduler.scheduleExact(context, taskId, title, channelId, System.currentTimeMillis() + delayMs, "Action required")
            }
        }
    }
}

class CompletionActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val taskId = intent.getStringExtra("task_id") ?: return
        val notifId = intent.getIntExtra("notif_id", taskId.hashCode())
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.cancel(notifId)

        if (intent.action == "MEMOIR_YES") {
            val launch = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                putExtra("verify_task", taskId)
            }
            context.startActivity(launch)
        } else if (intent.action == "MEMOIR_NO") {
            // Promote to tomorrow morning Roll Over (8:00 AM)
            val cal = java.util.Calendar.getInstance().apply {
                add(java.util.Calendar.DAY_OF_YEAR, 1)
                set(java.util.Calendar.HOUR_OF_DAY, 8)
                set(java.util.Calendar.MINUTE, 0)
            }
            AlarmScheduler.scheduleExact(context, taskId, "Roll Over Task", "rollover", cal.timeInMillis, "Unfinished yesterday — urgent today")
        }
    }
}

class EverydayChoreReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val bundle = RemoteInput.getResultsFromIntent(intent) ?: return
        val text = bundle.getCharSequence(NotificationHelper.KEY_CHORE_TEXT)?.toString()?.trim() ?: return
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.cancel("everyday_chore".hashCode())

        val launch = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra("quick_add_text", text)
        }
        context.startActivity(launch)
    }
}

class BootCompletedReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED) {
            NotificationHelper.ensureChannels(context)
            AlarmScheduler.rescheduleAll(context)
        }
    }
}
