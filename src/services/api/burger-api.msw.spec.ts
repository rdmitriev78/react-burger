// @vitest-environment node
// Часть проверок дублирует burger-api.spec.ts исключительно
// в образовательных целях: для сравнения MSW с ручной
// подменой fetch средствами Vitest.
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
import { sessionEnded, sessionEstablished } from '@services/auth/auth-slice';
import { createTestStorage } from '@services/auth/auth-test-utils';
import { readTokens, saveTokens } from '@services/auth/token-storage';
import { createTestStore } from '@services/store-test-utils';

import type { TIngredient } from '@app-types/ingredient';

const ingredients: TIngredient[] = [
  {
    _id: 'msw-bun',
    name: 'Тестовая булка',
    type: 'bun',
    proteins: 10,
    fat: 5,
    carbohydrates: 20,
    calories: 165,
    price: 100,
    image: 'https://example.test/bun.png',
    image_mobile: 'https://example.test/bun-mobile.png',
    image_large: 'https://example.test/bun-large.png',
    __v: 0,
  },
];
const apiUrl = 'https://new-stellarburgers.education-services.ru/api';
const ingredientsUrl = `${apiUrl}/ingredients`;
const user = { name: 'Тест', email: 'test@example.test' };
const tokens = { accessToken: 'Bearer old', refreshToken: 'old-refresh' };

// MSW перехватывает HTTP: store, RTK Query и обработка ответа остаются настоящими.
const server = setupServer(
  http.get(ingredientsUrl, ({ request }) => {
    expect(request.headers.get('authorization')).toBeNull();
    return HttpResponse.json({ success: true, data: ingredients });
  })
);

