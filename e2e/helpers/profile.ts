import { expect } from '@playwright/test';

import { AppHeader } from '../page-objects/app-header';
import { BurgerCatalog } from '../page-objects/burger-catalog';

import type { ProfileForm } from '../page-objects/profile-form';
import type { Page } from '@playwright/test';

/**
 * Переходит из профиля в конструктор по ссылке и ждёт загрузки изображений.
 * Переход размонтирует страницу профиля, сохраняя `App` и общие данные пользователя.
 * @param page - Страница с открытым профилем.
 * @param form - Объект формы на этой странице.
 */
export const leaveProfile = async (page: Page, form: ProfileForm): Promise<void> => {
  await new AppHeader(page).constructorLink.click();
  await expect(page).toHaveURL('/');
  await expect(new BurgerCatalog(page).heading).toBeVisible();
  await expect(form.root).toHaveCount(0);
  // Не уходим со страницы с ещё загружающимися картинками каталога.
  await expect(page.locator('img').first()).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator('img')
        .evaluateAll((images: HTMLImageElement[]) =>
          images.every((image) => image.complete && image.naturalWidth > 0)
        )
    )
    .toBe(true);
};

/**
 * Переходит по ссылке «Личный кабинет», проверяет адрес `/profile` и ждёт появления формы.
 * @param page - Страница приложения со ссылкой «Личный кабинет».
 * @param form - Объект формы для проверки после перехода.
 */
export const returnToProfile = async (page: Page, form: ProfileForm): Promise<void> => {
  await new AppHeader(page).profileLink.click();
  await expect(page).toHaveURL('/profile');
  await expect(form.root).toBeVisible();
};
