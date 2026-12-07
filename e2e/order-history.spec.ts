import { platform } from 'node:process';

import { personalSnapshot } from '../src/test/fixtures/orders/order-streams';
import {
  createdOrder,
  longOrder,
  makeOrders,
  repeatedOrder,
} from '../src/test/fixtures/orders/orders';
import { apiURL } from './fixtures/api';
import { ingredients } from './fixtures/burger';
import { expect, personalOrdersUrl, test } from './fixtures/order-history';
import { accessToken } from './fixtures/session';
import { expectModalLock, expectUnlocked, reloadPage } from './helpers/constructor';
import { expectImagesLoaded, expectVisibleImagesLoaded } from './helpers/images';
import { observeWebSocketConnections } from './helpers/order-stream';
import { FeedPage } from './page-objects/feed-page';
import { OrderCard } from './page-objects/order-card';
import { OrderHistoryPage } from './page-objects/order-history-page';
import { OrderInfoModal } from './page-objects/order-info-modal';
import { ProfileForm } from './page-objects/profile-form';
import { ProfileMenu } from './page-objects/profile-menu';

import type { JSHandle, Page, Request } from '@playwright/test';

const historyUrl = '/profile/orders';
const orderUrl = (id: string): string => `${historyUrl}/${id}`;
const clockStart = new Date('2026-11-20T12:00:00Z');
const pausedTime = new Date('2026-11-20T13:00:00Z');
// RTK Query публикует обновление потока на следующем кадре.
const frameMs = 16;
const firstRetryDelayMs = 1000;

const emptySnapshot = { ...personalSnapshot, orders: [], total: 0, totalToday: 0 };
// Серверный порядок отличается от сортировки по времени и по номеру.
const orderedSnapshot = {
  ...personalSnapshot,
  orders: [
    { ...longOrder, createdAt: '2026-11-20T09:00:00.000Z' },
    { ...createdOrder, createdAt: '2026-11-20T11:00:00.000Z' },
    repeatedOrder,
  ],
  total: 3,
};
const updatedSnapshot = {
  ...orderedSnapshot,
  orders: [repeatedOrder, { ...orderedSnapshot.orders[0], status: 'done' }],
  total: 2,
};

const expectReadyOrder = async (
  page: Page,
  orderInfo: OrderInfoModal,
  order: { _id: string; name: string }
): Promise<void> => {
  await expect(page).toHaveURL(orderUrl(order._id));
  await orderInfo.expectReady(order.name);
};

const expectHistoryOpen = async (
  page: Page,
  orderInfo: OrderInfoModal,
  url = historyUrl
): Promise<void> => {
  await expect(page).toHaveURL(url);
  await expect(orderInfo.dialogs).toHaveCount(0);
  await expectUnlocked(page);
};

const expectSameDialog = async (
  orderInfo: OrderInfoModal,
  originalDialog: JSHandle<HTMLElement | SVGElement>
): Promise<void> => {
  expect(
    await orderInfo.dialogs.evaluate(
      (element, original) => element === original,
      originalDialog
    )
  ).toBe(true);
};

test.use({ timezoneId: 'UTC', viewport: { width: 1440, height: 900 } });

test('меню профиля открывает персональную историю и показывает пустой снимок', async ({
  page,
  history,
}) => {
  const historyPage = new OrderHistoryPage(page);
  const menu = new ProfileMenu(page);
  await page.goto('/profile');
  await expect(new ProfileForm(page).root).toBeVisible();
  const originalDocument = await page.evaluateHandle(() => document);
  await menu.historyLink.click();

  await expect(page).toHaveURL(historyUrl);
  await expect(menu.historyLink).toHaveAttribute('aria-current', 'page');
  await expect(menu.historyDescription).toBeVisible();
  expect(
    await page.evaluate(
      (sourceDocument) => document === sourceDocument,
      originalDocument
    )
  ).toBe(true);
  await originalDocument.dispose();
  const socket = await history.connection(0);
  expect(socket.url()).toBe(personalOrdersUrl);
  expect(history.users).toHaveLength(1);
  expect(await history.users[0].headerValue('authorization')).toBe(accessToken);

  await expect(historyPage.orders.loading).toBeVisible();
  await expect(historyPage.orders.empty).toHaveCount(0);
  await historyPage.orders.expectCards([]);
  socket.send(JSON.stringify(emptySnapshot));
  await expect(historyPage.orders.empty).toBeVisible();
  await expect(historyPage.orders.loading).toHaveCount(0);
  await historyPage.orders.expectCards([]);
  expect(history.connections).toHaveLength(1);
});

