// @vitest-environment node
import { testIngredients } from '@/test/fixtures/ingredients/ingredients';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { burgerApi } from '@services/api/burger-api';
import { createTestStore } from '@services/store-test-utils';

import {
  selectIngredientById,
  selectIngredients,
  selectIngredientsByType,
} from './ingredients-selectors';

describe('селекторы каталога ингредиентов', () => {
  let app: ReturnType<typeof createTestStore>;
  const [bun, main, anotherMain, , sauce] = testIngredients;
  const catalog = [main, sauce, bun, anotherMain];

  beforeEach(() => {
    app = createTestStore();
  });
  afterEach(() => {
    app.dispatch(burgerApi.util.resetApiState());
  });

  it('возвращает undefined и три пустые группы до получения каталога', () => {
    const state = app.getState();
    expect(selectIngredients(state)).toBeUndefined();
    expect(selectIngredientById(state, bun._id)).toBeUndefined();
    expect(selectIngredientsByType(state)).toEqual({ bun: [], main: [], sauce: [] });
  });

  it('обрабатывает пустые данные непосредственно на границе селектора', async () => {
    // Endpoint отклоняет пустой HTTP-каталог; здесь проверяется только чтение кеша.
    await app.dispatch(burgerApi.util.upsertQueryData('getIngredients', undefined, []));
    const state = app.getState();
    expect(selectIngredients(state)).toEqual([]);
    expect(selectIngredientById(state, bun._id)).toBeUndefined();
    expect(selectIngredientsByType(state)).toEqual({ bun: [], main: [], sauce: [] });
  });

  it('возвращает каталог и ищет ингредиент по ID', async () => {
    await app.dispatch(
      burgerApi.util.upsertQueryData('getIngredients', undefined, catalog)
    );
    const state = app.getState();
    expect(selectIngredients(state)).toEqual(catalog);
    expect(selectIngredientById(state, main._id)).toBe(selectIngredients(state)?.[0]);
    expect(selectIngredientById(state, bun._id)).toBe(selectIngredients(state)?.[2]);
    expect(selectIngredientById(state, 'missing')).toBeUndefined();
    expect(selectIngredientById(state, undefined)).toBeUndefined();
  });

  it('группирует по типам с сохранением относительного порядка', async () => {
    await app.dispatch(
      burgerApi.util.upsertQueryData('getIngredients', undefined, catalog)
    );
    expect(selectIngredientsByType(app.getState())).toEqual({
      bun: [bun],
      main: [main, anotherMain],
      sauce: [sauce],
    });
  });

  it('обновляет поиск и группы после замены каталога', async () => {
    await app.dispatch(
      burgerApi.util.upsertQueryData('getIngredients', undefined, catalog)
    );
    const before = selectIngredientsByType(app.getState());
    const updated = { ...anotherMain, name: 'Новое название', price: 123 };
    await app.dispatch(
      burgerApi.util.upsertQueryData('getIngredients', undefined, [updated])
    );
    const state = app.getState();
    expect(selectIngredients(state)).toEqual([updated]);
    expect(selectIngredientById(state, anotherMain._id)).toEqual(updated);
    expect(selectIngredientById(state, main._id)).toBeUndefined();
    expect(selectIngredientsByType(state)).toEqual({
      bun: [],
      main: [updated],
      sauce: [],
    });
    expect(selectIngredientsByType(state)).not.toBe(before);
  });
});
