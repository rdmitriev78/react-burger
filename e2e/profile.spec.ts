import { apiURL } from './fixtures/api';
import { credentials, submittedUser } from './fixtures/auth';
import { confirmedUser, expect, profileResponse, test } from './fixtures/profile';
import { accessToken, user } from './fixtures/session';
import { expectProfile, expectRequest, expectSession } from './helpers/auth';
import {
  changeProfileField,
  editProfileField,
  expectProfileDraft,
  expectProfileError,
  expectProfileView,
  fillProfile,
  leaveProfile,
  profileCancel,
  profileField,
  profileForm,
  profileLabels,
  profilePencil,
  profileSave,
  returnToProfile,
} from './helpers/profile';

import type { TProfileLabel } from './helpers/profile';

const draft = { ...submittedUser, password: credentials.password };

test.beforeEach(async ({ page }) => {
  await page.goto('/profile');
  await expectProfileView(page);
});

test('показывает подтверждённые данные профиля и пустой пароль', async ({
  page,
  profile,
}) => {
  await expectProfileView(page);
  await expectSession(page);
  expect(profile.users).toHaveLength(1);
  expect(profile.patches).toHaveLength(0);
});

for (const label of profileLabels) {
  test(`карандаш поля «${label}» включает редактирование до изменения значения`, async ({
    page,
    profile,
  }) => {
    await editProfileField(page, label);
    for (const other of profileLabels.filter((item) => item !== label))
      await expect(profileField(page, other)).toHaveAttribute('readonly');
    await expect(profileSave(page)).toBeVisible();
    await expect(profileCancel(page)).toBeVisible();
    expect(profile.patches).toHaveLength(0);
  });
}

test('смена поля, blur и ручной возврат значения сохраняют режим формы', async ({
  page,
  profile,
}) => {
  await changeProfileField(page, 'Имя', draft.name);
  await editProfileField(page, 'Логин');
  await expect(profileField(page, 'Имя')).toHaveValue(draft.name);
  await expect(profileField(page, 'Имя')).toHaveAttribute('readonly');
  await profileField(page, 'Логин').press('Tab');
  await expect(profileField(page, 'Логин')).toHaveAttribute('readonly');
  await expect(profileSave(page)).toBeVisible();
  await expect(profileCancel(page)).toBeVisible();
  await changeProfileField(page, 'Имя', user.name);
  await expect(profileSave(page)).toBeEnabled();
  await expect(profileCancel(page)).toBeEnabled();
  expect(profile.patches).toHaveLength(0);
});

test('отмена восстанавливает все поля без PATCH и удаляет черновик при повторном открытии', async ({
  page,
  profile,
}) => {
  await fillProfile(page, draft);
  await profileCancel(page).click();
  await expectProfileView(page);
  expect(profile.patches).toHaveLength(0);
  await leaveProfile(page);
  await returnToProfile(page);
  await expectProfileView(page);
  expect(profile.users).toHaveLength(1);
  expect(profile.patches).toHaveLength(0);
});

const saves: {
  title: string;
  changes: [TProfileLabel, string][];
  body: { name: string; email: string; password: string };
}[] = [
  {
    title: 'только имя',
    changes: [['Имя', draft.name]],
    body: { ...user, name: draft.name, password: '' },
  },
  {
    title: 'только email',
    changes: [['Логин', draft.email]],
    body: { ...user, email: draft.email, password: '' },
  },
  {
    title: 'короткий новый пароль',
    changes: [['Пароль', 'x']],
    body: { ...user, password: 'x' },
  },
  {
    title: 'введённый затем очищенный пароль',
    changes: [
      ['Пароль', draft.password],
      ['Пароль', ''],
    ],
    body: { ...user, password: '' },
  },
  { title: 'без изменения значений', changes: [], body: { ...user, password: '' } },
  {
    title: 'ручной возврат к исходному значению',
    changes: [
      ['Имя', draft.name],
      ['Имя', user.name],
    ],
    body: { ...user, password: '' },
  },
];

