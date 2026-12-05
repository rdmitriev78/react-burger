import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ErrorModal } from './error-modal';

afterEach(cleanup);

describe('ErrorModal', () => {
  it('показывает ошибку и вызывает onClose один раз по кнопке внутри сообщения', async () => {
    document.body.innerHTML = '<div id="root"></div><div id="modal-root"></div>';
    const user = userEvent.setup();
    const onClose = vi.fn();
    const title = 'Ингредиент не найден';
    const message = 'Проверьте ссылку или выберите другой ингредиент.';
    const buttonText = 'Закрыть';

    render(
      <ErrorModal
        title={title}
        message={message}
        buttonText={buttonText}
        onClose={onClose}
      />
    );

    const dialog = within(screen.getByRole('dialog', { name: title }));
    expect(dialog.getByRole('heading', { name: title })).toBeVisible();
    expect(dialog.getByText(message)).toBeVisible();
    expect(onClose).not.toHaveBeenCalled();

    await user.click(dialog.getByRole('button', { name: buttonText }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
