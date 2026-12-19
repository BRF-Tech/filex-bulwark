# Changelog

## 0.2.2 - 2026-12-19

- The README has an install guide for anyone running their own Bulwark and
  filex: uploading the plugin, the Bulwark and filex settings it needs, and
  updating it.
- Releases are published on GitHub with `filex.zip` and its SHA-256 attached.
- `filex.zip` comes out the same byte for byte whatever the build machine's
  time zone (the ZIP's file times are now fixed in local time).
- The manifest names the license (MIT) and a few tags for the Bulwark
  extension directory.
- No change in what the plugin does.

## 0.2.1 - 2026-11-29

- Connecting says so when the filex administrator has not turned *Allow* on
  yet (filex 0.63 answers `connect_not_enabled`), instead of a general error.

## 0.2.0 - 2026-11-29

- **Connect with Allow:** *Connect filex* opens filex's sign-in page in a new
  tab; you sign in however your filex signs you in and answer **Allow**. The
  Bulwark server exchanges filex's one-time code for a key of your own, which
  the plugin never sees (filex 0.63 and later). An older filex still asks for
  an API key.
- New permission `http:fetch`, for Bulwark's sign-in callback.

## 0.1.0 - 2026-11-19

- *Attach > From filex* in the composer: attach files from filex, or insert
  filex links instead.
- *Save to filex* on an attachment and *Save message to filex* (as `.eml`) on a
  message, into a folder you choose.
- Large attachments as filex links, with an expiry and an optional PIN; uploads
  use filex's resumable chunked upload.
- *Open in filex* opens the file selected in filex's explorer.
- English and Turkish.