test('персональные карточки сохраняют серверный порядок и собственные статусы', async ({
  page,
  history,
}) => {
  const historyPage = new OrderHistoryPage(page);
  await page.goto(historyUrl);
  (await history.connection(0)).send(JSON.stringify(orderedSnapshot));
  await historyPage.orders.expectCards(orderedSnapshot.orders);
  for (const [index, order, number, status] of [
    [0, longOrder, '#034534', 'Готовится'],
    [1, createdOrder, '#034535', 'Создан'],
    [2, repeatedOrder, '#034530', 'Выполнен'],
  ] as const) {
    const item = historyPage.orders.cards.nth(index);
    const card = new OrderCard(item);
    await expect(item).toHaveAttribute('href', orderUrl(order._id));
    await expect(card.text(number)).toBeVisible();
    await expect(card.text(status)).toBeVisible();
  }
  await expect(historyPage.card(orderUrl(repeatedOrder._id)).text('250')).toBeVisible();
  await expect(new FeedPage(page).stats).toHaveCount(0);
});

test('новый снимок заменяет список, а пустой удаляет оставшиеся заказы', async ({
  page,
  history,
}) => {
  const historyPage = new OrderHistoryPage(page);
  await page.goto(historyUrl);
  const socket = await history.connection(0);
  socket.send(JSON.stringify(orderedSnapshot));
  await historyPage.orders.expectCards(orderedSnapshot.orders);
  await expect(
    historyPage.card(orderUrl(longOrder._id)).text('Готовится')
  ).toBeVisible();

  socket.send(JSON.stringify(updatedSnapshot));
  await historyPage.orders.expectCards(updatedSnapshot.orders);
  await expect(historyPage.card(orderUrl(createdOrder._id)).link).toHaveCount(0);
  await expect(historyPage.card(orderUrl(longOrder._id)).text('Выполнен')).toBeVisible();

  socket.send(JSON.stringify(emptySnapshot));
  await expect(historyPage.orders.empty).toBeVisible();
  await historyPage.orders.expectCards([]);
  expect(history.connections).toHaveLength(1);
});

test('разрыв до первого снимка показывает ошибку и позволяет повторить', async ({
  page,
  history,
}) => {
  const historyPage = new OrderHistoryPage(page);
  await page.clock.install({ time: clockStart });
  await page.goto(historyUrl);
  const first = await history.connection(0);
  await expect(historyPage.orders.loading).toBeVisible();
  const reconnectTimes = await observeWebSocketConnections(page, first.url());
  await page.clock.pauseAt(pausedTime);
  await first.close({ code: 1011 });
  await page.clock.runFor(frameMs);

  const error = historyPage.orders.error;
  await expect(error).toBeVisible();
  await expect(historyPage.orders.disconnected).toBeVisible();
  await expect(historyPage.orders.loading).toHaveCount(0);
  await expect(historyPage.orders.empty).toHaveCount(0);
  await historyPage.orders.expectCards([]);
  expect(history.connections).toHaveLength(1);

  const retry = historyPage.orders.retry;
  await expect(retry).toBeEnabled();
  await retry.press('Enter');
  const second = await history.connection(1);
  // Даём прежнему таймеру сработать, если ручной повтор его не отменил.
  await page.clock.runFor(firstRetryDelayMs + 1);
  expect(await reconnectTimes.jsonValue()).toEqual([pausedTime.getTime() + frameMs]);
  await reconnectTimes.dispose();
  await page.clock.resume();
  second.send(JSON.stringify(personalSnapshot));
  await historyPage.orders.expectCards(personalSnapshot.orders);
  await expect(error).toHaveCount(0);
  await expect(historyPage.orders.disconnected).toHaveCount(0);
  expect(history.connections).toHaveLength(2);
});

