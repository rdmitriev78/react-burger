import type { JSHandle, Page } from '@playwright/test';

/**
 * Начинает записывать время создания новых WebSocket-подключений и возвращает ссылку на массив отметок.
 * Для проверки интервала повтора записывает время в браузере: событие перехвата Playwright приходит асинхронно.
 * @param page - Страница, в которой приложение открывает WebSocket.
 * @param orderStreamUrl - Точный URL потока заказов, подключения к которому нужно записывать.
 */
export const observeWebSocketConnections = (
  page: Page,
  orderStreamUrl: string
): Promise<JSHandle<number[]>> =>
  page.evaluateHandle((expectedUrl) => {
    const times: number[] = [];
    const RoutedWebSocket = window.WebSocket;
    window.WebSocket = class extends RoutedWebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        if (this.url === expectedUrl) times.push(Date.now());
      }
    };
    return times;
  }, orderStreamUrl);
