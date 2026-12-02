# ADR 0026: Protected folders as a server-side lock, app lock in middleware, PRF-sealed offline copies

Status: accepted (2026-12-02, change set AC)

## Context

Family members wanted Face ID / fingerprint in the installed app on iOS and Android, an extra lock on sensitive
folders such as *Finance*, and the app to ask again when reopened. Passkeys (WebAuthn) already existed; browsers
expose Face ID, Touch ID, Android fingerprint and Windows Hello only through them.

## Decision

1. **No separate folder passwords.** A protected folder is unlocked with the person's own passkey (user verification
   required) or account password (+ TOTP). A per-folder secret would be forgotten, reused or weak, and needs its own
   recovery.
2. **The lock lives in `permissions.AccessContext`**, the single authorization path every list, search, preview,
   download, export, AI call, count and job already uses. Contexts are *locked by default*; only request contexts
   carry the session's unlocks; `system=True` is used only where rules decide recipients or authorization (reminder
   recipients, imports into a configured destination, restore scope, explanations), never for what is shown.
   Unlocks are per session (device), short-lived and end when the app goes to the background.
3. **The main administrator is locked out too** but can unlock with their own confirmation; each unlock is audited
   and the owner is notified when someone else opens their folder.
4. **Copies that outlive an unlock never include protected folders** (public links, ZIP exports, offline copies),
   except offline copies on a device enrolled for sealing.
5. **App lock is enforced by middleware** (423 `app_locked`), measured from the last time the visible app showed
   presence; hiding the lock screen reveals nothing.
6. **Sealed offline copies** use the WebAuthn PRF extension: an HKDF key from the passkey's PRF secret encrypts an
   RSA-OAEP private key made on the device; each copy and its metadata are encrypted with a random AES-GCM key wrapped
   by the public key, so syncing needs no prompt and reading needs Face ID / fingerprint. The server never sees the
   secret; while a folder is locked it sends only document ids to keep.

## Consequences

- Not encryption at rest on the server: root access to the server, database or disks still reads protected files.
- PRF is needed for sealed offline copies (iOS/iPadOS 18+, Android with Google Password Manager, recent desktop
  browsers); other devices keep no copies of protected folders.
- Notifications about protected documents are generic; notifications sent before protection keep their wording.
