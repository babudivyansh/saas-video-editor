package expo.modules.uploadservice

import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** JS side: src/lib/backgroundUpload.ts. */
class UploadServiceModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "React context is not available" }

  override fun definition() = ModuleDefinition {
    Name("UploadService")

    /** Starts the service; false when Android refuses (the upload then only runs while the app is open). */
    Function("start") { title: String, text: String ->
      val intent = Intent(context, UploadForegroundService::class.java)
        .putExtra(UploadForegroundService.EXTRA_TITLE, title)
        .putExtra(UploadForegroundService.EXTRA_TEXT, text)
      try {
        ContextCompat.startForegroundService(context, intent)
        true
      } catch (e: Exception) {
        false
      }
    }

    /** Updates the notification in place (no new service start, so it's safe from the background). */
    Function("update") { title: String, text: String, percent: Int ->
      if (UploadForegroundService.running) {
        try {
          NotificationManagerCompat.from(context)
            .notify(UploadForegroundService.NOTIFICATION_ID, UploadForegroundService.build(context, title, text, percent))
        } catch (e: SecurityException) {
          // Notifications are off: the service still runs, just without updates.
        }
      }
    }

    Function("stop") {
      context.stopService(Intent(context, UploadForegroundService::class.java))
      NotificationManagerCompat.from(context).cancel(UploadForegroundService.NOTIFICATION_ID)
    }
  }
}
