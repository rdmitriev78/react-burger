// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { needsTokenRefresh } from './auth-error';

describe('условия обновления токена', () => {
  it.each([401, 403])(
    'обновляет токен только при включённой политике и отправленном токене (%s)',
    (status) => {
      const error = { status, data: { message: 'Любой текст' } };
      expect(needsTokenRefresh(true, 'Bearer test', error)).toBe(true);
      expect(needsTokenRefresh(true, undefined, error)).toBe(false);
      expect(needsTokenRefresh(false, 'Bearer test', error)).toBe(false);
      expect(needsTokenRefresh(false, undefined, error)).toBe(false);
    }
  );

  it('не обновляет токен при сетевых, серверных ошибках и некорректном HTTP 200', () => {
    for (const status of [200, 400, 500])
      expect(needsTokenRefresh(true, 'Bearer test', { status, data: null })).toBe(false);
    expect(
      needsTokenRefresh(true, 'Bearer test', {
        status: 'FETCH_ERROR',
        error: 'Ошибка',
      })
    ).toBe(false);
    expect(needsTokenRefresh(true, 'Bearer test', undefined)).toBe(false);
  });
});
