package expo.modules.shareintake

import android.content.Context
import android.content.Intent
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import java.util.concurrent.ConcurrentLinkedQueue

/**
 * What another app shared to Clipiro (Android's share sheet). JS side:
 * src/features/share/shareIntent.tsx.
 *
 * Replaces expo-share-intent (2026-12-13), which on a real phone crashed the
 * app when a shared file couldn't be looked up, never delivered a shared
 * video, and copied it several times on the main thread. Here nothing is read
 * when the intent arrives; `take` reads it on a background thread, once, and
 * a failure is an answer, never a crash.
 */
class ShareIntakeModule : Module() {
  private val waiting = ConcurrentLinkedQueue<Intent>()

  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "React context is not available" }

  override fun definition() = ModuleDefinition {
    Name("ShareIntake")

    Events("onShared")

    // The app was already open.
    OnNewIntent { intent ->
      if (isShare(intent)) {
        intent.putExtra(TAKEN, true) // the activity keeps this intent: don't read it again as a cold start
        waiting.add(intent)
        sendEvent("onShared", emptyMap<String, Any>())
      }
    }

    /**
     * The next thing shared, or null. A video up to `maxBytes` is copied into
     * the app's cache first (the right to read the original ends with the
     * share, and an upload may resume much later). Runs off the main thread.
     */
    AsyncFunction("take") { maxBytes: Double ->
      val intent = waiting.poll() ?: openedWith()
      if (intent == null) null else read(intent, maxBytes.toLong())
    }
  }

  private fun isShare(intent: Intent?): Boolean = intent?.action == Intent.ACTION_SEND && intent.type != null

  /** The share that opened the app, once. */
  private fun openedWith(): Intent? {
    val activity = appContext.currentActivity ?: return null
    val intent = activity.intent
    if (!isShare(intent) || intent.getBooleanExtra(TAKEN, false)) return null
    intent.putExtra(TAKEN, true)
    // Android may rebuild the activity later with the same intent (the app was
    // killed in the background): same task, same share, already handled.
    val key = "${activity.taskId}|${stream(intent)}|${intent.getStringExtra(Intent.EXTRA_TEXT)?.hashCode()}"
    val prefs = context.getSharedPreferences("share-intake", Context.MODE_PRIVATE)
    if (prefs.getString("last", null) == key) return null
    prefs.edit().putString("last", key).apply()
    return intent
  }

  private fun stream(intent: Intent): Uri? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
    } else {
      @Suppress("DEPRECATION")
      intent.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri
    }

  private fun read(intent: Intent, maxBytes: Long): Map<String, Any?> {
    val uri = stream(intent)
    if (uri == null) {
      return mapOf(
        "type" to "text",
        "text" to intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString(),
        "title" to intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT)?.toString(),
      )
    }
    return try {
      readFile(uri, intent.type, maxBytes)
    } catch (e: Exception) {
      // The other app took back access, the file is gone, or the phone is full.
      mapOf("type" to "error", "reason" to if (e is NoSpace) "space" else "unreadable")
    }
  }

  private class NoSpace : Exception()

  private fun readFile(uri: Uri, intentType: String?, maxBytes: Long): Map<String, Any?> {
    val resolver = context.contentResolver
    val mime = resolver.getType(uri) ?: intentType ?: ""
    var name: String? = null
    var size = -1L
    try {
      resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
        if (c.moveToFirst()) {
          val n = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
          val s = c.getColumnIndex(OpenableColumns.SIZE)
          if (n >= 0 && !c.isNull(n)) name = c.getString(n)
          if (s >= 0 && !c.isNull(s)) size = c.getLong(s)
        }
      }
    } catch (e: Exception) {
      // Some apps don't answer this; the file itself may still open.
    }
    // A name only, never a path: the other app chose it.
    val fileName = File(name ?: uri.lastPathSegment ?: "video").name.ifBlank { "video" }
    val info = mutableMapOf<String, Any?>("type" to "file", "name" to fileName, "mimeType" to mime)

    // Not a video, or too big for any plan: say so without copying gigabytes.
    if (!mime.startsWith("video/") || size > maxBytes) {
      return info + mapOf("uri" to uri.toString(), "sizeBytes" to size.coerceAtLeast(0).toDouble())
    }

    val root = File(context.cacheDir, "share").apply { mkdirs() }
    val old = System.currentTimeMillis() - KEEP_MS
    root.listFiles()?.filter { it.lastModified() < old }?.forEach { it.deleteRecursively() }
    if (size > 0 && root.usableSpace < size + SPARE_BYTES) throw NoSpace()

    val dir = File(root, UUID.randomUUID().toString()).apply { mkdirs() }
    val copy = File(dir, fileName)
    try {
      val input = resolver.openInputStream(uri) ?: throw java.io.IOException("no stream")
      input.use { from -> FileOutputStream(copy).use { to -> from.copyTo(to, 1 shl 20) } }
    } catch (e: Exception) {
      dir.deleteRecursively()
      throw e
    }
    info["uri"] = Uri.fromFile(copy).toString()
    info["sizeBytes"] = copy.length().toDouble()

    val meta = MediaMetadataRetriever()
    try {
      meta.setDataSource(copy.path)
      fun num(key: Int) = meta.extractMetadata(key)?.toDoubleOrNull()
      val w = num(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)
      val h = num(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)
      val turned = num(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toInt().let { it == 90 || it == 270 }
      info["width"] = if (turned) h else w
      info["height"] = if (turned) w else h
      info["durationMs"] = num(MediaMetadataRetriever.METADATA_KEY_DURATION)
    } catch (e: Exception) {
      // Length and size are a bonus: the server reads them too.
    } finally {
      meta.release()
    }
    return info
  }

  companion object {
    private const val TAKEN = "com.clipiro.app.share.TAKEN"
    /** Copies an upload may still be resuming from. */
    private const val KEEP_MS = 3L * 24 * 3600 * 1000
    private const val SPARE_BYTES = 200L * 1024 * 1024
  }
}
