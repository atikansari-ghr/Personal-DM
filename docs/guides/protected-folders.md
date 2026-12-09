<!-- audience: all -->
<!-- reviewed: 2026-12-02 -->
# Protected folders

A **protected folder** — for example *Finance* — opens only after you confirm it's you again on that device: with
**Face ID or Touch ID** on iPhone, iPad and Mac, **fingerprint or face unlock** on Android, **Windows Hello**, a
security key with its PIN, or your **password**. Everything inside it is protected too, sub-folders included.

![A protected folder while it is locked](../images/screenshots/protected-folder-locked.png)

## Protect a folder {#protect}

Open the folder's **⋮** menu and choose **Protect with Face ID / password…**. It locks at once. You can protect your
own folders (if you may organise them), any folder whose permissions you manage, and — as the main administrator —
any folder. A person's or the family's whole area cannot be protected; protect the folders inside it.

To remove the protection, unlock the folder first, then choose **Remove protection…** in its menu.

## Unlock {#unlock}

Open the folder and choose **Unlock with Face ID** (or your device's name for it), or type your password. If your
account has an authenticator app, the password also needs the code. A passkey must verify *you* — a security key
that is only touched, without its PIN, is not enough.

The folder stays open **on that device only** for a few minutes (5 by default; the administrator sets this in
**Admin Settings → Documents & OCR → Documents & folders → Protected folder unlock time**). It locks again earlier when the app or tab goes
to the background, when you choose **Lock now** in its menu, and when you sign out. Your other phones and browsers
stay locked.

Set up Face ID or fingerprint once in **My account → Security → Passkeys** — or accept the **Unlock with Face ID next
time?** offer the installed app shows after you sign in on a phone ([Passkeys](passkeys.md#face-id)).

## What "locked" hides {#what-is-hidden}

While a protected folder is locked, the folder itself is shown with a lock and **nothing in it** is listed or
reachable — for anyone, the main administrator included:

- documents and sub-folder names are left out of the folder tree, lists, counts, search results and snippets,
  autocomplete, the Overview and AI answers;
- previews, thumbnails, recognised text, downloads and new uploads into it are refused;
- reminders and other notifications about a document in it never name it — for example *"A document in a protected
  folder expires in 10 days"* — on any channel, in-app included. Open the app and unlock the folder to see which.

Always, even while it is unlocked:

- **no public share links** can be created for its documents, and existing links stop working;
- **ZIP exports** (whole library or a folder) leave it out — a ZIP would outlive the unlock;
- it is kept **offline only on devices set up for sealed copies** ([below](#offline)).

## The main administrator {#administrator}

The main administrator sees that the folder exists and can open it with **their own** Face ID, fingerprint or
password — there is no silent access. Each unlock is recorded in the audit log, and when anyone other than the
folder's owner unlocks it (or turns its protection on or off), the owner is notified (**Protected folder opened by
someone else**).

## Offline {#offline}

Protected folders can be kept for offline use on a phone or computer that supports it: **Offline access → Protected
folders offline → Set up with Face ID**. The device then keeps their files *and* their titles, file names and folder
names **encrypted**; opening one needs Face ID, fingerprint or the device PIN again — also without a connection.
The key is derived inside your passkey (the WebAuthn *PRF* extension) and never leaves the device; the server never
sees it. Supported: iPhone and iPad with iOS/iPadOS 18 or later, Android with Google Password Manager, and recent
Chrome, Edge and Safari. Devices without it are told so and keep no copies of protected folders.

New copies are downloaded (and sealed) while the folder is unlocked online; while it is locked, the device only
learns which copies to keep — never their titles. Removing the passkey, turning the feature off or signing out with
**remove offline copies** deletes the sealed copies and the key ([Offline access](offline-export.md#protected)).

![Offline access with a sealed copy: it shows only "Protected document" until Face ID or fingerprint opens it](../images/screenshots/protected-offline.png)

## What it is not {#limits}

Protection is an **access lock enforced by the server** for the app and its API, not encryption on the server: the
files stay readable to someone with root access to the server, its database or its disks, exactly like other
documents (backups are encrypted as before). Keep those as protected as you would anyway. Notifications sent
*before* a folder was protected keep their wording.
