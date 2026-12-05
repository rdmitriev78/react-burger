import { expect } from '@playwright/test';

import { apiURL, installApi } from './api';
import { ingredients } from './burger';

import type { publicSnapshot } from '../../src/test/fixtures/orders/order-streams';
import type { TNetwork, TPending } from './api';
import type { Page, Request, Route, WebSocketRoute } from '@playwright/test';

/** Подключения потока и команды для управляемых ответов на запросы деталей. */
export type TOrderStreamFixture = {
  /** Принятые WebSocket-подключения в порядке открытия. */
  connections: WebSocketRoute[];

  /**
   * Ждёт подключения, через которое тест может отправить снимок или закрыть сокет.
   * @param index - Номер подключения в `connections`, начиная с нуля.
   */
  connection: (index: number) => Promise<WebSocketRoute>;

  /** Перехваченные запросы деталей в порядке отправки. */
  detailRequests: Request[];

  /**
   * С этого момента разрешает GET деталей указанного заказа.
   * @param id - Серверный `_id` заказа для пути `/orders/:id`.
   * @param limit - Максимальное общее число запросов деталей за тест. По умолчанию 1.
   */
  allowDetails: (id: string, limit?: number) => void;

  /**
   * Ждёт, пока запрос деталей будет удержан и готов к ответу.
   * @param index - Номер удержанного запроса, начиная с нуля.
   */
  detailRequest: (index: number) => Promise<Request>;

  /**
   * Возвращает ответ на удержанный запрос деталей.
   * @param index - Номер удержанного запроса, начиная с нуля.
   * @param body - Тело JSON-ответа.
   * @param status - HTTP-статус. По умолчанию 200.
   */
  respond: (index: number, body: unknown, status?: number) => Promise<void>;

  /**
   * Имитирует сетевую отмену запроса деталей силами фикстуры.
   * @param index - Номер удержанного запроса, начиная с нуля.
   */
  abort: (index: number) => Promise<void>;

  /**
   * Помечает запрос для диагностики, когда отмену должно выполнить приложение.
   * @param request - Конкретный перехваченный запрос деталей.
   */
  expectAbort: (request: Request) => void;
};

type TOptions = {
  /** Точный URL потока, включая токен для личной истории. */
  socketUrl: string;
  /** Снимок для каждого подключения. При отсутствии снимок отправляет тест. */
  snapshot?: typeof publicSnapshot;
  /** Обработчик `GET /auth/user` для фикстуры с готовой сессией. */
  confirmSession?: (route: Route, network: TNetwork) => Promise<void>;
  /** Дополнительная проверка удержанного запроса деталей перед ответом или отменой. */
  checkDetails?: (request: Request, network: TNetwork) => Promise<void>;
};

/**
 * Устанавливает перехваты каталога, потока и деталей до навигации. Ответ на разрешённый
 * GET удерживается, чтобы тест успел проверить загрузку и сам выбрал момент завершения.
 * @param page - Вкладка теста.
 * @param options - Адрес потока, способ подачи снимка и проверки конкретной фикстуры.
 * @returns Команды для сценария и очистка перехватов после теста.
 */
export const installOrderStream = async (
  page: Page,
  { socketUrl, snapshot, confirmSession, checkDetails }: TOptions
): Promise<{ stream: TOrderStreamFixture; close: () => Promise<void> }> => {
  const connections: WebSocketRoute[] = [];
  const detailRequests: Request[] = [];
  const pending: TPending[] = [];
  let permittedDetails: { url: string; limit: number } | undefined;

  const network = await installApi(page, {
    catalog: ingredients,
    forbidAuthPages: true,
    http: async (route): Promise<boolean> => {
      const request = route.request();
      if (request.method() !== 'GET') return false;
      if (confirmSession && request.url() === `${apiURL}auth/user`) {
        await confirmSession(route, network);
        return true;
      }

      // Общая диагностика отклонит ранний запрос, неожиданный URL и лишний повтор.
      if (
        !permittedDetails ||
        request.url() !== permittedDetails.url ||
        detailRequests.length >= permittedDetails.limit
      )
        return false;

      detailRequests.push(request);
      await network.hold(
        route,
        pending,
        checkDetails ? (): Promise<void> => checkDetails(request, network) : undefined
      );
      return true;
    },
    socket: (socket): boolean => {
      if (socket.url() !== socketUrl) return false;
      connections.push(socket);
      if (snapshot) socket.send(JSON.stringify(snapshot));
      return true;
    },
  });

  return {
    stream: {
      connections,
      connection: async (index): Promise<WebSocketRoute> => {
        await expect.poll(() => connections.length).toBeGreaterThan(index);
        return connections[index];
      },
      detailRequests,
      allowDetails: (id, limit = 1): void => {
        permittedDetails = { url: `${apiURL}orders/${id}`, limit };
      },
      detailRequest: async (index): Promise<Request> => {
        await expect.poll(() => pending.length).toBeGreaterThan(index);
        return pending[index].request;
      },
      respond: (index, body, status): Promise<void> =>
        network.respond(pending, index, body, status),
      abort: (index): Promise<void> => network.abort(pending, index),
      expectAbort: network.expectAbort,
    },
    // Удержанные для проверки загрузки запросы тест должен завершить явно.
    close: (): Promise<void> => network.close(true),
  };
};
