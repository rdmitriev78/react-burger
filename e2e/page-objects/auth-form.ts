import { expect } from '@playwright/test';

import type { Locator, Page } from '@playwright/test';

type TAuthFields = { email: string; password: string; name?: string };

export class AuthForm {
  readonly root: Locator;
  readonly heading: Locator;
  readonly email: Locator;
  readonly password: Locator;
  readonly name: Locator;
  readonly firstField: Locator;
  readonly submit: Locator;
  readonly submitting: Locator;
  readonly alternateLink: Locator;
  readonly alert: Locator;
  private readonly page: Page;

  constructor(page: Page, register = false) {
    this.page = page;
    const title = register ? 'Регистрация' : 'Вход';
    this.root = page.getByRole('form', { name: title, exact: true });
    this.heading = page.getByRole('heading', { name: title, exact: true });
    this.email = this.field('E-mail');
    this.password = this.field('Пароль');
    this.name = this.field('Имя');
    this.firstField = register ? this.name : this.email;
    this.submit = page.getByRole('button', {
      name: register ? 'Зарегистрироваться' : 'Войти',
      exact: true,
    });
    this.submitting = page.getByRole('button', {
      name: register ? 'Регистрируем…' : 'Входим…',
      exact: true,
    });
    this.alternateLink = page.getByRole('link', {
      name: register ? 'Войти' : 'Зарегистрироваться',
      exact: true,
    });
    this.alert = page.getByRole('alert');
  }

  field(label: string): Locator {
    return this.page.getByLabel(label, { exact: true });
  }

  togglePassword(): Promise<void> {
    return this.password.locator('..').locator('.input__icon').click();
  }

  async fill({ email, password, name }: TAuthFields): Promise<void> {
    await expect(this.root).toBeVisible();
    if (name !== undefined) await this.name.fill(name);
    await this.email.fill(email);
    await expect(this.email).toHaveValue(email);
    await this.password.fill(password);
    await expect(this.password).toHaveValue(password);
  }
}
