// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestStorage } from '@services/auth/auth-test-utils';

import {
  clearPasswordResetRequest,
  hasPasswordResetRequest,
  markPasswordResetRequested,
} from './password-recovery-storage';

describe('хранение флага восстановления пароля', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createTestStorage());
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('сохраняет только флаг и не затрагивает другие ключи', () => {
    localStorage.setItem('another-key', 'retained');
    expect(hasPasswordResetRequest()).toBe(false);
    markPasswordResetRequested();
    expect(hasPasswordResetRequest()).toBe(true);
    expect(localStorage.getItem('passwordResetRequested')).toBe('true');
    expect(localStorage.length).toBe(2);
    clearPasswordResetRequest();
    expect(hasPasswordResetRequest()).toBe(false);
    expect(localStorage.getItem('another-key')).toBe('retained');
  });

  it.each(['false', '1', '', 'TRUE'])('не принимает значение флага %j', (value) => {
    localStorage.setItem('passwordResetRequested', value);
    expect(hasPasswordResetRequest()).toBe(false);
  });

  it.each(['getItem', 'setItem', 'removeItem'] as const)(
    'передаёт ошибку %s вызывающей форме',
    (method) => {
      vi.spyOn(localStorage, method).mockImplementation(() => {
        throw new Error('Storage denied');
      });
      const operation = {
        getItem: hasPasswordResetRequest,
        setItem: markPasswordResetRequested,
        removeItem: clearPasswordResetRequest,
      }[method];
      expect(operation).toThrow('Storage denied');
    }
  );
});
