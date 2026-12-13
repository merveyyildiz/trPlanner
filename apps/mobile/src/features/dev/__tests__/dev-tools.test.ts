import { devToolsEnabledFor, isDevToolsEnabled } from '../dev-tools';

describe('devToolsEnabledFor', () => {
  it('is on in a dev build regardless of the flag', () => {
    expect(devToolsEnabledFor(true, undefined)).toBe(true);
    expect(devToolsEnabledFor(true, '0')).toBe(true);
  });

  it('is on in a release build only for the exact flag value "1"', () => {
    expect(devToolsEnabledFor(false, '1')).toBe(true);
    expect(devToolsEnabledFor(false, undefined)).toBe(false);
    expect(devToolsEnabledFor(false, '')).toBe(false);
    expect(devToolsEnabledFor(false, '0')).toBe(false);
    expect(devToolsEnabledFor(false, 'true')).toBe(false);
  });
});

describe('isDevToolsEnabled', () => {
  const original = process.env.EXPO_PUBLIC_DEV_TOOLS;
  const globalWithDev = globalThis as { __DEV__?: boolean };
  const originalDev = globalWithDev.__DEV__;
  afterEach(() => {
    globalWithDev.__DEV__ = originalDev;
    if (original === undefined) delete process.env.EXPO_PUBLIC_DEV_TOOLS;
    else process.env.EXPO_PUBLIC_DEV_TOOLS = original;
  });

  it('reads __DEV__ and the env flag', () => {
    globalWithDev.__DEV__ = false;
    delete process.env.EXPO_PUBLIC_DEV_TOOLS;
    expect(isDevToolsEnabled()).toBe(false);
    process.env.EXPO_PUBLIC_DEV_TOOLS = '1';
    expect(isDevToolsEnabled()).toBe(true);
    globalWithDev.__DEV__ = true;
    delete process.env.EXPO_PUBLIC_DEV_TOOLS;
    expect(isDevToolsEnabled()).toBe(true);
  });
});
