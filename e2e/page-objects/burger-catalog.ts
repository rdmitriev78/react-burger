import { expect } from '@playwright/test';

import type { TIngredient } from '../../src/types/ingredient';
import type { Locator, Page } from '@playwright/test';

export class BurgerCatalog {
  readonly heading: Locator;
  readonly scroll: Locator;
  readonly activeTab: Locator;
  readonly loadError: Locator;
  readonly retry: Locator;
  readonly main: Locator;
  private readonly section: Locator;
  private readonly page: Page;

  constructor(page: Page) {
    this.page = page;
    this.heading = page.getByRole('heading', { name: 'Соберите бургер', exact: true });
    this.main = page.getByRole('main');
    this.section = page.locator('main > section').first();
    this.scroll = this.section.locator('.custom-scroll');
    this.activeTab = this.section.locator('.tab_type_current');
    this.loadError = page.getByRole('heading', {
      name: 'Не удалось загрузить ингредиенты',
    });
    this.retry = page.getByRole('button', { name: 'Повторить загрузку' });
  }

  card(ingredient: TIngredient): Locator {
    return this.page.getByRole('button', { name: ingredient.name, exact: true });
  }

  cardInMain(ingredient: TIngredient): Locator {
    return this.card(ingredient).and(this.main.getByRole('button'));
  }

  sectionHeading(name: string): Locator {
    return this.section.getByRole('heading', { name, exact: true });
  }

  selectTab(name: string): Promise<void> {
    return this.section.locator('.tab').filter({ hasText: name }).click();
  }

  async dragIngredient(ingredient: TIngredient, target: Locator): Promise<void> {
    const source = this.card(ingredient);
    const descriptionId = await source.getAttribute('aria-describedby');
    const description = this.page.locator(`[id="${descriptionId}"]`);
    const oldText = await description.textContent();
    await source.dragTo(target);
    // Изменение счётчика доказывает добавление: одного завершения dragTo недостаточно.
    await expect(description).not.toHaveText(oldText ?? '');
  }

  async expectCount(ingredient: TIngredient, count: number): Promise<void> {
    const card = this.card(ingredient);
    // Видимый бейдж и доступное описание проверяем отдельно.
    const counter = card.locator('.counter__num');
    if (count) {
      await expect(counter).toBeVisible();
      await expect(counter).toHaveText(String(count));
      await expect(card).toHaveAccessibleDescription(
        `Цена: ${ingredient.price} кредитов. В конструкторе: ${count}.`
      );
    } else {
      await expect(counter).toHaveCount(0);
      await expect(card).toHaveAccessibleDescription(
        `Цена: ${ingredient.price} кредитов.`
      );
    }
  }
}
