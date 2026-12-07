import { platform } from 'node:process';

import { expect } from '@playwright/test';

import { publicSnapshot } from '../src/test/fixtures/orders/order-streams';
import { baseURL } from './fixtures/api';
import { test as guestTest } from './fixtures/auth';
import { bun } from './fixtures/burger';
import { test as feedTest } from './fixtures/feed';
import { test as profileTest } from './fixtures/profile';
import { AppHeader } from './page-objects/app-header';
import { AuthForm } from './page-objects/auth-form';
import { BurgerCatalog } from './page-objects/burger-catalog';
import { FeedPage } from './page-objects/feed-page';
import { NotFoundPage } from './page-objects/not-found-page';
import { ProfileForm } from './page-objects/profile-form';

import type { Locator, Page, Request, WebSocketRoute } from '@playwright/test';

const notFoundTest = guestTest.extend({
  recoveredImageUrl: `${baseURL}/src/assets/images/404.svg`,
});

const expectLoadedImages = async (container: Locator): Promise<void> => {
  // Дожидаемся ресурсов перед уходом со страницы и снятием сетевых перехватов.
  await expect
    .poll(() =>
      container
        .locator('img')
        .evaluateAll((images: HTMLImageElement[]) =>
          images.every((image) => image.complete && image.naturalWidth > 0)
        )
    )
    .toBe(true);
};

const expectConstructor = async (page: Page): Promise<void> => {
  await expect(page).toHaveURL('/');
  const catalog = new BurgerCatalog(page);
  await expect(catalog.heading).toBeVisible();
  await expect(catalog.cardInMain(bun)).toBeVisible();
  await expectLoadedImages(catalog.main);
  await new AppHeader(page).expectActiveSection('constructor');
};

const openFeedFromConstructor = async (
  page: Page,
  connection: (index: number) => Promise<WebSocketRoute>
): Promise<void> => {
  // При первом рендере конструктора после прямого входа в ленту Firefox отменял дубли загрузок изображений.
  await page.goto('/');
  await expectConstructor(page);
  await new AppHeader(page).feedLink.click();
  const socket = await connection(0);
  socket.send(JSON.stringify({ ...publicSnapshot, orders: [] }));
  await expect(page).toHaveURL('/feed');
  const feedPage = new FeedPage(page);
  await expect(feedPage.heading).toBeVisible();
  await expect(feedPage.orders.empty).toBeVisible();
};

/**
 * Проверяет возврат к конструктору в исходном документе.
 * @param page - Вкладка, в которой начнётся переход.
 * @param action - Клик по ссылке или клавишный запуск перехода.
 */
const expectHomeInSameDocument = async (
  page: Page,
  action: () => Promise<void>
): Promise<void> => {
  const originalDocument = await page.evaluateHandle(() => document);
  try {
    await action();
    await expectConstructor(page);
    expect(await page.evaluate((source) => document === source, originalDocument)).toBe(
      true
    );
  } finally {
    await originalDocument.dispose();
  }
};

const clickLogo = async (page: Page): Promise<void> => {
  const logo = new AppHeader(page).logo;
  await expect(logo).toHaveAttribute('href', '/');
  await expectHomeInSameDocument(page, () => logo.click());
};

feedTest(
  'шапка переключает ленту заказов и конструктор вместе с активной ссылкой',
  async ({ feed, page }) => {
    await openFeedFromConstructor(page, feed.connection);
    await new AppHeader(page).expectActiveSection('feed');
    await new AppHeader(page).constructorLink.click();
    await expectConstructor(page);
  }
);

profileTest(
  'шапка открывает личный кабинет, логотип возвращает к конструктору',
  async ({ page }) => {
    await page.goto('/');
    await expectConstructor(page);
    await new AppHeader(page).profileLink.click();
    await expect(page).toHaveURL('/profile');
    await expect(new ProfileForm(page).root).toBeVisible();
    await new AppHeader(page).expectActiveSection('profile');
    await clickLogo(page);
  }
);