for (const { title, changes, body } of saves) {
  test(`сохранение: ${title}, точное тело PATCH и токен`, async ({ page, profile }) => {
    await editProfileField(page, 'Имя');
    for (const [label, value] of changes) await changeProfileField(page, label, value);
    await profileSave(page).click();
    await expect.poll(() => profile.patches.length).toBe(1);
    expectRequest(profile.patches[0], body, accessToken);
    await profile.respond(0);
    await expectProfileView(page, confirmedUser);
    await expectSession(page);
    expect(profile.patches).toHaveLength(1);
  });
}

test('серверные данные становятся основой следующей отмены и повторного открытия', async ({
  page,
  profile,
}) => {
  await fillProfile(page, draft);
  await profileSave(page).click();
  await expect.poll(() => profile.patches.length).toBe(1);
  expectRequest(profile.patches[0], draft, accessToken);
  await profile.respond(0);
  await expectProfileView(page, confirmedUser);
  await expectSession(page);
  await fillProfile(page, { ...draft, name: 'Следующий черновик' });
  await profileCancel(page).click();
  await expectProfileView(page, confirmedUser);
  await leaveProfile(page);
  await returnToProfile(page);
  await expectProfileView(page, confirmedUser);
  await expectSession(page);
  expect(profile.users).toHaveLength(1);
  expect(profile.patches).toHaveLength(1);
});

for (const failure of [
  { title: 'HTTP 500', status: 500, body: { success: false, message: 'Сырой отказ' } },
  { title: 'сеть недоступна', status: 0, body: {} },
  // Каждый HTTP 200 нарушает только одно условие успеха.
  { title: 'success false', status: 200, body: { ...profileResponse, success: false } },
  { title: 'нет user', status: 200, body: { success: true } },
  {
    title: 'неверный тип name',
    status: 200,
    body: { success: true, user: { ...confirmedUser, name: 7 } },
  },
  {
    title: 'неверный тип email',
    status: 200,
    body: { success: true, user: { ...confirmedUser, email: 7 } },
  },
]) {
  test(`ошибка ${failure.title} сохраняет черновик, отмена и повторное открытие показывают прежнего пользователя`, async ({
    page,
    profile,
  }) => {
    await fillProfile(page, draft);
    await profileField(page, 'Пароль').press('Enter');
    await expect.poll(() => profile.patches.length).toBe(1);
    expectRequest(profile.patches[0], draft, accessToken);
    if (failure.status) await profile.respond(0, failure.body, failure.status);
    else await profile.abort(0);
    await expectProfileError(page, draft);
    await expectSession(page);
    expect(profile.patches).toHaveLength(1);
    // Локальный черновик не доказывает сохранность общего user: проверяем отменой.
    await profileCancel(page).click();
    await expectProfileView(page);
    await leaveProfile(page);
    await returnToProfile(page);
    await expectProfileView(page);
    expect(profile.users).toHaveLength(1);
    expect(profile.patches).toHaveLength(1);
  });
}

