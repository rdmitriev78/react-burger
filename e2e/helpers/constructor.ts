import { bun, expect, main, sauce } from '../fixtures/burger';

import type { TIngredient } from '../../src/types/ingredient';
import type { Locator, Page, Request } from '@playwright/test';

/**
 * Возвращает локатор кнопки «Оформить заказ».
 * @param page - Страница с конструктором.
 */
export const orderButton = (page: Page): Locator =>
  page.getByRole('button', { name: 'Оформить заказ', exact: true });

/**
 * Возвращает локатор карточки ингредиента в каталоге.
 * @param page - Страница с каталогом.
 * @param ingredient - Ингредиент, по названию которого ищется карточка.
 */
export const card = (page: Page, ingredient: TIngredient): Locator =>
  page.getByRole('button', { name: ingredient.name, exact: true });

/**
 * Возвращает локатор подписей строк конструктора для проверки состава и порядка.
 * @param page - Страница с конструктором.
 */
export const rows = (page: Page): Locator =>
  page.getByTestId('constructor-drop-zone').locator('.constructor-element__text');

/**
 * Возвращает локатор кнопок перемещения указанного ингредиента в конструкторе.
 * @param page - Страница с конструктором.
 * @param ingredient - Ингредиент, по названию которого ищутся кнопки его экземпляров.
 */
export const handle = (page: Page, ingredient: TIngredient): Locator =>
  page.getByRole('button', { name: `Переместить ${ingredient.name}`, exact: true });

/**
 * Открывает главную страницу и ждёт появления карточки тестовой булки в каталоге.
 * @param page - Вкладка Playwright, в которой нужно открыть конструктор.
 */
export const openConstructor = async (page: Page): Promise<void> => {
  await page.goto('/');
  await expect(card(page, bun)).toBeVisible();
};

/**
 * Перетаскивает ингредиент из каталога в конструктор и проверяет, что добавление сработало.
 * @param page - Страница с загруженным каталогом и конструктором.
 * @param ingredient - Ингредиент, карточку которого нужно перетащить.
 */
export const add = async (page: Page, ingredient: TIngredient): Promise<void> => {
  // Изменение счётчика доказывает добавление: одного завершения dragTo недостаточно.
  const source = card(page, ingredient);
  const before = await source.getAttribute('aria-describedby');
  const description = page.locator(`[id="${before}"]`);
  const oldText = await description.textContent();
  await source.dragTo(page.getByTestId('constructor-drop-zone'));
  await expect(description).not.toHaveText(oldText ?? '');
  await expect(page.getByRole('dialog')).toHaveCount(0);
};

/**
 * Открывает конструктор, перетаскивает булку, начинку и соус, затем проверяет доступность оформления.
 * @param page - Вкладка Playwright, в которой нужно собрать тестовый бургер.
 */
export const assemble = async (page: Page): Promise<Locator> => {
  await openConstructor(page);
  for (const ingredient of [bun, main, sauce]) await add(page, ingredient);
  const submit = orderButton(page);
  await expect(submit).toBeEnabled();
  return submit;
};

/**
 * Проверяет количество ингредиента в конструкторе по бейджу и доступному описанию карточки.
 * @param page - Страница с каталогом.
 * @param ingredient - Ингредиент, на карточке которого проверяется счётчик.
 * @param count - Ожидаемое количество. При нуле бейдж должен отсутствовать.
 */
export const expectCount = async (
  page: Page,
  ingredient: TIngredient,
  count: number
): Promise<void> => {
  const ingredientCard = card(page, ingredient);
  // Видимый бейдж и доступное описание проверяем отдельно: один не заменяет другой.
  const counter = ingredientCard.locator('.counter__num');
  if (count) {
    await expect(counter).toBeVisible();
    await expect(counter).toHaveText(String(count));
    await expect(ingredientCard).toHaveAccessibleDescription(
      `Цена: ${ingredient.price} кредитов. В конструкторе: ${count}.`
    );
  } else {
    await expect(counter).toHaveCount(0);
    await expect(ingredientCard).toHaveAccessibleDescription(
      `Цена: ${ingredient.price} кредитов.`
    );
  }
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
  await expect(rows(page)).toHaveText([
    `${selectedBun.name} (верх)`,
    ...fillings.map((item) => item.name),
    `${selectedBun.name} (низ)`,
  ]);
  await expect(page.getByTestId('constructor-price')).toHaveText(String(price));
  await expectCount(page, selectedBun, 2);
  for (const ingredient of [main, sauce])
    await expectCount(
      page,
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
 * Возвращает локатор диалога «Детали ингредиента».
 * @param page - Страница конструктора или прямой ссылки на ингредиент.
 */
export const ingredientDetailsDialog = (page: Page): Locator =>
  page.getByRole('dialog', { name: 'Детали ингредиента' });

/**
 * Проверяет заголовок, загрузку изображения и пищевую ценность в открытом диалоге ингредиента.
 * @param page - Страница с открытым диалогом «Детали ингредиента».
 * @param ingredient - Ингредиент, с данными которого сверяется содержимое диалога.
 * @param dialog - Локатор диалога деталей на этой странице.
 */
export const expectDetails = async (
  page: Page,
  ingredient: TIngredient,
  dialog = ingredientDetailsDialog(page)
): Promise<void> => {
  await expect(
    dialog.getByRole('heading', { name: ingredient.name, exact: true })
  ).toBeVisible();
  const image = dialog.getByRole('img', { name: ingredient.name, exact: true });
  await expect(image).toHaveAttribute('src', ingredient.image_large);
  await expect
    .poll(() =>
      image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)
    )
    .toBe(true);
  for (const [label, value] of [
    ['Калории, ккал', ingredient.calories],
    ['Белки, г', ingredient.proteins],
    ['Жиры, г', ingredient.fat],
    ['Углеводы, г', ingredient.carbohydrates],
  ] as const) {
    await expect(
      dialog
        .locator('dl > div')
        .filter({ has: page.getByText(label, { exact: true }) })
        .locator('dd')
    ).toHaveText(String(value));
  }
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
export const expectEmpty = async (
  page: Page,
  submit = orderButton(page)
): Promise<void> => {
  const zone = page.getByTestId('constructor-drop-zone');
  for (const text of ['Выберите булки', 'Выберите начинку', 'Перетащите сюда булку'])
    await expect(zone.getByText(text, { exact: true })).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await expect(page.getByTestId('constructor-price')).toHaveText('0');
  for (const ingredient of [bun, main, sauce]) await expectCount(page, ingredient, 0);
  await expect(submit).toBeDisabled();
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
