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
import { observeWebSocketConnections } from './helpers/order-stream';
import { OrderInfoModal } from './page-objects/order-info-modal';
import { ProfileForm } from './page-objects/profile-form';

import type { JSHandle, Locator, Page, Request } from '@playwright/test';

const historyUrl = '/profile/orders';
const orderUrl = (id: string): string => `${historyUrl}/${id}`;
const historyLink = (page: Page): Locator =>
  page
    .getByRole('navigation', { name: 'Меню профиля', exact: true })
    .getByRole('link', { name: 'История заказов', exact: true });
const orders = (page: Page): Locator =>
  page.getByRole('list', { name: 'Заказы пользователя', exact: true });
const cards = (page: Page): Locator => orders(page).getByRole('link');
const card = (page: Page, order: { _id: string }): Locator =>
  orders(page).locator(`a[href="${orderUrl(order._id)}"]`);
const historyLoading = (page: Page): Locator =>
  page.getByText('Загружаем заказы…', { exact: true });
const emptyHistory = (page: Page): Locator =>
  page.getByText('У вас пока нет заказов', { exact: true });
const disconnected = (page: Page): Locator =>
  page.getByText('Связь потеряна. Данные не обновляются.', { exact: true });
const backgroundCard = (page: Page, order: { _id: string }): Locator =>
  // Пока окно открыто, фон inert и поиск по доступным ролям исключает список.
  page.locator(`[aria-label="Заказы пользователя"] a[href="${orderUrl(order._id)}"]`);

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

const expectCards = async (
  page: Page,
  expected: readonly { name: string }[]
): Promise<void> => {
  await expect(cards(page)).toHaveCount(expected.length);
  if (expected.length > 0) {
    await expect(orders(page).getByRole('heading', { level: 2 })).toHaveText(
      expected.map(({ name }) => name)
    );
  }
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
  await page.goto('/profile');
  await expect(new ProfileForm(page).root).toBeVisible();
  const originalDocument = await page.evaluateHandle(() => document);
  await historyLink(page).click();

  await expect(page).toHaveURL(historyUrl);
  await expect(historyLink(page)).toHaveAttribute('aria-current', 'page');
  await expect(
    page.getByText('В этом разделе вы можете просмотреть свою историю заказов', {
      exact: true,
    })
  ).toBeVisible();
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

  await expect(historyLoading(page)).toBeVisible();
  await expect(emptyHistory(page)).toHaveCount(0);
  await expectCards(page, []);
  socket.send(JSON.stringify(emptySnapshot));
  await expect(emptyHistory(page)).toBeVisible();
  await expect(historyLoading(page)).toHaveCount(0);
  await expectCards(page, []);
  expect(history.connections).toHaveLength(1);
});

test('персональные карточки сохраняют серверный порядок и собственные статусы', async ({
  page,
  history,
}) => {
  await page.goto(historyUrl);
  (await history.connection(0)).send(JSON.stringify(orderedSnapshot));
  await expectCards(page, orderedSnapshot.orders);
  for (const [index, order, number, status] of [
    [0, longOrder, '#034534', 'Готовится'],
    [1, createdOrder, '#034535', 'Создан'],
    [2, repeatedOrder, '#034530', 'Выполнен'],
  ] as const) {
    const item = cards(page).nth(index);
    await expect(item).toHaveAttribute('href', orderUrl(order._id));
    await expect(item.getByText(number, { exact: true })).toBeVisible();
    await expect(item.getByText(status, { exact: true })).toBeVisible();
  }
  await expect(
    card(page, repeatedOrder).getByText('250', { exact: true })
  ).toBeVisible();
  await expect(page.getByRole('region', { name: 'Статистика заказов' })).toHaveCount(0);
});

test('новый снимок заменяет список, а пустой удаляет оставшиеся заказы', async ({
  page,
  history,
}) => {
  await page.goto(historyUrl);
  const socket = await history.connection(0);
  socket.send(JSON.stringify(orderedSnapshot));
  await expectCards(page, orderedSnapshot.orders);
  await expect(
    card(page, longOrder).getByText('Готовится', { exact: true })
  ).toBeVisible();

  socket.send(JSON.stringify(updatedSnapshot));
  await expectCards(page, updatedSnapshot.orders);
  await expect(card(page, createdOrder)).toHaveCount(0);
  await expect(
    card(page, longOrder).getByText('Выполнен', { exact: true })
  ).toBeVisible();

  socket.send(JSON.stringify(emptySnapshot));
  await expect(emptyHistory(page)).toBeVisible();
  await expectCards(page, []);
  expect(history.connections).toHaveLength(1);
});

