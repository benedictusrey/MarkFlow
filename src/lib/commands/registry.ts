// Command registry: single source of truth for ribbon, palette, shortcuts and context menus.
// Framework-agnostic plain TypeScript.

export type IconName = string;

/** Extend via declaration merging in later tasks. */
export interface CommandContext {
  platform: 'win' | 'mac';
}

export interface Command {
  id: string;
  title: string;
  icon?: IconName;
  keys?: string[];
  when?: (ctx: CommandContext) => boolean;
  enabled?: (ctx: CommandContext) => boolean;
  checked?: (ctx: CommandContext) => boolean;
  run: (ctx: CommandContext, arg?: unknown) => void | Promise<void>;
}

const commands = new Map<string, Command>();
const listeners = new Set<() => void>();
let provider: () => CommandContext = () => ({ platform: 'win' });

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
export async function execute(id: string, arg?: unknown): Promise<boolean> {
  const cmd = commands.get(id);
  if (!cmd) return false;
  const ctx = provider();
  if (cmd.when && !cmd.when(ctx)) return false;
  if (cmd.enabled && !cmd.enabled(ctx)) return false;
  await cmd.run(ctx, arg);
  return true;
}
