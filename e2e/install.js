// Installs filex.zip as an admin plugin, enabled and turned on for everyone.
//   BULWARK_URL, BULWARK_ADMIN_PASSWORD_FILE, PLUGIN_ZIP (default filex.zip)
const { request } = require('playwright');
const fs = require('fs');

const BASE = process.env.BULWARK_URL;

(async () => {
  const password = fs.readFileSync(process.env.BULWARK_ADMIN_PASSWORD_FILE, 'utf8').trim();
  const api = await request.newContext({ baseURL: BASE });
  const auth = await api.post('/api/admin/auth', { data: { password } });
  console.log('admin auth', auth.status());
  if (!auth.ok()) process.exit(1);
  const list = await api.get('/api/admin/plugins');
  const body = await list.json().catch(() => ({}));
  const plugins = Array.isArray(body) ? body : (body.plugins || []);
  console.log('plugins before', plugins.map((p) => `${p.id}@${p.version}:${p.enabled ? 'on' : 'off'}`).join(', ') || '-');
  if (plugins.some((p) => p.id === 'filex')) {
    const del = await api.delete('/api/admin/plugins', { data: { id: 'filex' } });
    console.log('remove old filex', del.status());
  }
  const res = await api.post('/api/admin/plugins', {
    multipart: { file: { name: 'filex.zip', mimeType: 'application/zip', buffer: fs.readFileSync(process.env.PLUGIN_ZIP || 'filex.zip') } },
  });
  console.log('install', res.status(), (await res.text()).slice(0, 300));
  if (!res.ok()) process.exit(1);
  const patch = await api.patch('/api/admin/plugins', { data: { id: 'filex', enabled: true, forceEnabled: true } });
  console.log('enable', patch.status(), (await patch.text()).slice(0, 200));
  const after = await api.get('/api/admin/plugins');
  const b2 = await after.json().catch(() => ({}));
  const p2 = Array.isArray(b2) ? b2 : (b2.plugins || []);
  const fx = p2.find((p) => p.id === 'filex');
  console.log('filex now', fx ? JSON.stringify({ version: fx.version, enabled: fx.enabled, forceEnabled: fx.forceEnabled, status: fx.status }) : 'missing');
  await api.dispose();
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
