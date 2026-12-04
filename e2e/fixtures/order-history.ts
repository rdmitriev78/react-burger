import { test as base } from '@playwright/test';

import { personalSnapshot } from '../../src/test/fixtures/orders/order-streams';
import { installOrderStream } from './order-stream';
import { accessToken, sessionState, user } from './session';

import type { TOrderStreamFixture } from './order-stream';
import type { Request } from '@playwright/test';

export const personalOrdersUrl =
  'wss://new-stellarburgers.education-services.ru/orders?token=e2e-access';

/** Подключения, запросы и команды для сценариев личной истории заказов. */
type THistoryApi = Omit<TOrderStreamFixture, 'detailRequests'> & {
  /** Запросы `GET /auth/user`, подтверждающие сессию. */
  users: Request[];

  /** Снимок журнала запросов деталей на момент чтения свойства. */
  detailRequests: readonly Request[];
};

/**
 * Личная история открывается с токенами в localStorage. Фикстура сразу отвечает
 * на проверку сессии, а снимки и ответы на запросы деталей управляются из теста.
 */
export const test = base.extend<{ snapshotOnConnect: boolean; history: THistoryApi }>({
  storageState: sessionState,

  /** Отправляет готовый снимок при каждом подключении. По умолчанию момент отправки выбирает тест. */
  snapshotOnConnect: [false, { option: true }],

  history: [
    /**
     * Имитирует личный поток для тестового токена и удерживает разрешённые запросы деталей.
     * @param fixtures - Вкладка `page` и опция автоматического снимка `snapshotOnConnect`.
     * @param use - Передаёт объект `history` тесту и откладывает очистку до его завершения.
     */
    async ({ page, snapshotOnConnect }, use): Promise<void> => {
      const users: Request[] = [];
      const { stream, close } = await installOrderStream(page, {
        socketUrl: personalOrdersUrl,
        snapshot: snapshotOnConnect ? personalSnapshot : undefined,
        confirmSession: async (route, network): Promise<void> => {
          const request = route.request();
          users.push(request);
          if ((await request.headerValue('authorization')) !== accessToken)
            network.errors.push('Session check has no expected access token');
          await network.fulfill(route, { success: true, user });
        },
      });
      try {
        await use({
          ...stream,
          users,
          get detailRequests(): readonly Request[] {
            return [...stream.detailRequests];
          },
        });
      } finally {
        await close();
      }
    },
    { auto: true },
  ],
});

export { expect } from '@playwright/test';
