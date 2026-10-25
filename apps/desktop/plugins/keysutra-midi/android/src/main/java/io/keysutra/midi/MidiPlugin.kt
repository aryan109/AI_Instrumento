package io.keysutra.midi

import android.Manifest
import android.app.Activity
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.pm.PackageManager
import android.media.midi.MidiDevice
import android.media.midi.MidiDeviceInfo
import android.media.midi.MidiManager
import android.media.midi.MidiOutputPort
import android.media.midi.MidiReceiver
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import app.tauri.PermissionState
import app.tauri.annotation.Command
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class BluetoothArgs {
    lateinit var address: String
}

/**
 * MIDI input for KeySutra on Android (plan X2), through android.media.midi:
 *  - every MIDI device the system knows (USB keyboards, MIDI guitars, e-drum modules over USB-OTG)
 *    is opened at `start`, and devices plugged in later are opened as they arrive
 *  - a Bluetooth LE MIDI device is opened with `openBluetooth` (its address, from pairing)
 * The bytes go to the page as the event `message` {id, data} exactly as Android delivers them (a
 * byte stream: several messages, running status); the page splits them into messages (one
 * framer for Android and iOS, tested in apps/web). `ports` tells the page when inputs change.
 */
@TauriPlugin(
    permissions = [
        Permission(strings = [Manifest.permission.BLUETOOTH_CONNECT], alias = "bluetooth"),
    ],
)
class MidiPlugin(private val activity: Activity) : Plugin(activity) {
    private val main = Handler(Looper.getMainLooper())
    private var manager: MidiManager? = null
    private val devices = mutableMapOf<Int, MidiDevice>()
    private val ports = mutableMapOf<Int, MutableList<MidiOutputPort>>()
    private val names = mutableMapOf<Int, String>()
    private var watching = false

    private fun nameOf(info: MidiDeviceInfo): String {
        val p: Bundle = info.properties
        return p.getString(MidiDeviceInfo.PROPERTY_NAME)
            ?: listOfNotNull(p.getString(MidiDeviceInfo.PROPERTY_MANUFACTURER), p.getString(MidiDeviceInfo.PROPERTY_PRODUCT)).joinToString(" ").ifBlank { "MIDI device ${info.id}" }
    }

    /** ids the page sees: the device's name, numbered when two share it (as on the desktop) */
    private fun portList(): JSArray {
        val out = JSArray()
        for (id in devices.keys.sorted()) out.put(JSObject().put("id", portId(id)).put("name", names[id] ?: "MIDI device $id"))
        return out
    }

    private fun portId(deviceId: Int): String {
        val n = names[deviceId] ?: "MIDI device $deviceId"
        val same = devices.keys.sorted().filter { (names[it] ?: "") == n }
        val k = same.indexOf(deviceId) + 1
        return if (k <= 1) n else "$n #$k"
    }

    private fun emitPorts() = trigger("ports", JSObject().put("ports", portList()))

    private fun open(info: MidiDeviceInfo) {
        val m = manager ?: return
        if (devices.containsKey(info.id) || info.outputPortCount == 0) return
        m.openDevice(info, { device ->
            if (device == null) return@openDevice
            devices[info.id] = device
            names[info.id] = nameOf(info)
            attach(info.id, device, info.outputPortCount)
            emitPorts()
        }, main)
    }

    /** a device's *output* ports carry what it plays to us */
    private fun attach(deviceId: Int, device: MidiDevice, count: Int) {
        val list = mutableListOf<MidiOutputPort>()
        for (i in 0 until count) {
            val port = device.openOutputPort(i) ?: continue
            port.connect(object : MidiReceiver() {
                override fun onSend(msg: ByteArray, offset: Int, count: Int, timestamp: Long) {
                    val data = JSArray()
                    for (i in offset until offset + count) data.put(msg[i].toInt() and 0xff)
                    trigger("message", JSObject().put("id", portId(deviceId)).put("data", data))
                }
            })
            list.add(port)
        }
        ports[deviceId] = list
    }

