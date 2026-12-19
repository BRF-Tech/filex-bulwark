// Settings > Plugins > filex: connect a filex account, see which account is
// connected, disconnect.
//
// Connecting is "Allow" on filex's own sign-in page (filex 0.63 and later,
// lib/connect.js): the webmail approves the server in its "Connect account"
// window, filex opens in a new tab, the person signs in there and allows
// Bulwark, and the webmail server collects the key. A filex without it asks
// for an API key instead, typed into the webmail's own window
// (api.proxy.connect), never into this frame. Either way the key stays on the
// webmail server.

import { createElement as h, useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Field, Input, Row, Section, Stack, Text } from '@plugin-host/ui';
import hostApi from '@plugin-host';
import { adminServer, CREDENTIAL, connectedAccount, forgetServer, rememberServer, SERVER_KEY, serverBase, whoAmI } from '../lib/client.js';
import { allowSupport, RESULT_KEY, startAllow, webmailOrigin } from '../lib/connect.js';
import { errorText } from '../lib/errors.js';
import { hostOf, normaliseServer, originOf } from '../lib/paths.js';

/** How often the section looks whether the background finished the exchange. */
const WAIT_POLL_MS = 2000;

export function SettingsSection() {
  const api = hostApi;
  const t = api.i18n.t;
  const [state, setState] = useState({ phase: 'loading' });
  const [server, setServer] = useState('');
  const [fixed, setFixed] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const waitTimer = useRef(null);

  const refresh = useCallback(async () => {
    const admin = await adminServer(api);
    setFixed(admin);
    const account = await connectedAccount(api);
    if (!account) {
      setState({ phase: 'disconnected' });
      return;
    }
    let base = account.origin;
    try {
      base = await serverBase(api);
      const me = await whoAmI(api, base);
      setState({ phase: 'connected', base, user: me.email || me.username || me.name });
      // An address kept before 0.2.3 stayed in the browser it was connected
      // in: keeping it again takes it to the account's other browsers too.
      if (base !== account.origin && base !== admin) await rememberServer(api, base).catch(() => {});
    } catch (err) {
      setState({ phase: 'broken', base });
      setError(errorText(t, err));
    }
  }, [api, t]);

  useEffect(() => {
    refresh().catch(() => setState({ phase: 'disconnected' }));
  }, [refresh]);

  // The address can arrive after the section opened: settings sync brings it
  // from the browser it was connected in (Bulwark 1.22 and later).
  useEffect(() => {
    if (typeof api.storage.onChange !== 'function') return undefined;
    const off = api.storage.onChange(SERVER_KEY, () => {
      refresh().catch(() => {});
    });
    return typeof off === 'function' ? off : undefined;
  }, [api, refresh]);

  // While the person is in filex's tab: the background exchanges the code
  // (onOAuthCallback) and writes the outcome; this section looks for it.
  useEffect(() => {
    if (state.phase !== 'waiting') return undefined;
    const startedAt = state.since;
    const look = async () => {
      const result = await api.storage.get(RESULT_KEY).catch(() => null);
      if (result && typeof result === 'object' && typeof result.at === 'number' && result.at >= startedAt) {
        await api.storage.remove(RESULT_KEY).catch(() => {});
        if (result.ok) {
          await refresh();
          return;
        }
        await api.proxy.disconnect(CREDENTIAL).catch(() => {});
        setState({ phase: 'disconnected' });
        setError(result.error === 'access_denied' ? t('connect.denied') : t('connect.allowFailed'));
        return;
      }
      if (await connectedAccount(api)) await refresh();
    };
    waitTimer.current = setInterval(() => {
      look().catch(() => {});
    }, WAIT_POLL_MS);
    return () => clearInterval(waitTimer.current);
  }, [api, refresh, state.phase, state.since, t]);

  /** The API key, in the webmail's window: a filex without "Allow". */
  async function connectWithKey(base, origin) {
    const result = await api.proxy.connect(CREDENTIAL, { mode: 'password', server: origin });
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
  }

  async function connect() {
    setError('');
    const base = normaliseServer(fixed || server);
    if (!base) {
      setError(t('connect.badServer'));
      return;
    }
    setBusy(true);
    try {
      // The webmail approves the server; filex's own page signs the person in.
      const approved = await api.proxy.connect(CREDENTIAL, { mode: 'signin', server: originOf(base) });
      if (!approved || !approved.origin) return;
      if (fixed && approved.origin !== originOf(fixed)) {
        await api.proxy.disconnect(CREDENTIAL).catch(() => {});
        setError(t('connect.badServer'));
        return;
      }
      const chosen = originOf(base) === approved.origin ? base : approved.origin;
      const how = await allowSupport(api, chosen);
      if (how === 'allow') {
        const url = await startAllow(api, chosen);
        setState({ phase: 'waiting', base: chosen, url, since: Date.now() - 1000 });
        return;
      }
      if (how === 'disabled') {
        // filex 0.63 connects no app until its administrator trusts the
        // webmail's address: say who does what, and open nothing.
        await api.proxy.disconnect(CREDENTIAL).catch(() => {});
        setError(t('connect.notEnabled', { host: hostOf(chosen), origin: (await webmailOrigin(api)) || t('connect.thisWebmail') }));
        return;
      }
      await connectWithKey(chosen, approved.origin);
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  }

  async function cancelWaiting() {
    setBusy(true);
    try {
      await api.proxy.disconnect(CREDENTIAL).catch(() => {});
      setState({ phase: 'disconnected' });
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

  if (state.phase === 'waiting') {
    return h(Section, { title: t('connect.title') },
      h(Stack, { gap: 3 },
        h(Text, null, t('connect.waiting', { host: hostOf(state.base) })),
        h(Text, { tone: 'muted', size: 'xs' }, t('connect.waitingHint')),
        h(Row, { gap: 2 },
          h(Button, { variant: 'secondary', onClick: () => api.ui.openExternalUrl(state.url) }, t('connect.openAgain')),
          h(Button, { variant: 'secondary', busy, onClick: cancelWaiting }, t('common.cancel')))));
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
      h(Text, { tone: 'muted', size: 'xs' }, t('connect.allowHint')),
      error ? h(Alert, { tone: 'danger' }, error) : null,
      h(Row, { gap: 2 },
        h(Button, { busy, disabled: !fixed && !server.trim(), onClick: connect }, t('connect.button')))));
}
