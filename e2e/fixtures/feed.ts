import { test as base } from '@playwright/test';

import { publicSnapshot } from '../../src/test/fixtures/orders/order-streams';
import { installOrderStream } from './order-stream';

import type { TOrderStreamFixture } from './order-stream';

const publicFeedUrl = 'wss://new-stellarburgers.education-services.ru/orders/all';

/**
 * Публичная лента открывается в гостевом контексте. Каталог выдаётся сразу, а момент
 * получения снимка и ответа на разрешённый запрос деталей можно выбирать из теста.
 */
export const test = base.extend<{
  snapshotOnConnect: boolean;
  feed: TOrderStreamFixture;
}>({
  /** Отправляет готовый снимок при каждом подключении. По умолчанию момент отправки выбирает тест. */
  snapshotOnConnect: [false, { option: true }],
  feed: [
    /**
     * Перехватывает публичный поток и проверяет, что запрос деталей уходит без Authorization.
     * @param fixtures - Вкладка `page` и опция автоматического снимка `snapshotOnConnect`.
     * @param use - Передаёт объект `feed` тесту и откладывает очистку до его завершения.
     */
    async ({ page, snapshotOnConnect }, use): Promise<void> => {
      const { stream, close } = await installOrderStream(page, {
        socketUrl: publicFeedUrl,
        snapshot: snapshotOnConnect ? publicSnapshot : undefined,
        checkDetails: async (request, network): Promise<void> => {
          if ((await request.headerValue('authorization')) !== null)
            network.errors.push('Public order details request has Authorization');
        },
      });
      try {
        await use(stream);
      } finally {
        await close();
      }
    },
    { auto: true },
  ],
});

export { expect } from '@playwright/test';
