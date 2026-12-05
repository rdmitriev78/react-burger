import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import ErrorBoundary from './error-boundary';

afterEach(cleanup);

describe('ErrorBoundary', () => {
  it('показывает дочерний компонент при успешном рендере', () => {
    render(
      <ErrorBoundary>
        <h1>Соберите бургер</h1>
      </ErrorBoundary>
    );

    expect(screen.getByRole('heading', { name: 'Соберите бургер' })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('показывает сообщение и кнопку перезагрузки при исключении в дочернем компоненте', () => {
    const renderError = new Error('Сбой рендера в тесте');
    const ThrowOnRender = (): never => {
      throw renderError;
    };
    const logError = console.error;
    const consoleError = vi.spyOn(console, 'error').mockImplementation((...args) => {
      if (!args.includes(renderError)) logError(...args);
    });

    try {
      render(
        <ErrorBoundary>
          <ThrowOnRender />
        </ErrorBoundary>
      );

      expect(
        screen.getByRole('heading', { name: 'Что-то пошло не так :(' })
      ).toBeVisible();
      expect(screen.getByRole('alert')).toHaveTextContent(
        'В приложении произошла ошибка. Пожалуйста, перезагрузите страницу.'
      );
      expect(
        screen.getByRole('button', { name: 'Перезагрузить страницу' })
      ).toBeEnabled();
    } finally {
      consoleError.mockRestore();
    }
  });
});