test('ручной повтор через Enter очищает ошибку до ответа и применяет подтверждённые данные', async ({
  page,
  profile,
}) => {
  await fillProfile(page, draft);
  await profileSave(page).click();
  await profile.respond(0, { success: false }, 500);
  await expectProfileError(page, draft);
  await editProfileField(page, 'Пароль');
  // После blur поля вновь readonly; Tab позволяет добраться до действий формы.
  await profileField(page, 'Пароль').press('Tab');
  await expect(profileCancel(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(profileSave(page)).toBeFocused();
  await expect(profileForm(page).getByRole('alert')).not.toBeFocused();
  await editProfileField(page, 'Пароль');
  await profileField(page, 'Пароль').press('Enter');
  await expect.poll(() => profile.patches.length).toBe(2);
  await expect(profileForm(page)).toHaveAttribute('aria-busy', 'true');
  await expect(profileForm(page).getByRole('alert')).toHaveCount(0);
  expectRequest(profile.patches[0], draft, accessToken);
  expectRequest(profile.patches[1], draft, accessToken);
  await profile.respond(1);
  await expectProfileView(page, confirmedUser);
  await expectSession(page);
  expect(profile.patches).toHaveLength(2);
});

test('ожидание PATCH блокирует редактирование, отмену и повторную отправку', async ({
  page,
  profile,
}) => {
  await fillProfile(page, draft);
  const save = profileSave(page);
  await expect(save).toBeEnabled();
  const bounds = await save.boundingBox();
  expect(bounds).not.toBeNull();
  // Настоящий двойной жест не ждёт повторного enabled после первого click.
  await page.mouse.dblclick(
    bounds!.x + bounds!.width / 2,
    bounds!.y + bounds!.height / 2
  );
  await expect.poll(() => profile.patches.length).toBe(1);
  await expect(profileForm(page)).toHaveAttribute('aria-busy', 'true');
  const saving = profileForm(page).getByRole('button', {
    name: 'Сохраняем…',
    exact: true,
  });
  await expect(saving).toBeDisabled();
  await expect(profileCancel(page)).toBeDisabled();
  for (const label of profileLabels) {
    await expect(profileField(page, label)).toBeDisabled();
    await profilePencil(page, label).click();
    await page.keyboard.type('недопустимый ввод');
  }
  for (const button of [saving, profileCancel(page)]) {
    const position = await button.boundingBox();
    expect(position).not.toBeNull();
    // disabled/pointer-events:none нельзя проверять ожидающим enabled locator.click.
    await page.mouse.click(
      position!.x + position!.width / 2,
      position!.y + position!.height / 2
    );
    await page.keyboard.press('Enter');
  }
  await expectProfileDraft(page, draft);
  expect(profile.patches).toHaveLength(1);
  expectRequest(profile.patches[0], draft, accessToken);
  await profile.respond(0, { success: false }, 500);
  await expectProfileError(page, draft);
  const retry = { ...draft, name: `${draft.name} retry` };
  await changeProfileField(page, 'Имя', retry.name);
  await profileSave(page).click();
  await expect.poll(() => profile.patches.length).toBe(2);
  expectRequest(profile.patches[1], retry, accessToken);
  await profile.respond(1);
  await expectProfileView(page, confirmedUser);
  expect(profile.patches).toHaveLength(2);
});

test('сохранение продолжается после ухода, подтверждённые данные видны при возвращении', async ({
  page,
  profile,
}) => {
  await fillProfile(page, draft);
  await profileSave(page).click();
  await expect.poll(() => profile.patches.length).toBe(1);
  expectRequest(profile.patches[0], draft, accessToken);
  await leaveProfile(page);
  // Ответ приходит уже на конструкторе. Ждём окончания доставки перед возвращением.
  const response = page.waitForResponse(
    (reply) =>
      reply.url() === `${apiURL}auth/user` && reply.request().method() === 'PATCH'
  );
  await profile.respond(0);
  await (await response).finished();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { name: 'Соберите бургер' })).toBeVisible();
  await expect(profileForm(page)).toHaveCount(0);
  await returnToProfile(page);
  await expectProfileView(page, confirmedUser);
  await expectSession(page);
  expect(profile.users).toHaveLength(1);
  expect(profile.patches).toHaveLength(1);
});

test('возврат до ответа показывает общее ожидание и не позволяет параллельный PATCH', async ({
  page,
  profile,
}) => {
  await fillProfile(page, draft);
  await profileSave(page).click();
  await expect.poll(() => profile.patches.length).toBe(1);
  await leaveProfile(page);
  await returnToProfile(page);
  await expect(profileForm(page)).toHaveAttribute('aria-busy', 'true');
  await expect(profileForm(page).getByRole('status')).toHaveText('Сохраняем…');
  // Черновик принадлежит ушедшей форме; новая показывает подтверждённый user.
  await expectProfile(page);
  for (const label of profileLabels) {
    await expect(profileField(page, label)).toBeDisabled();
    await expect(profileField(page, label)).toHaveAttribute('readonly');
    await profilePencil(page, label).click();
    await page.keyboard.type('недопустимый ввод');
    await page.keyboard.press('Enter');
  }
  await expect(profileSave(page)).toHaveCount(0);
  await expect(profileCancel(page)).toHaveCount(0);
  await expectProfile(page);
  expect(profile.patches).toHaveLength(1);
  expectRequest(profile.patches[0], draft, accessToken);
  await profile.respond(0);
  await expectProfileView(page, confirmedUser);
  await expect(profileForm(page).getByRole('status')).toHaveCount(0);
  await expectSession(page);
  expect(profile.users).toHaveLength(1);
  expect(profile.patches).toHaveLength(1);
});
