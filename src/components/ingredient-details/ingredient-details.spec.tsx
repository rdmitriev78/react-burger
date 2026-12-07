import { testIngredients } from '@/test/fixtures/ingredients/ingredients';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { IngredientDetails } from './ingredient-details';

afterEach(cleanup);

describe('снимок IngredientDetails', () => {
  it('сохраняет разметку изображения, названия и пищевой ценности', () => {
    const ingredient = {
      ...testIngredients[0],
      // Разные значения позволяют заметить перестановку показателей в снимке.
      calories: 420,
      proteins: 12,
      fat: 8,
      carbohydrates: 64,
    };
    const { asFragment } = render(<IngredientDetails ingredient={ingredient} />);

    // Снимок DOM хранится в соседнем __snapshots__, отдельно от сценария теста.
    expect(asFragment()).toMatchSnapshot();
  });
});
