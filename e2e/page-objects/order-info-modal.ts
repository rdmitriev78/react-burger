import { expect } from '@playwright/test';

import { closeDialog } from '../helpers/constructor';

import type { Locator, Page } from '@playwright/test';

/** Общее окно деталей заказа для ленты и истории. */
export class OrderInfoModal {
  readonly dialogs: Locator;
  readonly details: Locator;
  readonly alert: Locator;
  readonly closeButton: Locator;
  readonly composition: Locator;
  readonly compositionRows: Locator;
  readonly compositionImages: Locator;
  readonly loading: Locator;
  readonly retry: Locator;
  readonly errorCloseButton: Locator;
  private readonly page: Page;

  constructor(page: Page) {
    this.page = page;
    this.dialogs = page.getByRole('dialog');
    this.details = page.getByRole('dialog', { name: 'Информация о заказе' });
    this.alert = this.dialogs.getByRole('alert');
    this.closeButton = this.dialogs.getByRole('button', {
      name: 'Закрыть окно',
      exact: true,
    });
    this.composition = this.dialogs.getByRole('list', {
      name: 'Состав заказа',
      exact: true,
    });
    this.compositionRows = this.composition.getByRole('listitem');
    this.compositionImages = this.composition.locator('img');
    this.loading = this.dialogs.getByText('Загружаем заказ…', { exact: true });
    this.retry = this.dialogs.getByRole('button', { name: 'Повторить', exact: true });
    this.errorCloseButton = this.dialogs.getByRole('button', {
      name: 'Закрыть',
      exact: true,
    });
  }

  heading(name: string | RegExp, dialog = this.dialogs): Locator {
    return dialog.getByRole('heading', { name, exact: true });
  }

  text(value: string, scope = this.dialogs): Locator {
    return scope.getByText(value, { exact: true });
  }

  ingredientImage(row: Locator): Locator {
    return row.locator('img');
  }

  ingredientImageByName(row: Locator, name: string): Locator {
    return row.getByAltText(name, { exact: true });
  }

  closeByButton(): Promise<void> {
    return closeDialog(this.page, this.dialogs);
  }

  closeByEscape(): Promise<void> {
    return this.page.keyboard.press('Escape');
  }

  closeByOverlay(): Promise<void> {
    // Угол подложки находится вне центрированного диалога.
    return this.page.getByTestId('modal-overlay').click({ position: { x: 8, y: 8 } });
  }

  async expectReady(orderName: string): Promise<void> {
    await expect(this.dialogs).toHaveCount(1);
    await expect(this.dialogs).toHaveAccessibleName('Информация о заказе');
    await expect(this.heading(orderName)).toBeVisible();
  }
}
