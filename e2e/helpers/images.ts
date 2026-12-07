import { expect } from '@playwright/test';

import type { Locator, Page } from '@playwright/test';

export const expectImagesLoaded = async (images: Locator): Promise<void> => {
  await expect
    .poll(() =>
      images.evaluateAll(
        (elements) =>
          elements.length > 0 &&
          elements.every(
            (image) =>
              image instanceof HTMLImageElement &&
              image.complete &&
              image.naturalWidth > 0
          )
      )
    )
    .toBe(true);
};

export const expectVisibleImagesLoaded = (page: Page): Promise<void> =>
  expectImagesLoaded(page.locator('img[alt]').filter({ visible: true }));