for (const mode of ['автоматический', 'ручной'] as const) {
  const automatic = mode === 'автоматический';
  test(`${mode} повтор сохраняет историю до нового снимка`, async ({
    page,
    history,
  }) => {
    const historyPage = new OrderHistoryPage(page);
    await page.clock.install({ time: clockStart });
    await page.goto(historyUrl);
    const first = await history.connection(0);
    first.send(JSON.stringify(orderedSnapshot));
    await historyPage.orders.expectCards(orderedSnapshot.orders);
    const reconnectTimes = await observeWebSocketConnections(page, first.url());
    await page.clock.pauseAt(pausedTime);
    await first.close({ code: 1011 });
    await page.clock.runFor(frameMs);

    await expect(historyPage.orders.disconnected).toBeVisible();
    await historyPage.orders.expectCards(orderedSnapshot.orders);
    const retry = historyPage.orders.reconnect();
    await expect(retry).toBeEnabled();
    if (automatic) {
      await page.clock.runFor(firstRetryDelayMs - frameMs - 1);
      expect(await reconnectTimes.jsonValue()).toEqual([]);
      await page.clock.runFor(1);
    } else {
      expect(await reconnectTimes.jsonValue()).toEqual([]);
      await retry.press('Enter');
    }

    const second = await history.connection(1);
    if (!automatic) await page.clock.runFor(firstRetryDelayMs + 1);
    const expectedDelay = automatic ? firstRetryDelayMs : frameMs;
    expect(await reconnectTimes.jsonValue()).toEqual([
      pausedTime.getTime() + expectedDelay,
    ]);
    await reconnectTimes.dispose();
    await historyPage.orders.expectCards(orderedSnapshot.orders);
    await page.clock.resume();
    second.send(JSON.stringify(updatedSnapshot));
    await historyPage.orders.expectCards(updatedSnapshot.orders);
    await expect(
      historyPage.card(orderUrl(longOrder._id)).text('Выполнен')
    ).toBeVisible();
    await expect(historyPage.orders.disconnected).toHaveCount(0);
    await expect(retry).toHaveCount(0);
    expect(history.connections).toHaveLength(2);
  });
}

