import { expect } from '@playwright/test';

import type { Locator, Page } from '@playwright/test';

export const profileLabels = ['Имя', 'Логин', 'Пароль'] as const;
export type TProfileLabel = (typeof profileLabels)[number];

type TProfileValues = { name: string; email: string; password: string };

/** Форма просмотра и редактирования профиля. */
export class ProfileForm {
  readonly root: Locator;
  readonly saveButton: Locator;
  readonly cancelButton: Locator;
  readonly savingButton: Locator;
  readonly alert: Locator;
  readonly status: Locator;

  constructor(page: Page) {
    this.root = page.getByRole('form', { name: 'Профиль', exact: true });
    this.saveButton = this.root.getByRole('button', { name: 'Сохранить', exact: true });
    this.cancelButton = this.root.getByRole('button', { name: 'Отмена', exact: true });
    this.savingButton = this.root.getByRole('button', {
      name: 'Сохраняем…',
      exact: true,
    });
    this.alert = this.root.getByRole('alert');
    this.status = this.root.getByRole('status');
  }

  field(label: TProfileLabel): Locator {
    return this.root.getByLabel(label, { exact: true });
  }

  pencil(label: TProfileLabel): Locator {
    // Компонент библиотеки отображает карандаш как div без доступного имени.
    return this.field(label).locator('..').locator('.input__icon');
  }

  async editField(label: TProfileLabel): Promise<Locator> {
    await expect(this.root).toHaveAttribute('aria-busy', 'false');
    await this.pencil(label).click();
    const field = this.field(label);
    await expect(field).toBeEditable();
    await expect(field).toBeFocused();
    return field;
  }

  async changeField(label: TProfileLabel, value: string): Promise<void> {
    const field = await this.editField(label);
    await field.fill(value);
    await expect(field).toHaveValue(value);
  }

  async fill(values: TProfileValues): Promise<void> {
    await this.changeField('Имя', values.name);
    await this.changeField('Логин', values.email);
    await this.changeField('Пароль', values.password);
  }

  async expectValues(values: TProfileValues): Promise<void> {
    await expect(this.field('Имя')).toHaveValue(values.name);
    await expect(this.field('Логин')).toHaveValue(values.email);
    await expect(this.field('Пароль')).toHaveValue(values.password);
  }

  expectConfirmed(values: Pick<TProfileValues, 'name' | 'email'>): Promise<void> {
    return this.expectValues({ ...values, password: '' });
  }

  async expectView(values: Pick<TProfileValues, 'name' | 'email'>): Promise<void> {
    await expect(this.root).toBeVisible();
    await expect(this.root).toHaveAttribute('aria-busy', 'false');
    await this.expectConfirmed(values);
    for (const label of profileLabels) {
      await expect(this.field(label)).toHaveAttribute('readonly');
      await expect(this.field(label)).toBeEnabled();
    }
    await expect(this.field('Пароль')).toHaveAttribute('type', 'password');
    await expect(this.saveButton).toHaveCount(0);
    await expect(this.cancelButton).toHaveCount(0);
    await expect(this.alert).toHaveCount(0);
  }

  async expectSaveError(values: TProfileValues): Promise<void> {
    await expect(this.alert).toHaveText(
      'Не удалось сохранить изменения. Повторите попытку.'
    );
    await expect(this.alert).not.toHaveAttribute('tabindex');
    await expect(this.alert).not.toBeFocused();
    await expect(this.root).toHaveAttribute('aria-busy', 'false');
    await this.expectValues(values);
    for (const label of profileLabels) await expect(this.field(label)).toBeEnabled();
    await expect(this.saveButton).toBeEnabled();
    await expect(this.cancelButton).toBeEnabled();
  }
}
