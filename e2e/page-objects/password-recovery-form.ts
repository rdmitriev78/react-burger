import type { Locator, Page } from '@playwright/test';

export class PasswordRecoveryForm {
  readonly root: Locator;
  readonly email: Locator;
  readonly code: Locator;
  readonly password: Locator;
  readonly firstField: Locator;
  readonly primaryField: Locator;
  readonly submit: Locator;
  readonly submitting: Locator;
  readonly alternateLink: Locator;
  readonly alert: Locator;
  private readonly page: Page;

  constructor(page: Page, reset: boolean) {
    this.page = page;
    this.root = page.getByRole('form');
    this.email = this.field('Укажите e-mail');
    this.code = this.field('Введите код из письма');
    this.password = this.field('Введите новый пароль');
    this.firstField = reset ? this.password : this.email;
    this.primaryField = reset ? this.code : this.email;
    this.submit = page.getByRole('button', {
      name: reset ? 'Сохранить' : 'Восстановить',
      exact: true,
    });
    this.submitting = page.getByRole('button', {
      name: reset ? 'Сохраняем…' : 'Отправляем…',
      exact: true,
    });
    this.alternateLink = page.getByRole('link', { name: 'Войти', exact: true });
    this.alert = page.getByRole('alert');
  }

  field(label: string): Locator {
    return this.page.getByLabel(label, { exact: true });
  }

  async fillReset(password: string, code: string): Promise<void> {
    await this.password.fill(password);
    await this.code.fill(code);
  }
}
