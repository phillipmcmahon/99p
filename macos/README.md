# 99passwords menu bar app

SwiftUI + AppKit, linked to the Rust core through `crates/ffi/` (C ABI, `p99.h`).
Build with stable Rust (including Cargo) and the Xcode Command Line Tools.

```sh
macos/build-app.sh                 # builds "macos/build/99passwords.app"
open macos/build/99passwords.app
```

To build the Apple silicon app from an Intel Mac, run
`macos/build-app.sh arm64` with Rustup installed. The build checks the target
architecture of the app and native bridge before packaging them.

- Click the 99passwords icon in the menu bar to open the panel; right-click for Lock and Quit.
  The footer shows when the vault was last changed and how full the key is.
- With a YubiKey 5 plugged in, "Set up this YubiKey" then "Create vault" provisions it (slot 0x82, new
  PIN and PIV management key: use a key whose PIV application you don't need).
- Chrome: load `extension/` unpacked. The app writes the native host manifest at
  launch and the bridge lives in `Contents/MacOS/99p-bridge`. Reload the
  extension from the same checkout as the app and refresh open login pages.
  Press Cmd+Shift+L on an HTTPS login page. In **Website**, save the exact
  hostname for port 443 or the full HTTPS origin for another port.
  See the [extension guide](../extension/README.md).
- Firefox 153 or later: launch the app to register the Firefox native
  host. Load the release XPI using the
  [Firefox instructions](../extension/README.md#firefox).
- The gear in the footer opens **Settings**: auto-lock, **Clone my YubiKey**
  (clone the vault to an empty second YubiKey, sync one that is behind),
  encrypted `.99p` backup files with an optional recovery key, and plaintext
  CSV/JSON import and export (written 0600 behind a warning).
- Every multi-APDU operation (unlock, save, clone, sync, import) runs in one
  PC/SC transaction per card. If the card's committed bank changed since
  unlock, a write fails. Lock and unlock the key before retrying.
- Locks on: the lock button, idle time (5 min by default, set in Settings),
  sleep, screen lock, and YubiKey removal.
  Copied secrets are marked concealed and cleared after 30 s.
- Tests of the Swift wrapper and the bridge server: `cargo build -p p99-ffi --release && scripts/swift-tests.sh`.

The macOS CI job runs the Swift tests on a hosted Intel runner and
cross-builds the Apple silicon app. The Release workflow also defaults to
Intel. To build an existing tag with the current workflow, run **Release**
from **main** and enter the existing tag. Choose `macos-latest` in the runner
selector if you need a native Apple silicon build.

## Vault upgrades

Newly provisioned keys use Argon2id. To move a legacy vault, use **Settings →
Save a backup file** with a recovery key and **Restore a backup file** on a
fresh dedicated YubiKey. Restore with the old passphrase and the backup's
recovery key. Check the destination has room before importing. See the
[v0.1.5 release notes](../docs/releases/v0.1.5.md) and the
[backup procedure](../docs/SPEC.md#131-99p-encrypted).

## Vault storage

Choose **A/B** or **Single bank** on the **Create your vault** screen, or
unlock an existing vault and open **Settings → Vault storage**. Select the
new mode and click **Change storage mode** to write the change.

A/B is the default. It allows recovery from an interrupted save and holds
up to 23 KiB of ciphertext. Single bank holds up to 47 KiB, subject to
available key storage. An interrupted single-bank save can make the vault
unreadable. Save an encrypted backup before changing modes and keep the
YubiKey connected until the operation finishes. A vault that exceeds the
A/B layout stays in single-bank mode if you request A/B.

## Import from another app

Unlock 99passwords and open **Settings → Import from another app**.
Choose the option that matches your export.

- **CSV** for exports from 1Password, Bitwarden or Chrome.
- **Bitwarden JSON** for logins in a plain or password-protected export.
- **99passwords JSON** for an unencrypted 99passwords export.

In Bitwarden, export as **.json**, or choose **.json (Encrypted)** and
**Password protected**. Choose **Bitwarden JSON**, select the file and
enter the export password if it is encrypted. Leave the password blank
for plain JSON.

The import reports skipped items. Re-importing a login with the same
Bitwarden item ID updates the matching 99passwords entry. Review the
[supported fields and export types](../docs/SPEC.md#133-bitwarden-login-json-import-only).
