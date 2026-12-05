import { baseURL } from './api-addresses.ts';

/** Исходное значение заголовка Authorization для запросов тестовой сессии. */
export const accessToken = 'Bearer e2e-access';

/** Исходный токен, который приложение отправляет при обновлении сессии. */
export const refreshToken = 'e2e-refresh';

/** Пользователь, которого тестовый API возвращает при подтверждении сессии. */
export const user = { name: 'E2E', email: 'e2e@example.test' };

/**
 * Playwright заполняет localStorage приложения до первой навигации.
 * После открытия страницы само приложение подтверждает сессию через `GET /auth/user`.
 */
export const sessionState = {
  cookies: [],
  origins: [
    {
      origin: baseURL,
      localStorage: [
        { name: 'accessToken', value: accessToken },
        { name: 'refreshToken', value: refreshToken },
      ],
    },
  ],
};
