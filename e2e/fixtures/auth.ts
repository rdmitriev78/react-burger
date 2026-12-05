import { expect, test as base } from '@playwright/test';

import { personalSnapshot } from '../../src/test/fixtures/orders/order-streams';
import { createdOrder } from '../../src/test/fixtures/orders/orders';
import { apiURL, baseURL, installApi } from './api';
import { ingredients } from './burger';
import { accessToken, refreshToken, user } from './session';

import type { TPending } from './api';
import type { Request } from '@playwright/test';

// Ввод отличается от ответа: профиль должен показать именно подтверждённые данные.
export const submittedUser = {
  name: `${user.name} draft`,
  email: `draft-${user.email}`,
};
export const credentials = { email: submittedUser.email, password: 'test-password' };
export const authResponse = { success: true, user, accessToken, refreshToken };

/** Пара токенов для сценариев обновления сессии. */
export const renewedTokens = {
  accessToken: 'Bearer e2e-renewed',
  refreshToken: 'e2e-renewed-refresh',
};

export { recoveryCode, recoveryEmail } from '../../src/test/fixtures/password-recovery';
export const recoveryResponse = { success: true, message: 'Подтверждено тестовым API' };

/** Флаг успешного запроса письма для сценариев, которые начинаются с формы сброса пароля. */
export const resetState = {
  cookies: [],
  origins: [
    {
      origin: baseURL,
      localStorage: [{ name: 'passwordResetRequested', value: 'true' }],
    },
  ],
};

/** Соответствие имён операций для теста методам и путям HTTP-запросов. */
const operations = {
  login: 'POST auth/login',
  register: 'POST auth/register',
  logout: 'POST auth/logout',
  user: 'GET auth/user',
  token: 'POST auth/token',
  forgot: 'POST password-reset',
  reset: 'POST password-reset/reset',
} as const;
type TOperation = keyof typeof operations;

/** Журналы и команды для сценариев входа, проверки сессии и восстановления пароля. */
type TAuthApi = {
  /**
   * Возвращает журнал запросов операции, включая автоматические ответы.
   * @param operation - Имя операции из `operations`, например `login` или `user`.
   */
  requests: (operation: TOperation) => Request[];
  /** URL попыток подключения к внешнему WebSocket, которые дошли до обработчика. */
  personalSockets: string[];
  /** Запросы деталей тестового заказа. */
  details: Request[];
  /** Попытки создать заказ в сценариях авторизации и переходов. */
  orders: Request[];
  /**
   * Отвечает на удержанный запрос выбранной операции.
   * @param operation - Имя операции, очередь которой нужно использовать.
   * @param index - Номер в очереди удержанных запросов этой операции, начиная с нуля.
   * @param body - Тело JSON-ответа.
   * @param options - Необязательные HTTP-статус `status` (по умолчанию 200) и флаг `confirmSession`.
   * Передавай `confirmSession` для успешного ответа, который должен подтвердить сессию или обновить токен.
   */
  reply: (
    operation: TOperation,
    index: number,
    body: unknown,
    options?: { status?: number; confirmSession?: boolean }
  ) => Promise<void>;
  /**
   * Имитирует сетевую отмену удержанного запроса выбранной операции.
   * @param operation - Имя операции, очередь которой нужно использовать.
   * @param index - Номер в очереди удержанных запросов этой операции, начиная с нуля.
   */
  abort: (operation: TOperation, index: number) => Promise<void>;
};

/**
 * Сценарий начинается в гостевом контексте, если тест не подготовил своё хранилище.
 * Каталог доступен сразу, а момент ответа на операцию авторизации выбирает тест.
 * Опция `autoUser` позволяет отвечать на проверку сессии сразу.
 */
