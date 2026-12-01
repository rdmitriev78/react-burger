import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ErrorView } from './error-view';

const texts = {
  title: 'Не удалось загрузить ингредиенты',
  message: 'Попробуйте повторить запрос.',
  buttonText: 'Повторить',
};

afterEach(cleanup);

describe('ErrorView', () => {
  it('сохраняет разметку ошибки и кнопки', () => {
    const { asFragment } = render(<ErrorView {...texts} onButtonClick={vi.fn()} />);

    expect(asFragment()).toMatchSnapshot();
  });

  it('вызывает обработчик один раз после пользовательского клика', async () => {
    const user = userEvent.setup();
    const onButtonClick = vi.fn();
    render(<ErrorView {...texts} onButtonClick={onButtonClick} />);

    expect(onButtonClick).not.toHaveBeenCalled();

    // Снимок не проверяет обработчик: взаимодействие проверяем отдельно.
    await user.click(screen.getByRole('button', { name: texts.buttonText }));

    expect(onButtonClick).toHaveBeenCalledTimes(1);
  });
});
