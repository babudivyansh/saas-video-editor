package expo.modules.uploadservice

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

/**
 * A foreground service that does nothing but exist while the app uploads.
 *
 * The upload itself stays in JavaScript (src/features/create/upload.ts sends
 * the S3 parts). Without this, Android freezes the app's process soon after
 * the person switches away and the upload stops until they come back. A
 * running foreground service, with its "Uploading…" notification, keeps the
 * process awake. Type dataSync: Android 15 stops it after 6 hours a day
 * (onTimeout), which is far longer than any upload.
 */
class UploadForegroundService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val notification = build(
      this,
      intent?.getStringExtra(EXTRA_TITLE) ?: "Uploading",
      intent?.getStringExtra(EXTRA_TEXT) ?: "",
      -1,
    )
    try {
      ServiceCompat.startForeground(
        this,
        NOTIFICATION_ID,
        notification,
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0,
      )
      running = true
    } catch (e: Exception) {
      // Not allowed right now (started from the background, or the daily
      // dataSync time is used up): the upload still runs while the app is open.
      stopSelf()
    }
    // If Android kills the app, the upload resumes from its saved parts the
    // next time the app opens; restarting an empty service would only show a
    // stale notification.
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    running = false
    super.onDestroy()
  }

  // Android 15+: the daily dataSync time is used up.
  override fun onTimeout(startId: Int, fgsType: Int) {
    stopSelf()
  }

  companion object {
    const val NOTIFICATION_ID = 4_217
    const val CHANNEL_ID = "uploads"
    const val EXTRA_TITLE = "title"
    const val EXTRA_TEXT = "text"

    /** Whether the service is up, so a progress update never re-posts the notification after it stopped. */
    @Volatile
    var running = false
      private set

    private fun ensureChannel(context: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val manager = context.getSystemService(NotificationManager::class.java) ?: return
      if (manager.getNotificationChannel(CHANNEL_ID) != null) return
      val channel = NotificationChannel(CHANNEL_ID, "Uploads", NotificationManager.IMPORTANCE_LOW).apply {
        description = "Shows while a video uploads, so it keeps going in the background"
        setShowBadge(false)
      }
      manager.createNotificationChannel(channel)
    }

    /** The ongoing notification; percent < 0 shows an indeterminate bar. */
    fun build(context: Context, title: String, text: String, percent: Int): Notification {
      ensureChannel(context)
      // expo-notifications' monochrome icon, else the launcher icon.
      val icon = context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
        .takeIf { it != 0 } ?: context.applicationInfo.icon
      val open = context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
        PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      }
      return NotificationCompat.Builder(context, CHANNEL_ID)
        .setSmallIcon(icon)
        .setColor(Color.parseColor("#00a968"))
        .setContentTitle(title)
        .setContentText(text)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setSilent(true)
        .setCategory(NotificationCompat.CATEGORY_PROGRESS)
        .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        .setProgress(100, percent.coerceIn(0, 100), percent < 0)
        .setContentIntent(open)
        .build()
    }
  }
}
