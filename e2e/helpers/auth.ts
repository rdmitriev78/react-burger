import {
  authResponse,
  credentials,
  expect,
  recoveryCode,
  recoveryEmail,
  submittedUser,
} from '../fixtures/auth';
import { user } from '../fixtures/session';

import type { Locator, Page, Request } from '@playwright/test';

/**
 * Ждёт появления нужной формы после перехода и заполняет её тестовыми данными.
 * @param page - Страница, на которой открывается форма входа или регистрации.
 * @param register - При `true` выбирает регистрацию и заполняет имя. По умолчанию выбирает вход.
 * @param password - Пароль для ввода. По умолчанию берётся из `credentials`.
 */
export const fillAuth = async (
  page: Page,
  register = false,
  password = credentials.password
): Promise<void> => {
  await expect(
    page.getByRole('form', { name: register ? 'Регистрация' : 'Вход', exact: true })
  ).toBeVisible();
  if (register) await page.getByLabel('Имя', { exact: true }).fill(submittedUser.name);
  await page.getByLabel('E-mail', { exact: true }).fill(credentials.email);
  await expect(page.getByLabel('E-mail', { exact: true })).toHaveValue(
    credentials.email
  );
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await expect(page.getByLabel('Пароль', { exact: true })).toHaveValue(password);
};

/**
 * Сверяет все ключи и значения в `localStorage`, включая проверку на лишние записи.
 * @param page - Страница, из которой читается `localStorage`.
 * @param expected - Ожидаемые записи. По умолчанию хранилище должно быть пустым.
 */
export const expectStorage = async (
  page: Page,
  expected: Record<string, string> = {}
): Promise<void> => {
  await expect
    .poll(() => page.evaluate(() => Object.fromEntries(Object.entries(localStorage))))
    .toEqual(expected);
};

/**
 * Проверяет, что в `localStorage` сохранены оба токена из тестового ответа авторизации.
 * @param page - Страница, из которой читается `localStorage`.
 */
export const expectSession = async (page: Page): Promise<void> =>
  expectStorage(page, {
    accessToken: authResponse.accessToken,
    refreshToken: authResponse.refreshToken,
  });

/**
 * Проверяет имя, логин и пустое поле пароля в форме профиля.
 * @param page - Страница с открытым профилем.
 * @param expected - Ожидаемые имя и e-mail. По умолчанию используются данные тестового `user`.
 */
export const expectProfile = async (page: Page, expected = user): Promise<void> => {
  const form = page.getByRole('form', { name: 'Профиль', exact: true });
  await expect(form.getByLabel('Имя', { exact: true })).toHaveValue(expected.name);
  await expect(form.getByLabel('Логин', { exact: true })).toHaveValue(expected.email);
  await expect(form.getByLabel('Пароль', { exact: true })).toHaveValue('');
};

/**
 * Сверяет JSON-тело HTTP-запроса и заголовок `Authorization`.
 * @param request - HTTP-запрос, перехваченный Playwright.
 * @param body - Ожидаемое содержимое JSON-тела.
 * @param authorization - Ожидаемое значение заголовка. При пропуске заголовок должен отсутствовать.
 */
export const expectRequest = (
  request: Request,
  body: unknown,
  authorization?: string
): void => {
  expect(request.postDataJSON()).toEqual(body);
  expect(request.headers().authorization).toBe(authorization);
};

/**
 * Проверяет текст сообщения об ошибке и то, что фокус остаётся на указанном поле.
 * @param page - Страница, на которой появляется сообщение с ролью `alert`.
 * @param field - Локатор поля, которое должно оставаться в фокусе.
 * @param message - Ожидаемый текст сообщения.
 */
export const expectAlert = async (
  page: Page,
  field: Locator,
  message: string
): Promise<void> => {
  const alert = page.getByRole('alert');
  await expect(alert).toHaveText(message);
  await expect(alert).not.toHaveAttribute('tabindex');
  await expect(alert).not.toBeFocused();
  await expect(field).toBeFocused();
};

/**
 * Заполняет форму запроса письма тестовым e-mail или форму сброса паролем и кодом.
 * @param page - Страница с нужным этапом восстановления пароля.
 * @param reset - При `true` заполняет форму сброса, при `false` — форму запроса письма.
 * @param code - Код из письма для формы сброса. По умолчанию используется `recoveryCode`.
 */
export const fillRecovery = async (
  page: Page,
  reset: boolean,
  code = recoveryCode
): Promise<void> => {
  if (reset) {
    await page.getByLabel('Введите новый пароль', { exact: true }).fill('a');
    await page.getByLabel('Введите код из письма', { exact: true }).fill(code);
  } else await page.getByLabel('Укажите e-mail', { exact: true }).fill(recoveryEmail);
};

/**
 * Проверяет, что Tab и Shift+Tab пропускают сообщение об ошибке при обходе формы.
 * @param page - Страница с формой и видимым сообщением об ошибке.
 * @param browserName - Движок браузера. Для WebKit проверяется обход с возвратом к первому полю.
 * @param buttonName - Доступное имя кнопки, которую фокус получает после первого Tab.
 * @param linkName - Доступное имя следующей ссылки в Chromium и Firefox.
 * @param firstField - Подпись первого поля, к которому возвращается фокус в WebKit.
 */
export const expectAlertSkippedByTab = async (
  page: Page,
  browserName: string,
  buttonName: string,
  linkName: string,
  firstField: string
): Promise<void> => {
  const button = page.getByRole('button', { name: buttonName, exact: true });
  await page.keyboard.press('Tab');
  await expect(button).toBeFocused();
  await page.keyboard.press('Tab');
  if (browserName === 'webkit') {
    // Windows WebKit пропускает ссылки даже с Alt+Tab (focus-probe.mjs).
    // Проверяем настоящий полный цикл: кнопка → браузер → первое поле, без alert.
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.tagName))
      .toBe('BODY');
    await page.keyboard.press('Tab');
    await expect(page.getByLabel(firstField, { exact: true })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.tagName))
      .toBe('BODY');
  } else {
    await expect(page.getByRole('link', { name: linkName, exact: true })).toBeFocused();
  }
  await page.keyboard.press('Shift+Tab');
  await expect(button).toBeFocused();
};
