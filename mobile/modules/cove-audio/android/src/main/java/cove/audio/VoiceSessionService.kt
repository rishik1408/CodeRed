package cove.audio

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager

/** Keeps the microphone and the connection alive while a voice session runs in the background. */
class VoiceSessionService : Service() {
  private var wakeLock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_END) {
      onEndRequested?.invoke()
      return START_NOT_STICKY
    }
    val notification = buildNotification(
      intent?.getStringExtra(EXTRA_TITLE) ?: "Cove voice session",
      intent?.getStringExtra(EXTRA_BODY) ?: "The microphone is on"
    )
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
    } catch (e: Exception) {
      // Android refuses this if the app is already in the background. The session still works on screen.
      stopSelf()
      return START_NOT_STICKY
    }
    if (wakeLock == null) {
      val power = getSystemService(Context.POWER_SERVICE) as PowerManager
      wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "cove:voice").apply {
        setReferenceCounted(false)
        acquire(MAX_SESSION_MS)
      }
    }
    return START_NOT_STICKY
  }

  private fun buildNotification(title: String, body: String): Notification {
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      getSystemService(NotificationManager::class.java).createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Voice sessions", NotificationManager.IMPORTANCE_LOW).apply {
          description = "Shown while you are talking to Asha or hospital staff"
          setShowBadge(false)
        }
      )
      Notification.Builder(this, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this)
    }
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 1, it, flags)
    }
    val end = PendingIntent.getService(
      this,
      2,
      Intent(this, VoiceSessionService::class.java).setAction(ACTION_END),
      flags
    )
    return builder
      .setSmallIcon(R.drawable.ic_cove_voice)
      .setColor(0xFF4C324B.toInt())
      .setContentTitle(title)
      .setContentText(body)
      .setContentIntent(open)
      .setOngoing(true)
      .setCategory(Notification.CATEGORY_CALL)
      .addAction(Notification.Action.Builder(null, "End", end).build())
      .build()
  }

  override fun onDestroy() {
    wakeLock?.let { if (it.isHeld) it.release() }
    wakeLock = null
    super.onDestroy()
  }

  companion object {
    private const val CHANNEL_ID = "cove_voice"
    private const val NOTIFICATION_ID = 4101
    private const val ACTION_END = "cove.audio.END"
    private const val EXTRA_TITLE = "title"
    private const val EXTRA_BODY = "body"
    private const val MAX_SESSION_MS = 60L * 60L * 1000L

    @Volatile internal var onEndRequested: (() -> Unit)? = null

    internal fun start(context: Context, title: String, body: String) {
      val intent = Intent(context, VoiceSessionService::class.java)
        .putExtra(EXTRA_TITLE, title)
        .putExtra(EXTRA_BODY, body)
      // Sessions start while the app is on screen, where startService is allowed. Unlike
      // startForegroundService it may be stopped again at once, for example on a quick double tap.
      // Not fatal: without the service the session simply pauses when the app is backgrounded.
      runCatching { context.startService(intent) }
    }

    internal fun stop(context: Context) {
      context.stopService(Intent(context, VoiceSessionService::class.java))
    }
  }
}
