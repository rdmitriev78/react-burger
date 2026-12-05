import { expect } from '@playwright/test';

import { apiURL, baseURL } from './api-addresses';

import type { TIngredient } from '../../src/types/ingredient';
import type { Page, Request, Route, WebSocketRoute } from '@playwright/test';

export { apiURL, baseURL };

/** Команда удержанному запросу. `null` означает отмену запроса. */
type TReply = { body: unknown; status: number } | 'replay' | null;

/** Запись о запросе, ответ на который тест может отложить. */
export type TPending = {
  request: Request;
  /** Сообщает обработчику, следует выдать ответ или отменить запрос. */
  resolve: (reply: TReply) => void;
  /** Завершается после того, как обработчик закончил работу с `route`. */
  finished: Promise<void>;
  /** Тест завершил запрос явно через `respond` или `abort`. */
  answered: boolean;
};

type TOptions = {
  /** Ингредиенты программной подмены. Без каталога API и тестовые SVG обрабатывает сценарий. */
  catalog?: TIngredient[];
  /** Сколько первых запросов каталога получат HTTP 500. По умолчанию 0. */
  catalogFailures?: number;
  /** Считать ошибкой переход главного фрейма на страницы авторизации и восстановления пароля. */
  forbidAuthPages?: boolean;
  /** Точные URL, для которых отмена Firefox допустима при успешной загрузке в том же тесте. */
  recoveredImageUrls?: readonly string[];
  /** Оставляет перехваты до штатного закрытия страницы Playwright. */
  keepRoutesUntilPageClose?: boolean;
  /** HTTP-обработчик сценария. `true` означает, что запрос обработан, `false` оставляет его общим правилам. */
  http: (route: Route) => Promise<boolean>;
  /** Обработчик внешнего WebSocket. `true` принимает подключение, `false` приводит к ошибке и закрытию. */
  socket?: (socket: WebSocketRoute) => boolean | Promise<boolean>;
};

export type TNetwork = {
  /** Ошибки браузера и сети, которые будут проверены при очистке. */
  errors: string[];
  /** Запросы каталога в порядке перехвата. */
  catalogRequests: Request[];
  /**
   * Возвращает JSON-ответ. Статус от 400 считается намеренно смоделированной ошибкой.
   * @param route - Перехваченный запрос, на который нужно ответить.
   * @param body - Тело JSON-ответа.
   * @param status - HTTP-статус. По умолчанию 200.
   */
  fulfill: (route: Route, body: unknown, status?: number) => Promise<void>;
  /** Отмечает конкретный запрос, для которого сценарий ожидает ошибочный HTTP-статус. */
  expectHttpFailure: (request: Request) => void;
  /**
   * Помечает отмену, которую тест ожидает от приложения.
   * @param request - Конкретный перехваченный запрос, который приложение должно отменить.
   */
  expectAbort: (request: Request) => void;
  /**
   * Ставит запрос в очередь и ждёт решения теста.
   * @param route - Запрос, ответ на который нужно удержать.
   * @param queue - Очередь запросов, которой управляет фикстура сценария.
   * @param beforeReply - Проверка запроса после регистрации в очереди и перед ответом или отменой.
   */
  hold: (
    route: Route,
    queue: TPending[],
    beforeReply?: () => Promise<void>
  ) => Promise<void>;
  /**
   * Ждёт появления запроса, выдаёт ответ и ждёт завершения его обработчика.
   * @param queue - Очередь, в которую `hold` складывает запросы.
   * @param index - Номер запроса в очереди, начиная с нуля.
   * @param body - Тело JSON-ответа.
   * @param status - HTTP-статус. По умолчанию 200.
   */
  respond: (
    queue: TPending[],
    index: number,
    body: unknown,
    status?: number
  ) => Promise<void>;
  /** Передаёт удержанный запрос следующему обработчику и ждёт выхода удерживающего маршрута. */
  replay: (entry: TPending) => Promise<void>;
  /**
   * Отменяет удержанный запрос и отмечает отмену как ожидаемую.
   * @param queue - Очередь, в которую `hold` складывает запросы.
   * @param index - Номер запроса в очереди, начиная с нуля.
   */
  abort: (queue: TPending[], index: number) => Promise<void>;
  /**
   * Освобождает удержанные запросы, снимает HTTP-перехваты и проверяет ошибки.
   * @param requireAnswered - Считать ошибкой запросы, которые тест оставил без явного ответа или отмены.
   * По умолчанию `false`.
   */
  close: (requireAnswered?: boolean) => Promise<void>;
};

