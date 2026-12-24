import ExpoModulesCore

/// iOS isn't built yet (Android first). These keep the JS side working when
/// it is: no server and no incoming files until they're written for iOS.
public class MarginNativeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MarginNative")
    Events("request", "incomingFiles")

    Function("startServer") { (_: String, _: String, _: Int) -> Int in
      throw Exception(name: "ERR_UNSUPPORTED", description: "The local server isn't built for iOS yet.")
    }
    Function("stopServer") { (_: String) in }
    Function("takeBody") { (_: String) -> Data in Data() }
    Function("respond") { (_: String, _: Int, _: [String: String], _: Data?, _: String?) in }
    Function("lanAddresses") { () -> [String] in [] }
    Function("deviceName") { () -> String in UIDevice.current.name }
    Function("takeIncomingFiles") { () -> [[String: Any]] in [] }
    AsyncFunction("copyUri") { (_: String, _: String) -> Int in 0 }
  }
}
