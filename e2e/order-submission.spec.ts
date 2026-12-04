import { expect, main, orderResponse, sauce, test } from './fixtures/burger';
import {
  assemble,
  closeDialog,
  expectComposition,
  expectEmpty,
  expectModalLock,
  expectOrderRequest,
  expectUnlocked,
  orderButton,
} from './helpers/constructor';

import type { Page } from '@playwright/test';

/**
 * Собирает бургер, останавливает часы и отправляет заказ с известного момента времени.
 * @param page - Вкладка, в которой тест будет проверять границы таймеров оформления.
 */
const freezeBeforeOrder = async (page: Page): Promise<void> => {
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await assemble(page);
  await expect(orderButton(page)).toBeEnabled();
  const bounds = await orderButton(page).boundingBox();
  await page.clock.pauseAt(new Date('2026-01-01T01:00:00Z'));
  // После остановки кадров кликаем по координатам уже проверенной кнопки.
  await page.mouse.click(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2);
};

test('ожидание блокирует закрытие и повторный заказ', async ({ page, api }) => {
  await assemble(page);
  await orderButton(page).dblclick();
  const dialog = page.getByRole('dialog', { name: 'Оформление заказа', exact: true });
  await expect(dialog).toBeVisible();
  await expect.poll(() => api.orders.length).toBe(1);
  await expectOrderRequest(api.orders[0], [main, sauce]);
  await expect(dialog.getByRole('button', { name: 'Закрыть окно' })).toHaveCount(0);
  await expectModalLock(page);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.getByTestId('modal-overlay').click({ position: { x: 8, y: 8 } });
  await expect(dialog).toBeVisible();
  expect(api.orders).toHaveLength(1);
  await api.respond(0);
  const success = page.getByRole('dialog', { name: 'Заказ оформлен', exact: true });
  await expect(success.getByText(orderResponse.name, { exact: true })).toBeVisible();
  await expectModalLock(page);
  await expect(success.getByRole('button', { name: 'Закрыть окно' })).toBeFocused();
  await closeDialog(page);
  await expectEmpty(page);
  await expectUnlocked(page);
  expect(api.orders).toHaveLength(1);
});

for (const response of [
  { title: 'HTTP 500', status: 500, body: { success: false } },
  { title: 'success false', status: 200, body: { ...orderResponse, success: false } },
  {
    title: 'неправильные номер и имя',
    status: 200,
    body: { success: true, name: '', order: { number: 0 } },
  },
]) {
  test(`${response.title}, сохранение состава и ручной повтор`, async ({
    page,
    api,
  }) => {
    await assemble(page);
    await orderButton(page).click();
    await api.respond(0, response.body, response.status);
    const error = page.getByRole('dialog', {
      name: 'Ошибка оформления заказа',
      exact: true,
    });
    await expect(error.getByRole('alert')).toHaveText(
      'Ошибка при отправке заказа, повторите позже'
    );
    await expectModalLock(page);
    expect(api.orders).toHaveLength(1);
    await closeDialog(page);
    await expectUnlocked(page);
    await expect(orderButton(page)).toBeFocused();
    await expectComposition(page, [main, sauce], 370);
    await orderButton(page).click();
    await api.respond(1, {
      ...orderResponse,
      name: 'Повтор подтверждён сервером',
      order: { number: 565656 },
    });
    await expectOrderRequest(api.orders[0], [main, sauce]);
    await expectOrderRequest(api.orders[1], [main, sauce]);
    const success = page.getByRole('dialog', { name: 'Заказ оформлен', exact: true });
    await expect(
      success.getByText('Повтор подтверждён сервером', { exact: true })
    ).toBeVisible();
    await expect(success.getByText('565656', { exact: true })).toBeVisible();
    await closeDialog(page);
    await expectEmpty(page);
    expect(api.orders).toHaveLength(2);
  });
}

test('на границе 10 секунд можно прекратить ожидание', async ({ page, api }) => {
  await freezeBeforeOrder(page);
  const dialog = page.getByRole('dialog', { name: 'Оформление заказа', exact: true });
  await expect(dialog).toBeVisible();
  await expect.poll(() => api.orders.length).toBe(1);
  const request = api.orders[0];
  const stop = page.getByRole('button', { name: 'Прекратить ожидание' });
  await expectModalLock(page);
  await page.clock.runFor(9999);
  await expect(stop).toHaveCount(0);
  expect(request.failure()).toBeNull();
  await page.clock.runFor(1);
  await expect(stop).toBeVisible();
  await page.clock.resume();
  await page.keyboard.press('Tab');
  await expect(stop).toBeFocused();
  await expectModalLock(page);
  api.expectAbort(request);
  const aborted = page.waitForEvent('requestfailed', {
    predicate: (failed) => failed === request,
  });
  await stop.click();
  await aborted;
  expect(request.failure()).not.toBeNull();
  const stopped = page.getByRole('dialog', { name: 'Ожидание прекращено', exact: true });
  await expect(
    stopped.getByText('Заказ мог быть создан, но подтверждение не получено.')
  ).toBeVisible();
  await expect(stopped.getByRole('button', { name: 'Закрыть окно' })).toBeFocused();
  await expectModalLock(page);
  await closeDialog(page);
  await expectComposition(page, [main, sauce], 370);
  await expectUnlocked(page);
  await expect(orderButton(page)).toBeFocused();
  expect(api.orders).toHaveLength(1);
});

test('на границе 60 секунд запрос прерывается, повтор успешен', async ({
  page,
  api,
}) => {
  await freezeBeforeOrder(page);
  await expect.poll(() => api.orders.length).toBe(1);
  const request = api.orders[0];
  await page.clock.runFor(59999);
  await expect(
    page.getByRole('dialog', { name: 'Оформление заказа', exact: true })
  ).toBeVisible();
  expect(request.failure()).toBeNull();
  // Подписываемся на отмену именно первого POST до последней миллисекунды таймера.
  api.expectAbort(request);
  const aborted = page.waitForEvent('requestfailed', {
    predicate: (failed) => failed === request,
  });
  await page.clock.runFor(1);
  await aborted;
  expect(request.failure()).not.toBeNull();
  await page.clock.resume();
  await expect(
    page
      .getByRole('dialog', { name: 'Ошибка оформления заказа', exact: true })
      .getByRole('alert')
  ).toBeVisible();
  await closeDialog(page);
  await expectComposition(page, [main, sauce], 370);
  await expect(orderButton(page)).toBeEnabled();
  await orderButton(page).click();
  await api.respond(1);
  await expectOrderRequest(api.orders[1], [main, sauce]);
  await expect(
    page
      .getByRole('dialog', { name: 'Заказ оформлен', exact: true })
      .getByText(String(orderResponse.order.number), { exact: true })
  ).toBeVisible();
  await closeDialog(page);
  await expectEmpty(page);
  expect(api.orders).toHaveLength(2);
});
