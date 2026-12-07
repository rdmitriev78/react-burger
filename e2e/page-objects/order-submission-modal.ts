import { expect } from '@playwright/test';

import { closeDialog } from '../helpers/constructor';

import type { Locator, Page } from '@playwright/test';

/** Окно ожидания и результата оформления заказа. */
export class OrderSubmissionModal {
  readonly dialogs: Locator;
  readonly pending: Locator;
  readonly success: Locator;
  readonly stopped: Locator;
  readonly stoppedMessage: Locator;
  readonly errorMessage: Locator;
  readonly stopWaitingButton: Locator;
  private readonly page: Page;

  constructor(page: Page) {
    this.page = page;
    this.dialogs = page.getByRole('dialog');
    this.pending = page.getByRole('dialog', { name: 'Оформление заказа', exact: true });
    this.success = page.getByRole('dialog', { name: 'Заказ оформлен', exact: true });
    this.stopped = page.getByRole('dialog', {
      name: 'Ожидание прекращено',
      exact: true,
    });
    this.stoppedMessage = this.stopped.getByText(
      'Заказ мог быть создан, но подтверждение не получено.'
    );
    this.errorMessage = page
      .getByRole('dialog', { name: 'Ошибка оформления заказа', exact: true })
      .getByRole('alert');
    this.stopWaitingButton = page.getByRole('button', { name: 'Прекратить ожидание' });
  }

  closeButton(dialog: Locator): Locator {
    return dialog.getByRole('button', { name: 'Закрыть окно' });
  }

  closeByButton(): Promise<void> {
    return closeDialog(this.page, this.dialogs);
  }

  clickOverlay(): Promise<void> {
    // Угол подложки находится вне центрированного диалога.
    return this.page.getByTestId('modal-overlay').click({ position: { x: 8, y: 8 } });
  }

  stopWaiting(): Promise<void> {
    return this.stopWaitingButton.click();
  }

  async expectOrderName(name: string): Promise<void> {
    await expect(this.success.getByText(name, { exact: true })).toBeVisible();
  }

  async expectOrderNumber(number: number): Promise<void> {
    await expect(this.success.getByText(String(number), { exact: true })).toBeVisible();
  }
}
