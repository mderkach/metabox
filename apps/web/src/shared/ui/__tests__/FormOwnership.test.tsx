import { zodResolver } from '@hookform/resolvers/zod';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Profiler, useId, useState } from 'react';
import { Controller, FormProvider, useForm, useFormContext, useFormState } from 'react-hook-form';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { Button } from '../Button';
import { Input } from '../shadcn/input';
import { Label } from '../shadcn/label';
import { Switch } from '../shadcn/switch';
import { TokenInput } from '../TokenInput';

const FORM_ERROR = {
  TagRequired: 'tagRequired',
  DomainsRequired: 'domainsRequired',
} as const;

const RepresentativeFormSchema = z.object({
  tag: z.string().trim().min(1, FORM_ERROR.TagRequired),
  enabled: z.boolean(),
  domains: z.array(z.string()).min(1, FORM_ERROR.DomainsRequired),
});

type RepresentativeFormModel = z.infer<typeof RepresentativeFormSchema>;

const ERROR_TEXT: Readonly<Record<string, string | undefined>> = {
  [FORM_ERROR.TagRequired]: 'Enter a node name',
  [FORM_ERROR.DomainsRequired]: 'Add at least one domain',
};

function NativeTagField() {
  const id = useId();
  const errorId = useId();
  const { control, register } = useFormContext<RepresentativeFormModel>();
  const { errors } = useFormState({ control, name: 'tag', exact: true });
  const message = errors.tag?.message === undefined ? undefined : ERROR_TEXT[errors.tag.message];

  return (
    <div>
      <Label htmlFor={id}>Node name</Label>
      <Input
        id={id}
        autoComplete='off'
        aria-invalid={message !== undefined}
        aria-describedby={message === undefined ? undefined : errorId}
        {...register('tag')}
      />
      {message !== undefined && (
        <p id={errorId} role='alert'>
          {message}
        </p>
      )}
    </div>
  );
}

function ControlledEnabledField() {
  const id = useId();
  const { control } = useFormContext<RepresentativeFormModel>();

  return (
    <Controller
      control={control}
      name='enabled'
      render={({ field }) => (
        <div>
          <Label htmlFor={id}>Enable node</Label>
          <Switch
            id={id}
            ref={field.ref}
            name={field.name}
            checked={field.value}
            onBlur={field.onBlur}
            onCheckedChange={field.onChange}
          />
        </div>
      )}
    />
  );
}

function ControlledDomainsField() {
  const id = useId();
  const errorId = useId();
  const { control } = useFormContext<RepresentativeFormModel>();

  return (
    <Controller
      control={control}
      name='domains'
      render={({ field, fieldState }) => {
        const message = fieldState.error?.message === undefined ? undefined : ERROR_TEXT[fieldState.error.message];

        return (
          <div>
            <Label htmlFor={id}>Domains</Label>
            <TokenInput
              id={id}
              ref={field.ref}
              name={field.name}
              label='Domains'
              value={field.value}
              aria-invalid={message !== undefined}
              aria-describedby={message === undefined ? undefined : errorId}
              onBlur={field.onBlur}
              onValueChange={field.onChange}
            />
            {message !== undefined && (
              <p id={errorId} role='alert'>
                {message}
              </p>
            )}
          </div>
        );
      }}
    />
  );
}

const INITIAL_VALUES: RepresentativeFormModel = {
  tag: 'hk-edge',
  enabled: true,
  domains: ['example.com'],
};

const RESET_VALUES: RepresentativeFormModel = {
  tag: 'de-relay',
  enabled: false,
  domains: ['reset.example'],
};

const EXTERNAL_VALUES: RepresentativeFormModel = {
  tag: 'jp-direct',
  enabled: false,
  domains: ['external.example'],
};

