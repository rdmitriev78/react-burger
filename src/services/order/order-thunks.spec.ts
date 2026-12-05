// @vitest-environment node
import { testIngredients } from '@/test/fixtures/ingredients/ingredients';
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
import {
  checkingSession,
  sessionEnded,
  sessionEstablished,
  sessionFailed,
} from '@services/auth/auth-slice';
import { createTestStorage } from '@services/auth/auth-test-utils';
import { saveTokens } from '@services/auth/token-storage';
import { addIngredient, setBun } from '@services/constructor/constructor-slice';
import { createTestStore } from '@services/store-test-utils';

import {
  orderSubmissionFailed,
  orderSubmissionStopped,
  orderSubmissionSucceeded,
} from './order-slice';
import { stopWaiting, submitOrder } from './order-thunks';

const ordersUrl = 'https://new-stellarburgers.education-services.ru/api/orders';
const response = { success: true, name: 'Тестовый бургер', order: { number: 123 } };
const expectedSuccess = {
  status: 'success',
  orderResult: { orderNumber: 123, name: response.name },
};
const expectedError = {
  status: 'error',
  message: 'Ошибка при отправке заказа, повторите позже',
};
const tokens = { accessToken: 'Bearer test-access', refreshToken: 'test-refresh' };
const [bun, main] = testIngredients;
const ids = [bun._id, main._id, main._id, bun._id];

const deferred = <T>(): { promise: Promise<T>; resolve: (value: T) => void } => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
};

// Наблюдаем только таймер операции, а не количество таймеров RTK Query/MSW.
const observeOrderTimer = (): (() => void) => {
  const scheduled = vi.spyOn(globalThis, 'setTimeout');
  const cleared = vi.spyOn(globalThis, 'clearTimeout');
  return () => {
    const index = scheduled.mock.calls.findIndex(([, delay]) => delay === 60_000);
    expect(index).toBeGreaterThanOrEqual(0);
    const handle = scheduled.mock.results[index]?.value as
      | ReturnType<typeof setTimeout>
      | undefined;
    expect(handle).toBeDefined();
    expect(cleared).toHaveBeenCalledWith(handle);
  };
};

let requests: Request[];
let respond: (request: Request) => Response | Promise<Response>;
const server = setupServer(
  http.post(ordersUrl, ({ request }) => {
    requests.push(request);
    return respond(request);
  })
);

const holdResponse = (): {
  entered: Promise<Request>;
  finished: Promise<void>;
  release: () => void;
} => {
  const entered = deferred<Request>();
  const waiting = deferred<void>();
  const finished = deferred<void>();
  respond = async (request): Promise<Response> => {
    entered.resolve(request);
    await waiting.promise;
    finished.resolve();
    return HttpResponse.json(response);
  };
  return {
    entered: entered.promise,
    finished: finished.promise,
    release: () => waiting.resolve(),
  };
};

