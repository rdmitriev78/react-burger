import { expect, main, test } from './fixtures/burger';
import {
  card,
  expectModalLock,
  expectUnlocked,
  openConstructor,
  reloadPage,
} from './helpers/constructor';
import { IngredientModal } from './page-objects/ingredient-modal';

for (const method of ['close', 'escape', 'overlay'] as const) {
  test(`детали ингредиента, закрытие ${method} и фокус`, async ({ page }) => {
    await openConstructor(page);
    const source = card(page, main);
    const modal = new IngredientModal(page);
    if (method === 'escape') {
      await source.focus();
      await source.press('Enter');
    } else await source.click();
    await expect(page).toHaveURL(`/ingredients/${main._id}`);
    await modal.expectDetails(main);
    await expectModalLock(page, modal.dialogs);
    // Клик по содержимому окна должен оставить детали открытыми.
    await modal.dialogs.getByRole('heading', { name: main.name }).click();
    await expect(modal.dialogs).toBeVisible();
    if (method === 'close') await modal.closeByButton();
    else if (method === 'escape') await modal.closeByEscape();
    else await modal.closeByOverlay();
    await expect(modal.dialogs).toHaveCount(0);
    await expect(page).toHaveURL('/');
    await expectUnlocked(page);
    await expect(source).toBeFocused();
  });
}

test('прямая ссылка, reload и замена записи при закрытии', async ({ page }) => {
  const source = card(page, main);
  const modal = new IngredientModal(page);
  // Метка в URL позволяет отличить предшественника от главной после закрытия окна.
  await page.goto('/?before=direct');
  await expect(source).toBeVisible();
  await page.goto(`/ingredients/${main._id}`);
  await modal.expectDetails(main);
  await reloadPage(page);
  await modal.expectDetails(main);
  await modal.closeByButton();
  await expect(page).toHaveURL('/');
  await expect(
    page.getByRole('link', { name: 'Конструктор', exact: true })
  ).toBeFocused();
  await expectUnlocked(page);
  await page.goBack();
  await expect(page).toHaveURL('/?before=direct');
  await expect(source).toBeVisible();
  await expect(modal.dialogs).toHaveCount(0);
  await page.goForward();
  await expect(page).toHaveURL('/');
  await expect(modal.dialogs).toHaveCount(0);
  await expect(source).toBeVisible();
});

test('reload перехода с карточки, Закрыть, Назад и Вперёд', async ({ page }) => {
  await openConstructor(page);
  const modal = new IngredientModal(page);
  await card(page, main).click();
  await modal.expectDetails(main);
  await reloadPage(page);
  await modal.expectDetails(main);
  await modal.closeByButton();
  await expect(page).toHaveURL('/');
  await page.goForward();
  await modal.expectDetails(main);
  await page.goBack();
  await expect(modal.dialogs).toHaveCount(0);
  await expect(page).toHaveURL('/');
  await expectUnlocked(page);
  await page.goForward();
  await modal.expectDetails(main);
});

test('неизвестный ингредиент при успешно загруженном каталоге', async ({ page }) => {
  await page.goto('/ingredients/unknown-ingredient');
  const modal = new IngredientModal(page);
  const dialog = page.getByRole('dialog', { name: 'Ингредиент не найден' });
  await expect(
    dialog.getByText(
      'Проверьте ссылку или выберите другой ингредиент на главной странице.'
    )
  ).toBeVisible();
  await expectModalLock(page, modal.dialogs);
  await modal.closeByButton();
  await expect(page).toHaveURL('/');
  await expectUnlocked(page);
  await card(page, main).click();
  await modal.expectDetails(main);
});