for (const method of ['крестиком', 'кликом по подложке'] as const) {
  test(`детали по клику и закрытие ${method} сохраняют историю`, async ({
    page,
    history,
  }) => {
    const historyPage = new OrderHistoryPage(page);
    const orderInfo = new OrderInfoModal(page);
    await page.clock.setFixedTime(clockStart);
    await page.goto(historyUrl);
    const socket = await history.connection(0);
    const fillers = makeOrders(12, 'created');
    const snapshot = {
      ...personalSnapshot,
      orders: [...fillers, repeatedOrder],
      total: fillers.length + 1,
    };
    socket.send(JSON.stringify(snapshot));
    const list = historyPage.orders.root;
    const source = historyPage.card(orderUrl(repeatedOrder._id)).link;
    await source.scrollIntoViewIfNeeded();
    const scrollBefore = await list.evaluate((element) => element.scrollTop);
    expect(scrollBefore).toBeGreaterThan(0);
    const originalDocument = await page.evaluateHandle(() => document);
    await expect(new OrderCard(source).text('Сегодня, 10:00')).toBeVisible();
    await expect(new OrderCard(source).text('250')).toBeVisible();

    await source.click();
    await expectReadyOrder(page, orderInfo, repeatedOrder);
    expect(
      await page.evaluate(
        (sourceDocument) => document === sourceDocument,
        originalDocument
      )
    ).toBe(true);
    await expect(orderInfo.heading('#034530')).toBeVisible();
    await expect(orderInfo.text('Выполнен')).toBeVisible();
    await expect(orderInfo.text('Сегодня, 10:00')).toBeVisible();
    await expect(orderInfo.text('250')).toBeVisible();
    const rows = orderInfo.compositionRows;
    await expect(rows).toHaveCount(3);
    const expectedRows = [
      [0, '2 x 20'],
      [2, '2 x 90'],
      [4, '1 x 30'],
    ] as const;
    for (const [index, [ingredientIndex, countAndPrice]] of expectedRows.entries()) {
      const ingredient = ingredients[ingredientIndex];
      const row = rows.nth(index);
      await expect(orderInfo.text(ingredient.name, row)).toBeVisible();
      await expect(orderInfo.text(countAndPrice, row)).toBeVisible();
      await expect(
        orderInfo.ingredientImageByName(row, ingredient.name)
      ).toHaveAttribute('src', ingredient.image_mobile);
    }

    await expectModalLock(page);
    await orderInfo.heading(repeatedOrder.name).click();
    await expect(orderInfo.dialogs).toBeVisible();
    if (method === 'крестиком') await orderInfo.closeByButton();
    else await orderInfo.closeByOverlay();
    await expectHistoryOpen(page, orderInfo);
    await expect
      .poll(() => list.evaluate((element) => element.scrollTop))
      .toBe(scrollBefore);
    expect(
      await page.evaluate(
        (sourceDocument) => document === sourceDocument,
        originalDocument
      )
    ).toBe(true);
    await originalDocument.dispose();

    socket.send(
      JSON.stringify({
        ...snapshot,
        orders: [...fillers, { ...repeatedOrder, status: 'pending' }],
      })
    );
    await expect(new OrderCard(source).text('Готовится')).toBeVisible();
    expect(history.connections).toHaveLength(1);
  });
}

test('Enter открывает детали, а Escape возвращает фокус карточке', async ({
  browserName,
  page,
  history,
}) => {
  const historyPage = new OrderHistoryPage(page);
  const orderInfo = new OrderInfoModal(page);
  await page.goto(historyUrl);
  (await history.connection(0)).send(JSON.stringify(personalSnapshot));
  const source = historyPage.card(orderUrl(longOrder._id)).link;
  await expect(source).toBeVisible();
  if (browserName === 'webkit' && platform === 'win32') {
    // В Windows WebKit настройки раннера исключают ссылки из последовательного Tab.
    await page.keyboard.press('Tab');
    await source.focus();
  } else {
    for (let step = 0; step < 12; step += 1) {
      await page.keyboard.press('Tab');
      if (await source.evaluate((element) => element === document.activeElement)) break;
    }
  }
  await expect(source).toBeFocused();
  await expect(source).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Enter');
  await expectReadyOrder(page, orderInfo, longOrder);
  await expect(orderInfo.closeButton).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(orderInfo.composition).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(orderInfo.closeButton).toBeFocused();
  await expectModalLock(page);
  await orderInfo.closeByEscape();
  await expectHistoryOpen(page, orderInfo);
  await expect(source).toBeFocused();
  expect(history.connections).toHaveLength(1);
});

