import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ProxyCompactNodeName } from '../ui/ProxyCompactNodeName';
import { ProxyGroupBehavior } from '../ui/ProxyGroupBehavior';
import { ProxyNormHeading } from '../ui/ProxyNormHeading';

describe('ProxyNormHeading', () => {
  it('keeps the norm heading and help button on one line with automatic default noted', () => {
    render(<ProxyNormHeading />);

    const heading = screen.getByText(
      (_content, element) =>
        element?.classList.contains('whitespace-nowrap') === true && /Норма, мс · авто/.test(element.textContent)
    );
    expect(heading).toHaveClass('whitespace-nowrap');
    expect(screen.getByRole('button', { name: 'Как считается норма' })).toBeInTheDocument();
  });
});

describe('ProxyCompactNodeName', () => {
  it('truncates long tags to one line with unconditional title', () => {
    const longTag = 'sub-frankfurt-all-in/ALL-IN.vless-xhttp-BPI.Frankfurt';
    render(<ProxyCompactNodeName tag={longTag} label='Франкфурт' selected={false} />);

    const tagNode = screen.getByText(longTag);
    const labelNode = screen.getByText('Франкфурт');
    expect(tagNode).toHaveClass('truncate');
    expect(tagNode).toHaveAttribute('title', longTag);
    expect(labelNode).toHaveClass('shrink-0', 'truncate');
    expect(labelNode).toHaveAttribute('title', 'Франкфурт');
  });
});

describe('ProxyGroupBehavior', () => {
  it('localizes raw Go duration intervals', () => {
    render(
      <ProxyGroupBehavior
        behaviorType='URLTest'
        runtimeType='URLTest'
        differsFromRuntime={false}
        interval='1m'
        tolerance={50}
      />
    );

    expect(screen.getByText(/проверка раз в 1 мин/)).toBeInTheDocument();
  });
});
