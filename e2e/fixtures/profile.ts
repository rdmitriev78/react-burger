import { expect, test as base } from '@playwright/test';

import { apiURL, installApi } from './api';
import { ingredients } from './burger';
import { accessToken, sessionState, user } from './session';

import type { TPending } from './api';
import type { Request } from '@playwright/test';

// Ответ отличается от исходного user и введённого черновика, чтобы проверить источник данных формы.
export const confirmedUser = {
  name: 'Подтверждённое имя',
  email: 'confirmed-profile@example.test',
};

/** Успешный ответ на `PATCH /auth/user`, который используется по умолчанию. */
export const profileResponse = { success: true, user: confirmedUser };

/** Журналы и команды для сценариев просмотра и сохранения профиля. */
type TProfileApi = {
  /** Запросы `GET /auth/user`, подтверждающие сессию. */
  users: Request[];
  /** Запросы `PATCH /auth/user` в порядке отправки. */
  patches: Request[];
  /**
   * Отвечает на удержанный запрос сохранения профиля.
   * @param index - Номер запроса в `patches`, начиная с нуля.
   * @param body - Тело ответа. По умолчанию `profileResponse`.
   * @param status - HTTP-статус. По умолчанию 200.
   */
  respond: (index: number, body?: unknown, status?: number) => Promise<void>;
  /**
   * Имитирует сетевую отмену запроса сохранения.
   * @param index - Номер запроса в `patches`, начиная с нуля.
   */
  abort: (index: number) => Promise<void>;
};

/**
 * Токены готовы перед открытием страницы. Фикстура подтверждает сессию ответом на
 * `GET /auth/user`, а `PATCH` остаётся в ожидании, пока тест проверяет сохранение.
 */
export const test = base.extend<{ profile: TProfileApi }>({
  storageState: sessionState,
  profile: [
    /**
     * Сразу отвечает на проверку сессии и удерживает сохранение профиля до команды теста.
     * @param fixtures - Вкладка `page`, на которой перехватываются запросы профиля.
     * @param use - Передаёт объект `profile` тесту и откладывает очистку до его завершения.
     */
    async ({ page }, use): Promise<void> => {
      const users: Request[] = [];
      const patches: Request[] = [];
      const pending: TPending[] = [];
      const network = await installApi(page, {
        catalog: ingredients,
        forbidAuthPages: true,
        http: async (route): Promise<boolean> => {
          const request = route.request();
          if (request.url() !== `${apiURL}auth/user`) return false;
          expect(request.headers().authorization).toBe(accessToken);
          if (request.method() === 'GET') {
            users.push(request);
            await network.fulfill(route, { success: true, user });
          } else if (request.method() === 'PATCH') {
            patches.push(request);
            // Тест сам завершает PATCH, успевая проверить ожидание и повторные действия.
            await network.hold(route, pending);
          } else return false;
          return true;
        },
      });
      try {
        await use({
          users,
          patches,
          respond: (index, body = profileResponse, status = 200): Promise<void> =>
            network.respond(pending, index, body, status),
          abort: (index): Promise<void> => network.abort(pending, index),
        });
      } finally {
        // Неотвеченный PATCH — ошибка теста; освобождаем route даже при падении.
        await network.close(true);
      }
    },
    { auto: true },
  ],
});

export { expect } from '@playwright/test';
