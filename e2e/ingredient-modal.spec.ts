import { expect, main, test } from './fixtures/burger';
import {
  card,
  closeDialog,
  expectDetails,
  expectModalLock,
  expectUnlocked,
  ingredientDetailsDialog,
  openConstructor,
  reloadPage,
} from './helpers/constructor';

for (const method of ['close', 'escape', 'overlay'] as const) {
  test(`детали ингредиента, закрытие ${method} и фокус`, async ({ page }) => {
    await openConstructor(page);
    const source = card(page, main);
    const dialogs = page.getByRole('dialog');
    if (method === 'escape') {
      await source.focus();
      await source.press('Enter');
    } else await source.click();
    await expect(page).toHaveURL(`/ingredients/${main._id}`);
    await expectDetails(page, main);
    await expectModalLock(page, dialogs);
    // Клик по содержимому окна должен оставить детали открытыми.
    await dialogs.getByRole('heading', { name: main.name }).click();
    await expect(dialogs).toBeVisible();
    if (method === 'close') await closeDialog(page, dialogs);
    else if (method === 'escape') await page.keyboard.press('Escape');
    else await page.getByTestId('modal-overlay').click({ position: { x: 8, y: 8 } });
    await expect(dialogs).toHaveCount(0);
    await expect(page).toHaveURL('/');
    await expectUnlocked(page);
    await expect(source).toBeFocused();
  });
}

test('прямая ссылка, reload и замена записи при закрытии', async ({ page }) => {
  const source = card(page, main);
  const details = ingredientDetailsDialog(page);
  const dialogs = page.getByRole('dialog');
  // Метка в URL позволяет отличить предшественника от главной после закрытия окна.
  await page.goto('/?before=direct');
  await expect(source).toBeVisible();
  await page.goto(`/ingredients/${main._id}`);
  await expectDetails(page, main, details);
  await reloadPage(page);
  await expectDetails(page, main, details);
  await closeDialog(page, dialogs);
  await expect(page).toHaveURL('/');
  await expect(
    page.getByRole('link', { name: 'Конструктор', exact: true })
  ).toBeFocused();
  await expectUnlocked(page);
  await page.goBack();
  await expect(page).toHaveURL('/?before=direct');
  await expect(source).toBeVisible();
  await expect(dialogs).toHaveCount(0);
  await page.goForward();
  await expect(page).toHaveURL('/');
  await expect(dialogs).toHaveCount(0);
  await expect(source).toBeVisible();
});

test('reload перехода с карточки, Закрыть, Назад и Вперёд', async ({ page }) => {
  await openConstructor(page);
  const details = ingredientDetailsDialog(page);
  const dialogs = page.getByRole('dialog');
  await card(page, main).click();
  await expectDetails(page, main, details);
  await reloadPage(page);
  await expectDetails(page, main, details);
  await closeDialog(page, dialogs);
  await expect(page).toHaveURL('/');
  await page.goForward();
  await expectDetails(page, main, details);
  await page.goBack();
  await expect(dialogs).toHaveCount(0);
  await expect(page).toHaveURL('/');
  await expectUnlocked(page);
  await page.goForward();
  await expectDetails(page, main, details);
});

test('неизвестный ингредиент при успешно загруженном каталоге', async ({ page }) => {
  await page.goto('/ingredients/unknown-ingredient');
  const dialogs = page.getByRole('dialog');
  const dialog = page.getByRole('dialog', { name: 'Ингредиент не найден' });
  await expect(
    dialog.getByText(
      'Проверьте ссылку или выберите другой ингредиент на главной странице.'
    )
  ).toBeVisible();
  await expectModalLock(page, dialogs);
  await closeDialog(page, dialogs);
  await expect(page).toHaveURL('/');
  await expectUnlocked(page);
  await card(page, main).click();
  await expectDetails(page, main);
});
