// The plugin's one dialog slot; `view` picks what it shows.

import { createElement as h } from 'react';
import { Chooser } from './chooser.js';
import { OffloadDialog } from './offload-dialog.js';
import { SaveDialog } from './save-dialog.js';

export function PluginDialog(props) {
  if (props.view === 'offload') return h(OffloadDialog, props);
  if (props.view === 'save') return h(SaveDialog, props);
  if (props.view === 'choose-files') return h(Chooser, { mode: 'file', onResult: props.onResult });
  if (props.view === 'choose-folder') return h(Chooser, { mode: 'folder', onResult: props.onResult });
  return null;
}
