import { createdOrder } from '../src/test/fixtures/orders/orders';
import { authResponse, credentials, expect, renewedTokens, test } from './fixtures/auth';
import { main, sauce } from './fixtures/burger';
import { accessToken, refreshToken, sessionState, user } from './fixtures/session';
import {
  expectAlert,
  expectRequest,
  expectSession,
  expectStorage,
  fillAuth,
} from './helpers/auth';
import {
  add,
  assemble,
  card,
  expectComposition,
  orderButton,
  reloadPage,
} from './helpers/constructor';
import { ProfileForm } from './page-objects/profile-form';

import type { Page } from '@playwright/test';

const profilePath = '/profile?view=recent#fields';
const historyPath = '/profile/orders?view=recent#list';
const detailsPath = `/profile/orders/${createdOrder._id}?view=recent#details`;
const expectConstructorReady = async (page: Page): Promise<void> => {
  await expect(card(page, main)).toBeVisible();
  // Полная навигация не должна отменять ещё загружаемые картинки предшественника.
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
const expectPrivateHidden = async (page: Page): Promise<void> => {
  await expect(new ProfileForm(page).root).toHaveCount(0);
  await expect(
    page.getByRole('region', { name: 'История заказов', exact: true })
  ).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
};
const expectDestination = async (page: Page, path: string): Promise<void> => {
  await expect(page).toHaveURL(path);
  if (path.includes('/orders/')) {
    const dialog = page.getByRole('dialog', { name: 'Информация о заказе' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: /34535/ })).toBeVisible();
  } else if (path.includes('/orders')) {
    await expect(
      page.getByRole('region', { name: 'История заказов', exact: true })
    ).toBeVisible();
    await expect(page.getByRole('list', { name: 'Заказы пользователя' })).toBeVisible();
  } else await new ProfileForm(page).expectConfirmed(user);
};

test.describe('возврат гостя', () => {
  test.use({ historyData: true });
  for (const path of [profilePath, historyPath, detailsPath]) {
    test(`защищает ${path} и возвращает полный адрес после входа`, async ({
      page,
      auth,
    }) => {
      await page.goto(path);
      await expect(page).toHaveURL('/login');
      await expectPrivateHidden(page);
      expect(auth.personalSockets).toHaveLength(0);
      expect(auth.details).toHaveLength(0);
      expect(auth.requests('user')).toHaveLength(0);
      await fillAuth(page);
      await page.getByLabel('Пароль', { exact: true }).press('Enter');
      await auth.reply('login', 0, authResponse, { confirmSession: true });
      await expectDestination(page, path);
      await expectSession(page);
    });
  }

  for (const register of [false, true]) {
    test(`сохраняет назначение между формами с завершением через ${register ? 'регистрацию' : 'вход'}`, async ({
      page,
      auth,
    }) => {
      await page.goto(historyPath);
      await expect(page).toHaveURL('/login');
      await page.getByRole('link', { name: 'Зарегистрироваться', exact: true }).click();
      await expect(page).toHaveURL('/register');
      await page.getByRole('link', { name: 'Войти', exact: true }).click();
      await expect(page).toHaveURL('/login');
      if (register)
        await page
          .getByRole('link', { name: 'Зарегистрироваться', exact: true })
          .click();
      await fillAuth(page, register);
      await page.getByLabel('Пароль', { exact: true }).press('Enter');
      await auth.reply(register ? 'register' : 'login', 0, authResponse, {
        confirmSession: true,
      });
      await expectDestination(page, historyPath);
    });
  }
});

