# Unreleased changes

The configurable vault storage changes are documented in the [v0.1.6 release notes](v0.1.6.md).

- macOS and Windows can import Bitwarden logins from plain JSON and
  password-protected JSON using PBKDF2 or Argon2id. Choose **Settings →
  Import Bitwarden JSON**. The [import guide](../SPEC.md#133-bitwarden-login-json-import-only)
  describes supported fields, exclusions and how re-imports handle existing entries.
