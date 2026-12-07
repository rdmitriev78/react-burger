import { expect } from '@playwright/test';

import { closeDialog } from '../helpers/constructor';

import type { TIngredient } from '../../src/types/ingredient';
import type { Locator, Page } from '@playwright/test';

/** Объект окна ингредиента для сценариев Playwright. */
export class IngredientModal {
  /** Все диалоги страницы для проверки блокировки фона и полного закрытия. */
  readonly dialogs: Locator;
  readonly notFoundMessage: Locator;
  private readonly details: Locator;
  private readonly page: Page;

  constructor(page: Page) {
    this.page = page;
    this.dialogs = page.getByRole('dialog');
    this.details = page.getByRole('dialog', { name: 'Детали ингредиента' });
    this.notFoundMessage = page
      .getByRole('dialog', { name: 'Ингредиент не найден' })
      .getByText('Проверьте ссылку или выберите другой ингредиент на главной странице.');
  }

  clickTitle(ingredient: TIngredient): Promise<void> {
    return this.dialogs.getByRole('heading', { name: ingredient.name }).click();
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

  /** Проверяет заголовок, загрузку изображения и пищевую ценность ингредиента. */
  async expectDetails(ingredient: TIngredient): Promise<void> {
    await expect(
      this.details.getByRole('heading', { name: ingredient.name, exact: true })
    ).toBeVisible();
    const image = this.details.getByRole('img', { name: ingredient.name, exact: true });
    await expect(image).toHaveAttribute('src', ingredient.image_large);
    await expect
      .poll(() =>
        image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)
      )
      .toBe(true);
    for (const [label, value] of [
      ['Калории, ккал', ingredient.calories],
      ['Белки, г', ingredient.proteins],
      ['Жиры, г', ingredient.fat],
      ['Углеводы, г', ingredient.carbohydrates],
    ] as const) {
      await expect(
        this.details
          .locator('dl > div')
          .filter({ has: this.page.getByText(label, { exact: true }) })
          .locator('dd')
      ).toHaveText(String(value));
    }
  }
}