describe('прикладные операции оформления заказа', () => {
  let app: ReturnType<typeof createTestStore>;
  const authenticate = (): void => {
    app.dispatch(sessionEstablished({ name: 'Тест', email: 'test@example.test' }));
  };

  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
  });
  beforeEach(() => {
    vi.stubGlobal('localStorage', createTestStorage());
    requests = [];
    respond = (): Response => HttpResponse.json(response);
    app = createTestStore();
    saveTokens(tokens);
    app.dispatch(setBun({ ...bun, type: 'bun' }));
    app.dispatch(addIngredient({ ...main, type: 'main' }));
    app.dispatch(addIngredient({ ...main, type: 'main' }));
  });
  afterEach(() => {
    app.dispatch(burgerApi.util.resetApiState());
    server.resetHandlers();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  afterAll(() => {
    server.close();
  });

  it('сохраняет результат успешного заказа, очищает состав и освобождает таймер', async () => {
    authenticate();
    const assertTimerCleared = observeOrderTimer();
    await app.dispatch(submitOrder(ids));
    expect(requests).toHaveLength(1);
    expect(await requests[0].json()).toEqual({ ingredients: ids });
    expect(requests[0].headers.get('authorization')).toBe(tokens.accessToken);
    expect(app.getState().orderSubmission).toEqual(expectedSuccess);
    expect(app.getState().burgerConstructor).toEqual({ bun: null, ingredients: [] });
    assertTimerCleared();
  });

  it('stopWaiting отменяет HTTP и сохраняет stopped после позднего ответа', async () => {
    authenticate();
    const held = holdResponse();
    const assertTimerCleared = observeOrderTimer();
    const composition = app.getState().burgerConstructor;
    const pending = app.dispatch(submitOrder(ids));
    try {
      const request = await held.entered;
      expect(request.signal.aborted).toBe(false);
      app.dispatch(stopWaiting());
      expect(request.signal.aborted).toBe(true);
      await pending;
      expect(app.getState().orderSubmission).toEqual({ status: 'stopped' });
      expect(app.getState().burgerConstructor).toEqual(composition);
      assertTimerCleared();
    } finally {
      held.release();
      await pending;
    }
    await held.finished;
    expect(requests).toHaveLength(1);
    expect(app.getState().orderSubmission).toEqual({ status: 'stopped' });
    expect(app.getState().burgerConstructor).toEqual(composition);
  });

  it('на границе 60 секунд отменяет запрос, сохраняет состав и разрешает повтор', async () => {
    authenticate();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const assertTimerCleared = observeOrderTimer();
    const held = holdResponse();
    const composition = app.getState().burgerConstructor;
    const pending = app.dispatch(submitOrder(ids));
    try {
      const request = await held.entered;
      await vi.advanceTimersByTimeAsync(59_999);
      expect(app.getState().orderSubmission).toEqual({ status: 'submitting' });
      expect(request.signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(request.signal.aborted).toBe(true);
      await pending;
      expect(app.getState().orderSubmission).toEqual(expectedError);
      expect(app.getState().burgerConstructor).toEqual(composition);
      assertTimerCleared();
    } finally {
      held.release();
      await pending;
    }
    await held.finished;
    respond = (): Response => HttpResponse.json(response);
    await app.dispatch(submitOrder(ids));
    expect(requests).toHaveLength(2);
    expect(app.getState().orderSubmission).toEqual(expectedSuccess);
    expect(app.getState().burgerConstructor).toEqual({ bun: null, ingredients: [] });
  });

  it.each(['unknown', 'checking', 'anonymous', 'error'] as const)(
    'не начинает отправку при неподтверждённом статусе сессии %s',
    async (status) => {
      if (status === 'checking') app.dispatch(checkingSession());
      if (status === 'anonymous') app.dispatch(sessionEnded());
      if (status === 'error') app.dispatch(sessionFailed('Нет сети'));
      expect(app.getState().auth.status).toBe(status);
      const before = app.getState();
      // Токены сохранены: запрет определяется подтверждённой сессией, а не storage.
      await app.dispatch(submitOrder(ids));
      expect(requests).toHaveLength(0);
      expect(app.getState()).toBe(before);
    }
  );

  it('синхронно открывает окно и блокирует второй вызов до ответа первого', async () => {
    authenticate();
    const composition = app.getState().burgerConstructor;
    const held = holdResponse();
    const pending = app.dispatch(submitOrder(ids));
    let duplicate: Promise<void> | undefined;
    let duplicateFinished = false;
    try {
      expect(app.getState().orderSubmission).toEqual({ status: 'submitting' });
      expect(app.getState().modal).toEqual({ type: 'order', source: 'application' });
      expect(app.getState().burgerConstructor).toEqual(composition);
      // Другие ID обнаружат подмену аргументов вторым быстрым вызовом.
      duplicate = app
        .dispatch(submitOrder(['another-bun', 'another-filling']))
        .then(() => {
          duplicateFinished = true;
        });
      const request = await held.entered;
      // Заблокированный вызов завершается, пока первый ещё ждёт HTTP-ответа.
      expect(duplicateFinished).toBe(true);
      expect(requests).toHaveLength(1);
      expect(await request.json()).toEqual({ ingredients: ids });
      expect(request.headers.get('authorization')).toBe(tokens.accessToken);
      expect(app.getState().orderSubmission).toEqual({ status: 'submitting' });
      expect(app.getState().burgerConstructor).toEqual(composition);
    } finally {
      held.release();
      await Promise.all([pending, duplicate]);
    }
    expect(requests).toHaveLength(1);
    expect(app.getState().orderSubmission).toEqual(expectedSuccess);
    expect(app.getState().burgerConstructor).toEqual({ bun: null, ingredients: [] });
  });

  it.each([
    ['HTTP 500', (): Response => HttpResponse.json({ success: false }, { status: 500 })],
    ['сеть', (): Response => HttpResponse.error()],
    [
      'неправильный ответ HTTP 200',
      (): Response =>
        HttpResponse.json({ success: true, name: '', order: { number: 0 } }),
    ],
  ] as const)(
    'при ошибке %s сохраняет состав и освобождает таймер',
    async (_name, reply) => {
      authenticate();
      const composition = app.getState().burgerConstructor;
      const assertTimerCleared = observeOrderTimer();
      respond = reply;
      await app.dispatch(submitOrder(ids));
      expect(requests).toHaveLength(1);
      expect(app.getState().orderSubmission).toEqual(expectedError);
      expect(app.getState().burgerConstructor).toEqual(composition);
      assertTimerCleared();
    }
  );

  it('после ошибки повторно отправляет сохранённый состав и принимает новый результат', async () => {
    authenticate();
    const composition = app.getState().burgerConstructor;
    respond = (): Response => HttpResponse.json({}, { status: 500 });
    await app.dispatch(submitOrder(ids));
    expect(app.getState().orderSubmission).toEqual(expectedError);
    expect(app.getState().burgerConstructor).toEqual(composition);
    respond = (): Response =>
      HttpResponse.json({
        ...response,
        name: 'Повторный заказ',
        order: { number: 456 },
      });
    const pending = app.dispatch(submitOrder(ids));
    expect(app.getState().orderSubmission).toEqual({ status: 'submitting' });
    await pending;
    expect(requests).toHaveLength(2);
    expect(await requests[1].json()).toEqual({ ingredients: ids });
    expect(app.getState().orderSubmission).toEqual({
      status: 'success',
      orderResult: { orderNumber: 456, name: 'Повторный заказ' },
    });
    expect(app.getState().burgerConstructor).toEqual({ bun: null, ingredients: [] });
  });

  it.each([
    { type: 'test/idle' },
    orderSubmissionFailed('Нет сети'),
    orderSubmissionStopped(),
    orderSubmissionSucceeded({ orderNumber: 123, name: response.name }),
  ])('stopWaiting вне отправки не меняет состояние после $type', (action) => {
    app.dispatch(action);
    const before = app.getState();
    app.dispatch(stopWaiting());
    expect(app.getState()).toBe(before);
    expect(requests).toHaveLength(0);
  });
});