export const test = base.extend<{
  auth: TAuthApi;
  autoUser: boolean;
  historyData: boolean;
  recoveredImageUrl: string | undefined;
}>({
  // По умолчанию тест стартует в состоянии гостя. Сценарии с сессией задают `sessionState`.
  storageState: { cookies: [], origins: [] },
  /** Автоматически отвечает на `GET /auth/user`, в том числе при повторном запуске App после перехода. */
  autoUser: [false, { option: true }],
  /** Разрешает личный поток заказов и запрос деталей после подтверждения сессии. */
  historyData: [false, { option: true }],
  /** URL изображения, для которого допустима отмена Firefox с последующей успешной загрузкой. */
  recoveredImageUrl: [undefined, { option: true }],
  auth: [
    /**
     * Перехватывает операции авторизации и восстановления и отдаёт тесту управление ответами.
     * @param fixtures - Вкладка `page` и опции `autoUser`, `historyData` и `recoveredImageUrl`.
     * @param use - Передаёт объект `auth` тесту и откладывает очистку до его завершения.
     */
    async ({ page, autoUser, historyData, recoveredImageUrl }, use): Promise<void> => {
      // Своя очередь на каждую операцию позволяет ответить на нужный запрос независимо от остальных.
      const queues: Record<TOperation, TPending[]> = {
        login: [],
        register: [],
        logout: [],
        user: [],
        token: [],
        forgot: [],
        reset: [],
      };
      // В журнал попадают и запросы `autoUser`, на которые фикстура отвечает сразу, минуя очереди.
      const journal: Record<TOperation, Request[]> = {
        login: [],
        register: [],
        logout: [],
        user: [],
        token: [],
        forgot: [],
        reset: [],
      };
      const personalSockets: string[] = [];
      const details: Request[] = [];
      const orders: Request[] = [];
      // Флаг управляет допуском запросов истории. Состояние сессии внутри приложения меняется своим кодом.
      let confirmed = false;
      let currentAccess = accessToken;
      const network = await installApi(page, {
        catalog: ingredients,
        recoveredImageUrls: recoveredImageUrl ? [recoveredImageUrl] : undefined,
        http: async (route): Promise<boolean> => {
          const request = route.request();
          const url = request.url();
          if (!url.startsWith(apiURL)) return false;
          const key = `${request.method()} ${url.slice(apiURL.length)}`;
          const operation = (Object.keys(operations) as TOperation[]).find(
            (name) => operations[name] === key
          );
          if (operation) {
            journal[operation].push(request);
            if (operation === 'user' && autoUser) {
              expect(request.headers().authorization).toBe(currentAccess);
              confirmed = true;
              await network.fulfill(route, { success: true, user });
            } else await network.hold(route, queues[operation]);
            return true;
          }
          if (key === `GET orders/${createdOrder._id}`) {
            details.push(request);
            if (!confirmed || !historyData)
              network.errors.push('Unexpected or premature personal details');
            await network.fulfill(route, { success: true, order: createdOrder });
            return true;
          }
          if (key === 'POST orders') orders.push(request);
          return false;
        },
        socket: (socket): boolean => {
          personalSockets.push(socket.url());
          // `currentAccess` хранится в формате заголовка, а URL личного потока содержит только значение токена.
          const expected = `wss://new-stellarburgers.education-services.ru/orders?token=${encodeURIComponent(currentAccess.replace(/^Bearer\s+/i, ''))}`;
          if (!historyData || !confirmed || socket.url() !== expected) return false;
          socket.send(JSON.stringify(personalSnapshot));
          return true;
        },
      });
      try {
        await use({
          requests: (operation) => journal[operation],
          personalSockets,
          details,
          orders,
          reply: async (operation, index, body, options = {}): Promise<void> => {
            await expect.poll(() => queues[operation].length).toBeGreaterThan(index);
            if (options.confirmSession && operation !== 'token') confirmed = true;
            // Обновлённый токен понадобится при следующей проверке сессии или подключении к личному потоку.
            if (operation === 'token' && options.confirmSession)
              currentAccess = renewedTokens.accessToken;
            await network.respond(queues[operation], index, body, options.status);
          },
          abort: (operation, index): Promise<void> =>
            network.abort(queues[operation], index),
        });
      } finally {
        await network.close(true);
      }
    },
    { auto: true },
  ],
});

export { expect } from '@playwright/test';
