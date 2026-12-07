// @vitest-environment node
// Сценарий повторяет часть base-query-with-reauth.spec.ts исключительно
// в образовательных целях: для сравнения MSW с ручной подменой fetch.
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { burgerApi } from '@services/api/burger-api';
import { sessionEstablished } from '@services/auth/auth-slice';
import { createTestStorage } from '@services/auth/auth-test-utils';
import { readTokens, saveTokens } from '@services/auth/token-storage';
import { createTestStore } from '@services/store-test-utils';

const apiUrl = 'https://new-stellarburgers.education-services.ru/api';
const user = { name: 'Тест', email: 'test@example.test' };
const tokens = { accessToken: 'Bearer old', refreshToken: 'old-refresh' };
const renewed = { accessToken: 'Bearer new', refreshToken: 'new-refresh' };
const server = setupServer();

describe('baseQueryWithReauth через MSW', () => {
  let app: ReturnType<typeof createTestStore>;

  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
  });
  beforeEach(() => {
    vi.stubGlobal('localStorage', createTestStorage());
    app = createTestStore();
    saveTokens(tokens);
    app.dispatch(sessionEstablished(user));
  });
  afterEach(() => {
    app.dispatch(burgerApi.util.resetApiState());
    server.resetHandlers();
    vi.unstubAllGlobals();
  });
  afterAll(() => {
    server.close();
  });

  it('PATCH и GET пользователя разделяют один refresh', async () => {
    const body = { ...user, password: '' };
    const response = { success: true, user };
    const auth = app.getState().auth;
    const patchTokens: (string | null)[] = [];
    const getTokens: (string | null)[] = [];
    const refresh = vi.fn();
    let releaseRefresh!: () => void;
    const waiting = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });

    server.use(
      http.patch(`${apiUrl}/auth/user`, async ({ request }) => {
        const token = request.headers.get('authorization');
        patchTokens.push(token);
        expect(await request.json()).toEqual(body);
        if (token === tokens.accessToken) {
          return HttpResponse.json({}, { status: 401 });
        }
        expect(token).toBe(renewed.accessToken);
        return HttpResponse.json(response);
      }),
      http.get(`${apiUrl}/auth/user`, ({ request }) => {
        const token = request.headers.get('authorization');
        getTokens.push(token);
        if (token === tokens.accessToken) {
          return HttpResponse.json({}, { status: 401 });
        }
        expect(token).toBe(renewed.accessToken);
        return HttpResponse.json(response);
      }),
      http.post(`${apiUrl}/auth/token`, async ({ request }) => {
        refresh();
        expect(request.headers.get('authorization')).toBeNull();
        expect(await request.json()).toEqual({ token: tokens.refreshToken });
        // Удерживаем общий refresh, пока оба потребителя обрабатывают свои 401.
        await waiting;
        return HttpResponse.json({ success: true, ...renewed });
      })
    );

    const patch = app.dispatch(burgerApi.endpoints.updateCurrentUser.initiate(body));
    const get = app.dispatch(burgerApi.endpoints.getCurrentUser.initiate(auth.version));
    try {
      await vi.waitFor(() => {
        expect(patchTokens).toEqual([tokens.accessToken]);
        expect(getTokens).toEqual([tokens.accessToken]);
        expect(refresh).toHaveBeenCalledOnce();
      });
      expect(readTokens()).toEqual(tokens);
      expect(
        burgerApi.endpoints.updateCurrentUser.select(patch.requestId)(app.getState())
          .status
      ).toBe('pending');
      expect(
        burgerApi.endpoints.getCurrentUser.select(auth.version)(app.getState()).status
      ).toBe('pending');

      releaseRefresh();
      await expect(Promise.all([patch.unwrap(), get.unwrap()])).resolves.toEqual([
        response,
        response,
      ]);
      expect(patchTokens).toEqual([tokens.accessToken, renewed.accessToken]);
      expect(getTokens).toEqual([tokens.accessToken, renewed.accessToken]);
      expect(refresh).toHaveBeenCalledOnce();
      expect(readTokens()).toEqual(renewed);
      expect(app.getState().auth).toEqual(auth);
    } finally {
      // Освобождаем handler и завершаем запросы даже при отказе проверки выше.
      releaseRefresh();
      await Promise.all([patch, get]);
      get.unsubscribe();
    }
  });
});