test('прямая ссылка ждёт снимок и возвращает фокус в меню истории', async ({
  page,
  history,
}) => {
  const historyPage = new OrderHistoryPage(page);
  const menu = new ProfileMenu(page);
  const orderInfo = new OrderInfoModal(page);
  await page.goto(orderUrl(repeatedOrder._id));
  const socket = await history.connection(0);
  await expect(orderInfo.loading).toBeVisible();
  await expect(orderInfo.closeButton).toBeEnabled();
  await expect(orderInfo.closeButton).toBeFocused();
  socket.send(JSON.stringify(personalSnapshot));
  await expectReadyOrder(page, orderInfo, repeatedOrder);
  await expect(historyPage.backgroundCard(orderUrl(longOrder._id)).link).toBeVisible();
  await orderInfo.closeByButton();
  await expectHistoryOpen(page, orderInfo);
  await expect(menu.historyLink).toBeFocused();
  await historyPage.orders.expectCards(personalSnapshot.orders);
  expect(history.connections).toHaveLength(1);
});

test.describe('перезагрузка и история браузера', () => {
  test.use({ snapshotOnConnect: true });

  test('перезагрузка после клика сохраняет запись списка и запись деталей', async ({
    page,
  }) => {
    const historyPage = new OrderHistoryPage(page);
    const menu = new ProfileMenu(page);
    const orderInfo = new OrderInfoModal(page);
    await page.goto('/profile');
    await expect(new ProfileForm(page).root).toBeVisible();
    await menu.historyLink.click();
    await expectHistoryOpen(page, orderInfo);
    await historyPage.orders.expectCards(personalSnapshot.orders);
    await historyPage.card(orderUrl(repeatedOrder._id)).link.click();
    await expectReadyOrder(page, orderInfo, repeatedOrder);
    await reloadPage(page);
    await expectReadyOrder(page, orderInfo, repeatedOrder);

    await orderInfo.closeByButton();
    await expectHistoryOpen(page, orderInfo);
    await historyPage.orders.expectCards(personalSnapshot.orders);
    await page.goForward();
    await expectReadyOrder(page, orderInfo, repeatedOrder);
    await page.goBack();
    await expectHistoryOpen(page, orderInfo);
    await historyPage.orders.expectCards(personalSnapshot.orders);
    await page.goBack();
    await expect(page).toHaveURL('/profile');
    await expect(new ProfileForm(page).root).toBeVisible();
    await expect(orderInfo.dialogs).toHaveCount(0);
    await page.goForward();
    await expectHistoryOpen(page, orderInfo);
    await historyPage.orders.expectCards(personalSnapshot.orders);
    await page.goForward();
    await expectReadyOrder(page, orderInfo, repeatedOrder);
  });

  test('перезагрузка прямой ссылки и закрытие заменяют запись деталей списком', async ({
    page,
  }) => {
    const historyPage = new OrderHistoryPage(page);
    const menu = new ProfileMenu(page);
    const orderInfo = new OrderInfoModal(page);
    const previousUrl = `${historyUrl}?before=direct`;
    await page.goto(previousUrl);
    await historyPage.orders.expectCards(personalSnapshot.orders);
    // Полный переход может отменить ещё загружаемые изображения в Firefox.
    await expectImagesLoaded(historyPage.orders.images);
    await page.goto(orderUrl(repeatedOrder._id));
    await expectReadyOrder(page, orderInfo, repeatedOrder);
    await expectVisibleImagesLoaded(page);
    await reloadPage(page);
    await expectReadyOrder(page, orderInfo, repeatedOrder);

    await orderInfo.closeByButton();
    await expectHistoryOpen(page, orderInfo);
    await expect(menu.historyLink).toBeFocused();
    await historyPage.orders.expectCards(personalSnapshot.orders);
    await expectImagesLoaded(historyPage.orders.images);
    await page.goBack();
    await expectHistoryOpen(page, orderInfo, previousUrl);
    await historyPage.orders.expectCards(personalSnapshot.orders);
    await expectImagesLoaded(historyPage.orders.images);
    await page.goForward();
    await expectHistoryOpen(page, orderInfo);
    await historyPage.orders.expectCards(personalSnapshot.orders);
  });
});