test.describe('история заменённых auth-маршрутов', () => {
  test.use({ autoUser: true });
  for (const initial of [profilePath, '/login', '/register']) {
    test(`заменяет форму для ${initial}: Назад к предшественнику, Вперёд к назначению`, async ({
      page,
      auth,
    }) => {
      const profileForm = new ProfileForm(page);
      await page.goto('/?before=auth');
      await expect(page.getByRole('heading', { name: 'Соберите бургер' })).toBeVisible();
      await expectConstructorReady(page);
      await page.goto(initial);
      const register = initial === '/register';
      await expect(page).toHaveURL(register ? '/register' : '/login');
      await fillAuth(page, register);
      await page.getByLabel('Пароль', { exact: true }).press('Enter');
      await auth.reply(register ? 'register' : 'login', 0, authResponse, {
        confirmSession: true,
      });
      const destination = initial === profilePath ? profilePath : '/';
      await expect(page).toHaveURL(destination);
      if (destination === '/') await expectConstructorReady(page);
      await page.goBack();
      await expect(page).toHaveURL('/?before=auth');
      await expect(page.getByRole('heading', { name: 'Соберите бургер' })).toBeVisible();
      await expectConstructorReady(page);
      await page.goForward();
      await expect(page).toHaveURL(destination);
      if (initial === profilePath) await profileForm.expectConfirmed(user);
      else await expectConstructorReady(page);
      expect(auth.requests(register ? 'register' : 'login')).toHaveLength(1);
    });
  }
});

