// Command registry: single source of truth for ribbon, palette, shortcuts and context menus.
// Framework-agnostic plain TypeScript.

export type IconName = string;

/** Extend via declaration merging in later tasks. */
export interface CommandContext {
  platform: 'win' | 'mac';
  /** How the command was started: from its shortcut, or from anything else (ribbon, palette, code). */
  source?: 'shortcut';
}

export interface Command {
  id: string;
  title: string;
  icon?: IconName;
  keys?: string[];
  /** A shortcut that is shown (tooltips, palette, shortcut list) but never bound: the browser or the editor handles the key itself. */
  shortcutHint?: string[];
  when?: (ctx: CommandContext) => boolean;
  enabled?: (ctx: CommandContext) => boolean;
  /** On or off; 'mixed' when the state is not known (shown as neither). */
  checked?: (ctx: CommandContext) => boolean | 'mixed';
  /** A note for the tooltip that is not a reason to disable (its state could not be read, say). */
  hint?: () => string | undefined;
  /** Why the command is unavailable, for its tooltip: a fixed reason, or one that depends on the situation. */
  disabledReason?: string | (() => string | undefined);
  run: (ctx: CommandContext, arg?: unknown) => void | Promise<void>;
}

const commands = new Map<string, Command>();
const listeners = new Set<() => void>();
/** macOS uses ⌘ for `Mod-` shortcuts; Windows and Linux use Ctrl. */
export function platformOf(userAgent: string): CommandContext['platform'] {
  return /Macintosh|Mac OS X/.test(userAgent) ? 'mac' : 'win';
}

const platform = platformOf(typeof navigator === 'undefined' ? '' : navigator.userAgent);
let provider: () => CommandContext = () => ({ platform });

function notify(): void {
  for (const l of [...listeners]) l();
}

export function setContextProvider(fn: () => CommandContext): void {
  provider = fn;
}

export function getContext(): CommandContext {
  return provider();
}

export function register(cmd: Command): () => void {
  if (commands.has(cmd.id)) throw new Error(`Command already registered: ${cmd.id}`);
  commands.set(cmd.id, cmd);
  notify();
  return () => {
    if (commands.get(cmd.id) === cmd) {
      commands.delete(cmd.id);
      notify();
    }
  };
}

export function get(id: string): Command | undefined {
  return commands.get(id);
}

export function all(): Command[] {
  return [...commands.values()];
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** True if the command ran; false if unknown, hidden or disabled. */
export async function execute(id: string, arg?: unknown, source?: 'shortcut'): Promise<boolean> {
  const cmd = commands.get(id);
  if (!cmd) return false;
  const ctx: CommandContext = source ? { ...provider(), source } : provider();
  if (cmd.when && !cmd.when(ctx)) return false;
  if (cmd.enabled && !cmd.enabled(ctx)) return false;
  await cmd.run(ctx, arg);
  return true;
}
