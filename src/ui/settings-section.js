// Settings > Plugins > filex: connect a filex account with an API key, see
// which account is connected, disconnect.
//
// The key is typed into the webmail's own "Connect account" window
// (api.proxy.connect), never into this frame, and stays on the webmail server.

import { createElement as h, useCallback, useEffect, useState } from 'react';
import { Alert, Button, Field, Input, Row, Section, Stack, Text } from '@plugin-host/ui';
import hostApi from '@plugin-host';
import { adminServer, CREDENTIAL, connectedAccount, forgetServer, rememberServer, serverBase, whoAmI } from '../lib/client.js';
import { errorText } from '../lib/errors.js';
import { hostOf, normaliseServer, originOf } from '../lib/paths.js';

export function SettingsSection() {
  const api = hostApi;
  const t = api.i18n.t;
  const [state, setState] = useState({ phase: 'loading' });
  const [server, setServer] = useState('');
  const [fixed, setFixed] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    const admin = await adminServer(api);
    setFixed(admin);
    const account = await connectedAccount(api);
    if (!account) {
      setState({ phase: 'disconnected' });
      return;
    }
    try {
      const base = await serverBase(api);
      const me = await whoAmI(api, base);
      setState({ phase: 'connected', base, user: me.email || me.username || me.name });
    } catch (err) {
      setState({ phase: 'broken', base: account.origin });
      setError(errorText(t, err));
    }
  }, [api, t]);

  useEffect(() => {
    refresh().catch(() => setState({ phase: 'disconnected' }));
  }, [refresh]);

  async function connect() {
    setError('');
    const base = normaliseServer(fixed || server);
    if (!base) {
      setError(t('connect.badServer'));
      return;
    }
    setBusy(true);
    try {
      const result = await api.proxy.connect(CREDENTIAL, { mode: 'password', server: originOf(base) });
      if (!result || !result.connected) return;
      // The window lets the user change the address; keep the path only
      // when the origin is still the one typed here.
      await rememberServer(api, originOf(base) === result.origin ? base : result.origin);
      if (fixed && result.origin !== originOf(fixed)) {
        await api.proxy.disconnect(CREDENTIAL);
        await forgetServer(api);
        setError(t('connect.badServer'));
        return;
      }
      try {
        const me = await whoAmI(api, await serverBase(api));
        api.toast.success(t('connect.done', { host: hostOf(result.origin) }));
        setState({ phase: 'connected', base: await serverBase(api), user: me.email || me.username || me.name });
      } catch (err) {
        await api.proxy.disconnect(CREDENTIAL).catch(() => {});
        await forgetServer(api);
        setState({ phase: 'disconnected' });
        setError(t('connect.failed', { error: errorText(t, err) }));
      }
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    try {
      await api.proxy.disconnect(CREDENTIAL);
      await forgetServer(api);
      setState({ phase: 'disconnected' });
    } finally {
      setBusy(false);
    }
  }

  if (state.phase === 'loading') {
    return h(Section, { title: t('connect.title') }, h(Text, { tone: 'muted' }, t('connect.checking')));
  }

  if (state.phase === 'connected' || state.phase === 'broken') {
    return h(Section, { title: t('connect.title') },
      h(Stack, { gap: 3 },
        state.phase === 'connected'
          ? h(Text, null, t('connect.account', { host: hostOf(state.base), user: state.user }))
          : null,
        error ? h(Alert, { tone: 'danger' }, error) : null,
        h(Text, { tone: 'muted', size: 'xs' }, t('connect.privacy')),
        h(Row, { gap: 2 },
          h(Button, { variant: 'secondary', busy, onClick: disconnect }, t('connect.disconnect')))));
  }

  return h(Section, { title: t('connect.title'), description: t('connect.intro') },
    h(Stack, { gap: 3 },
      fixed
        ? h(Text, null, t('connect.serverFixed', { host: hostOf(fixed) }))
        : h(Field, { label: t('connect.server'), hint: t('connect.serverHint') },
          h(Input, {
            type: 'url',
            value: server,
            placeholder: 'https://files.example.com',
            autoComplete: 'url',
            onChange: (e) => setServer(e.target.value),
          })),
      h(Text, { tone: 'muted', size: 'xs' }, t('connect.keyHint')),
      error ? h(Alert, { tone: 'danger' }, error) : null,
      h(Row, { gap: 2 },
        h(Button, { busy, disabled: !fixed && !server.trim(), onClick: connect }, t('connect.button')))));
}
