# End-to-end checks

`flows.js` drives the plugin in a running Bulwark with Playwright: connecting
with "Allow" on filex's sign-in page (`allow`, filex 0.63 and later: set
`FILEX_USER` and `FILEX_PASSWORD_FILE` for the filex account), with a key (and
with a wrong one), attaching from filex, inserting links, the
25 MB attach limit, saving an attachment and a message into a chosen folder,
and offering a large attachment as a link. `install.js` uploads `filex.zip`
as an admin plugin and turns it on for everyone.

They need a Bulwark with plugins on (`features.pluginsEnabled`), *No
third-party traffic* off, a test account, and a filex the Bulwark server can
reach (list a LAN filex in `PLUGIN_PROXY_PRIVATE_ORIGINS`). Every setting
comes from the environment; see the head of each file. Secrets are read from
files, never from arguments.

```bash
npm i --no-save playwright@1.65.0
BULWARK_URL=https://mail.example.com BULWARK_ADMIN_PASSWORD_FILE=./admin.pass node e2e/install.js
BULWARK_URL=https://mail.example.com BULWARK_USER=test@example.com \
  BULWARK_PASSWORD_FILE=./user.pass FILEX_URL=https://files.example.com FILEX_KEY_FILE=./filex.key \
  node e2e/flows.js connect light en
```

The checks need test data: a message in the inbox with a PDF attachment
(`TEST_SUBJECT`, `TEST_ATTACHMENT`) and a folder with files in filex (`PICK`).