test('разрыв до первого снимка показывает ошибку и позволяет повторить', async ({
  page,
  history,
}) => {
  await page.clock.install({ time: clockStart });
  await page.goto(historyUrl);
  const first = await history.connection(0);
  await expect(historyLoading(page)).toBeVisible();
  const reconnectTimes = await observeWebSocketConnections(page, first.url());
  await page.clock.pauseAt(pausedTime);
  await first.close({ code: 1011 });
  await page.clock.runFor(frameMs);

  const error = page
    .getByRole('alert')
    .filter({ hasText: 'Не удалось загрузить заказы' });
  await expect(error).toBeVisible();
  await expect(disconnected(page)).toBeVisible();
  await expect(historyLoading(page)).toHaveCount(0);
  await expect(emptyHistory(page)).toHaveCount(0);
  await expectCards(page, []);
  expect(history.connections).toHaveLength(1);

  const retry = page.getByRole('button', { name: 'Повторить', exact: true });
  await expect(retry).toBeEnabled();
  await retry.press('Enter');
  const second = await history.connection(1);
  // Даём прежнему таймеру сработать, если ручной повтор его не отменил.
  await page.clock.runFor(firstRetryDelayMs + 1);
  expect(await reconnectTimes.jsonValue()).toEqual([pausedTime.getTime() + frameMs]);
  await reconnectTimes.dispose();
  await page.clock.resume();
  second.send(JSON.stringify(personalSnapshot));
  await expectCards(page, personalSnapshot.orders);
  await expect(error).toHaveCount(0);
  await expect(disconnected(page)).toHaveCount(0);
  expect(history.connections).toHaveLength(2);
});

for (const mode of ['автоматический', 'ручной'] as const) {
  const automatic = mode === 'автоматический';
  test(`${mode} повтор сохраняет историю до нового снимка`, async ({
    page,
    history,
  }) => {
    await page.clock.install({ time: clockStart });
    await page.goto(historyUrl);
    const first = await history.connection(0);
    first.send(JSON.stringify(orderedSnapshot));
    await expectCards(page, orderedSnapshot.orders);
    const reconnectTimes = await observeWebSocketConnections(page, first.url());
    await page.clock.pauseAt(pausedTime);
    await first.close({ code: 1011 });
    await page.clock.runFor(frameMs);

    await expect(disconnected(page)).toBeVisible();
    await expectCards(page, orderedSnapshot.orders);
    const retry = page.getByRole('button', {
      name: 'Повторить подключение',
      exact: true,
    });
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
    await expectCards(page, orderedSnapshot.orders);
    await page.clock.resume();
    second.send(JSON.stringify(updatedSnapshot));
    await expectCards(page, updatedSnapshot.orders);
    await expect(
      card(page, longOrder).getByText('Выполнен', { exact: true })
    ).toBeVisible();
    await expect(disconnected(page)).toHaveCount(0);
    await expect(retry).toHaveCount(0);
    expect(history.connections).toHaveLength(2);
  });
}

for (const method of ['крестиком', 'кликом по подложке'] as const) {
  test(`детали по клику и закрытие ${method} сохраняют историю`, async ({
    page,
    history,
  }) => {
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
    const list = orders(page);
    const source = card(page, repeatedOrder);
    await source.scrollIntoViewIfNeeded();
    const scrollBefore = await list.evaluate((element) => element.scrollTop);
    expect(scrollBefore).toBeGreaterThan(0);
    const originalDocument = await page.evaluateHandle(() => document);
    await expect(source.getByText('Сегодня, 10:00', { exact: true })).toBeVisible();
    await expect(source.getByText('250', { exact: true })).toBeVisible();

    await source.click();
    await expectReadyOrder(page, orderInfo, repeatedOrder);
    expect(
      await page.evaluate(
        (sourceDocument) => document === sourceDocument,
        originalDocument
      )
    ).toBe(true);
    await expect(
      orderInfo.dialogs.getByRole('heading', { name: '#034530', exact: true })
    ).toBeVisible();
    await expect(orderInfo.dialogs.getByText('Выполнен', { exact: true })).toBeVisible();
    await expect(
      orderInfo.dialogs.getByText('Сегодня, 10:00', { exact: true })
    ).toBeVisible();
    await expect(orderInfo.dialogs.getByText('250', { exact: true })).toBeVisible();
    const rows = orderInfo.composition.getByRole('listitem');
    await expect(rows).toHaveCount(3);
    const expectedRows = [
      [0, '2 x 20'],
      [2, '2 x 90'],
      [4, '1 x 30'],
    ] as const;
    for (const [index, [ingredientIndex, countAndPrice]] of expectedRows.entries()) {
      const ingredient = ingredients[ingredientIndex];
      const row = rows.nth(index);
      await expect(row.getByText(ingredient.name, { exact: true })).toBeVisible();
      await expect(row.getByText(countAndPrice, { exact: true })).toBeVisible();
      await expect(row.getByAltText(ingredient.name, { exact: true })).toHaveAttribute(
        'src',
        ingredient.image_mobile
      );
    }

    await expectModalLock(page);
    await orderInfo.dialogs
      .getByRole('heading', { name: repeatedOrder.name, exact: true })
      .click();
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
    await expect(source.getByText('Готовится', { exact: true })).toBeVisible();
    expect(history.connections).toHaveLength(1);
  });
}

