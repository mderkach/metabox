import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { ConfigFieldHelp } from '../ConfigFieldHelp';

describe('ConfigFieldHelp', () => {
  it('omits the replacement action outside an entry editor context', async () => {
    const user = userEvent.setup();

    render(
      <ConfigFieldHelp
        label='Выход для скачивания'
        fieldKey='download_detour'
        description='Устаревшее поле.'
        descriptionLanguage='ru'
        replacement='http_client'
        replacementTarget={{
          path: 'http_client',
          sourcePath: 'download_detour',
          key: 'http_client',
          label: 'HTTP-клиент',
          actionLabel: 'Открыть настройки HTTP-клиента',
        }}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Справка о поле «Выход для скачивания»' }));

    expect(await screen.findByText('http_client')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Открыть настройки HTTP-клиента' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
