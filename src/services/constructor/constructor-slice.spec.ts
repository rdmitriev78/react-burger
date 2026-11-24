// @vitest-environment node
import { testIngredients } from '@/test/fixtures/ingredients/ingredients';
import { describe, expect, it } from 'vitest';

import {
  orderSubmissionFailed,
  orderSubmissionStopped,
  orderSubmissionSucceeded,
  startOrderSubmission,
} from '@services/order/order-slice';

import {
  addIngredient,
  constructorSlice,
  moveIngredient,
  removeIngredient,
  resetConstructor,
  setBun,
} from './constructor-slice';

import type { TBunIngredient, TFillingIngredient } from '@app-types/ingredient';

const bun: TBunIngredient = { ...testIngredients[0], type: 'bun' };
const main: TFillingIngredient = { ...testIngredients[1], type: 'main' };
const sauce: TFillingIngredient = { ...testIngredients[4], type: 'sauce' };
type TState = ReturnType<typeof constructorSlice.reducer>;

const createFilledState = (): TState => ({
  bun,
  ingredients: [
    { id: 'first', ingredient: main },
    { id: 'second', ingredient: sauce },
    { id: 'third', ingredient: main },
  ],
});

describe('constructor reducer', () => {
  it('возвращает пустой состав при инициализации', () => {
    expect(constructorSlice.reducer(undefined, { type: 'test/unknown' })).toEqual({
      bun: null,
      ingredients: [],
    });
  });

  it('сохраняет заполненное состояние и ссылку для неизвестного действия', () => {
    const state = createFilledState();
    expect(constructorSlice.reducer(state, { type: 'test/unknown' })).toBe(state);
  });

  it('setBun выбирает булку и заменяет её, сохраняя начинки', () => {
    const state = { ...createFilledState(), bun: null };
    const before = structuredClone(state);
    const selected = constructorSlice.reducer(state, setBun(bun));
    expect(selected).toEqual({ ...before, bun });
    const replacement: TBunIngredient = { ...bun, _id: 'another-bun', price: 50 };
    expect(constructorSlice.reducer(selected, setBun(replacement))).toEqual({
      ...before,
      bun: replacement,
    });
    expect(state).toEqual(before);
    expect(selected).toEqual({ ...before, bun });
  });

  it.each([main, sauce])(
    'addIngredient добавляет $type в конец состава',
    (ingredient) => {
      const state = createFilledState();
      const before = structuredClone(state);
      const action = addIngredient(ingredient);
      expect(action.payload.id).toEqual(expect.any(String));
      expect(action.payload.id.length).toBeGreaterThan(0);
      expect(action.payload.ingredient).toEqual(ingredient);
      expect(constructorSlice.reducer(state, action)).toEqual({
        ...before,
        ingredients: [...before.ingredients, action.payload],
      });
      expect(state).toEqual(before);
    }
  );

  it('повторные ингредиенты получают разные id и удаляются по id экземпляра', () => {
    const first = addIngredient(main);
    const second = addIngredient(main);
    expect(first.payload.id).not.toBe(second.payload.id);
    let state = constructorSlice.reducer(undefined, first);
    state = constructorSlice.reducer(state, second);
    expect(state).toEqual({ bun: null, ingredients: [first.payload, second.payload] });
    const before = structuredClone(state);
    expect(constructorSlice.reducer(state, removeIngredient(first.payload.id))).toEqual({
      bun: null,
      ingredients: [second.payload],
    });
    expect(state).toEqual(before);
  });

  it('removeIngredient сохраняет булку и порядок оставшихся ингредиентов', () => {
    const state = createFilledState();
    const before = structuredClone(state);
    expect(constructorSlice.reducer(state, removeIngredient('second'))).toEqual({
      bun,
      ingredients: [before.ingredients[0], before.ingredients[2]],
    });
    expect(state).toEqual(before);
  });

  it('removeIngredient с неизвестным id сохраняет состав', () => {
    const state = createFilledState();
    const before = structuredClone(state);
    expect(constructorSlice.reducer(state, removeIngredient('missing'))).toEqual(before);
    expect(state).toEqual(before);
  });

  it.each([
    ['first', 'third', [1, 2, 0]],
    ['third', 'first', [2, 0, 1]],
  ] as const)(
    'moveIngredient перемещает %s на место %s',
    (draggedId, targetId, order) => {
      const state = createFilledState();
      const before = structuredClone(state);
      expect(
        constructorSlice.reducer(state, moveIngredient({ draggedId, targetId }))
      ).toEqual({
        bun,
        ingredients: order.map((index) => before.ingredients[index]),
      });
      expect(state).toEqual(before);
    }
  );

  it.each([
    ['first', 'first'],
    ['missing', 'second'],
    ['second', 'missing'],
  ])('moveIngredient сохраняет состояние при id %s / %s', (draggedId, targetId) => {
    const state = createFilledState();
    expect(
      constructorSlice.reducer(state, moveIngredient({ draggedId, targetId }))
    ).toBe(state);
  });

  it('moveIngredient не меняет пустой состав', () => {
    const state: TState = { bun: null, ingredients: [] };
    expect(
      constructorSlice.reducer(
        state,
        moveIngredient({ draggedId: 'first', targetId: 'second' })
      )
    ).toBe(state);
  });

  it.each([
    resetConstructor(),
    orderSubmissionSucceeded({ orderNumber: 123, name: 'Бургер' }),
  ])('%j очищает булку и все начинки', (action) => {
    const state = createFilledState();
    const before = structuredClone(state);
    expect(constructorSlice.reducer(state, action)).toEqual({
      bun: null,
      ingredients: [],
    });
    expect(state).toEqual(before);
  });

  it.each([
    startOrderSubmission(),
    orderSubmissionFailed('Нет сети'),
    orderSubmissionStopped(),
  ])('%j сохраняет состав до подтверждённого успеха', (action) => {
    const state = createFilledState();
    expect(constructorSlice.reducer(state, action)).toBe(state);
  });
});
