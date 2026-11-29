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
(`serverUrl`). A filex on the local network needs its address in
`PLUGIN_PROXY_PRIVATE_ORIGINS`, and the plugin doesn't run while Bulwark's
*No third-party traffic* mode is on (the mode allows no account a user
connects).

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

## License

MIT
