# Unreleased fork changes

These notes cover the four commits in
[PR #1](https://github.com/phillipmcmahon/99p/pull/1), merged into this fork's
`main` after upstream v0.1.4. Build from this fork to use the changes.
The upstream v0.1.4 downloads predate them.

| Commit | Area | Change |
|---|---|---|
| [`3f53afb`](https://github.com/phillipmcmahon/99p/commit/3f53afb) | Browser autofill | Match the exact hostname saved on the entry and bind each request to the original HTTPS page and form. |
| [`a3f49b9`](https://github.com/phillipmcmahon/99p/commit/a3f49b9) | Vault writes | Reject writes from stale sessions by comparing the committed bank, revision and digest inside the card transaction. |
| [`27e2031`](https://github.com/phillipmcmahon/99p/commit/27e2031) | Payload validation | Enforce the existing 1 MiB uncompressed vault-body limit before encoding and validate the payload with the reader before saving it to the key or exporting an encrypted backup. |
| [`d8f4ebc`](https://github.com/phillipmcmahon/99p/commit/d8f4ebc) | Key derivation | Provision new vaults with Argon2id and retain HKDF-SHA256 compatibility for existing vaults and backups. |

## Build and update

- Build the [macOS app](../../macos/README.md) or [Windows app](../../windows/README.md)
  from the fork's `main`. Reload the [unpacked extension](../../extension/README.md)
  from the same checkout in Chrome or Edge and refresh open login pages.
- Browser fills require HTTPS on port 443. Add each hostname you use to the
  login entry. An entry for `example.com` needs a separate saved host for
  `www.example.com` or `login.example.com`. For HTTP, nonstandard HTTPS ports
  or embedded login frames, open the vault directly.
- The extension checks the top-level browser document and URL, the form
  destination and the original fields before releasing values into the page.
  If navigation or a form replacement interrupts the request, start a new
  fill on the current page. The same checks apply to generated passwords
  and signup previews.
- If a save reports that the vault changed on the YubiKey, lock and unlock
  that key first. Check the current entries before retrying the edit or import.

## Storage and backups

The 1 MiB limit applies to the uncompressed vault body. The YubiKey's storage
limits still apply to the resulting encrypted bank image. New vaults default
to A/B storage. A vault that already uses single-bank storage can still be
opened by this build. The desktop apps provide no control for switching to
single-bank mode. Single-bank saves overwrite the live copy, so keep a
verified backup. See the [storage layout](../SPEC.md#2-layout-on-the-card).

New vaults use Argon2id v1.3 with 64 MiB of memory, three passes and four
lanes. This increases the cost of offline passphrase guessing if an
attacker obtains the material needed to test guesses. The bank and
encrypted export identify the KDF. Existing vaults keep
their original HKDF-SHA256 derivation when opened, edited, cloned or exported.
Older builds require an update to open new Argon2id vaults or their backups.

To migrate a legacy vault, save an encrypted `.99p` backup with a recovery
key, then provision a fresh dedicated YubiKey with the fork build. Open the
new vault, choose **Restore a backup file**, and supply the old master
passphrase and the file recovery key. Confirm the entries fit and reopen the
new vault before retiring the original key. For details, see the
[encrypted backup and migration procedure](../SPEC.md#131-99p-encrypted).

## Verification

The patch series passed the portable Rust tests, 16 JavaScript unit tests
and the C ABI smoke test. One Unix-socket relay test was excluded because the
test environment prohibited the socket. No CI runs were recorded for PR #1.
Native macOS and Windows builds, full browser integration and physical
YubiKey behaviour were not independently verified for that merge.
