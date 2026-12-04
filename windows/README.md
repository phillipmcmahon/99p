# 99passwords for Windows

A tray app for supported editions of Windows 11 and Windows 10 LTSC or
Enterprise, on x64 and ARM64. See Microsoft's [.NET 10 platform support
table](https://learn.microsoft.com/en-us/dotnet/core/install/windows#supported-versions).
It uses the same Rust core as the macOS menu bar app through the same C ABI
(`crates/ffi/include/p99.h`, built as `p99_ffi.dll`), the YubiKey reached
through WinSCard (`crates/pcsc`), and the Chrome extension talking to it
through `99p-bridge.exe` over a named pipe.

| Path | What |
|---|---|
| `VaultKit/` | C# wrapper over the C ABI (`Native.cs` P/Invokes, `Vault.cs`), and the app side of the browser bridge: `Bridge/BridgeServer.cs` (named pipe server), `Bridge/Messages.cs` (SPEC §12.2), `Bridge/NativeHost.cs` (Chrome/Edge native messaging registration) |
| `App/` | The tray app (WPF, plus WinForms for the notification-area icon): `App.cs` (tray, single instance, bridge handler), `AppModel.cs` (state, a port of the Swift `AppModel`), `PanelWindow.cs`, `Views.cs`, `EditViews.cs` |
| `Tests/` | Console test runner (no NuGet): the C ABI over mock YubiKeys, bridge messages, the pipe server end to end through the real `99p-bridge.exe`, and the native host registration |
| `build.ps1` | Builds a self-contained app folder (and optionally a zip) for `x64` or `arm64` |

## Build and run

You need Rust (stable, MSVC toolchain), the Visual Studio 2022 Build Tools
with the C++ workload (x64 and ARM64 tools) and the .NET 10 SDK.

```powershell
windows\build.ps1                 # this machine's architecture
windows\build.ps1 -Arch x64       # or -Arch arm64; cross-builds work both ways
windows\build.ps1 -Arch arm64 -Zip
windows\build\99passwords-arm64\99passwords.exe
```

The output folder holds `99passwords.exe` with the .NET 10 runtime,
`p99_ffi.dll`, `99p-bridge.exe` and `extension\` for Chrome's "Load unpacked".
Unzip it and run it as a regular user. Runtime security fixes reach this
self-contained build through updated 99passwords packages.

Tests:

```powershell
scripts\check.ps1                 # Rust workspace, dependency policy, C# tests, extension unit tests
cargo test -p p99-pcsc -- --ignored   # with a YubiKey plugged in (read-only)
```

For UI work, a debug build can run on in-memory YubiKeys (the core's
`MockYubiKey`, never in a release build): `cargo rustc -p p99-ffi --crate-type cdylib`,
`dotnet build windows\App`, then set `P99_MOCK=1` before starting
`windows\App\bin\Debug\net10.0-windows\99passwords.exe`. Demo passphrase:
"correct horse battery staple". Adding `P99_SNAPSHOT=<folder>` walks through
the screens, saves each as a PNG and quits.

## How it maps to the macOS app

| macOS | Windows |
|---|---|
| Menu bar item and floating panel | Notification-area icon and a borderless panel above it; it hides when it loses focus. Right-click the icon for Open, Lock, Quit |
| PCSC.framework | WinSCard (`winscard.dll`), same `p99-pcsc` API |
| Unix socket `~/Library/Application Support/99Passwords/bridge.sock`, peer uid check | Named pipe `\\.\pipe\99passwords-bridge-<user>`: the pipe's ACL admits only the current user, the app checks the client's user SID, and the bridge checks the server's (SPEC §12.1) |
| Native host manifest in `~/Library/Application Support/Google/Chrome/NativeMessagingHosts` | `%LOCALAPPDATA%\99Passwords\app.99passwords.bridge.json`, registered under `HKCU\Software\Google\Chrome\NativeMessagingHosts` and `HKCU\Software\Microsoft\Edge\NativeMessagingHosts`. The app rewrites both at launch |
| Firefox native host manifest in `~/Library/Application Support/Mozilla/NativeMessagingHosts` | Firefox native host manifest in `%LOCALAPPDATA%\99Passwords\firefox\app.99passwords.bridge.json`, registered under `HKCU\Software\Mozilla\NativeMessagingHosts` at launch |
| `open -b app.99passwords` from the bridge | The bridge starts `99passwords.exe --background` from its own folder |
| Locks on sleep, screen lock, session switch | Locks on suspend, workstation lock and remote/console disconnect |
| Clipboard cleared after 30 s | Same, and copied secrets are marked to stay out of clipboard history and cloud clipboard |
| Favicon cache `~/Library/Caches/app.99passwords/favicons` | `%LOCALAPPDATA%\99Passwords\favicons` (same encryption, SPEC §10) |
| `UserDefaults` | `%LOCALAPPDATA%\99Passwords\settings.json` (auto-lock, generator options, extra extension ids; no vault data) |
| mlock | VirtualLock |

The app is not code-signed yet, so SmartScreen warns on first run (More info,
Run anyway).

## Browser and vault upgrades

- Rebuild the tray app and reload the unpacked Chrome or Edge extension
  from the same checkout. Refresh open login pages. In **Website**, save
  the exact hostname for port 443 or the full HTTPS origin for another
  port. Add aliases separately. See the [extension guide](../extension/README.md).
- Firefox 153 or later: launch the tray app to register the Firefox native
  host. Load the release XPI using the
  [Firefox instructions](../extension/README.md#firefox).
- If the vault changed on the YubiKey after you unlocked it, the app
  rejects the write. Lock and unlock the key before retrying.
- New vaults use Argon2id. Existing vaults keep their original derivation.
  To migrate, use **Settings → Save a backup file** with a recovery key,
  provision a fresh dedicated YubiKey, then use **Restore a backup file**
  with the old passphrase and the backup's recovery key. The destination
  vault must have room for the import. See the [v0.1.5 release notes](../docs/releases/v0.1.5.md)
  and the [backup procedure](../docs/SPEC.md#131-99p-encrypted).

## Vault storage

Choose **A/B** or **Single bank** on the **Create your vault** screen, or
unlock an existing vault and open **Settings → Vault storage**. Select the
new mode and confirm the change to write it to the YubiKey.

A/B is the default. It allows recovery from an interrupted save and holds
up to 23 KiB of ciphertext. Single bank holds up to 47 KiB, subject to
available key storage. An interrupted single-bank save can make the vault
unreadable. Save an encrypted backup before changing modes and keep the
YubiKey connected until the operation finishes. A vault that exceeds the
A/B layout stays in single-bank mode if you request A/B.

## Import Bitwarden logins

In Bitwarden, export as **.json**, or choose **.json (Encrypted)** and
**Password protected**. Unlock 99passwords, open **Settings → Import
Bitwarden JSON**, choose the file, and enter the export password if it
is encrypted. Leave the password blank for plain JSON.

The import reports skipped items. Re-importing a login with the same
Bitwarden item ID updates the matching 99passwords entry. Review the
[supported fields and export types](../docs/SPEC.md#133-bitwarden-login-json-import-only).
