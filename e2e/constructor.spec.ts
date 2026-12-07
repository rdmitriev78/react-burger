import {
  bun,
  expect,
  main,
  orderResponse,
  replacementBun,
  sauce,
  test,
} from './fixtures/burger';
import {
  add,
  assemble,
  card,
  closeDialog,
  expectComposition,
  expectCount,
  expectEmpty,
  expectOrderRequest,
  handle,
  openConstructor,
  orderButton,
  rows,
} from './helpers/constructor';
import { IngredientModal } from './page-objects/ingredient-modal';

test('открывает конструктор и показывает заголовок', async ({ page }) => {
  await openConstructor(page);
  await expect(
    page.getByRole('heading', { name: 'Соберите бургер', exact: true })
  ).toBeVisible();
});

test('от деталей и перетаскивания до результата созданного заказа', async ({
  page,
  api,
}) => {
  await openConstructor(page);
  const ingredientModal = new IngredientModal(page);
  const dialogs = page.getByRole('dialog');
  await card(page, main).click();
  await ingredientModal.expectDetails(main);
  await ingredientModal.closeByButton();
  for (const ingredient of [bun, main, sauce]) await add(page, ingredient);
  await expectComposition(page, [main, sauce], 370);
  const submit = orderButton(page);
  await submit.click();
  await expect(
    page.getByRole('dialog', { name: 'Оформление заказа', exact: true })
  ).toBeVisible();
  await expect.poll(() => api.orders.length).toBe(1);
  await expectOrderRequest(api.orders[0], [main, sauce]);
  expect(api.users.length).toBeGreaterThan(0);
  await api.respond(0);
  const success = page.getByRole('dialog', { name: 'Заказ оформлен', exact: true });
  await expect(
    success.getByText(String(orderResponse.order.number), { exact: true })
  ).toBeVisible();
  await expect(success.getByText(orderResponse.name, { exact: true })).toBeVisible();
  await closeDialog(page, dialogs);
  await expect(page).toHaveURL('/');
  await expectEmpty(page, submit);
  expect(api.orders).toHaveLength(1);
});

for (const state of ['empty', 'bun', 'main'] as const) {
  test(`оформление недоступно для ${state}`, async ({ page, api }) => {
    await openConstructor(page);
    if (state !== 'empty') await add(page, state === 'bun' ? bun : main);
    const submit = orderButton(page);
    await expect(submit).toBeDisabled();
    expect(api.orders).toHaveLength(0);
    if (state === 'main') {
      await add(page, bun);
      await expect(submit).toBeEnabled();
      await expectComposition(page, [main], 340);
    }
  });
}

test('замена булки обновляет обе половины и счётчики', async ({ page }) => {
  await assemble(page);
  await add(page, replacementBun);
  await expectComposition(page, [main, sauce], 430, replacementBun);
  await expectCount(page, bun, 0);
});

test('удаление выбранного повторного экземпляра', async ({ page }) => {
  await assemble(page);
  await add(page, main);
  await expectComposition(page, [main, sauce, main], 670);
  // От кнопки перемещения первого экземпляра переходим к кнопке удаления в той же строке.
  await handle(page, main)
    .first()
    .locator('..')
    .locator('.constructor-element__action svg')
    .click();
  await expectComposition(page, [sauce, main], 370);
});

test('перестановка мышью меняет отправляемый порядок', async ({ page, api }) => {
  const submit = await assemble(page);
  const targetRow = handle(page, sauce).locator('..');
  const bounds = await targetRow.boundingBox();
  expect(bounds).not.toBeNull();
  // Перетаскивание в нижнюю половину строки ставит ингредиент после неё.
  await handle(page, main).dragTo(targetRow, {
    targetPosition: { x: 40, y: bounds!.height - 8 },
  });
  await expectComposition(page, [sauce, main], 370);
  const dialogs = page.getByRole('dialog');
  await expect(dialogs).toHaveCount(0);
  await submit.click();
  await expect.poll(() => api.orders.length).toBe(1);
  await expectOrderRequest(api.orders[0], [sauce, main]);
  await api.respond(0);
  await closeDialog(page, dialogs);
  expect(api.orders).toHaveLength(1);
});