test.describe('подготовленная сессия', () => {
  test.use({ storageState: sessionState });
  for (const path of ['/login', '/register', '/forgot-password', '/reset-password']) {
    test.describe(path, () => {
      // Подготавливаем доступ к форме сброса, чтобы проверить именно перенаправление после проверки сессии.
      if (path === '/reset-password')
        test.use({
          storageState: {
            ...sessionState,
            origins: [
              {
                ...sessionState.origins[0],
                localStorage: [
                  ...sessionState.origins[0].localStorage,
                  { name: 'passwordResetRequested', value: 'true' },
                ],
              },
            ],
          },
        });
      test('подтверждённый пользователь возвращается на главную без гостевой формы', async ({
        page,
        auth,
      }) => {
        await page.goto(path);
        await expect(page.getByText('Проверяем сессию…', { exact: true })).toBeVisible();
        await expect(page.getByRole('form')).toHaveCount(0);
        await expect(page).toHaveURL(path);
        expect(auth.requests('user')[0].headers().authorization).toBe(accessToken);
        await auth.reply('user', 0, { success: true, user }, { confirmSession: true });
        await expect(page).toHaveURL('/');
        await expect(
          page.getByRole('heading', { name: 'Соберите бургер' })
        ).toBeVisible();
        await expect(page.getByRole('form')).toHaveCount(0);
        expect(auth.requests('login')).toHaveLength(0);
        expect(auth.requests('register')).toHaveLength(0);
        expect(auth.requests('forgot')).toHaveLength(0);
        expect(auth.requests('reset')).toHaveLength(0);
      });
    });
  }

  test.describe('ограниченные страницы', () => {
    test.use({ historyData: true });
    for (const path of [profilePath, detailsPath]) {
      test(`ждёт подтверждения сессии на ${path}`, async ({ page, auth }) => {
        await page.goto(path);
        await expect(page.getByText('Проверяем сессию…', { exact: true })).toBeVisible();
        await expect(page).toHaveURL(path);
        // Пока GET /auth/user удерживается, проверяем и экран, и отсутствие запросов истории.
        await expectPrivateHidden(page);
        expect(auth.personalSockets).toHaveLength(0);
        expect(auth.details).toHaveLength(0);
        expect(auth.requests('user')[0].headers().authorization).toBe(accessToken);
        await auth.reply('user', 0, { success: true, user }, { confirmSession: true });
        await expectDestination(page, path);
        await expectSession(page);
      });
    }

    test('сетевая ошибка сессии сохраняет URL и токены, повтор открывает детали', async ({
      page,
      auth,
    }) => {
      await page.goto(detailsPath);
      await auth.abort('user', 0);
      await expect(
        page.getByRole('heading', { name: 'Не удалось проверить сессию' })
      ).toBeVisible();
      await expect(page).toHaveURL(detailsPath);
      await expectPrivateHidden(page);
      await expectSession(page);
      expect(auth.personalSockets).toHaveLength(0);
      expect(auth.details).toHaveLength(0);
      expect(auth.requests('user')).toHaveLength(1);
      await page.getByRole('button', { name: 'Повторить проверку' }).click();
      await expect(page.getByText('Проверяем сессию…', { exact: true })).toBeVisible();
      await auth.reply('user', 1, { success: true, user }, { confirmSession: true });
      expect(auth.requests('user')[1].headers().authorization).toBe(accessToken);
      await expectDestination(page, detailsPath);
    });
  });

  test('перезагрузка повторно подтверждает сохранённую пару', async ({ page, auth }) => {
    const profileForm = new ProfileForm(page);
    await page.goto('/profile');
    await auth.reply('user', 0, { success: true, user }, { confirmSession: true });
    await profileForm.expectConfirmed(user);
    await reloadPage(page);
    await expect(page.getByText('Проверяем сессию…', { exact: true })).toBeVisible();
    await expectPrivateHidden(page);
    await expect(page).toHaveURL('/profile');
    await expectSession(page);
    await auth.reply('user', 1, { success: true, user }, { confirmSession: true });
    await profileForm.expectConfirmed(user);
    expect(auth.requests('user')).toHaveLength(2);
    for (const request of auth.requests('user'))
      expect(request.headers().authorization).toBe(accessToken);
  });

  for (const status of [401, 403]) {
    test(`обновляет пару после GET ${status} и повторяет GET с новым access один раз`, async ({
      page,
      auth,
    }) => {
      const profileForm = new ProfileForm(page);
      await page.goto('/profile');
      await auth.reply('user', 0, { success: false }, { status });
      await auth.reply(
        'token',
        0,
        { success: true, ...renewedTokens },
        { confirmSession: true }
      );
      expectRequest(auth.requests('token')[0], { token: refreshToken });
      await auth.reply('user', 1, { success: true, user }, { confirmSession: true });
      await profileForm.expectConfirmed(user);
      await expectStorage(page, renewedTokens);
      expect(auth.requests('user')).toHaveLength(2);
      expect(auth.requests('user')[0].headers().authorization).toBe(accessToken);
      expect(auth.requests('user')[1].headers().authorization).toBe(
        renewedTokens.accessToken
      );
      expect(auth.requests('token')).toHaveLength(1);
    });

    test(`отказ refresh ${status} завершает сессию без повтора GET`, async ({
      page,
      auth,
    }) => {
      await page.goto(profilePath);
      await auth.reply('user', 0, { success: false }, { status: 401 });
      await auth.reply('token', 0, { success: false }, { status });
      await expect(page).toHaveURL('/login');
      await expectStorage(page);
      await expectPrivateHidden(page);
      expectRequest(auth.requests('token')[0], { token: refreshToken });
      expect(auth.requests('user')).toHaveLength(1);
      expect(auth.requests('token')).toHaveLength(1);
    });
  }

  test('повторный отказ GET завершает сессию без второго refresh', async ({
    page,
    auth,
  }) => {
    await page.goto('/profile');
    await auth.reply('user', 0, { success: false }, { status: 401 });
    await auth.reply(
      'token',
      0,
      { success: true, ...renewedTokens },
      { confirmSession: true }
    );
    await auth.reply('user', 1, { success: false }, { status: 401 });
    await expect(page).toHaveURL('/login');
    await expectStorage(page);
    expect(auth.requests('user')).toHaveLength(2);
    expect(auth.requests('user')[1].headers().authorization).toBe(
      renewedTokens.accessToken
    );
    expect(auth.requests('token')).toHaveLength(1);
  });

  test('временная ошибка refresh сохраняет пару и позволяет повторить проверку', async ({
    page,
    auth,
  }) => {
    const profileForm = new ProfileForm(page);
    await page.goto(profilePath);
    await auth.reply('user', 0, { success: false }, { status: 401 });
    await auth.reply('token', 0, { success: false }, { status: 500 });
    await expect(
      page.getByRole('heading', { name: 'Не удалось проверить сессию' })
    ).toBeVisible();
    await expect(page).toHaveURL(profilePath);
    await expectPrivateHidden(page);
    await expectSession(page);
    expect(auth.requests('user')).toHaveLength(1);
    expect(auth.requests('token')).toHaveLength(1);
    await page.getByRole('button', { name: 'Повторить проверку' }).click();
    await auth.reply('user', 1, { success: false }, { status: 401 });
    await auth.reply(
      'token',
      1,
      { success: true, ...renewedTokens },
      { confirmSession: true }
    );
    await auth.reply('user', 2, { success: true, user }, { confirmSession: true });
    await profileForm.expectConfirmed(user);
    await expectStorage(page, renewedTokens);
    expect(auth.requests('user')).toHaveLength(3);
    expect(auth.requests('token')).toHaveLength(2);
    for (const request of auth.requests('token'))
      expectRequest(request, { token: refreshToken });
    expect(auth.requests('user')[1].headers().authorization).toBe(accessToken);
    expect(auth.requests('user')[2].headers().authorization).toBe(
      renewedTokens.accessToken
    );
  });

  test('выход блокирует дубли, сохраняет сессию при ошибке и очищает после повтора', async ({
    page,
    auth,
  }) => {
    const profileForm = new ProfileForm(page);
    await page.goto('/profile');
    await auth.reply('user', 0, { success: true, user }, { confirmSession: true });
    await profileForm.expectConfirmed(user);
    const logout = page.getByRole('button', { name: 'Выход', exact: true });
    // Клавиатурный фокус задаётся настоящими Tab от поля профиля до кнопки меню.
    await page.getByLabel('Пароль', { exact: true }).click();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(logout).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Выходим…' })).toBeDisabled();
    await page.keyboard.press('Enter');
    expect(auth.requests('logout')).toHaveLength(1);
    await auth.reply('logout', 0, { success: false }, { status: 500 });
    await expect(logout).toBeEnabled();
    const alert = page.getByRole('alert');
    await expect(alert).toHaveText('Не удалось выйти. Повторите попытку.');
    await expect(alert).not.toHaveAttribute('tabindex');
    await expect(alert).not.toBeFocused();
    await expectSession(page);
    await profileForm.expectConfirmed(user);
    await expect(page).toHaveURL('/profile');
    await logout.dblclick();
    await expect(page.getByRole('button', { name: 'Выходим…' })).toBeDisabled();
    expect(auth.requests('logout')).toHaveLength(2);
    await auth.reply('logout', 1, { success: true, message: 'Выход подтверждён' });
    for (const request of auth.requests('logout'))
      expectRequest(request, { token: refreshToken });
    await expect(page).toHaveURL('/');
    await expectStorage(page);
    await page.getByRole('link', { name: 'Личный кабинет' }).click();
    await expect(page).toHaveURL('/login');
    await expectPrivateHidden(page);
    await reloadPage(page);
    await expect(page.getByRole('heading', { name: 'Вход', exact: true })).toBeVisible();
    await expectStorage(page);
    expect(auth.requests('user')).toHaveLength(1);
    expect(auth.requests('token')).toHaveLength(0);
  });
});

test('гость возвращается после входа к прежнему бургеру без отправки заказа', async ({
  page,
  auth,
}) => {
  await assemble(page);
  await add(page, main);
  await expectComposition(page, [main, sauce, main], 670);
  await orderButton(page).click();
  await expect(page).toHaveURL('/login');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(auth.orders).toHaveLength(0);
  await fillAuth(page);
  const field = page.getByLabel('Пароль', { exact: true });
  await field.press('Enter');
  await auth.reply('login', 0, { success: false }, { status: 401 });
  await expectAlert(
    page,
    field,
    'Не удалось войти. Проверьте данные и повторите попытку.'
  );
  await expect(page).toHaveURL('/login');
  expect(auth.orders).toHaveLength(0);
  await field.press('Enter');
  await auth.reply('login', 1, authResponse, { confirmSession: true });
  await expect(page).toHaveURL('/');
  await expectComposition(page, [main, sauce, main], 670);
  await expect(orderButton(page)).toBeEnabled();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectSession(page);
  expect(auth.orders).toHaveLength(0);
  expect(auth.requests('token')).toHaveLength(0);
  expect(auth.requests('login')).toHaveLength(2);
  for (const request of auth.requests('login')) expectRequest(request, credentials);
});
