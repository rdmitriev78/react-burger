import { authResponse, credentials, expect, submittedUser, test } from './fixtures/auth';
import { user } from './fixtures/session';
import {
  expectAlert,
  expectAlertSkippedByTab,
  expectRequest,
  expectSession,
  expectStorage,
  fillAuth,
} from './helpers/auth';
import { ProfileForm } from './page-objects/profile-form';

for (const register of [false, true]) {
  test(
    register
      ? 'регистрируется и показывает подтверждённого пользователя'
      : 'входит через Enter и показывает подтверждённого пользователя',
    async ({ page, auth }) => {
      const operation = register ? 'register' : 'login';
      await page.goto(`/${operation}`);
      await fillAuth(page, register);
      await page.getByLabel('Пароль', { exact: true }).press('Enter');
      await auth.reply(operation, 0, authResponse, { confirmSession: true });
      expectRequest(
        auth.requests(operation)[0],
        register ? { ...credentials, name: submittedUser.name } : credentials
      );
      expect(auth.requests(operation)).toHaveLength(1);
      await expect(page).toHaveURL('/');
      await expectSession(page);
      await page.getByRole('link', { name: 'Личный кабинет' }).click();
      await new ProfileForm(page).expectConfirmed(user);
    }
  );

  const operation = register ? 'register' : 'login';
  const buttonName = register ? 'Зарегистрироваться' : 'Войти';
  const message = register
    ? 'Не удалось зарегистрироваться. Проверьте данные и повторите попытку.'
    : 'Не удалось войти. Проверьте данные и повторите попытку.';

  for (const invalid of [
    ...(register ? [{ field: 'Имя', value: '', validity: 'valueMissing' }] : []),
    { field: 'E-mail', value: '', validity: 'valueMissing' },
    { field: 'E-mail', value: 'invalid-email', validity: 'typeMismatch' },
    { field: 'Пароль', value: '', validity: 'valueMissing' },
  ]) {
    test(`${operation}: ${invalid.field} — ${invalid.validity} блокирует запрос`, async ({
      page,
      auth,
    }) => {
      await page.goto(`/${operation}`);
      await fillAuth(page, register);
      const field = page.getByLabel(invalid.field, { exact: true });
      await field.fill(invalid.value);
      await page.getByRole('button', { name: buttonName, exact: true }).click();
      await expect
        .poll(() =>
          field.evaluate(
            (input: HTMLInputElement, validity) =>
              input.validity[validity as 'valueMissing' | 'typeMismatch'],
            invalid.validity
          )
        )
        .toBe(true);
      expect(auth.requests(operation)).toHaveLength(0);
      await expectStorage(page);
    });
  }

  test(`${operation}: показывает и скрывает пароль без изменения значения`, async ({
    page,
    auth,
  }) => {
    await page.goto(`/${operation}`);
    await fillAuth(page, register);
    const field = page.getByLabel('Пароль', { exact: true });
    const icon = field.locator('..').locator('.input__icon');
    await expect(field).toHaveAttribute('type', 'password');
    await icon.click();
    await expect(field).toHaveAttribute('type', 'text');
    await expect(field).toHaveValue(credentials.password);
    await icon.click();
    await expect(field).toHaveAttribute('type', 'password');
    await expect(field).toHaveValue(credentials.password);
    expect(auth.requests(operation)).toHaveLength(0);
  });

  for (const failure of [
    {
      title: register ? 'ошибка сервера' : 'неверные данные',
      status: register ? 500 : 401,
      body: { success: false, message: 'Произвольное сообщение сервера' },
    },
    ...(!register ? [{ title: 'сеть недоступна', status: 0, body: {} }] : []),
    {
      title: 'HTTP 200 success false',
      status: 200,
      body: { ...authResponse, success: false },
    },
    {
      title: 'HTTP 200 без полного ответа',
      status: 200,
      body: { ...authResponse, refreshToken: '' },
    },
  ]) {
    test(`${operation}: ${failure.title}, alert без потери фокуса и ручной повтор`, async ({
      page,
      auth,
      browserName,
    }) => {
      await page.goto(`/${operation}`);
      await fillAuth(page, register);
      const field = page.getByLabel('Пароль', { exact: true });
      await field.press('Enter');
      if (failure.status)
        await auth.reply(operation, 0, failure.body, { status: failure.status });
      else await auth.abort(operation, 0);
      await expectAlert(page, field, message);
      await expect(page).toHaveURL(`/${operation}`);
      await expect(field).toHaveValue(credentials.password);
      await expect(page.getByLabel('E-mail', { exact: true })).toHaveValue(
        credentials.email
      );
      if (register)
        await expect(page.getByLabel('Имя', { exact: true })).toHaveValue(
          submittedUser.name
        );
      await expectStorage(page);
      await expectAlertSkippedByTab(
        page,
        browserName,
        buttonName,
        register ? 'Войти' : 'Зарегистрироваться',
        register ? 'Имя' : 'E-mail'
      );
      expect(auth.requests(operation)).toHaveLength(1);
      expect(auth.requests('token')).toHaveLength(0);
      await page.keyboard.press('Enter');
      await auth.reply(operation, 1, authResponse, { confirmSession: true });
      await expect(page).toHaveURL('/');
      await expectSession(page);
      expect(auth.requests(operation)).toHaveLength(2);
      for (const request of auth.requests(operation))
        expectRequest(
          request,
          register ? { ...credentials, name: submittedUser.name } : credentials
        );
      expect(auth.requests('token')).toHaveLength(0);
    });
  }

  test(`${operation}: ожидание блокирует двойной клик и Enter, ошибка разрешает повтор`, async ({
    page,
    auth,
  }) => {
    await page.goto(`/${operation}`);
    await fillAuth(page, register);
    // Удерживаем ответ: двойной клик и Enter должны оставить один запрос в журнале.
    await page.getByRole('button', { name: buttonName, exact: true }).dblclick();
    const field = page.getByLabel('Пароль', { exact: true });
    await field.press('Enter');
    await expect(
      page.getByRole('button', {
        name: register ? 'Регистрируем…' : 'Входим…',
        exact: true,
      })
    ).toBeDisabled();
    await expect(page.getByRole('form')).toHaveAttribute('aria-busy', 'true');
    expect(auth.requests(operation)).toHaveLength(1);
    await auth.reply(operation, 0, { success: false }, { status: 500 });
    await expectAlert(page, field, message);
    await expect(
      page.getByRole('button', { name: buttonName, exact: true })
    ).toBeEnabled();
    await expect(page.getByRole('form')).toHaveAttribute('aria-busy', 'false');
    await field.press('Enter');
    await auth.reply(operation, 1, authResponse, { confirmSession: true });
    await expect(page).toHaveURL('/');
    expect(auth.requests(operation)).toHaveLength(2);
  });
}

test('регистрация отправляет непустой однобуквенный пароль', async ({ page, auth }) => {
  await page.goto('/register');
  await fillAuth(page, true, 'a');
  await page.getByLabel('Пароль', { exact: true }).press('Enter');
  await auth.reply('register', 0, authResponse, { confirmSession: true });
  expectRequest(auth.requests('register')[0], {
    ...credentials,
    name: submittedUser.name,
    password: 'a',
  });
  await expect(page).toHaveURL('/');
  await expectSession(page);
});