describe('HTTP-контракты burgerApi через MSW', () => {
  let app: ReturnType<typeof createTestStore>;

  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
  });
  beforeEach(() => {
    // Подменяем только хранилище; HTTP по-прежнему перехватывает MSW.
    vi.stubGlobal('localStorage', createTestStorage());
    app = createTestStore();
  });
  afterEach(() => {
    app.dispatch(burgerApi.util.resetApiState());
    // Убираем переопределения ответов, чтобы они не влияли на следующий тест.
    server.resetHandlers();
    vi.unstubAllGlobals();
  });
  afterAll(() => {
    server.close();
  });

  const loadIngredients = async (): Promise<TIngredient[]> => {
    const query = app.dispatch(burgerApi.endpoints.getIngredients.initiate());
    try {
      return await query.unwrap();
    } finally {
      query.unsubscribe();
    }
  };

  it('возвращает массив ингредиентов из успешного HTTP-ответа', async () => {
    await expect(loadIngredients()).resolves.toEqual(ingredients);
  });

  it('передаёт HTTP 500 и тело ошибки вызывающему коду', async () => {
    const body = { success: false, message: 'Сервис временно недоступен' };
    // use добавляет обработчик с приоритетом над исходным успешным ответом.
    server.use(http.get(ingredientsUrl, () => HttpResponse.json(body, { status: 500 })));

    await expect(loadIngredients()).rejects.toEqual({ status: 500, data: body });
  });

  it.each([
    { name: 'null', body: null },
    { name: 'success: false', body: { success: false, data: ingredients } },
    { name: 'нет data', body: { success: true } },
    { name: 'data другого типа', body: { success: true, data: {} } },
    { name: 'пустой массив data', body: { success: true, data: [] } },
  ])('отклоняет HTTP 200 с некорректной оболочкой: $name', async ({ body }) => {
    server.use(http.get(ingredientsUrl, () => HttpResponse.json(body)));

    // HTTP успешен, но validateStatus endpoint отклоняет неправильные данные.
    await expect(loadIngredients()).rejects.toEqual({ status: 200, data: body });
  });

  describe.each([401, 403])(
    'публичные методы при сохранённых токенах и HTTP %s',
    (status) => {
      it('getIngredients не передаёт access-токен и не обновляет сессию', async () => {
        saveTokens(tokens);
        app.dispatch(sessionEstablished(user));
        const auth = app.getState().auth;
        const received = vi.fn();
        const refresh = vi.fn(() => HttpResponse.json({ success: true, ...tokens }));
        server.use(
          http.get(ingredientsUrl, ({ request }) => {
            received();
            expect(request.headers.get('authorization')).toBeNull();
            return HttpResponse.json({}, { status });
          }),
          http.post(`${apiUrl}/auth/token`, refresh)
        );

        await expect(loadIngredients()).rejects.toEqual({ status, data: {} });
        expect(received).toHaveBeenCalledOnce();
        expect(refresh).not.toHaveBeenCalled();
        expect(readTokens()).toEqual(tokens);
        expect(app.getState().auth).toEqual(auth);
      });
    }
  );

  it('не отменяет публичный каталог при авторизации', async () => {
    saveTokens(tokens);
    const received = vi.fn();
    let releaseResponse!: () => void;
    const waiting = new Promise<void>((resolve) => {
      releaseResponse = resolve;
    });
    server.use(
      http.get(ingredientsUrl, async ({ request }) => {
        received();
        expect(request.headers.get('authorization')).toBeNull();
        // Ответ удерживается до смены сессии, без задержки по таймеру.
        await waiting;
        return HttpResponse.json({ success: true, data: ingredients });
      })
    );

    const result = loadIngredients();
    try {
      await vi.waitFor(() => expect(received).toHaveBeenCalledOnce());
      app.dispatch(sessionEnded());
      app.dispatch(sessionEstablished(user));
      expect(burgerApi.endpoints.getIngredients.select()(app.getState()).status).toBe(
        'pending'
      );
    } finally {
      releaseResponse();
    }
    await expect(result).resolves.toEqual(ingredients);
    expect(received).toHaveBeenCalledOnce();
  });

  it.each(['', 'x'])('PATCH передаёт все поля и токен, пароль=%j', async (password) => {
    saveTokens(tokens);
    const body = { ...user, password };
    const received = vi.fn();
    server.use(
      http.patch(`${apiUrl}/auth/user`, async ({ request }) => {
        received();
        expect(request.headers.get('authorization')).toBe(tokens.accessToken);
        expect(await request.json()).toEqual(body);
        return HttpResponse.json({ success: true, user });
      })
    );

    await expect(
      app.dispatch(burgerApi.endpoints.updateCurrentUser.initiate(body)).unwrap()
    ).resolves.toEqual({ success: true, user });
    expect(received).toHaveBeenCalledOnce();
  });

  it('logout отправляет переданный refresh-токен и возвращает HTTP-ответ без auth-эффектов', async () => {
    saveTokens(tokens);
    app.dispatch(sessionEstablished(user));
    const auth = app.getState().auth;
    const body = { success: true, message: 'Successful logout' };
    const received = vi.fn();
    // Отличающийся токен позволяет проверить передачу аргумента, а не чтение storage.
    const requestBody = { token: 'request-refresh' };
    server.use(
      http.post(`${apiUrl}/auth/logout`, async ({ request }) => {
        received();
        expect(request.headers.get('authorization')).toBeNull();
        expect(await request.json()).toEqual(requestBody);
        return HttpResponse.json(body);
      })
    );

    await expect(
      app.dispatch(burgerApi.endpoints.logout.initiate(requestBody)).unwrap()
    ).resolves.toEqual(body);
    expect(received).toHaveBeenCalledOnce();
    expect(readTokens()).toEqual(tokens);
    expect(app.getState().auth).toEqual(auth);
  });

  it('logout сохраняет токены и передаёт сетевую ошибку без повтора', async () => {
    saveTokens(tokens);
    const received = vi.fn();
    server.use(
      http.post(`${apiUrl}/auth/logout`, () => {
        received();
        // Сетевой сбой отличается от ответа сервера с HTTP 500.
        return HttpResponse.error();
      })
    );

    await expect(
      app
        .dispatch(burgerApi.endpoints.logout.initiate({ token: tokens.refreshToken }))
        .unwrap()
    ).rejects.toMatchObject({ status: 'FETCH_ERROR' });
    expect(received).toHaveBeenCalledOnce();
    expect(readTokens()).toEqual(tokens);
  });
});