for (const [index, finish] of ['Enter', 'Space', 'Escape', 'Tab'].entries()) {
  test(`клавиатурная перестановка с завершением ${finish}`, async ({ page, api }) => {
    const submit = await assemble(page);
    const moving = handle(page, main);
    await moving.focus();
    await moving.press(index % 2 ? 'Space' : 'Enter');
    await expect(moving).toHaveAttribute('aria-pressed', 'true');
    await moving.press('ArrowUp');
    await expectComposition(page, [main, sauce], 370);
    await moving.press('ArrowDown');
    await expect(moving).toBeFocused();
    await expect(page.getByRole('status')).toContainText('Позиция 2 из 2');
    await moving.press('ArrowDown');
    await expectComposition(page, [sauce, main], 370);
    await moving.press('ArrowUp');
    await expectComposition(page, [main, sauce], 370);
    await moving.press('ArrowDown');
    await moving.press(finish);
    await expect(moving).toHaveAttribute('aria-pressed', 'false');
    if (finish === 'Tab') await expect(moving).not.toBeFocused();
    else await expect(moving).toBeFocused();
    await expectComposition(page, [sauce, main], 370);
    await submit.click();
    await expect.poll(() => api.orders.length).toBe(1);
    await expectOrderRequest(api.orders[0], [sauce, main]);
    await api.respond(0);
    await closeDialog(page);
  });
}

test.describe('ошибка каталога', () => {
  test.use({ catalog: 'unavailable' });
  test('ручной повтор загружает каталог после HTTP 500', async ({ page, api }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: 'Не удалось загрузить ингредиенты' })
    ).toBeVisible();
    await api.setCatalog('standard');
    await page.getByRole('button', { name: 'Повторить загрузку' }).click();
    await expect(card(page, bun)).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Не удалось загрузить ингредиенты' })
    ).toHaveCount(0);
    await expectEmpty(page);
    expect(api.catalogRequests).toHaveLength(2);
    expect(
      await Promise.all(
        api.catalogRequests.map(async (request) => (await request.response())?.status())
      )
    ).toEqual([500, 200]);
    expect(api.orders).toHaveLength(0);
  });
});

test.describe('прокрутка каталога', () => {
  test.use({ catalog: 'extended' });
  test('вкладки и ручная прокрутка отражают выбранный раздел', async ({ page, api }) => {
    await openConstructor(page);
    const catalog = page.locator('main > section').first();
    const scroll = catalog.locator('.custom-scroll');
    const activeTab = catalog.locator('.tab_type_current');
    for (const name of ['Начинки', 'Соусы', 'Булки']) {
      await catalog.locator('.tab').filter({ hasText: name }).click();
      await expect(activeTab).toHaveText(name);
      const heading = catalog.getByRole('heading', { name, exact: true });
      await expect
        .poll(async () => {
          const containerBounds = await scroll.boundingBox();
          const headingBounds = await heading.boundingBox();
          return Math.abs(headingBounds!.y - containerBounds!.y);
        })
        .toBeLessThan(3);
    }
    await scroll.hover();
    // Firefox clamps large wheel deltas: scroll by real gestures until the edge.
    await expect
      .poll(
        async () => {
          await page.mouse.wheel(0, 800);
          return scroll.evaluate(
            (element) => element.scrollHeight - element.clientHeight - element.scrollTop
          );
        },
        { intervals: [100] }
      )
      .toBeLessThan(2);
    await expect(activeTab).toHaveText('Соусы');
    await expect
      .poll(
        async () => {
          await page.mouse.wheel(0, -800);
          return scroll.evaluate((element) => element.scrollTop);
        },
        { intervals: [100] }
      )
      .toBe(0);
    await expect(activeTab).toHaveText('Булки');
    expect(api.orders).toHaveLength(0);
    await expect(rows(page)).toHaveCount(0);
  });
});
