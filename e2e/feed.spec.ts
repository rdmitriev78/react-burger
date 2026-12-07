import { platform } from 'node:process';

import { publicSnapshot } from '../src/test/fixtures/orders/order-streams';
import {
  createdOrder,
  longOrder,
  makeOrders,
  repeatedOrder,
} from '../src/test/fixtures/orders/orders';
import { apiURL } from './fixtures/api';
import { ingredients } from './fixtures/burger';
import { expect, test } from './fixtures/feed';
import { expectModalLock, expectUnlocked, reloadPage } from './helpers/constructor';
import { observeWebSocketConnections } from './helpers/order-stream';
import { OrderInfoModal } from './page-objects/order-info-modal';

import type { Locator, Page } from '@playwright/test';

type TCardOrder = { _id: string; name: string };

const orders = (page: Page): Locator =>
  page.getByRole('list', { name: 'Заказы', exact: true });
const cards = (page: Page): Locator => orders(page).getByRole('link');
const stats = (page: Page): Locator =>
  page.getByRole('region', { name: 'Статистика заказов' });
const feedHeading = (page: Page): Locator =>
  page.getByRole('heading', { name: 'Лента заказов', exact: true });
const feedLoading = (page: Page): Locator =>
  page.getByText('Загружаем заказы…', { exact: true });
const emptyFeed = (page: Page): Locator =>
  page.getByText('Заказов пока нет', { exact: true });
const disconnected = (page: Page): Locator =>
  page.getByText('Связь потеряна. Данные не обновляются.', { exact: true });
const card = (page: Page, order: TCardOrder): Locator =>
  cards(page).filter({
    has: page.getByRole('heading', { name: order.name, exact: true }),
  });
const feedLink = (page: Page): Locator =>
  page.getByRole('link', { name: 'Лента заказов', exact: true });
const orderUrl = (id: string): string => `/feed/${id}`;

const emptySnapshot = { ...publicSnapshot, orders: [] };
const updatedSnapshot = {
  ...publicSnapshot,
  orders: [repeatedOrder, { ...longOrder, status: 'done' }],
  total: 28756,
  totalToday: 142,
};
const letteredOrder = { ...repeatedOrder, _id: 'abcdef0123456789abcdef01' };
const mixedCaseId = 'AbCdEf0123456789AbCdEf01';
const snapshotWithoutRequestedOrder = {
  ...publicSnapshot,
  orders: [createdOrder, longOrder],
};

const expectCards = async (
  page: Page,
  expected: readonly TCardOrder[]
): Promise<void> => {
  await expect(cards(page)).toHaveCount(expected.length);
  await expect(orders(page).getByRole('heading', { level: 2 })).toHaveText(
    expected.map(({ name }) => name)
  );
};

const expectStats = async (
  page: Page,
  total: string,
  today: string,
  done: string[],
  pending: string[]
): Promise<void> => {
  const statistics = stats(page);
  for (const [heading, expected] of [
    ['Выполнено за все время:', total],
    ['Выполнено за сегодня:', today],
  ] as const) {
    const value = statistics
      .getByRole('heading', { name: heading, exact: true })
      .locator('..')
      .locator('p');
    await expect
      .poll(async () => (await value.textContent())?.replace(/\s/g, ''))
      .toBe(expected);
  }
  for (const [group, numbers] of [
    ['Готовы:', done],
    ['В работе:', pending],
  ] as const) {
    const items = statistics
      .getByRole('region', { name: group, exact: true })
      .getByRole('listitem');
    await expect(items).toHaveCount(numbers.length);
    if (numbers.length) await expect(items).toHaveText(numbers);
  }
};

test.use({ timezoneId: 'UTC', viewport: { width: 1440, height: 900 } });

test('гость видит загрузку до первого снимка, затем пустую ленту', async ({
  page,
  feed,
}) => {
  await page.goto('/feed');
  const socket = await feed.connection(0);
  await expect(feedHeading(page)).toBeVisible();
  await expect(feedLoading(page)).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  await expect(emptyFeed(page)).toHaveCount(0);
  await expect(stats(page)).toHaveCount(0);

  socket.send(JSON.stringify(emptySnapshot));
  await expect(emptyFeed(page)).toBeVisible();
  await expect(feedLoading(page)).toHaveCount(0);
  await expect(cards(page)).toHaveCount(0);
  await expectStats(page, '28752', '138', [], []);
  await expect(page).toHaveURL('/feed');
  expect(feed.connections).toHaveLength(1);
});