test('Enter открывает детали, а Escape возвращает фокус карточке', async ({
  browserName,
  page,
  history,
}) => {
  const orderInfo = new OrderInfoModal(page);
  await page.goto(historyUrl);
  (await history.connection(0)).send(JSON.stringify(personalSnapshot));
  const source = card(page, longOrder);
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
  const orderInfo = new OrderInfoModal(page);
  await page.goto(orderUrl(repeatedOrder._id));
  const socket = await history.connection(0);
  await expect(orderInfo.loading).toBeVisible();
  await expect(orderInfo.closeButton).toBeEnabled();
  await expect(orderInfo.closeButton).toBeFocused();
  socket.send(JSON.stringify(personalSnapshot));
  await expectReadyOrder(page, orderInfo, repeatedOrder);
  await expect(backgroundCard(page, longOrder)).toBeVisible();
  await orderInfo.closeByButton();
  await expectHistoryOpen(page, orderInfo);
  await expect(historyLink(page)).toBeFocused();
  await expectCards(page, personalSnapshot.orders);
  expect(history.connections).toHaveLength(1);
});

test.describe('перезагрузка и история браузера', () => {
  test.use({ snapshotOnConnect: true });

  test('перезагрузка после клика сохраняет запись списка и запись деталей', async ({
    page,
  }) => {
    const orderInfo = new OrderInfoModal(page);
    await page.goto('/profile');
    await expect(new ProfileForm(page).root).toBeVisible();
    await historyLink(page).click();
    await expectHistoryOpen(page, orderInfo);
    await expectCards(page, personalSnapshot.orders);
    await card(page, repeatedOrder).click();
    await expectReadyOrder(page, orderInfo, repeatedOrder);
    await reloadPage(page);
    await expectReadyOrder(page, orderInfo, repeatedOrder);

    await orderInfo.closeByButton();
    await expectHistoryOpen(page, orderInfo);
    await expectCards(page, personalSnapshot.orders);
    await page.goForward();
    await expectReadyOrder(page, orderInfo, repeatedOrder);
    await page.goBack();
    await expectHistoryOpen(page, orderInfo);
    await expectCards(page, personalSnapshot.orders);
    await page.goBack();
    await expect(page).toHaveURL('/profile');
    await expect(new ProfileForm(page).root).toBeVisible();
    await expect(orderInfo.dialogs).toHaveCount(0);
    await page.goForward();
    await expectHistoryOpen(page, orderInfo);
    await expectCards(page, personalSnapshot.orders);
    await page.goForward();
    await expectReadyOrder(page, orderInfo, repeatedOrder);
  });

  test('перезагрузка прямой ссылки и закрытие заменяют запись деталей списком', async ({
    page,
  }) => {
    const orderInfo = new OrderInfoModal(page);
    const previousUrl = `${historyUrl}?before=direct`;
    await page.goto(previousUrl);
    await expectCards(page, personalSnapshot.orders);
    await page.goto(orderUrl(repeatedOrder._id));
    await expectReadyOrder(page, orderInfo, repeatedOrder);
    await reloadPage(page);
    await expectReadyOrder(page, orderInfo, repeatedOrder);

    await orderInfo.closeByButton();
    await expectHistoryOpen(page, orderInfo);
    await expect(historyLink(page)).toBeFocused();
    await expectCards(page, personalSnapshot.orders);
    await page.goBack();
    await expectHistoryOpen(page, orderInfo, previousUrl);
    await expectCards(page, personalSnapshot.orders);
    await page.goForward();
    await expectHistoryOpen(page, orderInfo);
    await expectCards(page, personalSnapshot.orders);
  });
});

const expectDetailRequest = async (request: Request, id: string): Promise<void> => {
  expect(request.method()).toBe('GET');
  expect(request.url()).toBe(`${apiURL}orders/${id}`);
  expect(await request.headerValue('authorization')).toBeNull();
};

const expectNotFound = async (orderInfo: OrderInfoModal): Promise<void> => {
  await expect(orderInfo.dialogs).toHaveAccessibleName('Заказ не найден');
  await expect(orderInfo.dialogs.getByRole('alert')).toHaveText(
    'Проверьте ссылку или выберите другой заказ.'
  );
  await expect(orderInfo.retry).toHaveCount(0);
  await expect(orderInfo.errorCloseButton).toBeEnabled();
};

