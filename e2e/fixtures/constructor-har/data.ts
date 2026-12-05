import { testIngredients } from '../../../src/test/fixtures/ingredients/ingredients.ts';
import { apiURL, baseURL } from '../api-addresses.ts';

import type { TIngredient } from '../../../src/types/ingredient';

const ingredientImage = '/test-ingredient.svg';

export const harUrls = {
  catalog: `${apiURL}ingredients`,
  user: `${apiURL}auth/user`,
  orders: `${apiURL}orders`,
  image: new URL(ingredientImage, baseURL).href,
};

// Различимые нутриенты и URL изображений выявляют подмену ингредиента в деталях.
// Вторая булка нужна для проверки замены уже выбранной.
export const ingredients: TIngredient[] = [
  ...testIngredients.map((item, index) => ({
    ...item,
    calories: 123 + index,
    proteins: 17 + index,
    fat: 9 + index,
    carbohydrates: 42 + index,
    image: `${item.image}?ingredient=${item._id}&size=default`,
    image_mobile: `${item.image_mobile}?ingredient=${item._id}&size=mobile`,
    image_large: `${item.image_large}?ingredient=${item._id}&size=large`,
  })),
  {
    ...testIngredients[0],
    _id: '60666c42cc7b410027a1a900',
    name: 'Тестовая булка',
    price: 50,
  },
];

export const bun = ingredients[0];
export const main = ingredients[1];
export const sauce = ingredients[4];
export const replacementBun = ingredients[ingredients.length - 1];

// Дополнительные карточки дают место для проверки прокрутки и смены активной вкладки.
const extendedIngredients = [
  ...ingredients,
  ...Array.from({ length: 12 }, (_, index) => ({
    ...main,
    _id: `main-${index}`,
    name: `Начинка ${index}`,
  })),
  ...Array.from({ length: 12 }, (_, index) => ({
    ...sauce,
    _id: `sauce-${index}`,
    name: `Соус ${index}`,
  })),
];

export const catalogs = {
  standard: { status: 200, body: { success: true, data: ingredients } },
  extended: { status: 200, body: { success: true, data: extendedIngredients } },
  // Первый ответ в сценарии ручного повтора загрузки.
  unavailable: { status: 500, body: { success: false } },
};

// HAR сопоставляет полный URL с query. Общий SVG может встречаться в нескольких полях.
export const imageUrls = [
  ...new Set(
    extendedIngredients
      .flatMap(({ image, image_mobile, image_large }) => [
        image,
        image_mobile,
        image_large,
      ])
      .map((url) => new URL(url, baseURL).href)
  ),
];

// Заданное имя позволяет проверить, что окно заказа показывает значение из API.
export const orderResponse = {
  success: true,
  name: 'Бургер из тестового ответа',
  order: { number: 424242 },
};

export const orderReplies = {
  success: { status: 200, body: orderResponse },
  httpError: { status: 500, body: { success: false } },
  // Проверяем два разных отказа при HTTP 200: признак ошибки и некорректные поля результата.
  unsuccessful: { status: 200, body: { ...orderResponse, success: false } },
  invalid: { status: 200, body: { success: true, name: '', order: { number: 0 } } },
  // Отличающиеся имя и номер подтверждают, что показан результат повторного POST.
  retry: {
    status: 200,
    body: {
      success: true,
      name: 'Повтор подтверждён сервером',
      order: { number: 565656 },
    },
  },
};

// Порядок начинки различает обычную отправку и отправку после перестановки.
export const orderBodies = {
  standard: { ingredients: [bun._id, main._id, sauce._id, bun._id] },
  reordered: { ingredients: [bun._id, sauce._id, main._id, bun._id] },
};

export type CatalogVariant = keyof typeof catalogs;
export type OrderVariant = keyof typeof orderReplies;
