// The filex plugin in a running Bulwark, driven end to end with Playwright.
//
//   node e2e/flows.js <step> [light|dark] [en|tr] [narrow]
//   steps: status, connect, allow, second, disconnect, badkey, attach, link, chooser, save, savemsg, offload, settings, addons, look
//
// Environment:
//   BULWARK_URL            the webmail, e.g. https://mail.example.com
//   BULWARK_USER           a test account
//   BULWARK_PASSWORD_FILE  a file holding its password
//   FILEX_URL              the filex the plugin connects to
//   FILEX_KEY_FILE         a file holding a filex API key (Read, Write)
//   FILEX_USER             (allow) the filex account that signs in on filex's page
//   FILEX_PASSWORD_FILE    (allow) a file holding its password
//   TEST_SUBJECT           subject of a message in the inbox with a PDF attachment
//   TEST_ATTACHMENT        that attachment's name
//   PICK                   "folder/file" to pick in the attach steps
//   BULWARK_LOGIN_PATH     the password sign-in page (default /<lang>/login; Bulwark 1.22
//                          has no language prefix, and a sign-in page that sends people to
//                          SSO by itself may need e.g. /login?password=1)
//   PLUGIN_ID, PLUGIN_NAME the plugin under test when it is not installed as "filex"
//   IGNORE_HTTPS_ERRORS=1  a test setup whose certificates come from its own CA
// Screenshots land in out/.
const { chromium } = require('playwright');
const fs = require('fs');

const BASE = process.env.BULWARK_URL;
const USER = process.env.BULWARK_USER;
const FILEX = process.env.FILEX_URL;
const SUBJECT = process.env.TEST_SUBJECT || 'filex plugin test [fx1]';
const ATTACHMENT = process.env.TEST_ATTACHMENT || 'report.pdf';
for (const [k, v] of Object.entries({ BULWARK_URL: BASE, BULWARK_USER: USER, FILEX_URL: FILEX })) {
  if (!v) { console.error(`set ${k}`); process.exit(2); }
}
const [step = 'look', theme = 'light', lang = 'en', width = 'wide'] = process.argv.slice(2);
const tag = `${step}-${lang}-${theme}${width === 'narrow' ? '-narrow' : ''}`;
const log = (...a) => console.log(`[${tag}]`, ...a);
const PLUGIN_ID = process.env.PLUGIN_ID || 'filex';
const PLUGIN_NAME = process.env.PLUGIN_NAME || 'filex';
const LOGIN_PATH = process.env.BULWARK_LOGIN_PATH || `/${lang}/login`;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function shot(page, name) {
  await page.waitForTimeout(600);
  const path = `out/${tag}-${name}.png`;
  await page.screenshot({ path });
  log('shot', path);
}

async function frameTitles(page) {
  return page.$$eval('iframe', (els) => els.map((e) => e.getAttribute('title') || e.getAttribute('name') || '?'));
}

async function signIn(page) {
  const pw = fs.readFileSync(process.env.BULWARK_PASSWORD_FILE, 'utf8').trim();
  await page.goto(`${BASE}${LOGIN_PATH}`, { waitUntil: 'networkidle' });
  await page.fill('#username', USER);
  await page.fill('#password', pw);
  await page.click('button[type=submit]');
  await page.waitForURL(/\/mail\//, { timeout: 45000 });
  log('signed in', page.url());
}

async function slotFrame(page, part, timeout = 30000) {
  const sel = part === 'dialog'
    ? `[role=dialog] iframe[title="plugin-${PLUGIN_ID}-slot"]`
    : `iframe[title="plugin-${PLUGIN_ID}-slot"]`;
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const handles = await page.$$(sel);
    const h = handles[handles.length - 1];
    if (h) {
      const f = await h.contentFrame();
      if (f) return f;
    }
    await page.waitForTimeout(500);
  }
  throw new Error(`no filex ${part} frame; frames: ${JSON.stringify(await frameTitles(page))}`);
}

