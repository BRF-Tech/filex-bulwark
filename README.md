# filex for Bulwark Mail

Connect [filex](https://filex.sh), the self-hosted file manager, to
[Bulwark Mail](https://bulwarkmail.org):

- **Attach from filex.** *Attach > From filex* in the composer picks files in
  filex and attaches them, or inserts filex links instead.
- **Save to filex.** *Save to filex* on an attachment, and *Save message to
  filex* on a message (as an `.eml` file), into a folder you choose.
- **Large files as links.** When you attach a file above a size you set, the
  plugin offers to upload it to filex and put a link in the message instead:
  with an expiry, and a PIN if you want one.

Uploads use filex's resumable chunked upload, so they work on every filex
storage (local disks, S3, SFTP, WebDAV, a NAS).

## Install

You need Bulwark Mail 1.15 or later (tested with 1.22) and filex 0.61 or later
(0.63 or later to connect with *Allow*). Every step below is for the people
who run your Bulwark and your filex.

### 1. Bulwark: let plugins run

- Plugins must be on for users: in the admin panel (`/admin`), *Plugins* >
  *Plugins* (the policy switch `features.pluginsEnabled`). Bulwark offers to
  turn it on when you install your first plugin.
- Bulwark's *No third-party traffic* mode (`NO_THIRD_PARTY_TRAFFIC`) must be
  off: it allows no account a user connects, and the plugin keeps each user's
  filex key as such an account.
- If your filex is on a private network (a LAN address, a `.lan` or `.local`
  name), list its origin in Bulwark's `PLUGIN_PROXY_PRIVATE_ORIGINS`, for
  example `PLUGIN_PROXY_PRIVATE_ORIGINS=https://files.lan`. Bulwark's proxy
  refuses private addresses otherwise. A filex on a public address needs
  nothing here.

### 2. Bulwark: install the plugin

1. Download `filex.zip` from the
   [latest release](https://github.com/BRF-Tech/filex-bulwark/releases/latest).
   `filex.zip.sha256` next to it holds its SHA-256
   (`sha256sum -c filex.zip.sha256`). To build it yourself instead:
   `npm ci && npm run package`; the same commit gives the same file.
2. In the admin panel, *Plugins* > **Upload plugin**, and choose `filex.zip`.
   Bulwark lists what the plugin may do (see [Permissions](#permissions)); answer
   **Install**.
3. Turn filex on. Open it to choose whether it is *Always on* for everyone or
   users turn it on themselves, and, if everyone uses the same filex, to set
   **filex server** (`serverUrl`): users then connect to that server without
   typing its address. A filex under a path (`FILEX_BASE_PATH=/filex`) is set
   with it, `https://mail.example.com/filex`.

**Updating:** upload the newer `filex.zip` the same way. Bulwark keeps the
plugin's settings and each user's connection, and asks you again only when
the new version wants a permission the old one did not have.

### 3. filex: trust your Bulwark

- **Trusted return addresses** (filex 0.63 and later): in filex, *Admin* >
  *Identity providers* > *Trusted return addresses*, add the origin you open
  Bulwark at (`https://mail.example.com`, no path). filex connects no app
  until this list holds one. The `FILEX_AUTH_RETURN_ORIGINS` variable
  (`auth.return_origins`) only seeds the list at filex's first start; an
  origin you add to the variable later needs
  `filex settings reseed auth.return_origins` and a restart, so add it on the
  page instead.
- **Showing filex inside Bulwark** (optional, see below): filex must allow
  Bulwark to frame it, `FILEX_FRAME_ANCESTORS=https://mail.example.com`.

Each user then connects their own filex account (see [Connecting](#connecting)).

## Browsing filex inside Bulwark

filex's own interface, with all of its features, can sit in Bulwark's
navigation rail as a **Sidebar App**; the plugin doesn't need to draw a file
manager of its own.

1. In filex, allow Bulwark to show it in a frame:
   `FILEX_FRAME_ANCESTORS=https://mail.example.com` (your Bulwark address).
2. In Bulwark, add a Sidebar App with your filex address and *Open inline*:
   per user in *Settings > Sidebar Apps*, or for everyone as an admin.

In a frame filex keeps its own sign-in. When Bulwark and filex run under the
same site (`mail.example.com` and `files.example.com`) the filex session
carries over, and filex 0.63 signs in with single sign-on from the frame in a
window of its own (the identity provider's page cannot be shown in a frame).
Across different sites the browser's third-party cookie rules apply, and filex
may ask you to sign in once in a new tab.

## Connecting

1. **Once, the filex administrator trusts Bulwark's address**: in filex,
   *Admin > Identity providers > Trusted return addresses*, add the origin you
   open Bulwark at (`https://mail.example.com`, no path). filex 0.63 connects
   no app until its list holds one - secure by default - and until then the
   plugin says so in its settings section and opens nothing. filex's
   `FILEX_AUTH_RETURN_ORIGINS` variable only seeds that list at filex's first
   start: an origin added to the variable later does nothing until
   `filex settings reseed auth.return_origins` and a restart, so add it on the
   page instead.
2. In Bulwark, open *Settings > Plugins > filex*, enter your filex address and
   choose **Connect filex**. Bulwark asks you to confirm the server in its own
   window.
3. filex opens in a new tab. Sign in there however your filex signs you in
   (password, single sign-on, passkey) and answer **Allow** to *Connect Bulwark
   Mail to filex?*. The tab goes back to Bulwark, and the section says which
   account is connected.

filex hands Bulwark a one-time code, and the Bulwark server exchanges it for a
key of your own (filex 0.63 and later; *Connecting an app with Allow* in
filex's docs/INTEGRATION.md). The key can read and write - the plugin never
deletes anything - and appears in filex under **API keys** as *Bulwark Mail
(your webmail's address)*.

**An older filex** has no *Allow*: the plugin asks for an API key instead, in
Bulwark's window. Create one in filex under your account menu > **API keys**,
with *Read* and *Write*.

Either way the key is kept by the Bulwark server and added to the requests the
plugin makes through Bulwark's credential proxy; the plugin never sees it.
Disconnecting removes it from Bulwark; revoke it in filex as well.

filex connects apps back only to its **trusted return addresses**: a Bulwark
whose address is not on the list is refused on filex's page with the address
named, and a filex with no list at all connects nothing (step 1).

An admin can fix the filex server for everyone in the plugin's settings
(`serverUrl`). Bulwark keeps only the origin of a connected account, so the
path of a filex under one (`https://mail.example.com/filex`) comes from that
setting, or from the address the user typed, which reaches their other
browsers through Bulwark's settings sync (Bulwark 1.22 and later, with
settings sync on). With neither, a browser the user did not connect in calls
the origin, and the settings ask for filex's full address: set `serverUrl`
for a filex under a path. A filex on the local network needs its address in
`PLUGIN_PROXY_PRIVATE_ORIGINS`, and the plugin doesn't run while Bulwark's
*No third-party traffic* mode is on (the mode allows no account a user
connects); see [Install](#install).

## Settings

| Setting | Default | |
|---|---|---|
| Offer filex links for large attachments | on | |
| Large attachment size | 10 MB | from this size on the plugin offers a link |
| filex folder | `Mail attachments` | where large files sent as links go (created when missing) |
| Link lifetime | 7 days | your filex server may allow less |
| Protect links with a PIN | off | filex makes an 8-digit PIN, written under the link |

## Permissions

| Permission | Why |
|---|---|
| `http:proxy` | every request to your filex goes through Bulwark's credential proxy |
| `http:fetch` | Bulwark's sign-in callback (`oauth`, `onOAuthCallback`) that brings filex's one-time code back; the plugin declares no site of its own to fetch |
| `ui:settings-section` | the connect / disconnect section |
| `ui:toolbar` | *Save message to filex* in the message toolbar |
| `ui:composer-toolbar` | *From filex* in the composer's Attach menu |
| `email:read` | *Save to filex* in an attachment's menu |
| `email:blob-read` | the bytes of the attachment or message you save, and of a large file you attach |
| `email:blob-write` | attaching a file from filex to your message |
| `compose:write` | inserting filex links into your message |

## filex API

The plugin uses filex's public endpoints only: `/api/auth/me`,
`/api/files/manager` (`index`, `newfolder`, `download`), the staged upload
`/api/files/upload/*`, `/api/files/share` and, to connect with *Allow*,
`/api/auth/connect/exchange`. Tested with filex 0.61 (API key) and 0.63
(*Allow*).

## Development

```bash
npm ci
npm test          # unit tests (vitest)
npm run build     # dist/index.js, the bundle Bulwark loads
npm run check     # the extension directory's review rules
npm run package   # filex.zip, for Admin > Plugins > Upload
```

`e2e/` drives the plugin in a running Bulwark with Playwright; see
[e2e/README.md](e2e/README.md).

Every pull request runs the tests, the build, the review rules and the
packaging (`.github/workflows/ci.yml`). A release is published by hand from
the version in `package.json` and `manifest.json`, which must agree, with a
`CHANGELOG.md` section for it (`.github/workflows/release.yml`).

## License

MIT