function RepresentativeFormOwner({
  onNativeCommit,
  onSwitchCommit,
  onDomainsCommit,
  onSubmitted,
}: {
  onNativeCommit: () => void;
  onSwitchCommit: () => void;
  onDomainsCommit: () => void;
  onSubmitted: (values: RepresentativeFormModel) => void;
}) {
  const [externalValues, setExternalValues] = useState<RepresentativeFormModel>(INITIAL_VALUES);
  const form = useForm<RepresentativeFormModel>({
    defaultValues: INITIAL_VALUES,
    values: externalValues,
    resetOptions: { keepDirtyValues: true },
    mode: 'onChange',
    resolver: zodResolver(RepresentativeFormSchema),
  });

  return (
    <FormProvider {...form}>
      <form
        noValidate
        onSubmit={(event) => {
          void form.handleSubmit(onSubmitted)(event);
        }}
      >
        <Profiler id='native-tag' onRender={onNativeCommit}>
          <NativeTagField />
        </Profiler>
        <Profiler id='controlled-switch' onRender={onSwitchCommit}>
          <ControlledEnabledField />
        </Profiler>
        <Profiler id='controlled-domains' onRender={onDomainsCommit}>
          <ControlledDomainsField />
        </Profiler>
        <Button type='submit'>Save</Button>
        <Button
          type='button'
          onClick={() => {
            form.reset(RESET_VALUES, { keepDirtyValues: false });
          }}
        >
          Programmatic reset
        </Button>
        <Button
          type='button'
          onClick={() => {
            setExternalValues(EXTERNAL_VALUES);
          }}
        >
          Apply external revision
        </Button>
      </form>
    </FormProvider>
  );
}

function RepresentativePageBanner() {
  return <h1>Outbound editor</h1>;
}

function RepresentativePage({
  onPageCommit,
  onNativeCommit,
  onSwitchCommit,
  onDomainsCommit,
  onSubmitted,
}: {
  onPageCommit: () => void;
  onNativeCommit: () => void;
  onSwitchCommit: () => void;
  onDomainsCommit: () => void;
  onSubmitted: (values: RepresentativeFormModel) => void;
}) {
  return (
    <main>
      <Profiler id='page-banner' onRender={onPageCommit}>
        <RepresentativePageBanner />
      </Profiler>
      <RepresentativeFormOwner
        onNativeCommit={onNativeCommit}
        onSwitchCommit={onSwitchCommit}
        onDomainsCommit={onDomainsCommit}
        onSubmitted={onSubmitted}
      />
    </main>
  );
}

