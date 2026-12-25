import { afterEach, describe, expect, it, vi } from 'vitest';
import { painted } from './painted';

afterEach(() => vi.unstubAllGlobals());

describe('painted', () => {
  it('waits for two frames', async () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
    let done = false;
    void painted().then(() => (done = true));
    await vi.waitFor(() => expect(frames).toHaveLength(1));
    frames[0]!(0);
    await Promise.resolve();
    expect(done).toBe(false);
    frames[1]!(0);
    await vi.waitFor(() => expect(done).toBe(true));
  });

  // A window that is out of sight may get no frames at all; the start must not hang on them.
  it('goes on where no frame ever comes', async () => {
    vi.stubGlobal('requestAnimationFrame', () => 0);
    await painted();
  });
});
