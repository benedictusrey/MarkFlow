// Every built-in command, registered together.
import { registerAssistCommands } from './assist';
import { registerBackstageCommands } from './backstage';
import { registerClipboardCommands } from './clipboard';
import { registerContextualCommands } from './contextual';
import { registerEditCommands } from './edit';
import { registerExportCommands } from './export';
import { registerFileCommands } from './file';
import { registerFormatCommands } from './format';
import { registerHelpCommands } from './help';
import { registerInsertCommands } from './insert';
import { registerReviewCommands } from './review';
import { registerStatusCommands } from './status';
import { registerViewCommands } from './view';
import { registerWorkspaceCommands } from './workspace';

/** Register all built-in commands; returns a function that removes them again. */
export function registerAllBuiltins(): () => void {
  const offs = [
    registerFileCommands(),
    registerEditCommands(),
    registerClipboardCommands(),
    registerFormatCommands(),
    registerInsertCommands(),
    registerReviewCommands(),
    registerViewCommands(),
    registerAssistCommands(),
    registerHelpCommands(),
    registerBackstageCommands(),
    registerContextualCommands(),
    registerExportCommands(),
    registerStatusCommands(),
    registerWorkspaceCommands(),
  ];
  return () => offs.forEach((off) => off());
}