test('заказ вне персонального снимка приходит одним отдельным GET', async ({
  page,
  history,
}) => {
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
  await expect(orderInfo.dialogs.getByText('#034535', { exact: true })).toBeVisible();
  await expect(orderInfo.dialogs.getByText('Создан', { exact: true })).toBeVisible();
  await expect(backgroundCard(page, createdOrder)).toHaveCount(0);
  await expect(
    backgroundCard(page, longOrder).getByText('Готовится', { exact: true })
  ).toBeVisible();

  socket.send(JSON.stringify(updatedSnapshot));
  await expect(
    backgroundCard(page, longOrder).getByText('Выполнен', { exact: true })
  ).toBeVisible();
  await expectReadyOrder(page, orderInfo, createdOrder);
  expect(history.detailRequests).toHaveLength(1);
  await orderInfo.closeByButton();
  await expectHistoryOpen(page, orderInfo);
  await expectCards(page, updatedSnapshot.orders);
  await expect(historyLink(page)).toBeFocused();
  expect(history.connections).toHaveLength(1);
});

test('некорректный ID показывает отсутствие заказа без GET', async ({
  page,
  history,
}) => {
  const orderInfo = new OrderInfoModal(page);
  await page.goto(orderUrl('unknown-order'));
  const socket = await history.connection(0);
  await expectNotFound(orderInfo);
  socket.send(JSON.stringify(personalSnapshot));
  await expect(backgroundCard(page, longOrder)).toBeVisible();
  await expectNotFound(orderInfo);
  expect(history.detailRequests).toHaveLength(0);

  await orderInfo.errorCloseButton.click();
  await expectHistoryOpen(page, orderInfo);
  await expect(historyLink(page)).toBeFocused();
  await expectCards(page, personalSnapshot.orders);
});

test('HTTP 404 показывает подтверждённое отсутствие заказа', async ({
  page,
  history,
}) => {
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
  await expect(historyLink(page)).toBeFocused();
  await expectCards(page, personalSnapshot.orders);
});

const expectDetailError = async (orderInfo: OrderInfoModal): Promise<void> => {
  await expect(orderInfo.dialogs).toHaveAccessibleName('Не удалось загрузить заказ');
  await expect(orderInfo.dialogs.getByRole('alert')).toHaveText(
    'Повторите попытку загрузки.'
  );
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
    await expect(
      orderInfo.dialogs.getByRole('heading', { name: longOrder.name, exact: true })
    ).toHaveCount(0);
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
    await expect(historyLink(page)).toBeFocused();
    await expectCards(page, personalSnapshot.orders);
    expect(history.detailRequests).toHaveLength(2);
    expect(history.connections).toHaveLength(1);
  });
}

test('снимки обновляют открытый заказ и восстанавливают утраченный фокус', async ({
  page,
  history,
}) => {
  const orderInfo = new OrderInfoModal(page);
  await page.goto(historyUrl);
  const socket = await history.connection(0);
  socket.send(JSON.stringify(personalSnapshot));
  await card(page, longOrder).click();
  await expectReadyOrder(page, orderInfo, longOrder);
  await expect(orderInfo.dialogs.getByText('Готовится', { exact: true })).toBeVisible();
  await page.keyboard.press('Shift+Tab');
  await expect(orderInfo.composition).toBeFocused();
  const originalDialog = await orderInfo.dialogs.evaluateHandle((element) => element);
  const originalComposition = await orderInfo.composition.evaluateHandle(
    (element) => element
  );

  socket.send(JSON.stringify(updatedSnapshot));
  await expect(orderInfo.dialogs.getByText('Выполнен', { exact: true })).toBeVisible();
  await expect(
    backgroundCard(page, longOrder).getByText('Выполнен', { exact: true })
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
  await expect(orderInfo.dialogs.getByRole('alert')).toHaveText(
    'Состав заказа недоступен в каталоге.'
  );
  await expect(orderInfo.composition).toHaveCount(0);
  await expect(orderInfo.closeButton).toBeFocused();
  await expectSameDialog(orderInfo, originalDialog);
  await originalDialog.dispose();
  await orderInfo.closeByEscape();
  await expectHistoryOpen(page, orderInfo);
  await expectCards(page, [repeatedOrder]);
  expect(history.connections).toHaveLength(1);
});

test('Escape отменяет удержанный GET и оставляет историю доступной', async ({
  page,
  history,
}) => {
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
  await expect(historyLink(page)).toBeFocused();
  await expectCards(page, personalSnapshot.orders);
  socket.send(JSON.stringify(updatedSnapshot));
  await expectCards(page, updatedSnapshot.orders);
  await expect(orderInfo.dialogs).toHaveCount(0);
  expect(history.detailRequests).toHaveLength(1);
  expect(history.connections).toHaveLength(1);
});