test('карточки показывают серверный порядок, состав, цены и статистику', async ({
  page,
  feed,
}) => {
  await page.clock.setFixedTime(new Date('2026-11-20T12:00:00Z'));
  await page.goto('/feed');
  (await feed.connection(0)).send(JSON.stringify(publicSnapshot));
  await expectCards(page, publicSnapshot.orders);

  for (const [order, number, price, preview] of [
    [createdOrder, '#034535', '480', [0, 1, 2, 3, 4]],
    [longOrder, '#034534', '560', [0, 1, 2, 3, 4, 5]],
    [repeatedOrder, '#034530', '250', [0, 2, 4]],
  ] as const) {
    const link = card(page, order);
    await expect(link).toHaveAccessibleName(`Заказ ${number}: ${order.name}`);
    await expect(link).toHaveAttribute('href', `/feed/${order._id}`);
    await expect(link.getByText(number, { exact: true })).toBeVisible();
    await expect(link.getByText('Сегодня, 10:00', { exact: true })).toBeVisible();
    const cost = link.getByText(price, { exact: true });
    await expect(cost).toBeVisible();
    await expect(cost.getByRole('img')).toBeVisible();
    const images = link.locator('img');
    await expect(images).toHaveCount(preview.length);
    for (const [index, ingredientIndex] of preview.entries()) {
      const ingredient = ingredients[ingredientIndex];
      const image = images.nth(index);
      await expect(image).toHaveAccessibleName(ingredient.name);
      await expect(image).toHaveAttribute('src', ingredient.image_mobile);
    }
    const overflow = link.getByText(/^\+\d+$/);
    if (order === longOrder) {
      await expect(overflow).toHaveCount(1);
      await expect(
        images.last().locator('..').getByText('+3', { exact: true })
      ).toBeVisible();
    } else await expect(overflow).toHaveCount(0);
  }
  await expectStats(page, '28752', '138', ['034530'], ['034534']);
});

test('новый снимок заменяет список и переносит номер в готовые', async ({
  page,
  feed,
}) => {
  await page.goto('/feed');
  const socket = await feed.connection(0);
  socket.send(JSON.stringify(publicSnapshot));
  await expectCards(page, publicSnapshot.orders);
  await expectStats(page, '28752', '138', ['034530'], ['034534']);

  socket.send(JSON.stringify(updatedSnapshot));
  await expectCards(page, updatedSnapshot.orders);
  await expect(card(page, createdOrder)).toHaveCount(0);
  await expectStats(page, '28756', '142', ['034530', '034534'], []);
  expect(feed.connections).toHaveLength(1);
});

const clockStart = new Date('2026-11-20T12:00:00Z');
const pausedTime = new Date('2026-11-20T13:00:00Z');
// RTK Query публикует обновление потока на следующем кадре.
const frameMs = 16;
const firstRetryDelayMs = 1000;

test('разрыв до первого снимка показывает ошибку и позволяет повторить', async ({
  page,
  feed,
}) => {
  await page.clock.install({ time: clockStart });
  await page.goto('/feed');
  const first = await feed.connection(0);
  await expect(feedLoading(page)).toBeVisible();
  await page.clock.pauseAt(pausedTime);
  await first.close({ code: 1011 });
  await page.clock.runFor(frameMs);

  const error = page
    .getByRole('alert')
    .filter({ hasText: 'Не удалось загрузить заказы' });
  await expect(error).toBeVisible();
  await expect(disconnected(page)).toBeVisible();
  await expect(feedLoading(page)).toHaveCount(0);
  await expect(emptyFeed(page)).toHaveCount(0);
  await expect(cards(page)).toHaveCount(0);
  await expect(stats(page)).toHaveCount(0);
  expect(feed.connections).toHaveLength(1);

  const retry = page.getByRole('button', { name: 'Повторить', exact: true });
  await expect(retry).toBeEnabled();
  await retry.press('Enter');
  const second = await feed.connection(1);
  await page.clock.resume();
  second.send(JSON.stringify(publicSnapshot));
  await expectCards(page, publicSnapshot.orders);
  await expectStats(page, '28752', '138', ['034530'], ['034534']);
  await expect(error).toHaveCount(0);
  await expect(disconnected(page)).toHaveCount(0);
  expect(feed.connections).toHaveLength(2);
});