const expectDetailRequest = async (request: Request, id: string): Promise<void> => {
  expect(request.method()).toBe('GET');
  expect(request.url()).toBe(`${apiURL}orders/${id}`);
  expect(await request.headerValue('authorization')).toBeNull();
};

const expectNotFound = async (orderInfo: OrderInfoModal): Promise<void> => {
  await expect(orderInfo.dialogs).toHaveAccessibleName('Заказ не найден');
  await expect(orderInfo.alert).toHaveText(
    'Проверьте ссылку или выберите другой заказ.'
  );
  await expect(orderInfo.retry).toHaveCount(0);
  await expect(orderInfo.errorCloseButton).toBeEnabled();
};

test('заказ вне персонального снимка приходит одним отдельным GET', async ({
  page,
  history,
}) => {
  const historyPage = new OrderHistoryPage(page);
  const menu = new ProfileMenu(page);
  const orderInfo = new OrderInfoModal(page);
  await page.goto(orderUrl(createdOrder._id));
  const socket = await history.connection(0);
  await expect(orderInfo.loading).toBeVisible();
  await expect(orderInfo.closeButton).toBeEnabled();
  expect(history.detailRequests).toHaveLength(0);

  // Первый снимок подтверждает, что заказ нужно запросить отдельно. До снимка GET не нужен.
  history.allowDetails(createdOrder._id);
  socket.send(JSON.stringify(personalSnapshot));
  await expectDetailRequest(await history.detailRequest(0), createdOrder._id);
  await expect(orderInfo.loading).toBeVisible();
  await expect(orderInfo.closeButton).toBeEnabled();
  await history.respond(0, { success: true, order: createdOrder });
  await expectReadyOrder(page, orderInfo, createdOrder);
  await expect(orderInfo.text('#034535')).toBeVisible();
  await expect(orderInfo.text('Создан')).toBeVisible();
  await expect(historyPage.backgroundCard(orderUrl(createdOrder._id)).link).toHaveCount(
    0
  );
  await expect(
    historyPage.backgroundCard(orderUrl(longOrder._id)).text('Готовится')
  ).toBeVisible();

  socket.send(JSON.stringify(updatedSnapshot));
  await expect(
    historyPage.backgroundCard(orderUrl(longOrder._id)).text('Выполнен')
  ).toBeVisible();
  await expectReadyOrder(page, orderInfo, createdOrder);
  expect(history.detailRequests).toHaveLength(1);
  await orderInfo.closeByButton();
  await expectHistoryOpen(page, orderInfo);
  await historyPage.orders.expectCards(updatedSnapshot.orders);
  await expect(menu.historyLink).toBeFocused();
  expect(history.connections).toHaveLength(1);
});

test('некорректный ID показывает отсутствие заказа без GET', async ({
  page,
  history,
}) => {
  const historyPage = new OrderHistoryPage(page);
  const menu = new ProfileMenu(page);
  const orderInfo = new OrderInfoModal(page);
  await page.goto(orderUrl('unknown-order'));
  const socket = await history.connection(0);
  await expectNotFound(orderInfo);
  socket.send(JSON.stringify(personalSnapshot));
  await expect(historyPage.backgroundCard(orderUrl(longOrder._id)).link).toBeVisible();
  await expectNotFound(orderInfo);
  expect(history.detailRequests).toHaveLength(0);

  await orderInfo.errorCloseButton.click();
  await expectHistoryOpen(page, orderInfo);
  await expect(menu.historyLink).toBeFocused();
  await historyPage.orders.expectCards(personalSnapshot.orders);
});

