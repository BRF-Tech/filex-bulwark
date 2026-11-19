// A large attachment: send it as a filex link instead? Uploads on "yes" and
// hands the composer the link lines (onBeforeBlobUpload's
// ExternalAttachmentResult); "attach" keeps the file in the message.

import { createElement as h, useState } from 'react';
import { Alert, DialogButtons, ProgressBar, Stack, Text } from '@plugin-host/ui';
import hostApi from '@plugin-host';
import { offloadFile, settingsOf } from '../lib/actions.js';
import { errorText } from '../lib/errors.js';
import { formatSize, localeOf, percent } from '../lib/format.js';

export function OffloadDialog({ fileId, name, size, onResult }) {
  const api = hostApi;
  const t = api.i18n.t;
  const [stage, setStage] = useState('ask');
  const [sent, setSent] = useState(0);
  const [error, setError] = useState('');

  async function upload() {
    setError('');
    setStage('uploading');
    try {
      const file = await api.upfiles.get(fileId);
      if (!file) throw new Error('the file is gone');
      const result = await offloadFile(api, fileId, file, (done) => setSent(done), (next) => setStage(next));
      onResult(result);
    } catch (err) {
      setStage('ask');
      setError(errorText(t, err));
    }
  }

  function click(id) {
    if (id === 'upload') {
      upload();
      return;
    }
    if (id === 'attach') {
      onResult({ action: 'attach' });
      return;
    }
    onResult(null);
  }

  const working = stage === 'uploading' || stage === 'linking';
  const buttons = [
    { id: 'cancel', label: t('common.cancel'), variant: 'secondary', disabled: working },
    { id: 'attach', label: t('offload.attach'), variant: 'secondary', disabled: working },
    { id: 'upload', label: t('offload.upload'), busy: working, disabled: working },
  ];

  return h(Stack, { gap: 3 },
    h(Text, null, t('offload.question', { name, size: formatSize(size, localeOf(api)) })),
    h(Text, { tone: 'muted', size: 'xs' }, t('offload.where', { folder: settingsOf(api).uploadFolder })),
    working
      ? h(Stack, { gap: 2 },
        h(Text, { size: 'xs' }, stage === 'linking' ? t('offload.linking') : t('offload.uploading', { percent: percent(sent, size) })),
        h(ProgressBar, { value: stage === 'linking' ? null : (size ? sent / size : null) }))
      : null,
    error ? h(Alert, { tone: 'danger' }, t('offload.failed', { error })) : null,
    h(DialogButtons, { buttons, onClick: click }));
}