async function openSettings(page) {
  await page.goto(`${BASE}/${lang}/settings`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  const nav = page.locator('nav, aside').getByText(new RegExp(`^${esc(PLUGIN_NAME)}$`)).first();
  await nav.scrollIntoViewIfNeeded();
  await nav.click();
  await page.waitForTimeout(3000);
  log('frames', JSON.stringify(await frameTitles(page)));
  return slotFrame(page, 'settings');
}

async function connect(page) {
  const f = await openSettings(page);
  await f.waitForSelector('text=/Connect filex|filex.i bağla|Connected to|bağlı/', { timeout: 30000 });
  if (await f.locator('text=/Connected to|filex.e .* olarak bağlı/').count()) {
    log('already connected');
    await shot(page, 'connected');
    return;
  }
  await shot(page, 'intro');
  await f.fill('input[type=url]', FILEX);
  await f.click('button:has-text("Connect filex"), button:has-text("filex\'i bağla")');
  await page.waitForSelector('[role=dialog] input[type=password]', { timeout: 20000 });
  await shot(page, 'key-dialog');
  const key = fs.readFileSync(process.env.FILEX_KEY_FILE, 'utf8').trim();
  await page.fill('[role=dialog] input[type=password]', key);
  await page.click('[role=dialog] button[type=submit]');
  await f.waitForSelector('text=/Connected to|olarak bağlı/', { timeout: 30000 });
  log('connected:', (await f.locator('text=/Connected to|olarak bağlı/').first().innerText()).trim());
  await shot(page, 'connected');
}

// "Allow" (filex 0.63): Bulwark approves the server, filex opens in a new tab,
// the account signs in there and allows Bulwark, and the tab goes back to the
// webmail's callback; the settings section then says the account is connected.
async function allow(page) {
  const f = await openSettings(page);
  // Connected, not connected, or connected with an address that does not answer (an alert and Disconnect).
  await f.getByRole('button', { name: /^(Connect filex|filex'i bağla|Disconnect|Bağlantıyı kes)$/ }).first().waitFor({ timeout: 30000 });
  const disc = f.getByRole('button', { name: /^(Disconnect|Bağlantıyı kes)$/ });
  if (await disc.count()) {
    await disc.click();
    await f.getByRole('button', { name: /^(Connect filex|filex'i bağla)$/ }).waitFor({ timeout: 20000 });
    log('disconnected first');
  }
  // With the administrator's server set there is no address to type.
  await f.getByRole('button', { name: /^(Connect filex|filex'i bağla)$/ }).waitFor({ timeout: 20000 });
  if (await f.locator('input[type=url]').count()) await f.fill('input[type=url]', FILEX);
  else log('server set by the administrator:', (await f.getByText(/^(Server|Sunucu): /).first().innerText().catch(() => '?')).trim());
  await f.getByRole('button', { name: /^(Connect filex|filex'i bağla)$/ }).click();
  // Bulwark's window, sign-in mode: the server only.
  const go = page.locator('[role=dialog] button[type=submit]');
  await go.waitFor({ timeout: 20000 });
  await shot(page, 'approve-server');
  const opened = page.context().waitForEvent('page', { timeout: 30000 });
  await go.click();
  const tab = await opened;
  await tab.waitForLoadState('domcontentloaded');
  log('filex tab', new URL(tab.url()).origin + new URL(tab.url()).pathname);
  const pw = fs.readFileSync(process.env.FILEX_PASSWORD_FILE, 'utf8').trim();
  await tab.getByLabel(/e-?mail|kullanıcı adı/i).fill(process.env.FILEX_USER || '');
  await tab.getByLabel(/password|parola/i).fill(pw);
  await tab.getByRole('button', { name: /^(Sign in|Oturum aç)$/ }).first().click();
  await tab.getByTestId('connect-consent').waitFor({ timeout: 30000 });
  log('question:', (await tab.getByTestId('connect-title').innerText()).trim());
  await tab.screenshot({ path: `out/${tag}-consent.png` });
  await tab.getByTestId('connect-allow').click();
  await tab.waitForURL(/\/plugins\/oauth\/callback/, { timeout: 30000 });
  log('back at', new URL(tab.url()).pathname);
  await f.getByText(/Connected to|olarak bağlı/).first().waitFor({ timeout: 45000 });
  log('connected:', (await f.locator('text=/Connected to|olarak bağlı/').first().innerText()).trim());
  await shot(page, 'connected-allow');
  // Bulwark pushes what syncs 2 s after a change; a browser closed sooner keeps it to itself.
  await page.waitForTimeout(5000);
}

// A browser of the account that did not connect (each run is a new browser,
// nothing in its storage): the settings say who is connected, and the attach
// chooser lists filex through the proxy. Fails when either says otherwise, so
// a filex under a path that this browser calls at its origin is red.
async function secondBrowser(page) {
  const kept = await page.evaluate(() => Object.keys(localStorage).filter((k) => /plugin.*filex/i.test(k)).length);
  log('plugin keys in this browser before settings:', kept);
  const f = await openSettings(page);
  const line = f.getByText(/Connect filex|filex.i bağla|Connected to|olarak bağlı/).first();
  await line.waitFor({ timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const connected = f.locator('text=/Connected to|olarak bağlı/');
  const alert = f.locator('[role=alert]');
  if (!(await connected.count())) {
    const said = (await alert.count()) ? (await alert.first().innerText()).trim() : 'no connection line';
    await shot(page, 'settings-broken');
    throw new Error(`settings in a second browser: ${said}`);
  }
  log('settings:', (await connected.first().innerText()).trim());
  await shot(page, 'settings');
  await openComposer(page);
  await attachMenu(page);
  const d = await slotFrame(page, 'dialog');
  await d.locator('[role=listitem], [role=alert]').or(d.getByText(/^(This folder is empty\.|Bu klasör boş\.)$/)).first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(1000);
  if (await d.locator('[role=alert]').count()) {
    await shot(page, 'chooser-broken');
    throw new Error(`chooser in a second browser: ${(await d.locator('[role=alert]').first().innerText()).trim()}`);
  }
  const items = await d.getByRole('listitem').allInnerTexts();
  log('chooser lists:', JSON.stringify(items.map((x) => x.trim().split('\n')[0]).slice(0, 8)));
  await shot(page, 'chooser');
}

// Read only: what the settings section says about the connection.
async function statusStep(page) {
  const f = await openSettings(page);
  const line = f.getByText(/Connect filex|filex.i bağla|Connected to|bağlı/).first();
  await line.waitFor({ timeout: 30000 });
  const connected = await f.locator('text=/Connected to|olarak bağlı/').count();
  log('status:', connected ? (await f.locator('text=/Connected to|olarak bağlı/').first().innerText()).trim() : 'not connected');
}

async function disconnectStep(page) {
  const f = await openSettings(page);
  await f.getByText(/Connect filex|filex.i bağla|Connected to|bağlı/).first().waitFor({ timeout: 30000 });
  const disc = f.getByRole('button', { name: /^(Disconnect|Bağlantıyı kes)$/ });
  if (!(await disc.count())) {
    log('not connected');
    return;
  }
  await disc.click();
  await f.locator('input[type=url]').waitFor({ timeout: 20000 });
  log('disconnected');
}

async function badKey(page) {
  const f = await openSettings(page);
  await f.getByText(/Connect filex|filex.i bağla|Connected to|bağlı/).first().waitFor({ timeout: 30000 });
  const disc = f.getByRole('button', { name: /^(Disconnect|Bağlantıyı kes)$/ });
  if (await disc.count()) {
    await disc.click();
    await f.locator('input[type=url]').waitFor({ timeout: 20000 });
    log('disconnected');
  }
  await f.fill('input[type=url]', FILEX);
  await f.getByRole('button', { name: /^(Connect filex|filex'i bağla)$/ }).click();
  await page.waitForSelector('[role=dialog] input[type=password]', { timeout: 20000 });
  await page.fill('[role=dialog] input[type=password]', 'not-a-real-filex-key');
  await page.click('[role=dialog] button[type=submit]');
  const err = f.getByText(/Couldn't connect|Bağlanılamadı/);
  await err.first().waitFor({ timeout: 30000 });
  log('bad key message:', (await err.first().innerText()).trim());
  await shot(page, 'bad-key');
  await f.getByRole('button', { name: /^(Connect filex|filex'i bağla)$/ }).click();
  await page.waitForSelector('[role=dialog] input[type=password]', { timeout: 20000 });
  await page.fill('[role=dialog] input[type=password]', fs.readFileSync(process.env.FILEX_KEY_FILE, 'utf8').trim());
  await page.click('[role=dialog] button[type=submit]');
  await f.getByText(/Connected to|olarak bağlı/).first().waitFor({ timeout: 30000 });
  log('reconnected');
}

async function chooserOnly(page) {
  await openComposer(page);
  await attachMenu(page);
  const f = await slotFrame(page, 'dialog');
  await f.locator('[role=listitem], [role=alert]').first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(1000);
  const alert = f.locator('[role=alert]');
  if (await alert.count()) log('chooser alert:', (await alert.first().innerText()).trim());
  await shot(page, 'chooser');
  const folder = f.getByRole('listitem').filter({ hasText: 'Mail attachments' });
  if (await folder.count()) {
    await folder.first().click();
    await page.waitForTimeout(1500);
    const big = f.getByRole('listitem').filter({ hasText: 'cok-buyuk.bin' });
    if (await big.count()) await big.first().click();
    await shot(page, 'chooser-folder');
  }
}

async function openComposer(page) {
  await page.goto(`${BASE}/${lang}/mail/inbox`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  const btn = page.getByRole('button', { name: /^(New message|Compose|Yeni ileti|Yeni e-posta|Oluştur|Yaz)/i }).first();
  await btn.click();
  await page.waitForTimeout(2500);
  log('composer open');
}

async function attachMenu(page) {
  const attach = page.getByRole('button', { name: /^(Attach|Ekle|Dosya ekle)/i }).first();
  await attach.click();
  await page.waitForTimeout(800);
  await shot(page, 'attach-menu');
  await page.getByText(/^(From filex|filex'ten)$/).first().click();
}

async function pick(page, names) {
  const f = await slotFrame(page, 'dialog');
  await f.waitForSelector('[role=listitem]', { timeout: 20000 });
  await shot(page, 'chooser');
  for (const n of names) {
    const parts = n.split('/');
    for (const folder of parts.slice(0, -1)) {
      await f.getByRole('listitem').filter({ hasText: folder }).first().click();
      await page.waitForTimeout(1500);
    }
    await f.getByRole('listitem').filter({ hasText: parts[parts.length - 1] }).first().click();
  }
  await shot(page, 'picked');
}

async function dialogButton(page, label) {
  await page.getByRole('button', { name: label }).last().click();
}

async function openTestMessage(page) {
  await page.goto(`${BASE}/${lang}/mail/inbox`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  await page.getByText(SUBJECT).first().click();
  await page.waitForTimeout(3000);
  log('message open');
}

async function buttonsOf(page) {
  return page.$$eval('button,[role=button],[role=menuitem]', (els) => [...new Set(els.map((e) => (e.getAttribute('aria-label') || e.innerText || '').trim().replace(/\s+/g, ' ')).filter(Boolean))].slice(0, 120));
}

async function chooseFolderAndSave(page) {
  const f = await slotFrame(page, 'dialog');
  await f.locator('[role=listitem]').first().waitFor({ timeout: 20000 }).catch(() => {});
  await shot(page, 'folder-chooser');
  const target = f.getByRole('listitem').filter({ hasText: 'Mail attachments' });
  if (await target.count()) {
    await target.first().click();
    await page.waitForTimeout(1500);
  }
  await dialogButton(page, /Save here|Buraya kaydet/);
  const done = /Saved to filex|filex.e kaydedildi|Couldn|kaydedilemedi/;
  let text = '';
  for (let i = 0; i < 4 && !text; i += 1) {
    await page.waitForTimeout(1500);
    try {
      const d = await slotFrame(page, 'dialog');
      await d.getByText(done).first().waitFor({ timeout: 60000 });
      text = (await d.getByText(done).first().innerText()).trim();
    } catch (e) {
      log('retry', e.message.split('\n')[0]);
    }
  }
  log('save result:', text);
  await shot(page, 'saved');
  await dialogButton(page, /^(Close|Kapat)$/);
}

async function saveAttachmentStep(page) {
  await openTestMessage(page);
  log('buttons', JSON.stringify(await buttonsOf(page)));
  await shot(page, 'message');
  const preview = page.getByRole('button', { name: new RegExp(`^(Preview ${esc(ATTACHMENT)}|${esc(ATTACHMENT)} önizlemesi)$`) }).first();
  let card = preview.locator('xpath=..');
  for (let i = 0; i < 4 && !(await card.getByRole('button', { name: /^(More actions|Diğer işlemler|Daha fazla)/ }).count()); i += 1) {
    card = card.locator('xpath=..');
  }
  await card.hover();
  await card.getByRole('button', { name: /^(More actions|Diğer işlemler|Daha fazla)/ }).last().click();
  await page.waitForTimeout(800);
  await shot(page, 'attachment-menu');
  await page.getByText(/^(Save to filex|filex'e kaydet)$/).first().click();
  await chooseFolderAndSave(page);
}

async function saveMessageStep(page) {
  await openTestMessage(page);
  let btn = page.getByRole('button', { name: /Save message to filex|İletiyi filex'e kaydet/ });
  if (!(await btn.count())) {
    await page.getByRole('button', { name: /^(More|More actions|Diğer|Daha fazla)/i }).first().click();
    await page.waitForTimeout(800);
    btn = page.getByRole('menuitem', { name: /Save message to filex|İletiyi filex'e kaydet/ });
  }
  await btn.first().click();
  await chooseFolderAndSave(page);
}

async function offloadStep(page) {
  const big = 'out/large-file.bin';
  if (!fs.existsSync(big)) fs.writeFileSync(big, Buffer.alloc(12 * 1024 * 1024, 7));
  await openComposer(page);
  const input = page.locator('input[type=file]').first();
  await input.setInputFiles(big);
  const f = await slotFrame(page, 'dialog');
  await f.waitForSelector('text=/Upload it to filex|filex.e yükleyip/', { timeout: 30000 });
  await shot(page, 'offload-ask');
  await dialogButton(page, /Send as filex link|filex bağlantısı olarak gönder/);
  await page.waitForTimeout(1500);
  await shot(page, 'offload-uploading');
  await page.waitForFunction(() => [...document.querySelectorAll('[contenteditable=true]')].some((e) => /\/s\//.test(e.innerHTML)), null, { timeout: 120000 });
  await shot(page, 'offload-done');
  const body = await page.locator('[contenteditable=true]').first().innerText();
  log('body', body.replace(/\s+/g, ' ').slice(0, 300));
}

async function look(page) {
  await page.goto(`${BASE}/${lang}/mail/inbox`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(5000);
  log('frames', JSON.stringify(await frameTitles(page)));
  const buttons = await page.$$eval('button,[role=button],[role=menuitem]', (els) => [...new Set(els.map((e) => (e.getAttribute('aria-label') || e.innerText || '').trim().replace(/\s+/g, ' ')).filter(Boolean))].slice(0, 80));
  log('buttons', JSON.stringify(buttons));
  await shot(page, 'inbox');
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    locale: lang === 'tr' ? 'tr-TR' : 'en-US',
    timezoneId: 'Europe/Istanbul',
    colorScheme: theme === 'dark' ? 'dark' : 'light',
    viewport: width === 'narrow' ? { width: 390, height: 844 } : { width: 1400, height: 900 },
    ignoreHTTPSErrors: process.env.IGNORE_HTTPS_ERRORS === '1',
  });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || /filex/i.test(m.text())) log('console', m.type(), m.text().slice(0, 300)); });
  try {
    await signIn(page);
    if (step === 'connect') await connect(page);
    else if (step === 'allow') await allow(page);
    else if (step === 'second') await secondBrowser(page);
    else if (step === 'disconnect') await disconnectStep(page);
    else if (step === 'status') await statusStep(page);
    else if (step === 'look') await look(page);
    else if (step === 'attach' || step === 'link') {
      await openComposer(page);
      await attachMenu(page);
      await pick(page, (process.env.PICK || '').split('|'));
      await dialogButton(page, step === 'link' ? /Insert links|Bağlantı ekle/ : /^(Attach|Ekle)/);
      await page.waitForTimeout(4000);
      await shot(page, 'result');
      const body = await page.locator('[contenteditable=true]').first().innerHTML().catch(() => '');
      log('body has link', /\/s\//.test(body));
      const picked = (process.env.PICK || '').split('|').map((p) => p.split('/').pop()).filter(Boolean);
      const composer = page.locator('[role=dialog], form, section').filter({ has: page.locator('[contenteditable=true]') }).last();
      for (const name of picked) {
        log('attached', name, (await composer.getByText(name, { exact: true }).count()) > 0);
      }
    } else if (step === 'save') {
      await saveAttachmentStep(page);
    } else if (step === 'savemsg') {
      await saveMessageStep(page);
    } else if (step === 'offload') {
      await offloadStep(page);
    } else if (step === 'badkey') {
      await badKey(page);
    } else if (step === 'chooser') {
      await chooserOnly(page);
    } else if (step === 'addons') {
      await page.goto(`${BASE}/${lang}/settings`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(3000);
      const nav = page.locator('nav, aside').getByText(/^(Add-ons|Eklentiler)$/).first();
      await nav.scrollIntoViewIfNeeded();
      await nav.click();
      await page.waitForTimeout(2500);
      const fx = page.getByText(/^filex$/).last();
      await fx.click().catch(() => {});
      await page.waitForTimeout(2000);
      await shot(page, 'addons');
      await page.mouse.wheel(0, 600);
      await shot(page, 'addons-scrolled');
    } else if (step === 'settings') {
      await openSettings(page);
      await shot(page, 'settings');
    } else {
      log('unknown step');
    }
  } catch (e) {
    log('ERROR', e.message.split('\n')[0]);
    await shot(page, 'error').catch(() => {});
    fs.writeFileSync(`out/${tag}-error.html`, await page.content().catch(() => ''));
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