test('HTTP 404 показывает подтверждённое отсутствие заказа', async ({
  page,
  history,
}) => {
  const historyPage = new OrderHistoryPage(page);
  const menu = new ProfileMenu(page);
  const orderInfo = new OrderInfoModal(page);
  await page.goto(orderUrl(createdOrder._id));
  const socket = await history.connection(0);
  await expect(orderInfo.loading).toBeVisible();
  history.allowDetails(createdOrder._id);
  socket.send(JSON.stringify(personalSnapshot));
  await expectDetailRequest(await history.detailRequest(0), createdOrder._id);
  await history.respond(0, { success: false }, 404);
  await expectNotFound(orderInfo);
  expect(history.detailRequests).toHaveLength(1);

  await orderInfo.errorCloseButton.click();
  await expectHistoryOpen(page, orderInfo);
  await expect(menu.historyLink).toBeFocused();
  await historyPage.orders.expectCards(personalSnapshot.orders);
});

const expectDetailError = async (orderInfo: OrderInfoModal): Promise<void> => {
  await expect(orderInfo.dialogs).toHaveAccessibleName('Не удалось загрузить заказ');
  await expect(orderInfo.alert).toHaveText('Повторите попытку загрузки.');
};

const expectFocusInDialog = async (orderInfo: OrderInfoModal): Promise<void> => {
  await expect
    .poll(() =>
      orderInfo.dialogs.evaluate((element) => element.contains(document.activeElement))
    )
    .toBe(true);
};

for (const [failure, firstStatus, retryStatus] of [
  ['HTTP 503', 503, 200],
  ['сбой сети', null, 200],
  ['HTTP 200 с другим ID', 200, 200],
  ['повторный HTTP 503', 503, 503],
] as const) {
  test(`${failure}: клавиатурный повтор сохраняет фокус в диалоге`, async ({
    page,
    history,
  }) => {
    const historyPage = new OrderHistoryPage(page);
    const menu = new ProfileMenu(page);
    const orderInfo = new OrderInfoModal(page);
    const url = orderUrl(createdOrder._id);
    await page.goto(url);
    const socket = await history.connection(0);
    await expect(orderInfo.loading).toBeVisible();
    history.allowDetails(createdOrder._id);
    socket.send(JSON.stringify(personalSnapshot));
    await expectDetailRequest(await history.detailRequest(0), createdOrder._id);
    if (firstStatus === null) await history.abort(0);
    else if (firstStatus === 200)
      await history.respond(0, { success: true, order: longOrder });
    else await history.respond(0, { success: false }, firstStatus);

    await expectDetailError(orderInfo);
    await expect(page).toHaveURL(url);
    await expect(orderInfo.heading(longOrder.name)).toHaveCount(0);
    await expect(orderInfo.closeButton).toBeFocused();
    const originalDialog = await orderInfo.dialogs.evaluateHandle((element) => element);
    const retry = orderInfo.retry;
    await page.keyboard.press('Tab');
    await expect(retry).toBeFocused();
    expect(history.detailRequests).toHaveLength(1);

    // Удерживаем повтор, чтобы проверить фокус после удаления кнопки в том же диалоге.
    history.allowDetails(createdOrder._id, 2);
    await page.keyboard.press('Enter');
    await expectDetailRequest(await history.detailRequest(1), createdOrder._id);
    await expect(orderInfo.loading).toBeVisible();
    await expect(retry).toHaveCount(0);
    await expectFocusInDialog(orderInfo);
    await expectSameDialog(orderInfo, originalDialog);

    if (retryStatus === 200) {
      await history.respond(1, { success: true, order: createdOrder });
      await expectReadyOrder(page, orderInfo, createdOrder);
    } else {
      await history.respond(1, { success: false }, retryStatus);
      await expectDetailError(orderInfo);
      await expect(retry).toBeEnabled();
    }
    await expect(page).toHaveURL(url);
    await expectFocusInDialog(orderInfo);
    await expectSameDialog(orderInfo, originalDialog);
    await originalDialog.dispose();
    await expectModalLock(page);
    await orderInfo.closeByEscape();
    await expectHistoryOpen(page, orderInfo);
    await expect(menu.historyLink).toBeFocused();
    await historyPage.orders.expectCards(personalSnapshot.orders);
    expect(history.detailRequests).toHaveLength(2);
    expect(history.connections).toHaveLength(1);
  });
}

