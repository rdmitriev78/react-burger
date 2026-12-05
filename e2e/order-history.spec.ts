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
import {
  closeDialog,
  expectModalLock,
  expectUnlocked,
  reloadPage,
} from './helpers/constructor';
import { observeWebSocketConnections } from './helpers/order-stream';

import type { JSHandle, Locator, Page, Request } from '@playwright/test';

const historyUrl = '/profile/orders';
const orderUrl = (id: string): string => `${historyUrl}/${id}`;
const profileForm = (page: Page): Locator =>
  page.getByRole('form', { name: 'Профиль', exact: true });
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
const dialog = (page: Page): Locator => page.getByRole('dialog');
const closeButton = (page: Page): Locator =>
  dialog(page).getByRole('button', { name: 'Закрыть окно', exact: true });
const composition = (page: Page): Locator =>
  dialog(page).getByRole('list', { name: 'Состав заказа', exact: true });
const detailsLoading = (page: Page): Locator =>
  dialog(page).getByText('Загружаем заказ…', { exact: true });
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
  order: { _id: string; name: string }
): Promise<void> => {
  await expect(page).toHaveURL(orderUrl(order._id));
  await expect(dialog(page)).toHaveCount(1);
  await expect(dialog(page)).toHaveAccessibleName('Информация о заказе');
  await expect(
    dialog(page).getByRole('heading', { name: order.name, exact: true })
  ).toBeVisible();
};

const expectHistoryOpen = async (page: Page, url = historyUrl): Promise<void> => {
  await expect(page).toHaveURL(url);
  await expect(dialog(page)).toHaveCount(0);
  await expectUnlocked(page);
};

