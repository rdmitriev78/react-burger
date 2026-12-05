import { expect } from '../fixtures/profile';
import { expectProfile } from './auth';

import type { Locator, Page } from '@playwright/test';

export const profileLabels = ['Имя', 'Логин', 'Пароль'] as const;
export type TProfileLabel = (typeof profileLabels)[number];

/**
 * Возвращает локатор формы «Профиль», чтобы искать поля и кнопки внутри неё.
 * @param page - Страница с открытым профилем.
 */
export const profileForm = (page: Page): Locator =>
  page.getByRole('form', { name: 'Профиль', exact: true });

/**
 * Возвращает локатор поля внутри формы профиля.
 * @param page - Страница с открытым профилем.
 * @param label - Точная подпись поля («Имя», «Логин» или «Пароль»).
 */
export const profileField = (page: Page, label: TProfileLabel): Locator =>
  profileForm(page).getByLabel(label, { exact: true });

/**
 * Возвращает локатор иконки редактирования рядом с полем.
 * Компонент библиотеки отображает карандаш как `div` без доступного имени.
 * @param page - Страница с открытым профилем.
 * @param label - Подпись поля, рядом с которым находится карандаш.
 */
export const profilePencil = (page: Page, label: TProfileLabel): Locator =>
  profileField(page, label).locator('..').locator('.input__icon');

/**
 * Возвращает локатор кнопки сохранения внутри формы профиля.
 * @param page - Страница с открытым профилем.
 */
export const profileSave = (page: Page): Locator =>
  profileForm(page).getByRole('button', { name: 'Сохранить', exact: true });

/**
 * Возвращает локатор кнопки отмены изменений внутри формы профиля.
 * @param page - Страница с открытым профилем.
 */
export const profileCancel = (page: Page): Locator =>
  profileForm(page).getByRole('button', { name: 'Отмена', exact: true });

/**
 * Нажимает на карандаш и возвращает локатор поля, когда оно получило фокус и готово к вводу.
 * @param page - Страница с открытым профилем.
 * @param label - Подпись поля, которое нужно перевести в режим редактирования.
 */
export const editProfileField = async (
  page: Page,
  label: TProfileLabel
): Promise<Locator> => {
  await expect(profileForm(page)).toHaveAttribute('aria-busy', 'false');
  await profilePencil(page, label).click();
  const field = profileField(page, label);
  await expect(field).toBeEditable();
  await expect(field).toBeFocused();
  return field;
};

/**
 * Открывает поле для редактирования, вводит значение и проверяет, что оно появилось в поле.
 * @param page - Страница с открытым профилем.
 * @param label - Подпись поля, значение которого нужно изменить.
 * @param value - Новое значение для ввода.
 */
export const changeProfileField = async (
  page: Page,
  label: TProfileLabel,
  value: string
): Promise<void> => {
  const field = await editProfileField(page, label);
  await field.fill(value);
  await expect(field).toHaveValue(value);
};

/**
 * Заполняет черновик профиля через интерфейс, открывая каждое поле для редактирования отдельно.
 * @param page - Страница с открытым профилем.
 * @param values - Имя, e-mail для поля «Логин» и пароль для ввода в черновик.
 */
export const fillProfile = async (
  page: Page,
  values: { name: string; email: string; password: string }
): Promise<void> => {
  await changeProfileField(page, 'Имя', values.name);
  await changeProfileField(page, 'Логин', values.email);
  await changeProfileField(page, 'Пароль', values.password);
};

/**
 * Сверяет значения полей с ожидаемым черновиком профиля.
 * @param page - Страница с открытым профилем.
 * @param values - Ожидаемые имя, e-mail в поле «Логин» и пароль.
 */
export const expectProfileDraft = async (
  page: Page,
  values: { name: string; email: string; password: string }
): Promise<void> => {
  await expect(profileField(page, 'Имя')).toHaveValue(values.name);
  await expect(profileField(page, 'Логин')).toHaveValue(values.email);
  await expect(profileField(page, 'Пароль')).toHaveValue(values.password);
};

/**
 * Проверяет сообщение об ошибке сохранения, сохранность черновика и доступность полей и кнопок.
 * @param page - Страница с профилем после неудачной попытки сохранения.
 * @param values - Ожидаемые значения черновика, которые должны остаться в форме.
 */
export const expectProfileError = async (
  page: Page,
  values: { name: string; email: string; password: string }
): Promise<void> => {
  const alert = profileForm(page).getByRole('alert');
  await expect(alert).toHaveText('Не удалось сохранить изменения. Повторите попытку.');
  await expect(alert).not.toHaveAttribute('tabindex');
  await expect(alert).not.toBeFocused();
  await expect(profileForm(page)).toHaveAttribute('aria-busy', 'false');
  await expectProfileDraft(page, values);
  for (const label of profileLabels)
    await expect(profileField(page, label)).toBeEnabled();
  await expect(profileSave(page)).toBeEnabled();
  await expect(profileCancel(page)).toBeEnabled();
};

/**
 * Переходит из профиля в конструктор по ссылке и ждёт загрузки изображений.
 * Переход размонтирует страницу профиля, сохраняя `App` и общие данные пользователя.
 * @param page - Страница с открытым профилем.
 */
export const leaveProfile = async (page: Page): Promise<void> => {
  await page.getByRole('link', { name: 'Конструктор', exact: true }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { name: 'Соберите бургер' })).toBeVisible();
  await expect(profileForm(page)).toHaveCount(0);
  // Не уходим со страницы с ещё загружающимися картинками каталога.
  await expect(page.locator('img').first()).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator('img')
        .evaluateAll((images: HTMLImageElement[]) =>
          images.every((image) => image.complete && image.naturalWidth > 0)
        )
    )
    .toBe(true);
};

/**
 * Переходит по ссылке «Личный кабинет», проверяет адрес `/profile` и ждёт появления формы.
 * @param page - Страница приложения со ссылкой «Личный кабинет».
 */
export const returnToProfile = async (page: Page): Promise<void> => {
  await page.getByRole('link', { name: 'Личный кабинет', exact: true }).click();
  await expect(page).toHaveURL('/profile');
  await expect(profileForm(page)).toBeVisible();
};

/**
 * Проверяет режим просмотра профиля: подтверждённые данные, поля только для чтения и отсутствие ошибки.
 * @param page - Страница с открытым профилем.
 * @param expected - Ожидаемые имя и e-mail. По умолчанию используются данные тестового `user`.
 */
export const expectProfileView = async (
  page: Page,
  expected?: { name: string; email: string }
): Promise<void> => {
  const form = profileForm(page);
  await expect(form).toBeVisible();
  await expect(form).toHaveAttribute('aria-busy', 'false');
  await expectProfile(page, expected);
  for (const label of profileLabels) {
    await expect(profileField(page, label)).toHaveAttribute('readonly');
    await expect(profileField(page, label)).toBeEnabled();
  }
  await expect(profileField(page, 'Пароль')).toHaveAttribute('type', 'password');
  await expect(form.getByRole('button', { name: 'Сохранить', exact: true })).toHaveCount(
    0
  );
  await expect(form.getByRole('button', { name: 'Отмена', exact: true })).toHaveCount(0);
  await expect(form.getByRole('alert')).toHaveCount(0);
};