    private fun close(deviceId: Int) {
        ports.remove(deviceId)?.forEach { runCatching { it.close() } }
        devices.remove(deviceId)?.let { runCatching { it.close() } }
        names.remove(deviceId)
    }

    @Command
    fun start(invoke: Invoke) {
        val m = activity.getSystemService(Context.MIDI_SERVICE) as? MidiManager
        if (m == null || !activity.packageManager.hasSystemFeature(PackageManager.FEATURE_MIDI)) {
            invoke.resolve(JSObject().put("ports", JSArray()))
            return
        }
        manager = m
        @Suppress("DEPRECATION")
        val known: Array<MidiDeviceInfo> = if (Build.VERSION.SDK_INT >= 33) m.getDevicesForTransport(MidiManager.TRANSPORT_MIDI_BYTE_STREAM).toTypedArray() else m.devices
        known.forEach { open(it) }
        if (!watching) {
            watching = true
            @Suppress("DEPRECATION")
            m.registerDeviceCallback(object : MidiManager.DeviceCallback() {
                override fun onDeviceAdded(info: MidiDeviceInfo) = open(info)
                override fun onDeviceRemoved(info: MidiDeviceInfo) {
                    close(info.id)
                    emitPorts()
                }
            }, main)
        }
        // devices open asynchronously: answer with what is open now, `ports` follows for the rest
        main.postDelayed({ emitPorts() }, 300)
        invoke.resolve(JSObject().put("ports", portList()))
    }

    /** the Bluetooth devices paired with this phone (name, address), to pick a MIDI one from;
     *  asks for the Bluetooth permission first on Android 12+ */
    @Command
    fun pairedDevices(invoke: Invoke) {
        if (Build.VERSION.SDK_INT >= 31 && getPermissionState("bluetooth") != PermissionState.GRANTED) {
            requestPermissionForAlias("bluetooth", invoke, "pairedDevicesAfterPermission")
            return
        }
        listPaired(invoke)
    }

    @PermissionCallback
    private fun pairedDevicesAfterPermission(invoke: Invoke) {
        if (getPermissionState("bluetooth") == PermissionState.GRANTED) listPaired(invoke)
        else invoke.reject("KeySutra needs the Nearby devices permission for Bluetooth MIDI")
    }

    @Suppress("MissingPermission")
    private fun listPaired(invoke: Invoke) {
        val bt = (activity.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
            ?: return invoke.reject("No Bluetooth on this device")
        val list = JSArray()
        for (d in bt.bondedDevices.orEmpty()) list.put(JSObject().put("name", d.name ?: d.address).put("address", d.address))
        invoke.resolve(JSObject().put("devices", list))
    }

    /** a paired Bluetooth LE MIDI device, by its address (Android lists BLE MIDI only once opened) */
    @Command
    fun openBluetooth(invoke: Invoke) {
        val args = invoke.parseArgs(BluetoothArgs::class.java)
        val m = manager ?: (activity.getSystemService(Context.MIDI_SERVICE) as? MidiManager)?.also { manager = it }
        val bt = (activity.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
        if (m == null || bt == null) return invoke.reject("No MIDI or Bluetooth on this device")
        if (Build.VERSION.SDK_INT >= 31 && activity.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
            return invoke.reject("Allow KeySutra to connect to Bluetooth devices first")
        }
        val device = runCatching { bt.getRemoteDevice(args.address) }.getOrNull() ?: return invoke.reject("Unknown Bluetooth address")
        m.openBluetoothDevice(device, { midi ->
            if (midi == null) {
                invoke.reject("Could not open that Bluetooth MIDI device")
                return@openBluetoothDevice
            }
            val info = midi.info
            devices[info.id] = midi
            names[info.id] = nameOf(info)
            attach(info.id, midi, info.outputPortCount)
            emitPorts()
            invoke.resolve(JSObject().put("ports", portList()))
        }, main)
    }
}
