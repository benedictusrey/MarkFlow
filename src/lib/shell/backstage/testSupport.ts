// Shared by the backstage tests: an in-memory backend for the commands the File pages call.
import { mockIPC } from '@tauri-apps/api/mocks';
import { defaultSettings, settings, type Settings } from '../../state/settings.svelte';

export interface Calls {
  list: Array<[string, unknown]>;
  of(cmd: string): unknown[];
}

function merge(base: Record<string, unknown>, patch: Record<string, unknown>): void {
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete base[k];
    else if (typeof v === 'object' && !Array.isArray(v) && typeof base[k] === 'object' && base[k] !== null && !Array.isArray(base[k])) merge(base[k] as Record<string, unknown>, v as Record<string, unknown>);
    else base[k] = v;
  }
}

/** Mock the backend. `handlers` answer particular commands; the settings commands behave like the real ones. */
export function mockBackend(handlers: Record<string, (args: Record<string, unknown>) => unknown> = {}, stored: Partial<Settings> = {}): Calls {
  const store = { ...defaultSettings(), ...stored } as unknown as Record<string, unknown>;
  const calls: Calls = {
    list: [],
    of: (cmd) => calls.list.filter(([c]) => c === cmd).map(([, a]) => a),
  };
  Object.assign(settings, defaultSettings());
  mockIPC((cmd, args) => {
    calls.list.push([cmd, args]);
    const handler = handlers[cmd];
    if (handler) return handler((args ?? {}) as Record<string, unknown>);
    switch (cmd) {
      case 'settings_get':
        return structuredClone(store);
      case 'settings_set':
        merge(store, (args as { patch: Record<string, unknown> }).patch);
        return structuredClone(store);
      case 'plugin:app|version':
        return '0.1.0';
      default:
        return null;
    }
  });
  return calls;
}

/** Let promises, effects and the DOM settle. */
export async function settle(): Promise<void> {
  const { tick } = await import('svelte');
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
    await tick();
  }
}
