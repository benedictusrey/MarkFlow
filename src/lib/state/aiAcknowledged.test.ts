import { beforeEach, describe, expect, it } from 'vitest';
import { defaultSettings } from './settings.svelte';
import { isOrigin, noteSettingsFile, validateSettingsWrite } from './settingsFile';

describe('settings validation of ai.acknowledged', () => {
  const file = 'C:\\Users\\x\\settings.json';
  beforeEach(() => noteSettingsFile(file));
  const check = (ai: unknown) => validateSettingsWrite(file, JSON.stringify({ ai }));

  it('defaults to no origins', () => {
    expect(defaultSettings().ai.acknowledged).toEqual([]);
  });

  it('accepts a list of origins, and none at all', () => {
    expect(check({ acknowledged: ['https://api.anthropic.com', 'http://localhost:11434'] })).toBeNull();
    expect(check({ acknowledged: [] })).toBeNull();
    expect(check({})).toBeNull();
  });

  it('refuses anything that is not a list of origins, saying what to do', () => {
    for (const bad of ['x', 5, [5], ['ftp://a.com'], ['https://a.com/v1'], ['a.com'], [''], ['https://a.com', 'https://a.com'], ['https://u:p@a.com'], ['HTTPS://A.COM']]) {
      expect(check({ acknowledged: bad }), JSON.stringify(bad)).toContain('ai.acknowledged');
    }
  });

  it('knows an origin from an address with a path', () => {
    expect(isOrigin('https://api.openai.com')).toBe(true);
    expect(isOrigin('http://127.0.0.1:1234')).toBe(true);
    expect(isOrigin('https://api.openai.com/v1')).toBe(false);
    expect(isOrigin('https://api.openai.com/')).toBe(false);
  });
});
