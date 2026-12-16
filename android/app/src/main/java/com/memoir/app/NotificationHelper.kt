package com.memoir.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.media.AudioAttributes
import android.net.Uri
import androidx.core.app.NotificationCompat
import androidx.core.app.RemoteInput

object NotificationHelper {

    const val KEY_CHORE_TEXT = "key_chore_text"

    data class ChannelSpec(
        val id: String,
        val name: String,
        val importance: Int,
        val colorHex: String,
        val rawSound: String?,
        val vibe: LongArray?
    )

    val channels = listOf(
        ChannelSpec("gentle_reminder", "Gentle Reminder", NotificationManager.IMPORTANCE_LOW, "#8E9AAF", null, null),
        ChannelSpec("take_a_note", "Take a Note", NotificationManager.IMPORTANCE_LOW, "#5C7C99", null, null),
        ChannelSpec("attention", "Attention", NotificationManager.IMPORTANCE_DEFAULT, "#C98A3C", "chime_attention", longArrayOf(0, 35)),
        ChannelSpec("final_call", "Final Call", NotificationManager.IMPORTANCE_HIGH, "#D97757", "chime_final_call", longArrayOf(0, 45, 90, 45)),
        ChannelSpec("urgent", "Urgent", NotificationManager.IMPORTANCE_HIGH, "#B84A42", "chime_urgent", longArrayOf(0, 70, 100, 70, 100, 110)),
        ChannelSpec("routine_check", "Routine Check", NotificationManager.IMPORTANCE_DEFAULT, "#5A8F7B", "chime_routine", longArrayOf(0, 30, 70, 30)),
        ChannelSpec("everyday_chore", "Everyday Chore", NotificationManager.IMPORTANCE_DEFAULT, "#646E96", "chime_chore", longArrayOf(0, 50)),
        ChannelSpec("current_task", "Current Task", NotificationManager.IMPORTANCE_DEFAULT, "#D48A45", "chime_current", longArrayOf(0, 40)),
        ChannelSpec("throughout", "Throughout Today", NotificationManager.IMPORTANCE_LOW, "#5E8B8A", null, null),
        ChannelSpec("completion_check", "Completion Check", NotificationManager.IMPORTANCE_HIGH, "#2D3748", "chime_completion", longArrayOf(0, 40, 80, 40)),
        ChannelSpec("rollover", "Roll Over Task", NotificationManager.IMPORTANCE_HIGH, "#B84A42", "chime_urgent", longArrayOf(0, 70, 100, 70, 100, 110)),
        ChannelSpec("morning_brief", "Morning Brief", NotificationManager.IMPORTANCE_LOW, "#8C7E6D", null, null),
        ChannelSpec("drift_cue", "Drift & Context Cue", NotificationManager.IMPORTANCE_DEFAULT, "#6F8764", "chime_drift", longArrayOf(0, 25))
    )

    fun ensureChannels(ctx: Context) {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val audioAttrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()

        for (spec in channels) {
            val ch = NotificationChannel(spec.id, spec.name, spec.importance).apply {
                lightColor = Color.parseColor(spec.colorHex)
                enableLights(true)
                if (spec.rawSound != null) {
                    val uri = Uri.parse("${ContentResolver.SCHEME_ANDROID_RESOURCE}://${ctx.packageName}/raw/${spec.rawSound}")
                    setSound(uri, audioAttrs)
                } else {
                    setSound(null, null)
                }
                if (spec.vibe != null) {
                    enableVibration(true)
                    vibrationPattern = spec.vibe
                } else {
                    enableVibration(false)
                }
            }
            nm.createNotificationChannel(ch)
        }
    }

    fun showNotification(ctx: Context, taskId: String, title: String, channelId: String, subtitle: String? = null) {
        ensureChannels(ctx)
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val spec = channels.find { it.id == channelId } ?: channels[2]
        val notifId = taskId.hashCode()

        val openIntent = Intent(ctx, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra("verify_task", taskId)
        }
        val openPi = PendingIntent.getActivity(ctx, notifId, openIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

        val dismissIntent = Intent(ctx, SnoozeDismissReceiver::class.java).apply {
            putExtra("task_id", taskId)
            putExtra("title", title)
            putExtra("channel_id", channelId)
        }
        val dismissPi = PendingIntent.getBroadcast(ctx, notifId + 1, dismissIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

        val builder = NotificationCompat.Builder(ctx, spec.id)
            .setSmallIcon(R.drawable.ic_notif_memoir)
            .setColor(Color.parseColor(spec.colorHex))
            .setContentTitle(title)
            .setContentText(subtitle ?: spec.name)
            .setContentIntent(openPi)
            .setDeleteIntent(dismissPi)
            .setAutoCancel(channelId != "completion_check")

        if (channelId == "completion_check") {
            builder.setOngoing(true)
            val yesIntent = Intent(ctx, CompletionActionReceiver::class.java).apply {
                action = "MEMOIR_YES"
                putExtra("task_id", taskId)
                putExtra("notif_id", notifId)
            }
            val noIntent = Intent(ctx, CompletionActionReceiver::class.java).apply {
                action = "MEMOIR_NO"
                putExtra("task_id", taskId)
                putExtra("notif_id", notifId)
            }
            val yesPi = PendingIntent.getBroadcast(ctx, notifId + 2, yesIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            val noPi = PendingIntent.getBroadcast(ctx, notifId + 3, noIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            builder.addAction(0, "Yes", yesPi)
            builder.addAction(0, "No (Roll Over)", noPi)
        }

        if (channelId == "everyday_chore") {
            val remoteInput = RemoteInput.Builder(KEY_CHORE_TEXT).setLabel("Add today's tasks...").build()
            val replyIntent = Intent(ctx, EverydayChoreReceiver::class.java)
            val replyPi = PendingIntent.getBroadcast(ctx, 9001, replyIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE)
            val action = NotificationCompat.Action.Builder(0, "Quick Add", replyPi)
                .addRemoteInput(remoteInput)
                .build()
            builder.addAction(action)
        }

        nm.notify(notifId, builder.build())
    }
}
