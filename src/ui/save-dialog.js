// "Save to filex" on an attachment or a message: saves at once into the
// configured filex folder, shows the progress, then where it went.

import { createElement as h, useEffect, useRef, useState } from 'react';
import { Alert, DialogButtons, ProgressBar, Stack, Text } from '@plugin-host/ui';
import hostApi from '@plugin-host';
import { saveAttachment, saveMessage } from '../lib/actions.js';
import { errorText } from '../lib/errors.js';

export function SaveDialog({ kind, emailId, blobId, name, folder, onResult }) {
  const api = hostApi;
  const t = api.i18n.t;
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const onProgress = (sent, total) => setProgress(total ? sent / total : null);
    const run = kind === 'message'
      ? saveMessage(api, { emailId, folder }, onProgress)
      : saveAttachment(api, { emailId, blobId, name, folder }, onProgress);
    run.then(setResult, (err) => setError(errorText(t, err)));
  }, [api, kind, emailId, blobId, name, folder, t]);

  const buttons = result
    ? [{ id: 'close', label: t('common.close'), variant: 'secondary' }, { id: 'open', label: t('common.open') }]
    : [{ id: 'close', label: error ? t('common.close') : t('common.cancel'), variant: 'secondary' }];

  function click(id) {
    if (id === 'open' && result) {
      api.ui.openExternalUrl(result.openUrl).catch(() => {});
      onResult({ path: result.address });
      return;
    }
    onResult(result ? { path: result.address } : null);
  }

  return h(Stack, { gap: 3 },
    error
      ? h(Alert, { tone: 'danger' }, t('save.failed', { error }))
      : result
        ? h(Text, null, t('save.saved', { path: result.address }))
        : h(Stack, { gap: 2 },
          h(Text, null, t('save.saving', { name })),
          h(ProgressBar, { value: progress, label: t('save.saving', { name }) })),
    h(DialogButtons, { buttons, onClick: click }));
}
