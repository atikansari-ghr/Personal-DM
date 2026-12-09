# Getting started

Personal Documents Management System is a private, self-hosted library for your family's documents: passports, visas, residence permits, ID cards, certificates, property papers, bills and more. Everything is stored on your own server.

## First steps {#first-steps}

1. The administrator runs the installer on the server and opens the web address (see [Installation](installation.md)).
2. The first-run wizard creates your Main Administrator account and, optionally, accounts for family members (see [Family accounts and setup](setup.md)). You can add members later.
3. Each person signs in with the temporary password they were given and chooses their own.
4. Upload documents, or import an existing folder structure with the [folder import wizard](folder-imports.md).

## Navigation {#navigation}

The sidebar on the left is the main menu (on a phone, open it with the menu button at the top left). The page you
are on is highlighted with a soft fill and an outline. Pages with several parts show **sub-tabs** at the top: the
chosen one is the white, outlined tab.

| Menu item | What it is for |
|---|---|
| Overview | Your customizable start page: date (Gregorian and Hijri), weather, documents summary, calendar with holidays, expiring documents, shared documents and recent activity (see [Overview](overview.md)) |
| Folders | The three-panel browser: folder tree, documents, preview and details |
| Shared with me | Documents owned by others that you are allowed to view |
| OCR review | Recognised text and suggested details waiting for your review (see [OCR](ocr-corrections.md#review)) |
| Offline access | Files you saved on this device, and full-library export |
| Recovery | The Recovery Explorer: earlier versions and deleted documents you may restore |
| Notifications | Expiry reminders and other messages |
| Archive | Archived documents (main administrator only) |
| Ask AI | The document assistant, when the administrator enabled [Local AI](local-ai.md) |
| My account | Your profile, password, passkeys, two-step sign-in, notifications, appearance and devices |
| Help & Guides | These guides; you only see the ones for features you can use |

**Administrators** also see a **Personal | Admin Settings** switch at the top of the sidebar. **Personal** shows the
menu above; **Admin Settings** shows the pages for running the family workspace: General, Family & Users, Security &
Access, Documents & OCR, Activity & Health, Notifications, Backup & Recovery, Offline & PWA and System (each person
sees only the ones their role allows). Each menu remembers the last page you used. Where a guide says, for example,
**Admin Settings → Security & Access → Authentication**, choose **Admin Settings**, then **Security & Access** in the
sidebar, then the **Authentication** sub-tab. See [Settings overview](settings.md#menus) for where every section lives.

## Overview {#dashboard}

The Overview only counts documents you can see. Choose **Customize Overview** to add, remove, reorder and resize widgets and to pick their style. See the [Overview guide](overview.md) for every widget, the Hijri date, holidays and weather.

## Your own folders {#my-documents}

At the top of the folder tree, **My Documents** with your photo (or initials) takes you straight to your own area.
In the tree it is labelled "My Documents — <your name>". It is always listed first and opened when you go to
**Folders**. Other people's areas show their name and photo and stay closed until you open them.

## The folder tree {#folder-tree}

The tree on the left shows your folders and every folder shared with you. Each row is laid out in fixed columns:

| Column | What it shows |
| --- | --- |
| Indent | One step per level, so sub-folders sit clearly under their parent. |
| ▸ / ▾ | Expand or collapse. Folders without sub-folders keep the space empty, so names stay aligned. |
| Icon | The folder's icon, or the person's photo for their own area. |
| Name | Long names wrap onto more lines inside the name column; the arrow and icon stay in place. |
| Extras | Offline mark, document count and the **⋮** menu. |

![Folder tree with nested folders, long names and the selected folder](../images/screenshots/folders-tree.png)

- **Mouse:** click the arrow to expand or collapse; click the name to open the folder.
- **Keyboard:** Tab to a folder, **→** expands, **←** collapses, **Enter** opens it.
- **Touch:** tap the arrow or the name. On phones, open the tree with **☰** (*Show folders*); it fills the screen and
  scrolls on its own, without covering the names.

The layout is the same in every theme (Default Green, Blue, Dark, Glass Light and Glass Dark) and on desktop, tablet and
phone. It also works for right-to-left names, because the indent follows the text direction.

## Actions menus {#actions}

Every document and folder has a **⋮** menu (on a computer it appears in the tree when you point at a folder). The
menu opens on top of every panel and stays inside the screen. On a keyboard, press Enter or ↓ to open it, the
arrow keys to move, and Escape to close it.

- **Documents:** Open, Rename…, Move to…, Download, Share…, Archive…. The main administrator also sees **Delete
  permanently…**, which asks you to type the title.
- **Folders:** Open, New subfolder…, Rename…, Change icon…, Move to…, Share / who has access, Apply folder template,
  Download folder (ZIP), Archive folder….

Only the actions you are allowed to perform are listed. Archive and permanent delete always ask for confirmation
and are recorded in the audit log. Archived items can be restored by the main administrator.

## Folder icons {#icons}

Folders directly in your area (or in Shared family) get an icon suggested from their name: Travel ✈️, Passport 🛂,
House 🏠, Medical 🩺 and so on. Sub-folders inside them get the standard folder icon 📁, whatever their name. To
choose a different icon, use **⋮ → Change icon…** and pick from the list. **Reset to default** brings back the
automatic icon. A chosen icon stays with the folder when it is moved, imported, backed up or restored. Icons are
labels only; they never change who can see a folder.

## Folder views and sorting {#views}

The buttons next to **Upload** switch between three views:

- **List:** one line per document, with icon, title, type, size and date.
- **Thumbnails:** page previews in a grid.
- **Details:** a table with Name, Type, Size, Expiry, Added and Status columns. Click a column heading to sort by it;
  click again to reverse the order.

**Sort by** offers newest/oldest first, name, size, expiry date and type. The view and sort order are saved to
your account, so your phone, tablet and computer show the same. They can also be set under **My account →
Appearance**.

## File types {#file-types}

Each document shows a small labelled icon — PDF, JPG, PNG, WEBP, IMG, TXT, DOC, XLS, PPT, ZIP, DCM or FILE. The type
is taken from the file's actual content, not just its name: a photo renamed to `.pdf` shows as JPG/PNG, and a file
called `.docx` that is not really a Word document shows as FILE.

## Uploading from your computer by drag and drop {#drop}

Drag files **or whole folders** from Windows Explorer, macOS Finder or a Linux file manager:

- Drop onto the document list to upload into the open folder.
- Drop onto a folder in the tree to upload into that folder.

Dropped folders keep their structure. For example, dropping `House Documents` (with `Lease` and `Utilities/Water`
inside) on *My Documents / House & Property* creates *House & Property / House Documents / Lease* and so on, and
puts every file in its matching folder. Existing folders with the same name are reused, not duplicated.

A progress card shows how many files are uploaded and lists every file that could not be uploaded, with the reason.
Typical reasons are a blocked file type, a hidden system file such as `.DS_Store` or `Thumbs.db`, or a folder you are
not allowed to create there. Nothing is skipped silently. If your browser cannot read a dropped folder's contents
(some older browsers), the card says so; use **Import folder** instead. Paths that try to leave the drop folder
(`..`) are refused.

## Moving documents and folders {#moving}

- **Drag and drop** (computer): drag a document (or several ticked ones) onto a folder in the tree or onto a
  sub-folder button above the list. Drag a folder in the tree onto another folder to move it with everything inside.
- **Move to…** (every device, keyboard and touch): the ⋮ menu of a document or folder → **Move to…** → pick the
  folder → **Next** → **Move**. Folders you cannot use are greyed out with the reason.
- Both use the same server checks. A move that is not allowed (no permission, a folder into its own sub-folder, a
  folder name that already exists there, an archived destination) is refused and nothing changes — nothing is lost,
  copied or left behind.
- Moving within an area that has the same access is always allowed with organise rights. A move that would let
  *more* people see the item needs the "manage permissions" right (or the main administrator), because it changes
  who has access.

## Viewing documents {#viewer}

PDFs, scans and images open in the built-in viewer (in the preview panel and in **Open full page**):

![The full-page viewer with zoom, fit page and fit width](../images/screenshots/readme-viewer.png)

| Control | Keys (when the viewer has focus) |
|---|---|
| Zoom out / in (− / +), 25 % to 400 %, current zoom shown | `−` / `+` (also Ctrl/⌘ + mouse wheel) |
| Fit page — the whole page is visible | `P` |
| Fit width — page as wide as the viewer; scroll down | `W` |
| 100 % — actual size | `0` |
| Page ‹ › and "Page 2 / 5" for multi-page PDFs | Page Up / Page Down in Fit page |
| Full screen, Download | — |

Fit page and Fit width adjust automatically when you resize the window, rotate a phone or open/close panels.
Images keep their proportions. On phones the toolbar is one row you can swipe sideways. Viewing never changes the
stored file, and documents are never sent to an outside viewer. If a file cannot be displayed (damaged or
unusual), the viewer says so and offers **Download**; for PDFs you can also switch to the browser's own viewer.


## Profile photo {#profile-photo}

**My account → Profile → Profile photo**:
- Upload a JPEG, PNG or WebP (up to 5 MB).
- Move the zoom and position sliders to crop it to a square, then **Save photo**. **Replace photo** and **Remove photo** work the same way.
- Without a photo, your initials are shown.

The main administrator can manage anyone's photo in **Family & access** (edit a member).

Photos are private:
- **Visibility:** they are only shown to signed-in family members who can see you. They are never available at a public web address.
- **Metadata:** location and camera details are removed when the photo is saved.
- **Identity:** a photo never decides who you are or what you can access.

## What the app does and does not do {#scope}

- OCR, previews and search run locally on your server. Optional [Local AI](local-ai.md) uses only an AI server the
  administrator configures (normally on your home network) and never falls back to a cloud service.
- External connections happen only for features you configure: Google sign-in, SMTP email, Telegram, your own IMAP mailboxes, package downloads during installation, and public share links you create.
- Viewing a document shows its content: turning off download cannot prevent screenshots or copying.
