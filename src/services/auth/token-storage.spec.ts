// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestStorage } from './auth-test-utils';
import { clearTokens, readTokens, saveTokens } from './token-storage';

describe('хранение токенов сессии', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createTestStorage());
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('сохраняет только пару токенов и очищает неполную пару', () => {
    expect(readTokens()).toBeNull();
    saveTokens({ accessToken: 'Bearer test', refreshToken: 'refresh' });
    expect(readTokens()).toEqual({
      accessToken: 'Bearer test',
      refreshToken: 'refresh',
    });
    expect(localStorage.length).toBe(2);
    localStorage.removeItem('refreshToken');
    expect(readTokens()).toBeNull();
    expect(localStorage.length).toBe(0);
    saveTokens({ accessToken: 'Bearer test', refreshToken: 'refresh' });
    clearTokens();
    expect(readTokens()).toBeNull();
  });

  it('убирает частичную запись при отказе хранилища', () => {
    const original = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (key === 'refreshToken') throw new Error('Denied');
      original(key, value);
    });
    expect(() =>
      saveTokens({ accessToken: 'Bearer test', refreshToken: 'refresh' })
    ).toThrow();
    expect(localStorage.length).toBe(0);
  });

  it('сообщает об ошибке чтения недоступного хранилища', () => {
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
      throw new Error('Denied');
    });
    expect(readTokens).toThrow('Denied');
  });
});