test('снимки обновляют открытый заказ и восстанавливают утраченный фокус', async ({
  page,
  history,
}) => {
  const historyPage = new OrderHistoryPage(page);
  const orderInfo = new OrderInfoModal(page);
  await page.goto(historyUrl);
  const socket = await history.connection(0);
  socket.send(JSON.stringify(personalSnapshot));
  await historyPage.card(orderUrl(longOrder._id)).link.click();
  await expectReadyOrder(page, orderInfo, longOrder);
  await expect(orderInfo.text('Готовится')).toBeVisible();
  await page.keyboard.press('Shift+Tab');
  await expect(orderInfo.composition).toBeFocused();
  const originalDialog = await orderInfo.dialogs.evaluateHandle((element) => element);
  const originalComposition = await orderInfo.composition.evaluateHandle(
    (element) => element
  );

  socket.send(JSON.stringify(updatedSnapshot));
  await expect(orderInfo.text('Выполнен')).toBeVisible();
  await expect(
    historyPage.backgroundCard(orderUrl(longOrder._id)).text('Выполнен')
  ).toBeVisible();
  await expectSameDialog(orderInfo, originalDialog);
  expect(
    await orderInfo.composition.evaluate(
      (element, original) => element === original,
      originalComposition
    )
  ).toBe(true);
  await expect(orderInfo.composition).toBeFocused();
  await expect(page).toHaveURL(orderUrl(longOrder._id));
  await originalComposition.dispose();

  socket.send(
    JSON.stringify({
      ...personalSnapshot,
      orders: [{ ...longOrder, ingredients: ['unknown'] }, repeatedOrder],
    })
  );
  await expect(orderInfo.dialogs).toHaveAccessibleName('Некорректные данные заказа');
  await expect(orderInfo.alert).toHaveText('Состав заказа недоступен в каталоге.');
  await expect(orderInfo.composition).toHaveCount(0);
  await expect(orderInfo.closeButton).toBeFocused();
  await expectSameDialog(orderInfo, originalDialog);
  await originalDialog.dispose();
  await orderInfo.closeByEscape();
  await expectHistoryOpen(page, orderInfo);
  await historyPage.orders.expectCards([repeatedOrder]);
  expect(history.connections).toHaveLength(1);
});

test('Escape отменяет удержанный GET и оставляет историю доступной', async ({
  page,
  history,
}) => {
  const historyPage = new OrderHistoryPage(page);
  const menu = new ProfileMenu(page);
  const orderInfo = new OrderInfoModal(page);
  await page.goto(orderUrl(createdOrder._id));
  const socket = await history.connection(0);
  await expect(orderInfo.loading).toBeVisible();
  history.allowDetails(createdOrder._id);
  socket.send(JSON.stringify(personalSnapshot));
  const request = await history.detailRequest(0);
  await expectDetailRequest(request, createdOrder._id);
  await expect(orderInfo.loading).toBeVisible();
  expect(request.failure()).toBeNull();
  history.expectAbort(request);
  const canceled = page.waitForEvent('requestfailed', {
    predicate: (failed) => failed === request,
  });

  await orderInfo.closeByEscape();
  await canceled;
  expect(request.failure()).not.toBeNull();
  // Освобождаем удержанный route после наблюдаемой отмены со стороны приложения.
  await history.abort(0);
  await expectHistoryOpen(page, orderInfo);
  await expect(menu.historyLink).toBeFocused();
  await historyPage.orders.expectCards(personalSnapshot.orders);
  socket.send(JSON.stringify(updatedSnapshot));
  await historyPage.orders.expectCards(updatedSnapshot.orders);
  await expect(orderInfo.dialogs).toHaveCount(0);
  expect(history.detailRequests).toHaveLength(1);
  expect(history.connections).toHaveLength(1);
});