feedTest(
  'клик по логотипу в ленте открывает конструктор в том же документе',
  async ({ feed, page }) => {
    await openFeedFromConstructor(page, feed.connection);
    await clickLogo(page);
  }
);

feedTest(
  'логотип получает видимый фокус и открывает конструктор по Enter',
  async ({ browserName, feed, page }, testInfo) => {
    await openFeedFromConstructor(page, feed.connection);
    const logo = new AppHeader(page).logo;
    await expect(logo).toBeVisible();
    await expect(logo).toHaveAttribute('href', '/');
    await expect(logo).not.toBeFocused();

    // Включаем область снаружи ссылки, где браузеры рисуют рамку фокуса.
    const bounds = await logo.boundingBox();
    if (!bounds) throw new Error('Не удалось определить область логотипа');
    const margin = 8;
    const clip = {
      x: bounds.x - margin,
      y: bounds.y - margin,
      width: bounds.width + 2 * margin,
      height: bounds.height + 2 * margin,
    };
    const unfocused = await page.screenshot({ clip, animations: 'disabled' });

    for (let step = 0; step < 6; step += 1) {
      await page.keyboard.press('Tab');
      if (await logo.evaluate((link) => link === document.activeElement)) break;
    }
    if (
      browserName === 'webkit' &&
      platform === 'win32' &&
      !(await logo.evaluate((link) => link === document.activeElement))
    ) {
      // Контрольная страница показала, что Windows WebKit пропускает обычные ссылки при Tab.
      expect(
        await logo.evaluate((link: HTMLElement) => link.tabIndex)
      ).toBeGreaterThanOrEqual(0);
      await logo.focus();
      testInfo.annotations.push({
        type: 'keyboard',
        description: 'Windows WebKit: фокус установлен программно после Tab',
      });
    }

    await expect(logo.and(page.locator(':focus-visible'))).toBeFocused();
    const focused = await page.screenshot({ clip, animations: 'disabled' });
    expect(
      focused.equals(unfocused),
      'Индикатор фокуса должен быть видим у логотипа'
    ).toBe(false);
    await expectHomeInSameDocument(page, () => page.keyboard.press('Enter'));
  }
);

guestTest(
  'личный кабинет ведёт гостя на вход, логотип возвращает на главную',
  async ({ page }) => {
    await page.goto('/');
    await expectConstructor(page);
    await new AppHeader(page).profileLink.click();
    await expect(page).toHaveURL('/login');
    await expect(new AuthForm(page).heading).toBeVisible();
    await new AppHeader(page).expectActiveSection();
    await clickLogo(page);
  }
);

guestTest(
  'клик по логотипу на главной не загружает новый документ',
  async ({ page }) => {
    await page.goto('/');
    await expectConstructor(page);
    const documentRequests: string[] = [];
    const observeNavigation = (request: Request): void => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame())
        documentRequests.push(request.url());
    };
    page.on('request', observeNavigation);
    try {
      await clickLogo(page);
      expect(documentRequests).toEqual([]);
    } finally {
      page.off('request', observeNavigation);
    }
  }
);

notFoundTest(
  'неизвестный адрес открывает 404 со ссылкой на конструктор',
  async ({ page }) => {
    const unknownAddress = '/unknown-navigation-route';
    await page.goto(unknownAddress);
    await expect(page).toHaveURL(unknownAddress);
    const notFound = new NotFoundPage(page);
    await expect(notFound.heading).toBeVisible();
    await new AppHeader(page).expectActiveSection();
    await expectLoadedImages(notFound.root);

    const { returnLink } = notFound;
    await expect(returnLink).toHaveAttribute('href', '/');
    await expectHomeInSameDocument(page, () => returnLink.click());
    await expect(notFound.heading).toHaveCount(0);
  }
);
