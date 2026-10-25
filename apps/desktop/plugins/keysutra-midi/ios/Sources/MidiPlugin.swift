import CoreMIDI
import Foundation
import Tauri
import UIKit
import WebKit

/// MIDI input for KeySutra on iPad / iPhone (plan X2), through CoreMIDI: every source the system
/// has — USB keyboards (USB-C or the camera adapter), Bluetooth LE MIDI (paired in a MIDI app or
/// Settings), network sessions — is connected at `start` and again whenever the MIDI setup
/// changes. The bytes go to the page as the event `message` {id, data} as CoreMIDI delivers them;
/// the page splits them into messages (the same framer as on Android). `ports` tells the page when
/// the inputs change.
class MidiPlugin: Plugin {
  private var client = MIDIClientRef()
  private var inPort = MIDIPortRef()
  private var sources: [(endpoint: MIDIEndpointRef, id: String, name: String)] = []
  private var started = false

  private func name(of endpoint: MIDIEndpointRef) -> String {
    var cf: Unmanaged<CFString>?
    if MIDIObjectGetStringProperty(endpoint, kMIDIPropertyDisplayName, &cf) == noErr, let s = cf?.takeRetainedValue() {
      return s as String
    }
    return "MIDI device"
  }

  private func portList() -> JSArray {
    return sources.map { ["id": $0.id, "name": $0.name] as JSObject }
  }

  /// (re)connect every source; ids are names, numbered when two share one (as on the desktop)
  private func connectAll() {
    for s in sources { MIDIPortDisconnectSource(inPort, s.endpoint) }
    sources = []
    var seen: [String: Int] = [:]
    for i in 0..<MIDIGetNumberOfSources() {
      let ep = MIDIGetSource(i)
      let n = name(of: ep)
      let k = (seen[n] ?? 0) + 1
      seen[n] = k
      let id = k == 1 ? n : "\(n) #\(k)"
      sources.append((ep, id, n))
      // the connection's refCon tells the read block which source the bytes came from
      MIDIPortConnectSource(inPort, ep, UnsafeMutableRawPointer(bitPattern: sources.count))
    }
  }

  @objc public func start(_ invoke: Invoke) {
    if !started {
      started = true
      MIDIClientCreateWithBlock("KeySutra" as CFString, &client) { [weak self] notification in
        guard let self = self else { return }
        if notification.pointee.messageID == .msgSetupChanged {
          DispatchQueue.main.async {
            self.connectAll()
            self.trigger("ports", data: ["ports": self.portList()])
          }
        }
      }
      // the MIDI 1.0 byte-stream input (MIDIInputPortCreateWithProtocol gives UMP instead)
      MIDIInputPortCreateWithBlock(client, "KeySutra input" as CFString, &inPort) { [weak self] list, srcRef in
        guard let self = self else { return }
        let index = Int(bitPattern: srcRef) - 1
        guard index >= 0, index < self.sources.count else { return }
        let id = self.sources[index].id
        for packet in list.unsafeSequence() {
          let bytes = Array(packet.bytes()) // UnsafePointer<MIDIPacket>.bytes() (iOS 14+)
          let data: JSArray = bytes.map { Int($0) }
          DispatchQueue.main.async { self.trigger("message", data: ["id": id, "data": data]) }
        }
      }
    }
    connectAll()
    invoke.resolve(["ports": portList()])
  }

  /// Bluetooth LE MIDI on iOS is paired by the system (Settings, or a MIDI app's Bluetooth panel);
  /// once paired it is an ordinary source, so there is nothing to open here.
  @objc public func openBluetooth(_ invoke: Invoke) {
    connectAll()
    invoke.resolve(["ports": portList()])
  }
}

extension MidiPlugin {
  /// iOS pairs Bluetooth MIDI itself: nothing to list
  @objc public func pairedDevices(_ invoke: Invoke) {
    invoke.resolve(["devices": [] as [Any]])
  }
}

@_cdecl("init_plugin_keysutra_midi")
func initPlugin() -> Plugin {
  return MidiPlugin()
}
