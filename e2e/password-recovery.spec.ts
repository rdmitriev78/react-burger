import { baseURL } from './fixtures/api';
import {
  expect,
  recoveryCode,
  recoveryEmail,
  recoveryResponse,
  resetState,
  test,
} from './fixtures/auth';
import {
  expectAlert,
  expectRequest,
  expectStorage,
  fillRecovery,
  expectAlertSkippedByTab,
} from './helpers/auth';
import { reloadPage } from './helpers/constructor';
import { AuthForm } from './page-objects/auth-form';
import { PasswordRecoveryForm } from './page-objects/password-recovery-form';

test('запрашивает письмо, сохраняет доступ после reload и сбрасывает пароль без авторизации', async ({
  page,
  auth,
}) => {
  await page.goto('/forgot-password');
  await expectStorage(page);
  const request = await fillRecovery(page, false);
  const reset = new PasswordRecoveryForm(page, true);
  const login = new AuthForm(page);
  await request.email.press('Enter');
  await expect(request.submitting).toBeDisabled();
  await expectStorage(page);
  await auth.reply('forgot', 0, recoveryResponse);
  expectRequest(auth.requests('forgot')[0], { email: recoveryEmail });
  await expect(page).toHaveURL('/reset-password');
  await expectStorage(page, { passwordResetRequested: 'true' });
  await reloadPage(page);
  await expect(reset.code).toBeVisible();
  await expectStorage(page, { passwordResetRequested: 'true' });
  expect(auth.requests('forgot')).toHaveLength(1);
  await reset.fillReset('a', recoveryCode);
  await reset.code.press('Enter');
  await auth.reply('reset', 0, recoveryResponse);
  expectRequest(auth.requests('reset')[0], { password: 'a', token: recoveryCode });
  await expect(page).toHaveURL('/login');
  await expectStorage(page);
  await expect(login.email).toHaveValue('');
  await expect(login.password).toHaveValue('');
  expect(auth.requests('login')).toHaveLength(0);
  expect(auth.requests('token')).toHaveLength(0);
  await page.goto('/reset-password');
  await expect(page).toHaveURL('/forgot-password');
  await expect(reset.code).toHaveCount(0);
  expect(auth.requests('reset')).toHaveLength(1);
});

for (const value of [null, 'false']) {
  test.describe(`reset с флагом ${String(value)}`, () => {
    // Отсутствие записи и строка 'false' проверяют два состояния хранилища до запроса письма.
    test.use({
      storageState: {
        cookies: [],
        origins:
          value === null
            ? []
            : [
                {
                  origin: baseURL,
                  localStorage: [{ name: 'passwordResetRequested', value }],
                },
              ],
      },
    });
    test('направляет к запросу письма и не открывает форму кода', async ({
      page,
      auth,
    }) => {
      await page.goto('/reset-password');
      await expect(page).toHaveURL('/forgot-password');
      const request = new PasswordRecoveryForm(page, false);
      const reset = new PasswordRecoveryForm(page, true);
      await expect(request.email).toBeVisible();
      await expect(reset.code).toHaveCount(0);
      await expectStorage(page, value === null ? {} : { passwordResetRequested: value });
      expect(auth.requests('forgot')).toHaveLength(0);
      expect(auth.requests('reset')).toHaveLength(0);
    });
  });
}

