import { expect, main, orderResponse, sauce, test } from './fixtures/burger';
import {
  assemble,
  expectComposition,
  expectEmpty,
  expectModalLock,
  expectOrderRequest,
  expectUnlocked,
} from './helpers/constructor';
import { OrderSubmissionModal } from './page-objects/order-submission-modal';

import type { Locator, Page } from '@playwright/test';

/**
 * Собирает бургер, останавливает часы и отправляет заказ с известного момента времени.
 * @param page - Вкладка, в которой тест будет проверять границы таймеров оформления.
 */
const freezeBeforeOrder = async (page: Page): Promise<Locator> => {
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  const submit = await assemble(page);
  await expect(submit).toBeEnabled();
  const bounds = await submit.boundingBox();
  await page.clock.pauseAt(new Date('2026-01-01T01:00:00Z'));
  // После остановки кадров кликаем по координатам уже проверенной кнопки.
  await page.mouse.click(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2);
  return submit;
};

test('ожидание блокирует закрытие и повторный заказ', async ({ page, api }) => {
  const orderSubmission = new OrderSubmissionModal(page);
  const submit = await assemble(page);
  await submit.dblclick();
  await expect(orderSubmission.pending).toBeVisible();
  await expect.poll(() => api.orders.length).toBe(1);
  await expectOrderRequest(api.orders[0], [main, sauce]);
  await expect(orderSubmission.closeButton(orderSubmission.pending)).toHaveCount(0);
  await expectModalLock(page, orderSubmission.dialogs);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await orderSubmission.clickOverlay();
  await expect(orderSubmission.pending).toBeVisible();
  expect(api.orders).toHaveLength(1);
  await api.respond(0);
  await orderSubmission.expectOrderName(orderResponse.name);
  await expectModalLock(page, orderSubmission.dialogs);
  await expect(orderSubmission.closeButton(orderSubmission.success)).toBeFocused();
  await orderSubmission.closeByButton();
  await expectEmpty(page, submit);
  await expectUnlocked(page);
  expect(api.orders).toHaveLength(1);
});

for (const response of [
  { title: 'HTTP 500', variant: 'httpError', status: 500, body: { success: false } },
  {
    title: 'success false',
    variant: 'unsuccessful',
    status: 200,
    body: { ...orderResponse, success: false },
  },
  {
    title: 'неправильные номер и имя',
    variant: 'invalid',
    status: 200,
    body: { success: true, name: '', order: { number: 0 } },
  },
] as const) {
  test(`${response.title}, сохранение состава и ручной повтор`, async ({
    page,
    api,
  }) => {
    const orderSubmission = new OrderSubmissionModal(page);
    const submit = await assemble(page);
    await submit.click();
    await api.respond(0, response.variant);
    const firstResponse = await api.orders[0].response();
    expect(firstResponse?.status()).toBe(response.status);
    expect(await firstResponse?.json()).toEqual(response.body);
    await expect(orderSubmission.errorMessage).toHaveText(
      'Ошибка при отправке заказа, повторите позже'
    );
    await expectModalLock(page, orderSubmission.dialogs);
    expect(api.orders).toHaveLength(1);
    await orderSubmission.closeByButton();
    await expectUnlocked(page);
    await expect(submit).toBeFocused();
    await expectComposition(page, [main, sauce], 370);
    await submit.click();
    await api.respond(1, 'retry');
    await expectOrderRequest(api.orders[0], [main, sauce]);
    await expectOrderRequest(api.orders[1], [main, sauce]);
    await orderSubmission.expectOrderName('Повтор подтверждён сервером');
    await orderSubmission.expectOrderNumber(565656);
    await orderSubmission.closeByButton();
    await expectEmpty(page, submit);
    expect(api.orders).toHaveLength(2);
  });
}

test('на границе 10 секунд можно прекратить ожидание', async ({ page, api }) => {
  const orderSubmission = new OrderSubmissionModal(page);
  const submit = await freezeBeforeOrder(page);
  await expect(orderSubmission.pending).toBeVisible();
  await expect.poll(() => api.orders.length).toBe(1);
  const request = api.orders[0];
  await expectOrderRequest(request, [main, sauce]);
  const stop = orderSubmission.stopWaitingButton;
  await expectModalLock(page, orderSubmission.dialogs);
  await page.clock.runFor(9999);
  await expect(stop).toHaveCount(0);
  expect(request.failure()).toBeNull();
  await page.clock.runFor(1);
  await expect(stop).toBeVisible();
  await page.clock.resume();
  await page.keyboard.press('Tab');
  await expect(stop).toBeFocused();
  await expectModalLock(page, orderSubmission.dialogs);
  api.expectAbort(request);
  const aborted = page.waitForEvent('requestfailed', {
    predicate: (failed) => failed === request,
  });
  await orderSubmission.stopWaiting();
  await aborted;
  expect(request.failure()).not.toBeNull();
  expect(await request.response()).toBeNull();
  await expect(
    orderSubmission.stopped.getByText(
      'Заказ мог быть создан, но подтверждение не получено.'
    )
  ).toBeVisible();
  await expect(orderSubmission.closeButton(orderSubmission.stopped)).toBeFocused();
  await expectModalLock(page, orderSubmission.dialogs);
  await orderSubmission.closeByButton();
  await expectComposition(page, [main, sauce], 370);
  await expectUnlocked(page);
  await expect(submit).toBeFocused();
  expect(api.orders).toHaveLength(1);
});

test('на границе 60 секунд запрос прерывается, повтор успешен', async ({
  page,
  api,
}) => {
  const orderSubmission = new OrderSubmissionModal(page);
  const submit = await freezeBeforeOrder(page);
  await expect.poll(() => api.orders.length).toBe(1);
  const request = api.orders[0];
  await expectOrderRequest(request, [main, sauce]);
  await page.clock.runFor(59999);
  await expect(orderSubmission.pending).toBeVisible();
  expect(request.failure()).toBeNull();
  // Подписываемся на отмену именно первого POST до последней миллисекунды таймера.
  api.expectAbort(request);
  const aborted = page.waitForEvent('requestfailed', {
    predicate: (failed) => failed === request,
  });
  await page.clock.runFor(1);
  await aborted;
  expect(request.failure()).not.toBeNull();
  expect(await request.response()).toBeNull();
  await page.clock.resume();
  await expect(orderSubmission.errorMessage).toBeVisible();
  await orderSubmission.closeByButton();
  await expectComposition(page, [main, sauce], 370);
  await expect(submit).toBeEnabled();
  await submit.click();
  await api.respond(1);
  await expectOrderRequest(api.orders[1], [main, sauce]);
  await orderSubmission.expectOrderNumber(orderResponse.order.number);
  await orderSubmission.closeByButton();
  await expectEmpty(page, submit);
  expect(api.orders).toHaveLength(2);
});
