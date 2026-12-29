package cove.audio

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper

/** Owns audio focus, communication mode and output routing for one voice session at a time. */
internal class AudioSessionController(
  context: Context,
  private val onFocus: (String) -> Unit,
  private val onRoute: (String) -> Unit
) {
  private val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val handler = Handler(Looper.getMainLooper())
  private var focusRequest: AudioFocusRequest? = null
  private var previousMode = AudioManager.MODE_NORMAL
  private var active = false
  private var speakerWanted = true

  private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
    when (change) {
      AudioManager.AUDIOFOCUS_GAIN -> onFocus("gained")
      AudioManager.AUDIOFOCUS_LOSS -> onFocus("lost")
      AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> onFocus("interrupted")
    }
  }

  private val deviceCallback = object : AudioDeviceCallback() {
    override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>) = applyRoute()
    override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>) = applyRoute()
  }

  fun start(speaker: Boolean): Boolean {
    speakerWanted = speaker
    if (active) {
      applyRoute()
      return true
    }
    if (!requestFocus()) return false
    previousMode = audioManager.mode
    audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
    active = true
    audioManager.registerAudioDeviceCallback(deviceCallback, handler)
    applyRoute()
    return true
  }

  private fun requestFocus(): Boolean {
    val result = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val attributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()
      val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
        .setAudioAttributes(attributes)
        .setOnAudioFocusChangeListener(focusListener, handler)
        .build()
      focusRequest = request
      audioManager.requestAudioFocus(request)
    } else {
      @Suppress("DEPRECATION")
      audioManager.requestAudioFocus(
        focusListener,
        AudioManager.STREAM_VOICE_CALL,
        AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE
      )
    }
    return result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
  }

  private fun abandonFocus() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      focusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
      focusRequest = null
    } else {
      @Suppress("DEPRECATION")
      audioManager.abandonAudioFocus(focusListener)
    }
  }

  fun setSpeaker(speaker: Boolean) {
    speakerWanted = speaker
    if (active) applyRoute()
  }

  fun stop() {
    if (!active) return
    active = false
    audioManager.unregisterAudioDeviceCallback(deviceCallback)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      audioManager.clearCommunicationDevice()
    } else {
      legacyBluetooth(false)
      @Suppress("DEPRECATION")
      audioManager.isSpeakerphoneOn = false
    }
    audioManager.mode = if (previousMode == AudioManager.MODE_IN_COMMUNICATION) {
      AudioManager.MODE_NORMAL
    } else {
      previousMode
    }
    abandonFocus()
  }

  /** A connected headset wins over the loudspeaker; otherwise use the speaker or the earpiece. */
  private fun applyRoute() {
    if (!active) return
    val route = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) routeModern() else routeLegacy()
    onRoute(route)
  }

  private fun routeModern(): String {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return "speaker"
    val devices = audioManager.availableCommunicationDevices
    val target = devices.firstOrNull { it.type in HEADSET_TYPES }
      ?: devices.firstOrNull {
        it.type == if (speakerWanted) {
          AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
        } else {
          AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
        }
      }
      ?: devices.firstOrNull()
      ?: return "speaker"
    if (audioManager.communicationDevice?.id != target.id) {
      runCatching { audioManager.setCommunicationDevice(target) }
    }
    return routeName(target.type)
  }

  @Suppress("DEPRECATION")
  private fun routeLegacy(): String {
    val outputs = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
    val headset = outputs.firstOrNull { it.type in HEADSET_TYPES }
    val bluetooth = headset?.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO
    legacyBluetooth(bluetooth)
    val speaker = headset == null && speakerWanted
    if (audioManager.isSpeakerphoneOn != speaker) audioManager.isSpeakerphoneOn = speaker
    return when {
      headset != null -> routeName(headset.type)
      speaker -> "speaker"
      else -> "earpiece"
    }
  }

  @Suppress("DEPRECATION")
  private fun legacyBluetooth(on: Boolean) {
    if (audioManager.isBluetoothScoOn == on) return
    runCatching {
      if (on) audioManager.startBluetoothSco() else audioManager.stopBluetoothSco()
      audioManager.isBluetoothScoOn = on
    }
  }

  private fun routeName(type: Int): String = when (type) {
    AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "speaker"
    AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> "earpiece"
    AudioDeviceInfo.TYPE_BLUETOOTH_SCO, TYPE_BLE_HEADSET -> "bluetooth"
    else -> "headset"
  }

  private companion object {
    /** AudioDeviceInfo.TYPE_BLE_HEADSET, which needs API 31 to reference by name. */
    const val TYPE_BLE_HEADSET = 26
    val HEADSET_TYPES = setOf(
      AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
      TYPE_BLE_HEADSET,
      AudioDeviceInfo.TYPE_WIRED_HEADSET,
      AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
      AudioDeviceInfo.TYPE_USB_HEADSET
    )
  }
}