for (const reset of [false, true]) {
  test.describe(reset ? 'сброс пароля' : 'запрос письма', () => {
    // Для проверок формы сброса подготавливаем результат предыдущего этапа.
    if (reset) test.use({ storageState: resetState });
    const operation = reset ? 'reset' : 'forgot';
    const path = reset ? '/reset-password' : '/forgot-password';
    const target = reset ? '/login' : '/reset-password';
    const fieldName = reset ? 'Введите код из письма' : 'Укажите e-mail';
    const message = reset
      ? 'Не удалось сбросить пароль. Проверьте код и повторите попытку.'
      : 'Не удалось запросить письмо. Проверьте e-mail и повторите попытку.';

    for (const invalid of reset
      ? [
          { field: 'Введите новый пароль', value: '', validity: 'valueMissing' },
          { field: fieldName, value: '', validity: 'valueMissing' },
        ]
      : [
          { field: fieldName, value: '', validity: 'valueMissing' },
          { field: fieldName, value: 'invalid-email', validity: 'typeMismatch' },
        ]) {
      test(`${invalid.field}: ${invalid.validity} блокирует запрос`, async ({
        page,
        auth,
      }) => {
        await page.goto(path);
        const form = await fillRecovery(page, reset);
        const field = form.field(invalid.field);
        await field.fill(invalid.value);
        await form.submit.click();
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
        await expectStorage(page, reset ? { passwordResetRequested: 'true' } : {});
      });
    }

    for (const failure of [
      {
        title: reset ? 'код отклонён' : 'ошибка сервера',
        status: reset ? 400 : 500,
        body: { success: false, message: 'Произвольный отказ' },
      },
      {
        title: 'HTTP 200 success false',
        status: 200,
        body: { ...recoveryResponse, success: false },
      },
      { title: 'HTTP 200 без message', status: 200, body: { success: true } },
    ]) {
      test(`${failure.title}: сохраняет поля и фокус, разрешает ручной повтор`, async ({
        page,
        auth,
        browserName,
      }) => {
        await page.goto(path);
        const form = await fillRecovery(page, reset);
        const field = form.primaryField;
        await field.press('Enter');
        await auth.reply(operation, 0, failure.body, { status: failure.status });
        await expectAlert(form.alert, field, message);
        await expect(page).toHaveURL(path);
        await expect(field).toHaveValue(reset ? recoveryCode : recoveryEmail);
        if (reset) await expect(form.password).toHaveValue('a');
        await expectStorage(page, reset ? { passwordResetRequested: 'true' } : {});
        await expectAlertSkippedByTab(page, browserName, form);
        expect(auth.requests(operation)).toHaveLength(1);
        expect(auth.requests('token')).toHaveLength(0);
        // Код с пробелами сначала передаётся неизменённым; после отказа исправляется вручную.
        if (reset) await field.fill('new-code');
        await form.submit.click();
        await auth.reply(operation, 1, recoveryResponse);
        await expect(page).toHaveURL(target);
        await expectStorage(page, reset ? {} : { passwordResetRequested: 'true' });
        expect(auth.requests(operation)).toHaveLength(2);
        expectRequest(
          auth.requests(operation)[0],
          reset ? { password: 'a', token: recoveryCode } : { email: recoveryEmail }
        );
        expectRequest(
          auth.requests(operation)[1],
          reset ? { password: 'a', token: 'new-code' } : { email: recoveryEmail }
        );
        expect(auth.requests('token')).toHaveLength(0);
        expect(auth.requests('login')).toHaveLength(0);
      });
    }

    test('ожидание блокирует двойной клик и Enter, ошибка разрешает повтор', async ({
      page,
      auth,
    }) => {
      await page.goto(path);
      const form = await fillRecovery(page, reset);
      await form.submit.dblclick();
      const field = form.primaryField;
      await field.press('Enter');
      await expect(form.submitting).toBeDisabled();
      await expect(form.root).toHaveAttribute('aria-busy', 'true');
      expect(auth.requests(operation)).toHaveLength(1);
      await auth.reply(operation, 0, { success: false }, { status: 500 });
      await expectAlert(form.alert, field, message);
      await expect(form.submit).toBeEnabled();
      await expect(form.root).toHaveAttribute('aria-busy', 'false');
      await field.press('Enter');
      await auth.reply(operation, 1, recoveryResponse);
      await expect(page).toHaveURL(target);
      expect(auth.requests(operation)).toHaveLength(2);
    });
  });
}
