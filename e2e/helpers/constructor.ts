import { bun, expect, main, sauce } from '../fixtures/burger';
import { BurgerCatalog } from '../page-objects/burger-catalog';
import { BurgerConstructor } from '../page-objects/burger-constructor';

import type { TIngredient } from '../../src/types/ingredient';
import type { Locator, Page, Request } from '@playwright/test';

/**
 * Открывает главную страницу и ждёт появления карточки тестовой булки в каталоге.
 * @param page - Вкладка Playwright, в которой нужно открыть конструктор.
 */
export const openConstructor = async (page: Page): Promise<void> => {
  await page.goto('/');
  await expect(new BurgerCatalog(page).card(bun)).toBeVisible();
};

/**
 * Перетаскивает ингредиент из каталога в конструктор и проверяет, что добавление сработало.
 * @param page - Страница с загруженным каталогом и конструктором.
 * @param ingredient - Ингредиент, карточку которого нужно перетащить.
 */
export const add = async (page: Page, ingredient: TIngredient): Promise<void> => {
  const builder = new BurgerConstructor(page);
  await new BurgerCatalog(page).dragIngredient(ingredient, builder.dropZone);
  await expect(page.getByRole('dialog')).toHaveCount(0);
};

/**
 * Открывает конструктор, перетаскивает булку, начинку и соус, затем проверяет доступность оформления.
 * @param page - Вкладка Playwright, в которой нужно собрать тестовый бургер.
 */
export const assemble = async (page: Page): Promise<Locator> => {
  await openConstructor(page);
  for (const ingredient of [bun, main, sauce]) await add(page, ingredient);
  const submit = new BurgerConstructor(page).orderButton;
  await expect(submit).toBeEnabled();
  return submit;
};

/**
 * Проверяет порядок строк, итоговую цену и счётчики выбранной булки, тестовой начинки и соуса.
 * @param page - Страница с собранным бургером.
 * @param fillings - Ожидаемые начинки и соусы в порядке сверху вниз, без половинок булки.
 * @param price - Ожидаемая итоговая цена в кредитах.
 * @param selectedBun - Ожидаемая булка для верхней и нижней строк. По умолчанию используется `bun` из фикстуры.
 */
export const expectComposition = async (
  page: Page,
  fillings: TIngredient[],
  price: number,
  selectedBun: TIngredient = bun
): Promise<void> => {
  const builder = new BurgerConstructor(page);
  const catalog = new BurgerCatalog(page);
  await expect(builder.rows).toHaveText([
    `${selectedBun.name} (верх)`,
    ...fillings.map((item) => item.name),
    `${selectedBun.name} (низ)`,
  ]);
  await expect(builder.price).toHaveText(String(price));
  await catalog.expectCount(selectedBun, 2);
  for (const ingredient of [main, sauce])
    await catalog.expectCount(
      ingredient,
      fillings.filter((item) => item._id === ingredient._id).length
    );
};

/**
 * Проверяет метод, токен и тело запроса оформления заказа с тестовой булкой `bun`.
 * @param request - HTTP-запрос оформления заказа, перехваченный Playwright.
 * @param fillings - Ожидаемые начинки и соусы в порядке отправки. ID булки проверяется в начале и конце массива.
 */
export const expectOrderRequest = async (
  request: Request,
  fillings: TIngredient[]
): Promise<void> => {
  expect(request.method()).toBe('POST');
  expect(await request.headerValue('authorization')).toBe('Bearer e2e-access');
  const body: unknown = request.postDataJSON();
  expect(body).toEqual({
    ingredients: [bun._id, ...fillings.map((item) => item._id), bun._id],
  });
};

/**
 * Нажимает кнопку «Закрыть окно» и ждёт исчезновения диалога.
 * @param page - Страница с открытым диалогом.
 * @param dialogs - Локатор всех диалогов на этой странице.
 */
export const closeDialog = async (
  page: Page,
  dialogs = page.getByRole('dialog')
): Promise<void> => {
  await page.getByRole('button', { name: 'Закрыть окно', exact: true }).click();
  await expect(dialogs).toHaveCount(0);
};

/**
 * Проверяет пустой конструктор, нулевую цену, сброшенные счётчики и недоступность оформления.
 * @param page - Страница, на которой конструктор должен быть пустым.
 * @param submit - Локатор кнопки оформления на этой странице.
 */
export const expectEmpty = async (page: Page, submit?: Locator): Promise<void> => {
  const builder = new BurgerConstructor(page);
  const catalog = new BurgerCatalog(page);
  for (const text of ['Выберите булки', 'Выберите начинку', 'Перетащите сюда булку'])
    await expect(builder.placeholder(text)).toBeVisible();
  await expect(builder.rows).toHaveCount(0);
  await expect(builder.price).toHaveText('0');
  for (const ingredient of [bun, main, sauce]) await catalog.expectCount(ingredient, 0);
  await expect(submit ?? builder.orderButton).toBeDisabled();
};

/**
 * Проверяет, что открытый диалог блокирует фон и прокрутку, а фокус при Tab и Shift+Tab остаётся внутри.
 * @param page - Страница с открытым диалогом.
 * @param dialogs - Локатор всех диалогов на этой странице.
 */
export const expectModalLock = async (
  page: Page,
  dialogs = page.getByRole('dialog')
): Promise<void> => {
  await expect(page.locator('#root')).toHaveJSProperty('inert', true);
  await expect(page.locator('body')).toHaveCSS('overflow', 'hidden');
  for (const key of ['Tab', 'Shift+Tab', 'Tab']) {
    await page.keyboard.press(key);
    await expect
      .poll(() => dialogs.evaluate((dialog) => dialog.contains(document.activeElement)))
      .toBe(true);
  }
};

/**
 * Проверяет, что после закрытия диалога фон снова интерактивен и прокрутка разблокирована.
 * @param page - Страница после закрытия диалога.
 */
export const expectUnlocked = async (page: Page): Promise<void> => {
  await expect(page.locator('#root')).toHaveJSProperty('inert', false);
  await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden');
};

/**
 * Перезагружает текущую страницу через браузер и ждёт события `load`.
 * @param page - Вкладка Playwright, которую нужно перезагрузить.
 */
export const reloadPage = async (page: Page): Promise<void> => {
  // Команда Playwright 1.57 добавляет в Firefox запись истории. Нативный reload
  // во всех движках позволяет проверять записи, созданные самим приложением.
  await Promise.all([
    page.waitForEvent('load'),
    page.evaluate(() => window.location.reload()),
  ]);
};
