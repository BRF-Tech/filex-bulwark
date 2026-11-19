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
carries over; across different sites the browser's third-party cookie rules
apply, and filex may ask you to sign in once in a new tab.

## Connecting

1. In filex, open your account menu > **API keys** and create a key with
   *Read* and *Write*. The plugin never deletes anything, so *Delete* is not
   needed.
2. In Bulwark, open *Settings > Plugins > filex*, enter your filex address and
   choose **Connect filex**. Bulwark asks for the key in its own window.

The key is kept by the Bulwark server and added to the requests the plugin
makes through Bulwark's credential proxy; the plugin never sees it.
Disconnecting removes it from Bulwark; revoke it in filex as well.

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
`/api/files/upload/*` and `/api/files/share`. Tested with filex 0.61.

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
