package cove.audio

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.AutomaticGainControl
import android.media.audiofx.NoiseSuppressor
import android.os.Process
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.max

/**
 * Captures 16 kHz mono PCM16 from the voice-communication source (so the platform echo canceller
 * removes Asha's own voice) and hands out fixed-size little-endian frames.
 */
internal class PcmCapture(
  private val sampleRate: Int,
  private val frameSamples: Int,
  private val onFrame: (ByteArray) -> Unit,
  private val onError: (String) -> Unit
) {
  @Volatile private var running = false
  private var thread: Thread? = null

  @SuppressLint("MissingPermission")
  fun start() {
    if (running) return
    val minBytes = AudioRecord.getMinBufferSize(
      sampleRate,
      AudioFormat.CHANNEL_IN_MONO,
      AudioFormat.ENCODING_PCM_16BIT
    )
    if (minBytes <= 0) throw IllegalStateException("This device cannot record 16 kHz audio.")

    val record = AudioRecord(
      MediaRecorder.AudioSource.VOICE_COMMUNICATION,
      sampleRate,
      AudioFormat.CHANNEL_IN_MONO,
      AudioFormat.ENCODING_PCM_16BIT,
      max(minBytes, frameSamples * 2 * 4)
    )
    if (record.state != AudioRecord.STATE_INITIALIZED) {
      record.release()
      throw IllegalStateException("The microphone could not be opened.")
    }
    try {
      record.startRecording()
    } catch (e: IllegalStateException) {
      record.release()
      throw IllegalStateException("The microphone is in use by another app.")
    }
    if (record.recordingState != AudioRecord.RECORDSTATE_RECORDING) {
      record.release()
      throw IllegalStateException("The microphone is in use by another app.")
    }

    running = true
    thread = Thread({ loop(record) }, "CovePcmCapture").apply { start() }
  }

  private fun loop(record: AudioRecord) {
    Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
    val session = record.audioSessionId
    val effects = listOfNotNull(
      runCatching { if (AcousticEchoCanceler.isAvailable()) AcousticEchoCanceler.create(session) else null }.getOrNull(),
      runCatching { if (NoiseSuppressor.isAvailable()) NoiseSuppressor.create(session) else null }.getOrNull(),
      runCatching { if (AutomaticGainControl.isAvailable()) AutomaticGainControl.create(session) else null }.getOrNull()
    )
    effects.forEach { effect -> runCatching { effect.enabled = true } }

    val samples = ShortArray(frameSamples)
    try {
      while (running) {
        var filled = 0
        while (running && filled < frameSamples) {
          val read = record.read(samples, filled, frameSamples - filled)
          if (read < 0) {
            if (running) onError("The microphone stopped unexpectedly (code $read).")
            running = false
            return
          }
          filled += read
        }
        if (!running) return
        val bytes = ByteArray(frameSamples * 2)
        ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().put(samples)
        onFrame(bytes)
      }
    } finally {
      effects.forEach { effect -> runCatching { effect.release() } }
      runCatching { record.stop() }
      record.release()
    }
  }

  fun stop() {
    running = false
    val t = thread
    thread = null
    if (t != null && t !== Thread.currentThread()) {
      runCatching { t.join(400) }
    }
  }
}
