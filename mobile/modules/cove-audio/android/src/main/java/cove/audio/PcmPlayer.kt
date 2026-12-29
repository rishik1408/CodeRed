package cove.audio

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Process
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.ArrayDeque
import kotlin.math.max

/**
 * Gapless streaming PCM16 player.
 *
 * The writer thread feeds the track continuously and writes silence between replies. That keeps the
 * track running, so a short reply starts at once instead of waiting for the track's start threshold.
 */
internal class PcmPlayer(
  private val sampleRate: Int,
  private val onPlayingChanged: (Boolean) -> Unit
) {
  private val lock = Object()
  private val queue = ArrayDeque<ShortArray>()
  private var headOffset = 0
  private var flushRequested = false
  @Volatile private var running = false
  private var playing = false
  private var thread: Thread? = null

  fun start() {
    if (running) return
    val minBytes = AudioTrack.getMinBufferSize(
      sampleRate,
      AudioFormat.CHANNEL_OUT_MONO,
      AudioFormat.ENCODING_PCM_16BIT
    )
    if (minBytes <= 0) throw IllegalStateException("This device cannot play $sampleRate Hz audio.")
    val bufferBytes = max(minBytes, sampleRate * 2 * BUFFER_MS / 1000)
    val track = AudioTrack.Builder()
      .setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
          .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
          .build()
      )
      .setAudioFormat(
        AudioFormat.Builder()
          .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
          .setSampleRate(sampleRate)
          .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
          .build()
      )
      .setBufferSizeInBytes(bufferBytes)
      .setTransferMode(AudioTrack.MODE_STREAM)
      .build()
    if (track.state != AudioTrack.STATE_INITIALIZED) {
      track.release()
      throw IllegalStateException("The speaker could not be opened.")
    }
    track.play()
    running = true
    val latencyMs = bufferBytes / 2 * 1000 / sampleRate
    thread = Thread({ loop(track, latencyMs) }, "CovePcmPlayer").apply { start() }
  }

  fun enqueue(bytes: ByteArray) {
    if (!running || bytes.size < 2) return
    val samples = ShortArray(bytes.size / 2)
    ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(samples)
    synchronized(lock) { queue.addLast(samples) }
  }

  /** Drops everything queued and everything already handed to the audio hardware. */
  fun flush() {
    synchronized(lock) {
      queue.clear()
      headOffset = 0
      flushRequested = true
    }
  }

  private fun loop(track: AudioTrack, latencyMs: Int) {
    Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
    val slice = ShortArray(sampleRate * SLICE_MS / 1000)
    var silentMs = 0
    try {
      while (running) {
        var filled = 0
        var flushed = false
        synchronized(lock) {
          if (flushRequested) {
            flushRequested = false
            flushed = true
          }
          while (filled < slice.size) {
            val head = queue.peekFirst() ?: break
            val n = minOf(slice.size - filled, head.size - headOffset)
            System.arraycopy(head, headOffset, slice, filled, n)
            filled += n
            headOffset += n
            if (headOffset >= head.size) {
              queue.pollFirst()
              headOffset = 0
            }
          }
        }
        if (flushed) {
          track.pause()
          track.flush()
          track.play()
          if (filled == 0) setPlaying(false)
        }
        if (filled < slice.size) slice.fill(0, filled, slice.size)
        if (filled > 0) {
          silentMs = 0
          setPlaying(true)
        } else if (playing) {
          // Written silence is heard only after the buffered speech, so wait that long as well.
          silentMs += SLICE_MS
          if (silentMs >= IDLE_MS + latencyMs) setPlaying(false)
        }
        var written = 0
        while (running && written < slice.size) {
          val n = track.write(slice, written, slice.size - written)
          if (n <= 0) {
            if (n < 0) running = false
            break
          }
          written += n
        }
      }
    } finally {
      setPlaying(false)
      runCatching {
        track.pause()
        track.flush()
      }
      track.release()
    }
  }

  private fun setPlaying(value: Boolean) {
    if (playing == value) return
    playing = value
    onPlayingChanged(value)
  }

  fun stop() {
    running = false
    val t = thread
    thread = null
    synchronized(lock) { queue.clear() }
    if (t != null && t !== Thread.currentThread()) {
      runCatching { t.join(400) }
    }
  }

  private companion object {
    const val BUFFER_MS = 60
    const val SLICE_MS = 10
    const val IDLE_MS = 140
  }
}
