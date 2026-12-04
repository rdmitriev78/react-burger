import { test as base } from '@playwright/test';

import { testIngredients } from '../../src/test/fixtures/ingredients/ingredients';
import { apiURL, installApi } from './api';
import { accessToken, sessionState, user } from './session';

import type { TIngredient } from '../../src/types/ingredient';
import type { TPending } from './api';
import type { Request } from '@playwright/test';

// Различимые данные выявляют подмену ингредиента в деталях; вторая булка нужна для замены.
export const ingredients: TIngredient[] = [
  ...testIngredients.map((item, index) => ({
    ...item,
    calories: 123 + index,
    proteins: 17 + index,
    fat: 9 + index,
    carbohydrates: 42 + index,
    image: `${item.image}?ingredient=${item._id}&size=default`,
    image_mobile: `${item.image_mobile}?ingredient=${item._id}&size=mobile`,
    image_large: `${item.image_large}?ingredient=${item._id}&size=large`,
  })),
  {
    ...testIngredients[0],
    _id: '60666c42cc7b410027a1a900',
    name: 'Тестовая булка',
    price: 50,
  },
];
export const bun = ingredients[0];
export const main = ingredients[1];
export const sauce = ingredients[4];
export const replacementBun = ingredients[ingredients.length - 1];

/** Ответ на оформление заказа, который `api.respond` использует по умолчанию. */
export const orderResponse = {
  success: true,
  name: 'Бургер из тестового ответа',
  order: { number: 424242 },
};

/** Сетевые данные и команды, доступные тесту конструктора через `api`. */
type TApi = {
  /** Перехваченные запросы на оформление заказа. */
  orders: Request[];
  /** Запросы проверки сессии. */
  users: Request[];
  /** Запросы каталога, включая неудачные попытки. */
  catalogRequests: Request[];
  /**
   * Отвечает на удержанный запрос оформления.
   * @param index - Номер запроса в `orders`, начиная с нуля.
   * @param body - Тело ответа. По умолчанию `orderResponse`.
   * @param status - HTTP-статус. По умолчанию 200.
   */
  respond: (index: number, body?: unknown, status?: number) => Promise<void>;
  /**
   * Помечает отмену запроса, которую тест ожидает от приложения.
   * @param request - Запрос из `orders`, который должно отменить приложение.
   */
  expectAbort: (request: Request) => void;
};
type TOptions = { catalog: TIngredient[]; catalogFailures: number };

/**
 * Конструктор открывается с токенами в localStorage. Фикстура сразу отвечает на проверку
 * сессии и запрос каталога. POST оформления остаётся в ожидании до команды теста.
 */
export const test = base.extend<TOptions & { api: TApi }>({
  storageState: sessionState,

  /** Каталог для `GET /ingredients`. Его можно переопределить через `test.use`. */
  catalog: [ingredients, { option: true }],

  /** Количество первых ответов каталога со статусом 500. По умолчанию все успешны. */
  catalogFailures: [0, { option: true }],

  api: [
    /**
     * Подключает перехват к вкладке и даёт тесту управлять ответами на оформление.
     * @param fixtures - Вкладка `page`, каталог `catalog` и число ошибок `catalogFailures`.
     * @param use - Передаёт объект `api` тесту и завершается после его выполнения.
     */
    async ({ page, catalog, catalogFailures }, use): Promise<void> => {
      const orders: Request[] = [];
      const users: Request[] = [];
      const pending: TPending[] = [];
      const network = await installApi(page, {
        catalog,
        catalogFailures,
        forbidAuthPages: true,
        http: async (route): Promise<boolean> => {
          const request = route.request();
          if (request.url() === `${apiURL}auth/user` && request.method() === 'GET') {
            users.push(request);
            if (request.headers().authorization !== accessToken)
              network.errors.push('Session check has no expected access token');
            await network.fulfill(route, { success: true, user });
          } else if (
            request.url() === `${apiURL}orders` &&
            request.method() === 'POST'
          ) {
            orders.push(request);
            // Журнал уже доступен тесту, пока браузер ещё ждёт ответ на оформление.
            await network.hold(route, pending);
          } else return false;
          return true;
        },
      });
      try {
        await use({
          orders,
          users,
          catalogRequests: network.catalogRequests,
          respond: (index, body = orderResponse, status = 200): Promise<void> =>
            network.respond(pending, index, body, status),
          expectAbort: network.expectAbort,
        });
      } finally {
        // Освобождаем удержанные ответы после утверждений об отмене приложением.
        await network.close();
      }
    },
    // Перехват нужен и сценариям, которые запрашивают только встроенную фикстуру `page`.
    { auto: true },
  ],
});

export { expect } from '@playwright/test';