for (const mode of ['автоматический', 'ручной'] as const) {
  test(`${mode} повтор сохраняет данные до нового снимка`, async ({ page, feed }) => {
    await page.clock.install({ time: clockStart });
    await page.goto('/feed');
    const first = await feed.connection(0);
    first.send(JSON.stringify(publicSnapshot));
    await expectCards(page, publicSnapshot.orders);
    const reconnectTimes = await observeWebSocketConnections(page, first.url());
    await page.clock.pauseAt(pausedTime);
    await first.close({ code: 1011 });
    await page.clock.runFor(frameMs);

    await expect(disconnected(page)).toBeVisible();
    await expectCards(page, publicSnapshot.orders);
    await expectStats(page, '28752', '138', ['034530'], ['034534']);
    expect(feed.connections).toHaveLength(1);

    if (mode === 'автоматический') {
      await page.clock.runFor(firstRetryDelayMs - frameMs - 1);
      expect(await reconnectTimes.jsonValue()).toEqual([]);
      await page.clock.runFor(1);
    } else {
      const retry = page.getByRole('button', {
        name: 'Повторить подключение',
        exact: true,
      });
      await expect(retry).toBeEnabled();
      await retry.press('Enter');
    }
    const second = await feed.connection(1);
    if (mode === 'ручной') {
      // Старый таймер не должен заменить уже открытое соединение ручного повтора.
      await page.clock.runFor(firstRetryDelayMs + 1);
    }
    const expectedDelay = mode === 'автоматический' ? firstRetryDelayMs : frameMs;
    expect(await reconnectTimes.jsonValue()).toEqual([
      pausedTime.getTime() + expectedDelay,
    ]);
    await expectCards(page, publicSnapshot.orders);
    await expectStats(page, '28752', '138', ['034530'], ['034534']);
    await page.clock.resume();
    second.send(JSON.stringify(updatedSnapshot));
    await expectCards(page, updatedSnapshot.orders);
    await expectStats(page, '28756', '142', ['034530', '034534'], []);
    await expect(disconnected(page)).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Повторить подключение' })
    ).toHaveCount(0);
    expect(feed.connections).toHaveLength(2);
    await reconnectTimes.dispose();
  });
}

const expectClosedOrder = async (
  page: Page,
  orderInfo: OrderInfoModal
): Promise<void> => {
  await expect(page).toHaveURL('/feed');
  await expect(orderInfo.dialogs).toHaveCount(0);
  await expectUnlocked(page);
};

const expectImagesLoaded = async (images: Locator): Promise<void> => {
  await expect
    .poll(() =>
      images.evaluateAll(
        (elements) =>
          elements.length > 0 &&
          elements.every(
            (image) =>
              image instanceof HTMLImageElement &&
              image.complete &&
              image.naturalWidth > 0
          )
      )
    )
    .toBe(true);
};

