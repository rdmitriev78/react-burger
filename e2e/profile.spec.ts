import { apiURL } from './fixtures/api';
import { credentials, submittedUser } from './fixtures/auth';
import { confirmedUser, expect, profileResponse, test } from './fixtures/profile';
import { accessToken, user } from './fixtures/session';
import { expectRequest, expectSession } from './helpers/auth';
import { leaveProfile, returnToProfile } from './helpers/profile';
import { BurgerCatalog } from './page-objects/burger-catalog';
import { ProfileForm, profileLabels } from './page-objects/profile-form';

import type { TProfileLabel } from './page-objects/profile-form';

const draft = { ...submittedUser, password: credentials.password };

test.beforeEach(async ({ page }) => {
  const profileForm = new ProfileForm(page);
  await page.goto('/profile');
  await profileForm.expectView(user);
});

test('показывает подтверждённые данные профиля и пустой пароль', async ({
  page,
  profile,
}) => {
  const profileForm = new ProfileForm(page);
  await profileForm.expectView(user);
  await expectSession(page);
  expect(profile.users).toHaveLength(1);
  expect(profile.patches).toHaveLength(0);
});

for (const label of profileLabels) {
  test(`карандаш поля «${label}» включает редактирование до изменения значения`, async ({
    page,
    profile,
  }) => {
    const profileForm = new ProfileForm(page);
    await profileForm.editField(label);
    for (const other of profileLabels.filter((item) => item !== label))
      await expect(profileForm.field(other)).toHaveAttribute('readonly');
    await expect(profileForm.saveButton).toBeVisible();
    await expect(profileForm.cancelButton).toBeVisible();
    expect(profile.patches).toHaveLength(0);
  });
}

test('смена поля, blur и ручной возврат значения сохраняют режим формы', async ({
  page,
  profile,
}) => {
  const profileForm = new ProfileForm(page);
  await profileForm.changeField('Имя', draft.name);
  await profileForm.editField('Логин');
  await expect(profileForm.field('Имя')).toHaveValue(draft.name);
  await expect(profileForm.field('Имя')).toHaveAttribute('readonly');
  await profileForm.field('Логин').press('Tab');
  await expect(profileForm.field('Логин')).toHaveAttribute('readonly');
  await expect(profileForm.saveButton).toBeVisible();
  await expect(profileForm.cancelButton).toBeVisible();
  await profileForm.changeField('Имя', user.name);
  await expect(profileForm.saveButton).toBeEnabled();
  await expect(profileForm.cancelButton).toBeEnabled();
  expect(profile.patches).toHaveLength(0);
});

test('отмена восстанавливает все поля без PATCH и удаляет черновик при повторном открытии', async ({
  page,
  profile,
}) => {
  const profileForm = new ProfileForm(page);
  await profileForm.fill(draft);
  await profileForm.cancelButton.click();
  await profileForm.expectView(user);
  expect(profile.patches).toHaveLength(0);
  await leaveProfile(page, profileForm);
  await returnToProfile(page, profileForm);
  await profileForm.expectView(user);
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
    const profileForm = new ProfileForm(page);
    await profileForm.editField('Имя');
    for (const [label, value] of changes) await profileForm.changeField(label, value);
    await profileForm.saveButton.click();
    await expect.poll(() => profile.patches.length).toBe(1);
    expectRequest(profile.patches[0], body, accessToken);
    await profile.respond(0);
    await profileForm.expectView(confirmedUser);
    await expectSession(page);
    expect(profile.patches).toHaveLength(1);
  });
}

test('серверные данные становятся основой следующей отмены и повторного открытия', async ({
  page,
  profile,
}) => {
  const profileForm = new ProfileForm(page);
  await profileForm.fill(draft);
  await profileForm.saveButton.click();
  await expect.poll(() => profile.patches.length).toBe(1);
  expectRequest(profile.patches[0], draft, accessToken);
  await profile.respond(0);
  await profileForm.expectView(confirmedUser);
  await expectSession(page);
  await profileForm.fill({ ...draft, name: 'Следующий черновик' });
  await profileForm.cancelButton.click();
  await profileForm.expectView(confirmedUser);
  await leaveProfile(page, profileForm);
  await returnToProfile(page, profileForm);
  await profileForm.expectView(confirmedUser);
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
    const profileForm = new ProfileForm(page);
    await profileForm.fill(draft);
    await profileForm.field('Пароль').press('Enter');
    await expect.poll(() => profile.patches.length).toBe(1);
    expectRequest(profile.patches[0], draft, accessToken);
    if (failure.status) await profile.respond(0, failure.body, failure.status);
    else await profile.abort(0);
    await profileForm.expectSaveError(draft);
    await expectSession(page);
    expect(profile.patches).toHaveLength(1);
    // Локальный черновик не доказывает сохранность общего user: проверяем отменой.
    await profileForm.cancelButton.click();
    await profileForm.expectView(user);
    await leaveProfile(page, profileForm);
    await returnToProfile(page, profileForm);
    await profileForm.expectView(user);
    expect(profile.users).toHaveLength(1);
    expect(profile.patches).toHaveLength(1);
  });
}

