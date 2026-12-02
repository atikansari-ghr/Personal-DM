<!-- audience: all -->
<!-- reviewed: 2026-12-02 -->
# App lock

With the **app lock**, Personal DM asks for **Face ID / Touch ID**, **fingerprint or face unlock**, **Windows Hello**,
your security key's PIN or your **password** when you come back to it after it was in the background for a while —
like a banking app. Turn it on in **My account → Security → App lock**.

![The app lock screen](../images/screenshots/app-lock.png)

## Settings {#settings}

| Setting | Choices |
|---|---|
| App lock | **Off** (default) · **Installed app only (home screen)** · **Installed app and browsers** |
| Lock after (minutes) | 1–60 (default 5) |

*Installed app only* locks the app you added to the home screen or installed on a computer; browser tabs are not
locked. The choice applies to all your devices.

## How it works {#how}

- The time runs while the app is in the background, closed or unused: the open app tells the server once a minute
  that it is in front of you, and background refreshes (notifications, sync) do not count.
- When you come back after the lock time, the **lock screen** appears. While locked, the **server** answers every
  request with *app locked* (423) — documents, folders, settings and notifications included — so hiding the lock
  screen would not show anything. Sign out keeps working.
- When the app goes to the background, its window is covered, so the phone's app switcher does not show your
  documents.
- Unlocking also counts as a fresh "Confirm it's you" for a few minutes. A passkey must verify you (Face ID,
  fingerprint or PIN); a security key that is only touched is not enough.

Protected folders lock separately and earlier: going to the background locks them at once
([Protected folders](protected-folders.md#unlock)).
