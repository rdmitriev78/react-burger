import { expect } from '@playwright/test';

import type { Locator, Page } from '@playwright/test';

export class OrderList {
  readonly root: Locator;
  readonly cards: Locator;
  readonly headings: Locator;
  readonly images: Locator;
  readonly loading: Locator;
  readonly empty: Locator;
  readonly disconnected: Locator;
  readonly error: Locator;
  readonly retry: Locator;
  private readonly scope: Locator | Page;

  constructor(scope: Locator | Page, name: string, emptyMessage: string) {
    this.scope = scope;
    this.root = scope.getByRole('list', { name, exact: true });
    this.cards = this.root.getByRole('link');
    this.headings = this.root.getByRole('heading', { level: 2 });
    this.images = this.root.locator('img');
    this.loading = scope.getByText('Загружаем заказы…', { exact: true });
    this.empty = scope.getByText(emptyMessage, { exact: true });
    this.disconnected = scope.getByText('Связь потеряна. Данные не обновляются.', {
      exact: true,
    });
    this.error = scope
      .getByRole('alert')
      .filter({ hasText: 'Не удалось загрузить заказы' });
    this.retry = scope.getByRole('button', { name: 'Повторить', exact: true });
  }

  reconnect(exact = true): Locator {
    return this.scope.getByRole('button', { name: 'Повторить подключение', exact });
  }

  async expectCards(expected: readonly { name: string }[]): Promise<void> {
    await expect(this.cards).toHaveCount(expected.length);
    if (expected.length > 0) {
      await expect(this.headings).toHaveText(expected.map(({ name }) => name));
    }
  }
}