test('ручной повтор через Enter очищает ошибку до ответа и применяет подтверждённые данные', async ({
  page,
  profile,
}) => {
  const profileForm = new ProfileForm(page);
  await profileForm.fill(draft);
  await profileForm.saveButton.click();
  await profile.respond(0, { success: false }, 500);
  await profileForm.expectSaveError(draft);
  await profileForm.editField('Пароль');
  // После blur поля вновь readonly; Tab позволяет добраться до действий формы.
  await profileForm.field('Пароль').press('Tab');
  await expect(profileForm.cancelButton).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(profileForm.saveButton).toBeFocused();
  await expect(profileForm.alert).not.toBeFocused();
  await profileForm.editField('Пароль');
  await profileForm.field('Пароль').press('Enter');
  await expect.poll(() => profile.patches.length).toBe(2);
  await expect(profileForm.root).toHaveAttribute('aria-busy', 'true');
  await expect(profileForm.alert).toHaveCount(0);
  expectRequest(profile.patches[0], draft, accessToken);
  expectRequest(profile.patches[1], draft, accessToken);
  await profile.respond(1);
  await profileForm.expectView(confirmedUser);
  await expectSession(page);
  expect(profile.patches).toHaveLength(2);
});

test('ожидание PATCH блокирует редактирование, отмену и повторную отправку', async ({
  page,
  profile,
}) => {
  const profileForm = new ProfileForm(page);
  await profileForm.fill(draft);
  const save = profileForm.saveButton;
  await expect(save).toBeEnabled();
  const bounds = await save.boundingBox();
  expect(bounds).not.toBeNull();
  // Настоящий двойной жест не ждёт повторного enabled после первого click.
  await page.mouse.dblclick(
    bounds!.x + bounds!.width / 2,
    bounds!.y + bounds!.height / 2
  );
  await expect.poll(() => profile.patches.length).toBe(1);
  await expect(profileForm.root).toHaveAttribute('aria-busy', 'true');
  const saving = profileForm.savingButton;
  await expect(saving).toBeDisabled();
  await expect(profileForm.cancelButton).toBeDisabled();
  for (const label of profileLabels) {
    await expect(profileForm.field(label)).toBeDisabled();
    await profileForm.pencil(label).click();
    await page.keyboard.type('недопустимый ввод');
  }
  for (const button of [saving, profileForm.cancelButton]) {
    const position = await button.boundingBox();
    expect(position).not.toBeNull();
    // disabled/pointer-events:none нельзя проверять ожидающим enabled locator.click.
    await page.mouse.click(
      position!.x + position!.width / 2,
      position!.y + position!.height / 2
    );
    await page.keyboard.press('Enter');
  }
  await profileForm.expectValues(draft);
  expect(profile.patches).toHaveLength(1);
  expectRequest(profile.patches[0], draft, accessToken);
  await profile.respond(0, { success: false }, 500);
  await profileForm.expectSaveError(draft);
  const retry = { ...draft, name: `${draft.name} retry` };
  await profileForm.changeField('Имя', retry.name);
  await profileForm.saveButton.click();
  await expect.poll(() => profile.patches.length).toBe(2);
  expectRequest(profile.patches[1], retry, accessToken);
  await profile.respond(1);
  await profileForm.expectView(confirmedUser);
  expect(profile.patches).toHaveLength(2);
});

test('сохранение продолжается после ухода, подтверждённые данные видны при возвращении', async ({
  page,
  profile,
}) => {
  const profileForm = new ProfileForm(page);
  await profileForm.fill(draft);
  await profileForm.saveButton.click();
  await expect.poll(() => profile.patches.length).toBe(1);
  expectRequest(profile.patches[0], draft, accessToken);
  await leaveProfile(page, profileForm);
  // Ответ приходит уже на конструкторе. Ждём окончания доставки перед возвращением.
  const response = page.waitForResponse(
    (reply) =>
      reply.url() === `${apiURL}auth/user` && reply.request().method() === 'PATCH'
  );
  await profile.respond(0);
  await (await response).finished();
  await expect(page).toHaveURL('/');
  await expect(new BurgerCatalog(page).heading).toBeVisible();
  await expect(profileForm.root).toHaveCount(0);
  await returnToProfile(page, profileForm);
  await profileForm.expectView(confirmedUser);
  await expectSession(page);
  expect(profile.users).toHaveLength(1);
  expect(profile.patches).toHaveLength(1);
});

test('возврат до ответа показывает общее ожидание и не позволяет параллельный PATCH', async ({
  page,
  profile,
}) => {
  const profileForm = new ProfileForm(page);
  await profileForm.fill(draft);
  await profileForm.saveButton.click();
  await expect.poll(() => profile.patches.length).toBe(1);
  await leaveProfile(page, profileForm);
  await returnToProfile(page, profileForm);
  await expect(profileForm.root).toHaveAttribute('aria-busy', 'true');
  await expect(profileForm.status).toHaveText('Сохраняем…');
  // Черновик принадлежит ушедшей форме; новая показывает подтверждённый user.
  await profileForm.expectConfirmed(user);
  for (const label of profileLabels) {
    await expect(profileForm.field(label)).toBeDisabled();
    await expect(profileForm.field(label)).toHaveAttribute('readonly');
    await profileForm.pencil(label).click();
    await page.keyboard.type('недопустимый ввод');
    await page.keyboard.press('Enter');
  }
  await expect(profileForm.saveButton).toHaveCount(0);
  await expect(profileForm.cancelButton).toHaveCount(0);
  await profileForm.expectConfirmed(user);
  expect(profile.patches).toHaveLength(1);
  expectRequest(profile.patches[0], draft, accessToken);
  await profile.respond(0);
  await profileForm.expectView(confirmedUser);
  await expect(profileForm.status).toHaveCount(0);
  await expectSession(page);
  expect(profile.users).toHaveLength(1);
  expect(profile.patches).toHaveLength(1);
});
