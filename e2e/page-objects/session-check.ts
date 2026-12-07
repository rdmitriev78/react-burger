import type { Locator, Page } from '@playwright/test';

export class SessionCheck {
  readonly loading: Locator;
  readonly error: Locator;
  readonly retry: Locator;

  constructor(page: Page) {
    this.loading = page.getByText('Проверяем сессию…', { exact: true });
    this.error = page.getByRole('heading', { name: 'Не удалось проверить сессию' });
    this.retry = page.getByRole('button', { name: 'Повторить проверку' });
  }
}
