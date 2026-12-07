import { fileURLToPath } from 'node:url';

import { expect, test as base } from '@playwright/test';

import { baseURL, installApi } from './api';
import { catalogs, harUrls, imageUrls, orderReplies } from './constructor-har/data';
import { accessToken, sessionState } from './session';

import type { TPending } from './api';
import type { CatalogVariant, OrderVariant } from './constructor-har/data';
import type { Request, Route } from '@playwright/test';

export {
  bun,
  ingredients,
  main,
  orderResponse,
  replacementBun,
  sauce,
} from './constructor-har/data';
export { expect } from '@playwright/test';

type TApi = {
  orders: Request[];
  users: Request[];
  catalogRequests: Request[];
  setCatalog: (variant: CatalogVariant) => Promise<void>;
  respond: (index: number, variant?: OrderVariant) => Promise<void>;
  expectAbort: (request: Request) => void;
};

const harPath = (name: string): string =>
  fileURLToPath(new URL(`./constructor-har/${name}.har`, import.meta.url));

const imagePath = new URL(harUrls.image).pathname;

/** До навигации подключает HAR. POST остаётся в ожидании до команды сценария. */
export const test = base.extend<{ catalog: CatalogVariant; api: TApi }>({
  serviceWorkers: 'block',
  storageState: sessionState,
  catalog: ['standard', { option: true }],

  api: [
    async ({ browserName, context, page, catalog }, use): Promise<void> => {
      const orders: Request[] = [];
      const users: Request[] = [];
      const catalogRequests: Request[] = [];
      const pending: TPending[] = [];
      let catalogVariant = catalog;
      let orderVariant: OrderVariant | undefined;
      let closing = false;

      const attachHar = (name: string, url: string): Promise<void> =>
        context.routeFromHAR(harPath(name), {
          url,
          notFound: 'fallback',
          update: false,
        });

      const network = await installApi(page, {
        forbidAuthPages: true,
        // Снятие маршрута страницы может продолжить запрос, уже переданный в HAR контекста.
        keepRoutesUntilPageClose: true,
        recoveredImageUrls: browserName === 'firefox' ? imageUrls : undefined,
        http: async (route: Route): Promise<boolean> => {
          const request = route.request();
          const url = new URL(request.url());
          if (url.href === harUrls.catalog && request.method() === 'GET') {
            catalogRequests.push(request);
            if (catalogs[catalogVariant].status >= 400)
              network.expectHttpFailure(request);
            await route.fallback();
          } else if (url.href === harUrls.user && request.method() === 'GET') {
            users.push(request);
            if (request.headers().authorization !== accessToken)
              network.errors.push('Session check has no expected access token');
            await route.fallback();
          } else if (url.href === harUrls.orders && request.method() === 'POST') {
            orders.push(request);
            if (closing) {
              network.errors.push(`Unexpected order POST during cleanup: ${url.href}`);
              await route.abort();
            } else if (request.postDataBuffer()?.length)
              await network.hold(route, pending);
            else {
              network.errors.push(`Missing POST body: ${url.href}`);
              await route.abort();
            }
          } else if (url.origin === baseURL && url.pathname === imagePath) {
            await route.fallback();
          } else return false;
          return true;
        },
      });

      try {
        // Регистрируется первым, чтобы промах нового HAR-маршрута дошёл сюда.
        await context.route(
          (url) => url.origin !== baseURL || url.pathname === imagePath,
          async (route) => {
            const request = route.request();
            const order =
              request.url() === harUrls.orders
                ? ` (${orderVariant ?? 'no order HAR'}, body: ${request.postData()})`
                : '';
            network.errors.push(
              `Missing HAR entry: ${request.method()} ${request.url()}${order}`
            );
            await route.abort();
          }
        );
        await attachHar(`catalog-${catalogVariant}`, harUrls.catalog);
        await attachHar('user', harUrls.user);
        await attachHar('images', `${harUrls.image}*`);
        await use({
          orders,
          users,
          catalogRequests,
          setCatalog: async (variant) => {
            await context.unroute(harUrls.catalog);
            await attachHar(`catalog-${variant}`, harUrls.catalog);
            catalogVariant = variant;
          },
          respond: async (index, variant = 'success') => {
            await expect.poll(() => pending.length).toBeGreaterThan(index);
            const entry = pending[index];
            // Смена маршрута до fallback выбирает ответ даже для повторного POST с тем же телом.
            if (orderVariant !== variant) {
              if (orderVariant) await context.unroute(harUrls.orders);
              await attachHar(`order-${variant}`, harUrls.orders);
              orderVariant = variant;
            }
            const { status } = orderReplies[variant];
            if (status >= 400) network.expectHttpFailure(entry.request);
            await network.replay(entry);
            const response = await entry.request.response();
            expect(response?.status(), `HTTP status from order-${variant}.har`).toBe(
              status
            );
          },
          expectAbort: network.expectAbort,
        });
      } finally {
        closing = true;
        // close завершает и Route запросов, которые браузер уже отменил в C14.
        await network.close(true);
      }
    },
    { auto: true },
  ],
});