const expectSameDialog = async (
  page: Page,
  originalDialog: JSHandle<HTMLElement | SVGElement>
): Promise<void> => {
  expect(
    await dialog(page).evaluate(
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
  await expect(profileForm(page)).toBeVisible();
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
    await expectReadyOrder(page, repeatedOrder);
    expect(
      await page.evaluate(
        (sourceDocument) => document === sourceDocument,
        originalDocument
      )
    ).toBe(true);
    await expect(
      dialog(page).getByRole('heading', { name: '#034530', exact: true })
    ).toBeVisible();
    await expect(dialog(page).getByText('Выполнен', { exact: true })).toBeVisible();
    await expect(
      dialog(page).getByText('Сегодня, 10:00', { exact: true })
    ).toBeVisible();
    await expect(dialog(page).getByText('250', { exact: true })).toBeVisible();
    const rows = composition(page).getByRole('listitem');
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
    await dialog(page)
      .getByRole('heading', { name: repeatedOrder.name, exact: true })
      .click();
    await expect(dialog(page)).toBeVisible();
    if (method === 'крестиком') await closeDialog(page);
    else await page.getByTestId('modal-overlay').click({ position: { x: 8, y: 8 } });
    await expectHistoryOpen(page);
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
  await expectReadyOrder(page, longOrder);
  await expect(closeButton(page)).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(composition(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(closeButton(page)).toBeFocused();
  await expectModalLock(page);
  await page.keyboard.press('Escape');
  await expectHistoryOpen(page);
  await expect(source).toBeFocused();
  expect(history.connections).toHaveLength(1);
});

test('прямая ссылка ждёт снимок и возвращает фокус в меню истории', async ({
  page,
  history,
}) => {
  await page.goto(orderUrl(repeatedOrder._id));
  const socket = await history.connection(0);
  await expect(detailsLoading(page)).toBeVisible();
  await expect(closeButton(page)).toBeEnabled();
  await expect(closeButton(page)).toBeFocused();
  socket.send(JSON.stringify(personalSnapshot));
  await expectReadyOrder(page, repeatedOrder);
  await expect(backgroundCard(page, longOrder)).toBeVisible();
  await closeDialog(page);
  await expectHistoryOpen(page);
  await expect(historyLink(page)).toBeFocused();
  await expectCards(page, personalSnapshot.orders);
  expect(history.connections).toHaveLength(1);
});

test.describe('перезагрузка и история браузера', () => {
  test.use({ snapshotOnConnect: true });

  test('перезагрузка после клика сохраняет запись списка и запись деталей', async ({
    page,
  }) => {
    await page.goto('/profile');
    await expect(profileForm(page)).toBeVisible();
    await historyLink(page).click();
    await expectHistoryOpen(page);
    await expectCards(page, personalSnapshot.orders);
    await card(page, repeatedOrder).click();
    await expectReadyOrder(page, repeatedOrder);
    await reloadPage(page);
    await expectReadyOrder(page, repeatedOrder);

    await closeDialog(page);
    await expectHistoryOpen(page);
    await expectCards(page, personalSnapshot.orders);
    await page.goForward();
    await expectReadyOrder(page, repeatedOrder);
    await page.goBack();
    await expectHistoryOpen(page);
    await expectCards(page, personalSnapshot.orders);
    await page.goBack();
    await expect(page).toHaveURL('/profile');
    await expect(profileForm(page)).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    await page.goForward();
    await expectHistoryOpen(page);
    await expectCards(page, personalSnapshot.orders);
    await page.goForward();
    await expectReadyOrder(page, repeatedOrder);
  });

  test('перезагрузка прямой ссылки и закрытие заменяют запись деталей списком', async ({
    page,
  }) => {
    const previousUrl = `${historyUrl}?before=direct`;
    await page.goto(previousUrl);
    await expectCards(page, personalSnapshot.orders);
    await page.goto(orderUrl(repeatedOrder._id));
    await expectReadyOrder(page, repeatedOrder);
    await reloadPage(page);
    await expectReadyOrder(page, repeatedOrder);

    await closeDialog(page);
    await expectHistoryOpen(page);
    await expect(historyLink(page)).toBeFocused();
    await expectCards(page, personalSnapshot.orders);
    await page.goBack();
    await expectHistoryOpen(page, previousUrl);
    await expectCards(page, personalSnapshot.orders);
    await page.goForward();
    await expectHistoryOpen(page);
    await expectCards(page, personalSnapshot.orders);
  });
});

const expectDetailRequest = async (request: Request, id: string): Promise<void> => {
  expect(request.method()).toBe('GET');
  expect(request.url()).toBe(`${apiURL}orders/${id}`);
  expect(await request.headerValue('authorization')).toBeNull();
};

const expectNotFound = async (page: Page): Promise<void> => {
  await expect(dialog(page)).toHaveAccessibleName('Заказ не найден');
  await expect(dialog(page).getByRole('alert')).toHaveText(
    'Проверьте ссылку или выберите другой заказ.'
  );
  await expect(
    dialog(page).getByRole('button', { name: 'Повторить', exact: true })
  ).toHaveCount(0);
  await expect(
    dialog(page).getByRole('button', { name: 'Закрыть', exact: true })
  ).toBeEnabled();
};

test('заказ вне персонального снимка приходит одним отдельным GET', async ({
  page,
  history,
}) => {
  await page.goto(orderUrl(createdOrder._id));
  const socket = await history.connection(0);
  await expect(detailsLoading(page)).toBeVisible();
  await expect(closeButton(page)).toBeEnabled();
  expect(history.detailRequests).toHaveLength(0);

  // Первый снимок подтверждает, что заказ нужно запросить отдельно. До снимка GET не нужен.
  history.allowDetails(createdOrder._id);
  socket.send(JSON.stringify(personalSnapshot));
  await expectDetailRequest(await history.detailRequest(0), createdOrder._id);
  await expect(detailsLoading(page)).toBeVisible();
  await expect(closeButton(page)).toBeEnabled();
  await history.respond(0, { success: true, order: createdOrder });
  await expectReadyOrder(page, createdOrder);
  await expect(dialog(page).getByText('#034535', { exact: true })).toBeVisible();
  await expect(dialog(page).getByText('Создан', { exact: true })).toBeVisible();
  await expect(backgroundCard(page, createdOrder)).toHaveCount(0);
  await expect(
    backgroundCard(page, longOrder).getByText('Готовится', { exact: true })
  ).toBeVisible();

  socket.send(JSON.stringify(updatedSnapshot));
  await expect(
    backgroundCard(page, longOrder).getByText('Выполнен', { exact: true })
  ).toBeVisible();
  await expectReadyOrder(page, createdOrder);
  expect(history.detailRequests).toHaveLength(1);
  await closeDialog(page);
  await expectHistoryOpen(page);
  await expectCards(page, updatedSnapshot.orders);
  await expect(historyLink(page)).toBeFocused();
  expect(history.connections).toHaveLength(1);
});

test('некорректный ID показывает отсутствие заказа без GET', async ({
  page,
  history,
}) => {
  await page.goto(orderUrl('unknown-order'));
  const socket = await history.connection(0);
  await expectNotFound(page);
  socket.send(JSON.stringify(personalSnapshot));
  await expect(backgroundCard(page, longOrder)).toBeVisible();
  await expectNotFound(page);
  expect(history.detailRequests).toHaveLength(0);

  await dialog(page).getByRole('button', { name: 'Закрыть', exact: true }).click();
  await expectHistoryOpen(page);
  await expect(historyLink(page)).toBeFocused();
  await expectCards(page, personalSnapshot.orders);
});

test('HTTP 404 показывает подтверждённое отсутствие заказа', async ({
  page,
  history,
}) => {
  await page.goto(orderUrl(createdOrder._id));
  const socket = await history.connection(0);
  await expect(detailsLoading(page)).toBeVisible();
  history.allowDetails(createdOrder._id);
  socket.send(JSON.stringify(personalSnapshot));
  await expectDetailRequest(await history.detailRequest(0), createdOrder._id);
  await history.respond(0, { success: false }, 404);
  await expectNotFound(page);
  expect(history.detailRequests).toHaveLength(1);

  await dialog(page).getByRole('button', { name: 'Закрыть', exact: true }).click();
  await expectHistoryOpen(page);
  await expect(historyLink(page)).toBeFocused();
  await expectCards(page, personalSnapshot.orders);
});

const expectDetailError = async (page: Page): Promise<void> => {
  await expect(dialog(page)).toHaveAccessibleName('Не удалось загрузить заказ');
  await expect(dialog(page).getByRole('alert')).toHaveText(
    'Повторите попытку загрузки.'
  );
};

const expectFocusInDialog = async (page: Page): Promise<void> => {
  await expect
    .poll(() =>
      dialog(page).evaluate((element) => element.contains(document.activeElement))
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
    const url = orderUrl(createdOrder._id);
    await page.goto(url);
    const socket = await history.connection(0);
    await expect(detailsLoading(page)).toBeVisible();
    history.allowDetails(createdOrder._id);
    socket.send(JSON.stringify(personalSnapshot));
    await expectDetailRequest(await history.detailRequest(0), createdOrder._id);
    if (firstStatus === null) await history.abort(0);
    else if (firstStatus === 200)
      await history.respond(0, { success: true, order: longOrder });
    else await history.respond(0, { success: false }, firstStatus);

    await expectDetailError(page);
    await expect(page).toHaveURL(url);
    await expect(
      dialog(page).getByRole('heading', { name: longOrder.name, exact: true })
    ).toHaveCount(0);
    await expect(closeButton(page)).toBeFocused();
    const originalDialog = await dialog(page).evaluateHandle((element) => element);
    const retry = dialog(page).getByRole('button', { name: 'Повторить', exact: true });
    await page.keyboard.press('Tab');
    await expect(retry).toBeFocused();
    expect(history.detailRequests).toHaveLength(1);

    // Удерживаем повтор, чтобы проверить фокус после удаления кнопки в том же диалоге.
    history.allowDetails(createdOrder._id, 2);
    await page.keyboard.press('Enter');
    await expectDetailRequest(await history.detailRequest(1), createdOrder._id);
    await expect(detailsLoading(page)).toBeVisible();
    await expect(retry).toHaveCount(0);
    await expectFocusInDialog(page);
    await expectSameDialog(page, originalDialog);

    if (retryStatus === 200) {
      await history.respond(1, { success: true, order: createdOrder });
      await expectReadyOrder(page, createdOrder);
    } else {
      await history.respond(1, { success: false }, retryStatus);
      await expectDetailError(page);
      await expect(retry).toBeEnabled();
    }
    await expect(page).toHaveURL(url);
    await expectFocusInDialog(page);
    await expectSameDialog(page, originalDialog);
    await originalDialog.dispose();
    await expectModalLock(page);
    await page.keyboard.press('Escape');
    await expectHistoryOpen(page);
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
  await page.goto(historyUrl);
  const socket = await history.connection(0);
  socket.send(JSON.stringify(personalSnapshot));
  await card(page, longOrder).click();
  await expectReadyOrder(page, longOrder);
  await expect(dialog(page).getByText('Готовится', { exact: true })).toBeVisible();
  await page.keyboard.press('Shift+Tab');
  await expect(composition(page)).toBeFocused();
  const originalDialog = await dialog(page).evaluateHandle((element) => element);
  const originalComposition = await composition(page).evaluateHandle(
    (element) => element
  );

  socket.send(JSON.stringify(updatedSnapshot));
  await expect(dialog(page).getByText('Выполнен', { exact: true })).toBeVisible();
  await expect(
    backgroundCard(page, longOrder).getByText('Выполнен', { exact: true })
  ).toBeVisible();
  await expectSameDialog(page, originalDialog);
  expect(
    await composition(page).evaluate(
      (element, original) => element === original,
      originalComposition
    )
  ).toBe(true);
  await expect(composition(page)).toBeFocused();
  await expect(page).toHaveURL(orderUrl(longOrder._id));
  await originalComposition.dispose();

  socket.send(
    JSON.stringify({
      ...personalSnapshot,
      orders: [{ ...longOrder, ingredients: ['unknown'] }, repeatedOrder],
    })
  );
  await expect(dialog(page)).toHaveAccessibleName('Некорректные данные заказа');
  await expect(dialog(page).getByRole('alert')).toHaveText(
    'Состав заказа недоступен в каталоге.'
  );
  await expect(composition(page)).toHaveCount(0);
  await expect(closeButton(page)).toBeFocused();
  await expectSameDialog(page, originalDialog);
  await originalDialog.dispose();
  await page.keyboard.press('Escape');
  await expectHistoryOpen(page);
  await expectCards(page, [repeatedOrder]);
  expect(history.connections).toHaveLength(1);
});

test('Escape отменяет удержанный GET и оставляет историю доступной', async ({
  page,
  history,
}) => {
  await page.goto(orderUrl(createdOrder._id));
  const socket = await history.connection(0);
  await expect(detailsLoading(page)).toBeVisible();
  history.allowDetails(createdOrder._id);
  socket.send(JSON.stringify(personalSnapshot));
  const request = await history.detailRequest(0);
  await expectDetailRequest(request, createdOrder._id);
  await expect(detailsLoading(page)).toBeVisible();
  expect(request.failure()).toBeNull();
  history.expectAbort(request);
  const canceled = page.waitForEvent('requestfailed', {
    predicate: (failed) => failed === request,
  });

  await page.keyboard.press('Escape');
  await canceled;
  expect(request.failure()).not.toBeNull();
  // Освобождаем удержанный route после наблюдаемой отмены со стороны приложения.
  await history.abort(0);
  await expectHistoryOpen(page);
  await expect(historyLink(page)).toBeFocused();
  await expectCards(page, personalSnapshot.orders);
  socket.send(JSON.stringify(updatedSnapshot));
  await expectCards(page, updatedSnapshot.orders);
  await expect(dialog(page)).toHaveCount(0);
  expect(history.detailRequests).toHaveLength(1);
  expect(history.connections).toHaveLength(1);
});