for (const method of ['крестиком', 'кликом по подложке'] as const) {
  test(`детали по клику и закрытие ${method} сохраняют ленту`, async ({
    page,
    feed,
  }) => {
    const orderInfo = new OrderInfoModal(page);
    await page.clock.setFixedTime(clockStart);
    await page.goto('/feed');
    const socket = await feed.connection(0);
    const snapshot = {
      ...publicSnapshot,
      orders: [...makeOrders(12, 'created'), repeatedOrder],
    };
    socket.send(JSON.stringify(snapshot));
    const list = orders(page);
    const source = card(page, repeatedOrder);
    await source.scrollIntoViewIfNeeded();
    const scrollBefore = await list.evaluate((element) => element.scrollTop);
    expect(scrollBefore).toBeGreaterThan(0);
    const originalDocument = await page.evaluateHandle(() => document);

    await source.click();
    await expect(page).toHaveURL(orderUrl(repeatedOrder._id));
    await orderInfo.expectReady(repeatedOrder.name);
    expect(
      await page.evaluate(
        (sourceDocument) => sourceDocument === document,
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
    await expect(page.locator('#root')).toHaveJSProperty('inert', true);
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
      await expect(row.locator('img')).toHaveAttribute('src', ingredient.image_mobile);
    }

    await orderInfo.dialogs
      .getByRole('heading', { name: repeatedOrder.name, exact: true })
      .click();
    await expect(orderInfo.dialogs).toBeVisible();
    if (method === 'крестиком') await orderInfo.closeByButton();
    else await orderInfo.closeByOverlay();
    await expectClosedOrder(page, orderInfo);
    await expect
      .poll(() => list.evaluate((element) => element.scrollTop))
      .toBe(scrollBefore);
    expect(
      await page.evaluate(
        (sourceDocument) => sourceDocument === document,
        originalDocument
      )
    ).toBe(true);
    await originalDocument.dispose();

    socket.send(JSON.stringify({ ...snapshot, totalToday: 139 }));
    await expectStats(page, '28752', '139', ['034530'], []);
    expect(feed.connections).toHaveLength(1);
  });
}

test('Enter открывает детали, Tab цикличен, Escape возвращает фокус', async ({
  browserName,
  page,
  feed,
}) => {
  const orderInfo = new OrderInfoModal(page);
  await page.goto('/feed');
  (await feed.connection(0)).send(JSON.stringify(publicSnapshot));
  const source = card(page, createdOrder);
  await expect(source).toBeVisible();
  if (browserName === 'webkit' && platform === 'win32') {
    // Windows WebKit пропускает ссылки при Tab с настройками раннера.
    await page.keyboard.press('Tab');
    await source.focus();
  } else {
    for (let step = 0; step < 6; step += 1) {
      await page.keyboard.press('Tab');
      if (await source.evaluate((element) => element === document.activeElement)) break;
    }
  }
  await expect(source).toBeFocused();
  await expect(source).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(orderUrl(createdOrder._id));
  await orderInfo.expectReady(createdOrder.name);
  await expect(orderInfo.closeButton).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(orderInfo.composition).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(orderInfo.closeButton).toBeFocused();
  await expectModalLock(page);
  await orderInfo.closeByEscape();
  await expectClosedOrder(page, orderInfo);
  await expect(source).toBeFocused();
  expect(feed.connections).toHaveLength(1);
});

test('прямая ссылка ждёт снимок, сохраняет регистр и возвращает фокус в шапку', async ({
  page,
  feed,
}) => {
  const orderInfo = new OrderInfoModal(page);
  const url = orderUrl(mixedCaseId);
  await page.goto(url);
  const socket = await feed.connection(0);
  await expect(orderInfo.loading).toBeVisible();
  await expect(orderInfo.closeButton).toBeEnabled();
  await expect(orderInfo.closeButton).toBeFocused();

  socket.send(
    JSON.stringify({ ...publicSnapshot, orders: [createdOrder, letteredOrder] })
  );
  await orderInfo.expectReady(letteredOrder.name);
  await expect(page).toHaveURL(url);
  await orderInfo.closeByButton();
  await expectClosedOrder(page, orderInfo);
  await expect(feedLink(page)).toBeFocused();
  expect(feed.connections).toHaveLength(1);
});

test.describe('история браузера', () => {
  test.use({ snapshotOnConnect: true });

  test('перезагрузка после клика, закрытие, Назад и Вперёд', async ({ page }) => {
    const orderInfo = new OrderInfoModal(page);
    // Отличимый предшественник ловит дубликат /feed, скрытый первым возвратом.
    const previousUrl = '/feed?before=card';
    const feedImages = orders(page).locator('img');
    await page.goto(previousUrl);
    await expectImagesLoaded(feedImages);
    await feedLink(page).click();
    await expectClosedOrder(page, orderInfo);
    await card(page, repeatedOrder).click();
    await expect(page).toHaveURL(orderUrl(repeatedOrder._id));
    await orderInfo.expectReady(repeatedOrder.name);
    await expectImagesLoaded(page.locator('img[alt]').filter({ visible: true }));
    await reloadPage(page);
    await expect(page).toHaveURL(orderUrl(repeatedOrder._id));
    await orderInfo.expectReady(repeatedOrder.name);

    await orderInfo.closeByButton();
    await expectClosedOrder(page, orderInfo);
    await expect(card(page, repeatedOrder)).toBeVisible();
    await page.goForward();
    await expect(page).toHaveURL(orderUrl(repeatedOrder._id));
    await orderInfo.expectReady(repeatedOrder.name);
    await expectImagesLoaded(orderInfo.composition.locator('img'));
    await page.goBack();
    await expectClosedOrder(page, orderInfo);
    await expectImagesLoaded(feedImages);
    await page.goBack();
    await expect(page).toHaveURL(previousUrl);
    await expect(orderInfo.dialogs).toHaveCount(0);
    await expectImagesLoaded(feedImages);
    await page.goForward();
    await expectClosedOrder(page, orderInfo);
    await expectImagesLoaded(feedImages);
    await page.goForward();
    await expect(page).toHaveURL(orderUrl(repeatedOrder._id));
    await orderInfo.expectReady(repeatedOrder.name);
  });

  test('перезагрузка прямой ссылки и замена записи при закрытии', async ({ page }) => {
    const orderInfo = new OrderInfoModal(page);
    const previousUrl = '/feed?before=direct';
    await page.goto(previousUrl);
    await expectImagesLoaded(orders(page).locator('img'));
    await page.goto(orderUrl(repeatedOrder._id));
    await orderInfo.expectReady(repeatedOrder.name);
    await expectImagesLoaded(page.locator('img[alt]').filter({ visible: true }));
    await reloadPage(page);
    await expect(page).toHaveURL(orderUrl(repeatedOrder._id));
    await orderInfo.expectReady(repeatedOrder.name);

    await orderInfo.closeByButton();
    await expectClosedOrder(page, orderInfo);
    await expect(feedLink(page)).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(previousUrl);
    await expect(card(page, repeatedOrder)).toBeVisible();
    await expect(orderInfo.dialogs).toHaveCount(0);
    await page.goForward();
    await expectClosedOrder(page, orderInfo);
    await expect(card(page, repeatedOrder)).toBeVisible();
  });
});

test('снимок обновляет открытый заказ, сохраняя диалог и фокус', async ({
  page,
  feed,
}) => {
  const orderInfo = new OrderInfoModal(page);
  await page.goto('/feed');
  const first = await feed.connection(0);
  first.send(JSON.stringify(publicSnapshot));
  await card(page, repeatedOrder).click();
  await orderInfo.expectReady(repeatedOrder.name);
  await expect(orderInfo.dialogs.getByText('Выполнен', { exact: true })).toBeVisible();
  await page.keyboard.press('Shift+Tab');
  await expect(orderInfo.composition).toBeFocused();
  const originalDialog = await orderInfo.dialogs.evaluateHandle((element) => element);
  const originalComposition = await orderInfo.composition.evaluateHandle(
    (element) => element
  );

  first.send(
    JSON.stringify({
      ...publicSnapshot,
      orders: [{ ...repeatedOrder, status: 'pending' }],
    })
  );
  await expect(orderInfo.dialogs.getByText('Готовится', { exact: true })).toBeVisible();
  await expect(orderInfo.dialogs.getByText('Выполнен', { exact: true })).toHaveCount(0);
  expect(
    await orderInfo.dialogs.evaluate(
      (element, original) => element === original,
      originalDialog
    )
  ).toBe(true);
  expect(
    await orderInfo.composition.evaluate(
      (element, original) => element === original,
      originalComposition
    )
  ).toBe(true);
  await expect(orderInfo.composition).toBeFocused();
  await expect(page).toHaveURL(orderUrl(repeatedOrder._id));
  expect(feed.connections).toHaveLength(1);
  await originalDialog.dispose();
  await originalComposition.dispose();
});

test('отсутствующий в снимке заказ загружается единственным точным GET', async ({
  page,
  feed,
}) => {
  const orderInfo = new OrderInfoModal(page);
  const url = orderUrl(mixedCaseId);
  await page.goto(url);
  const socket = await feed.connection(0);
  await expect(orderInfo.loading).toBeVisible();
  expect(feed.detailRequests).toHaveLength(0);

  // Отсутствие заказа в первом снимке запускает GET с нормализованным _id из адреса.
  feed.allowDetails(letteredOrder._id);
  socket.send(JSON.stringify(snapshotWithoutRequestedOrder));
  const request = await feed.detailRequest(0);
  expect(request.method()).toBe('GET');
  expect(request.url()).toBe(`${apiURL}orders/${letteredOrder._id}`);
  expect(await request.headerValue('authorization')).toBeNull();
  await expect(orderInfo.loading).toBeVisible();
  await expect(orderInfo.closeButton).toBeEnabled();

  await feed.respond(0, {
    success: true,
    order: { ...letteredOrder, _id: letteredOrder._id.toUpperCase() },
  });
  await orderInfo.expectReady(letteredOrder.name);
  await expect(orderInfo.dialogs.getByText('Выполнен', { exact: true })).toBeVisible();
  await expect(
    orderInfo.composition.getByText(ingredients[2].name, { exact: true })
  ).toBeVisible();
  await expect(orderInfo.composition.getByText('2 x 90', { exact: true })).toBeVisible();
  await expect(orderInfo.dialogs.getByText('250', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(url);

  socket.send(JSON.stringify({ ...snapshotWithoutRequestedOrder, totalToday: 141 }));
  // Фон диалога inert, поэтому читаем статистику из DOM.
  const backgroundStats = page.locator('main [aria-label="Статистика заказов"]');
  await expect(backgroundStats.getByText('141', { exact: true })).toBeVisible();
  await orderInfo.expectReady(letteredOrder.name);
  expect(feed.detailRequests).toHaveLength(1);
  await orderInfo.closeByButton();
  await expectClosedOrder(page, orderInfo);
  await expectCards(page, snapshotWithoutRequestedOrder.orders);
  await expect(feedLink(page)).toBeFocused();
  expect(feed.connections).toHaveLength(1);
});

const expectNotFound = async (orderInfo: OrderInfoModal): Promise<void> => {
  await expect(orderInfo.dialogs).toHaveAccessibleName('Заказ не найден');
  await expect(orderInfo.dialogs.getByRole('alert')).toHaveText(
    'Проверьте ссылку или выберите другой заказ.'
  );
  await expect(orderInfo.retry).toHaveCount(0);
  await expect(orderInfo.closeButton).toBeEnabled();
};

test('неверный формат ID показывает отсутствие заказа без запроса', async ({
  page,
  feed,
}) => {
  const orderInfo = new OrderInfoModal(page);
  await page.goto(orderUrl('unknown-order'));
  const socket = await feed.connection(0);
  await expectNotFound(orderInfo);
  socket.send(JSON.stringify(publicSnapshot));
  await orderInfo.errorCloseButton.click();
  await expectClosedOrder(page, orderInfo);
  await expectCards(page, publicSnapshot.orders);
  expect(feed.detailRequests).toHaveLength(0);
});

test('HTTP 404 показывает подтверждённое отсутствие заказа без повтора', async ({
  page,
  feed,
}) => {
  const orderInfo = new OrderInfoModal(page);
  await page.goto(orderUrl(letteredOrder._id));
  const socket = await feed.connection(0);
  await expect(orderInfo.loading).toBeVisible();
  feed.allowDetails(letteredOrder._id);
  socket.send(JSON.stringify(snapshotWithoutRequestedOrder));
  await feed.respond(0, { success: false }, 404);
  await expectNotFound(orderInfo);
  await orderInfo.closeByButton();
  await expectClosedOrder(page, orderInfo);
  await expectCards(page, snapshotWithoutRequestedOrder.orders);
  expect(feed.detailRequests).toHaveLength(1);
});

const expectFocusInDialog = async (orderInfo: OrderInfoModal): Promise<void> => {
  await expect
    .poll(() =>
      orderInfo.dialogs.evaluate((element) => element.contains(document.activeElement))
    )
    .toBe(true);
};

for (const [failure, retryStatus] of [
  ['HTTP 503', 200],
  ['сбой сети', 200],
  ['чужой ID в HTTP 200', 200],
  ['HTTP 503', 404],
] as const) {
  test(`${failure}, результат повтора HTTP ${retryStatus}, фокус внутри диалога`, async ({
    page,
    feed,
  }) => {
    const orderInfo = new OrderInfoModal(page);
    await page.goto(orderUrl(letteredOrder._id));
    const socket = await feed.connection(0);
    await expect(orderInfo.loading).toBeVisible();
    feed.allowDetails(letteredOrder._id);
    socket.send(JSON.stringify(snapshotWithoutRequestedOrder));
    if (failure === 'сбой сети') await feed.abort(0);
    else if (failure === 'чужой ID в HTTP 200')
      await feed.respond(0, { success: true, order: longOrder });
    else await feed.respond(0, { success: false }, 503);

    await expect(orderInfo.dialogs).toHaveAccessibleName('Не удалось загрузить заказ');
    await expect(orderInfo.dialogs.getByRole('alert')).toHaveText(
      'Повторите попытку загрузки.'
    );
    await expect(
      orderInfo.dialogs.getByRole('heading', { name: longOrder.name, exact: true })
    ).toHaveCount(0);
    await expect(orderInfo.closeButton).toBeFocused();
    const originalDialog = await orderInfo.dialogs.evaluateHandle((element) => element);
    const retry = orderInfo.retry;
    await page.keyboard.press('Tab');
    await expect(retry).toBeFocused();
    expect(feed.detailRequests).toHaveLength(1);

    // Разрешаем один повтор и удерживаем его ответ, чтобы проверить загрузку и фокус.
    feed.allowDetails(letteredOrder._id, 2);
    await page.keyboard.press('Enter');
    const request = await feed.detailRequest(1);
    expect(request.url()).toBe(feed.detailRequests[0].url());
    await expect(orderInfo.loading).toBeVisible();
    await expectFocusInDialog(orderInfo);
    expect(
      await orderInfo.dialogs.evaluate(
        (element, original) => element === original,
        originalDialog
      )
    ).toBe(true);

    if (retryStatus === 404) {
      await feed.respond(1, { success: false }, 404);
      await expectNotFound(orderInfo);
    } else {
      await feed.respond(1, { success: true, order: letteredOrder });
      await orderInfo.expectReady(letteredOrder.name);
    }
    await expectFocusInDialog(orderInfo);
    expect(
      await orderInfo.dialogs.evaluate(
        (element, original) => element === original,
        originalDialog
      )
    ).toBe(true);
    await originalDialog.dispose();
    await expectModalLock(page);
    await orderInfo.closeByEscape();
    await expectClosedOrder(page, orderInfo);
    await expect(feedLink(page)).toBeFocused();
    expect(feed.detailRequests).toHaveLength(2);
    expect(feed.connections).toHaveLength(1);
  });
}

test('Escape отменяет удержанный GET и оставляет ленту доступной', async ({
  page,
  feed,
}) => {
  const orderInfo = new OrderInfoModal(page);
  await page.goto(orderUrl(letteredOrder._id));
  const socket = await feed.connection(0);
  await expect(orderInfo.loading).toBeVisible();
  feed.allowDetails(letteredOrder._id);
  socket.send(JSON.stringify(snapshotWithoutRequestedOrder));
  const request = await feed.detailRequest(0);
  await expect(orderInfo.loading).toBeVisible();
  expect(request.failure()).toBeNull();
  feed.expectAbort(request);
  const canceled = page.waitForEvent('requestfailed', {
    predicate: (failed) => failed === request,
  });
  await orderInfo.closeByEscape();
  await canceled;
  expect(request.failure()).not.toBeNull();
  // Снимаем удержание только после наблюдаемой отмены со стороны приложения.
  await feed.abort(0);
  await expectClosedOrder(page, orderInfo);
  await expectCards(page, snapshotWithoutRequestedOrder.orders);
  await expect(feedLink(page)).toBeFocused();
  expect(feed.detailRequests).toHaveLength(1);
  expect(feed.connections).toHaveLength(1);
});
