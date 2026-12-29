package cove.audio

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.util.Base64
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private class CoveAudioException(message: String) : CodedException("ERR_COVE_AUDIO", message, null)

class CoveAudioModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val lock = Any()
  private var session: AudioSessionController? = null
  private var capture: PcmCapture? = null
  private var player: PcmPlayer? = null

  override fun definition() = ModuleDefinition {
    Name("CoveAudio")

    Events("onFrame", "onPlaying", "onFocus", "onRoute", "onError", "onEndRequested")

    OnCreate {
      VoiceSessionService.onEndRequested = { sendEvent("onEndRequested", emptyMap<String, Any?>()) }
    }

    OnDestroy {
      VoiceSessionService.onEndRequested = null
      stopEverything()
    }

    /** Takes audio focus, switches to communication mode and shows the ongoing notification. */
    AsyncFunction("startSession") { title: String, body: String, speaker: Boolean ->
      synchronized(lock) {
        val controller = session ?: AudioSessionController(
          context,
          onFocus = { sendEvent("onFocus", mapOf("state" to it)) },
          onRoute = { sendEvent("onRoute", mapOf("route" to it)) }
        ).also { session = it }
        if (!controller.start(speaker)) {
          session = null
          throw CoveAudioException("Another call is using audio right now. Try again when it ends.")
        }
        if (hasMicPermission()) VoiceSessionService.start(context, title, body)
      }
    }

    AsyncFunction("stopSession") { stopEverything() }

    Function("setSpeaker") { speaker: Boolean ->
      synchronized(lock) { session?.setSpeaker(speaker) }
      Unit
    }

    AsyncFunction("startCapture") { sampleRate: Int, frameSamples: Int ->
      if (!hasMicPermission()) throw CoveAudioException("Microphone permission is needed to speak.")
      synchronized(lock) {
        if (capture != null) return@synchronized
        val next = PcmCapture(
          sampleRate,
          frameSamples,
          onFrame = { sendEvent("onFrame", mapOf("pcm" to Base64.encodeToString(it, Base64.NO_WRAP))) },
          onError = { sendEvent("onError", mapOf("message" to it)) }
        )
        try {
          next.start()
        } catch (e: IllegalStateException) {
          throw CoveAudioException(e.message ?: "The microphone could not be opened.")
        }
        capture = next
      }
    }

    AsyncFunction("stopCapture") {
      synchronized(lock) {
        capture?.stop()
        capture = null
      }
    }

    AsyncFunction("startPlayer") { sampleRate: Int ->
      synchronized(lock) {
        player?.stop()
        val next = PcmPlayer(sampleRate) { sendEvent("onPlaying", mapOf("playing" to it)) }
        try {
          next.start()
        } catch (e: IllegalStateException) {
          throw CoveAudioException(e.message ?: "The speaker could not be opened.")
        }
        player = next
      }
    }

    Function("enqueue") { pcm: ByteArray ->
      player?.enqueue(pcm)
      Unit
    }

    Function("flush") {
      player?.flush()
      Unit
    }

    AsyncFunction("stopPlayer") {
      synchronized(lock) {
        player?.stop()
        player = null
      }
    }
  }

  private fun hasMicPermission(): Boolean =
    context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

  private fun stopEverything() {
    synchronized(lock) {
      capture?.stop()
      capture = null
      player?.stop()
      player = null
      session?.stop()
      session = null
      appContext.reactContext?.let { VoiceSessionService.stop(it) }
    }
  }
}