describe('form field ownership and isolated subscriptions', () => {
  it('validates native and controlled fields without re-rendering the page or untouched siblings', async () => {
    const user = userEvent.setup();
    const onPageCommit = vi.fn<() => void>();
    const onNativeCommit = vi.fn<() => void>();
    const onSwitchCommit = vi.fn<() => void>();
    const onDomainsCommit = vi.fn<() => void>();
    const onSubmitted = vi.fn<(values: RepresentativeFormModel) => void>();

    render(
      <RepresentativePage
        onPageCommit={onPageCommit}
        onNativeCommit={onNativeCommit}
        onSwitchCommit={onSwitchCommit}
        onDomainsCommit={onDomainsCommit}
        onSubmitted={onSubmitted}
      />
    );

    const pageBaseline = onPageCommit.mock.calls.length;
    const switchBaseline = onSwitchCommit.mock.calls.length;
    const domainsBaseline = onDomainsCommit.mock.calls.length;

    const tagInput = screen.getByRole('textbox', { name: 'Node name' });
    expect(tagInput).toHaveValue('hk-edge');

    await user.type(tagInput, '-01');
    expect(tagInput).toHaveValue('hk-edge-01');
    expect(onPageCommit).toHaveBeenCalledTimes(pageBaseline);
    expect(onSwitchCommit).toHaveBeenCalledTimes(switchBaseline);
    expect(onDomainsCommit).toHaveBeenCalledTimes(domainsBaseline);

    await user.clear(tagInput);
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a node name');
    expect(tagInput).toHaveAttribute('aria-invalid', 'true');
    expect(onPageCommit).toHaveBeenCalledTimes(pageBaseline);
    expect(onSwitchCommit).toHaveBeenCalledTimes(switchBaseline);
    expect(onDomainsCommit).toHaveBeenCalledTimes(domainsBaseline);

    await user.type(tagInput, 'sg-02');
    await vi.waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
    expect(tagInput).toHaveAttribute('aria-invalid', 'false');
    expect(onPageCommit).toHaveBeenCalledTimes(pageBaseline);
    expect(onSwitchCommit).toHaveBeenCalledTimes(switchBaseline);
    expect(onDomainsCommit).toHaveBeenCalledTimes(domainsBaseline);

    const nativeAfterTagEdit = onNativeCommit.mock.calls.length;
    const enabledSwitch = screen.getByRole('switch', { name: 'Enable node' });
    expect(enabledSwitch).toBeChecked();

    await user.click(enabledSwitch);
    expect(enabledSwitch).not.toBeChecked();
    expect(onPageCommit).toHaveBeenCalledTimes(pageBaseline);
    expect(onNativeCommit).toHaveBeenCalledTimes(nativeAfterTagEdit);
    expect(onDomainsCommit).toHaveBeenCalledTimes(domainsBaseline);

    await user.click(screen.getByRole('button', { name: /example\.com/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Add at least one domain');
    expect(onPageCommit).toHaveBeenCalledTimes(pageBaseline);
    expect(onNativeCommit).toHaveBeenCalledTimes(nativeAfterTagEdit);

    const domainsInput = screen.getByRole('textbox', { name: 'Domains' });
    await user.type(domainsInput, ' internal.lan{Enter}');
    await vi.waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => {
      expect(onSubmitted).toHaveBeenCalledWith(
        {
          tag: 'sg-02',
          enabled: false,
          domains: ['internal.lan'],
        },
        expect.anything()
      );
    });
    expect(onPageCommit).toHaveBeenCalledTimes(pageBaseline);
  });

  it('supports programmatic reset and external updates while keeping dirty edits and leaving the page idle', async () => {
    const user = userEvent.setup();
    const onPageCommit = vi.fn<() => void>();
    const onNativeCommit = vi.fn<() => void>();
    const onSwitchCommit = vi.fn<() => void>();
    const onDomainsCommit = vi.fn<() => void>();
    const onSubmitted = vi.fn<(values: RepresentativeFormModel) => void>();

    render(
      <RepresentativePage
        onPageCommit={onPageCommit}
        onNativeCommit={onNativeCommit}
        onSwitchCommit={onSwitchCommit}
        onDomainsCommit={onDomainsCommit}
        onSubmitted={onSubmitted}
      />
    );

    const pageBaseline = onPageCommit.mock.calls.length;
    const tagInput = screen.getByRole('textbox', { name: 'Node name' });
    const enabledSwitch = screen.getByRole('switch', { name: 'Enable node' });

    await user.clear(tagInput);
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a node name');

    await user.click(screen.getByRole('button', { name: 'Programmatic reset' }));
    await vi.waitFor(() => {
      expect(tagInput).toHaveValue('de-relay');
    });
    expect(enabledSwitch).not.toBeChecked();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('reset.example')).toBeInTheDocument();
    expect(onPageCommit).toHaveBeenCalledTimes(pageBaseline);

    await user.clear(tagInput);
    await user.type(tagInput, 'user-kept');

    await user.click(screen.getByRole('button', { name: 'Apply external revision' }));
    await vi.waitFor(() => {
      expect(screen.getByText('external.example')).toBeInTheDocument();
    });
    expect(tagInput).toHaveValue('user-kept');
    expect(enabledSwitch).not.toBeChecked();
    expect(onPageCommit).toHaveBeenCalledTimes(pageBaseline);
  });
});