/**
 * Устанавливает HTTP- и WebSocket-перехваты и собирает неожиданные ошибки браузера и сети.
 * Локальные ресурсы обслуживает Vite. Внешние запросы обслуживают тестовые обработчики,
 * а неожиданные обращения и ошибки проверяются при вызове `close`.
 * @param page - Вкладка Playwright, на которой нужно установить перехваты.
 * @param options - Настройки каталога, проверок и обработчиков HTTP и WebSocket.
 * @returns Методы управления запросами и накопленные данные для проверок.
 */
export const installApi = async (page: Page, options: TOptions): Promise<TNetwork> => {
  const errors: string[] = [];
  const consoleErrors: { text: string; url: string }[] = [];
  const expectedHttpFailures = new Set<Request>();
  const expectedAborts = new Set<Request>();
  const catalogRequests: Request[] = [];
  const pending: TPending[] = [];
  const recoverableImages = new Set(options.recoveredImageUrls);
  const completedImages: Request[] = [];
  const cancelledImages = new Set<string>();
  const isRecoverableImage = (request: Request): boolean =>
    recoverableImages.has(request.url()) &&
    request.method() === 'GET' &&
    request.resourceType() === 'image';
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error')
      consoleErrors.push({ text: message.text(), url: message.location().url });
  });
  page.on('requestfailed', (request) => {
    if (expectedAborts.has(request)) return;
    if (
      isRecoverableImage(request) &&
      request.failure()?.errorText === 'NS_BINDING_ABORTED'
    )
      cancelledImages.add(request.url());
    else errors.push(`Unexpected request failure: ${request.method()} ${request.url()}`);
  });
  if (recoverableImages.size) {
    page.on('requestfinished', (request) => {
      if (isRecoverableImage(request)) completedImages.push(request);
    });
  }
  page.on('response', (response) => {
    if (response.status() >= 400 && !expectedHttpFailures.has(response.request()))
      errors.push(`Unexpected HTTP ${response.status()}: ${response.url()}`);
  });
  page.on('framenavigated', (frame) => {
    if (
      options.forbidAuthPages &&
      frame === page.mainFrame() &&
      /\/(login|register|forgot-password|reset-password)(?:[?#]|$)/.test(frame.url())
    )
      errors.push(`Unexpected auth page: ${frame.url()}`);
  });
  await page.routeWebSocket('**/*', async (socket): Promise<void> => {
    // Локальный сокет сервера разработки продолжает работать, а внешние обрабатывает сценарий.
    if (new URL(socket.url()).host === '127.0.0.1:5174') {
      socket.connectToServer();
    } else if (!(await options.socket?.(socket))) {
      errors.push(`Unexpected WebSocket: ${socket.url()}`);
      await socket.close();
    }
  });
  const fulfill = async (route: Route, body: unknown, status = 200): Promise<void> => {
    if (status >= 400) expectedHttpFailures.add(route.request());
    await route.fulfill({ status, json: body });
  };
  await page.route('**/*', async (route): Promise<void> => {
    const request = route.request();
    const url = new URL(request.url());
    if (
      options.catalog &&
      url.origin === baseURL &&
      url.pathname === '/test-ingredient.svg' &&
      request.method() === 'GET'
    ) {
      await route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120"><rect width="240" height="120" fill="#8b5cf6"/></svg>',
      });
    } else if (url.hostname === 'ff.kis.v2.scr.kaspersky-labs.com') {
      // Наблюдавшийся в Firefox скрипт локального антивируса, без обращения к вендору.
      await route.fulfill({ contentType: 'application/javascript', body: '' });
    } else if (
      options.catalog &&
      url.href === `${apiURL}ingredients` &&
      request.method() === 'GET'
    ) {
      catalogRequests.push(request);
      const failed = catalogRequests.length <= (options.catalogFailures ?? 0);
      await fulfill(
        route,
        failed ? { success: false } : { success: true, data: options.catalog },
        failed ? 500 : 200
      );
    } else if (await options.http(route)) {
      return;
    } else if (url.origin === baseURL) {
      await route.continue();
    } else {
      errors.push(`Unexpected network request: ${request.method()} ${url.href}`);
      await route.fulfill({ status: 418, body: 'Unexpected request' });
    }
  });
  return {
    errors,
    catalogRequests,
    fulfill,
    expectHttpFailure: (request): void => {
      expectedHttpFailures.add(request);
    },
    expectAbort: (request: Request): void => {
      expectedAborts.add(request);
    },
    // Удерживаем ответ, чтобы тест успел проверить ожидание и повторные действия.
    hold: async (route, queue, beforeReply): Promise<void> => {
      let resolve!: TPending['resolve'];
      let finish!: () => void;
      const reply = new Promise<TReply>((done) => {
        resolve = done;
      });
      // `reply` даёт команду обработчику, а `finished` позволяет дождаться выхода из него даже при ошибке.
      const finished = new Promise<void>((done) => {
        finish = done;
      });
      const entry = { request: route.request(), resolve, finished, answered: false };
      queue.push(entry);
      // Общий список нужен при очистке, даже когда сценарий ведёт отдельную очередь для каждой операции.
      pending.push(entry);
      try {
        // Очистка уже видит запрос, даже если его проверка ещё ждёт заголовки.
        if (beforeReply) await beforeReply();
        const response = await reply;
        if (response === 'replay') await route.fallback();
        else if (response) await fulfill(route, response.body, response.status);
        else await route.abort('aborted');
      } finally {
        finish();
      }
    },
    respond: async (
      queue: TPending[],
      index: number,
      body: unknown,
      status = 200
    ): Promise<void> => {
      await expect.poll(() => queue.length).toBeGreaterThan(index);
      queue[index].answered = true;
      queue[index].resolve({ body, status });
      await queue[index].finished;
    },
    replay: async (entry): Promise<void> => {
      entry.answered = true;
      entry.resolve('replay');
      await entry.finished;
    },
    abort: async (queue: TPending[], index: number): Promise<void> => {
      await expect.poll(() => queue.length).toBeGreaterThan(index);
      const entry = queue[index];
      entry.answered = true;
      expectedAborts.add(entry.request);
      entry.resolve(null);
      await entry.finished;
    },
    // Завершаем удержанные route перед снятием перехватов, чтобы teardown не завис.
    close: async (requireAnswered = false): Promise<void> => {
      for (const entry of pending) {
        const abortedByApp =
          expectedAborts.has(entry.request) && entry.request.failure();
        if (requireAnswered && !entry.answered && !abortedByApp)
          errors.push(`Unanswered request: ${entry.request.url()}`);
        entry.resolve(null);
      }
      if (options.keepRoutesUntilPageClose) {
        await Promise.all(pending.map((entry) => entry.finished));
      } else {
        await page.unrouteAll({ behavior: 'wait' });
      }
      if (cancelledImages.size) {
        // При навигации Firefox может отменить изображение, которое загружалось в другом документе.
        const responses = await Promise.all(
          completedImages.map((request) => request.response())
        );
        const successfulImages = new Set(
          responses.flatMap((response) => (response?.ok() ? [response.url()] : []))
        );
        for (const url of cancelledImages) {
          if (!successfulImages.has(url))
            errors.push(`Unexpected request failure: GET ${url}`);
        }
      }
      for (const message of consoleErrors) {
        // Упоминание URL в тексте ошибки приложения не делает её ожидаемой.
        const resourceError = [...expectedHttpFailures, ...expectedAborts].some(
          (request) => message.url === request.url()
        );
        // Firefox сообщает об отменённом cross-origin fetch без URL источника.
        const firefoxAbort =
          !message.url &&
          [...expectedAborts].some(
            (request) =>
              message.text ===
              `[JavaScript Error: "Cross-Origin Request Blocked: The Same Origin Policy disallows reading the remote resource at ${request.url()}. (Reason: CORS request did not succeed). Status code: (null)."]`
          );
        if (!resourceError && !firefoxAbort)
          errors.push(`Unexpected console.error: ${message.text} (${message.url})`);
      }
      expect(errors, 'Browser errors and unexpected network activity').toEqual([]);
    },
  };
};
