import { RuleTester } from 'oxlint/plugins-dev';
import { describe, it } from 'vitest';

import plugin from './projectRules.js';

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

function sample(code) {
  return { filename: 'src/features/Rule/RuleEdit/ui/Sample.tsx', code };
}

function rejected(code, message) {
  return { ...sample(code), errors: [{ message }] };
}

tester.run('named-effect', plugin.rules['named-effect'], {
  valid: [
    sample('useEffect(function syncForm() { return function stopSync() {}; }, []);'),
    sample('useLayoutEffect(syncFocus, []);'),
  ],
  invalid: [
    rejected('useEffect(() => {}, []);', /effect callback is named/),
    rejected('useEffect(function syncForm() { return () => {}; }, []);', /effect cleanup is named/),
  ],
});

tester.run('no-query-destructuring', plugin.rules['no-query-destructuring'], {
  valid: [sample('const query = useQuery(options);')],
  invalid: [rejected('const { data } = useQuery(options);', /Do not destructure the query return/)],
});

tester.run('scoped-form-subscriptions', plugin.rules['scoped-form-subscriptions'], {
  valid: [
    sample("import { useWatch } from 'react-hook-form'; const tag = useWatch({ control, name: 'tag' });"),
    sample("import { useWatch } from 'react-hook-form'; const [a, b] = useWatch({ control, name: ['a', 'b'] });"),
    sample(
      "import { useFormContext, useFormState } from 'react-hook-form'; const { control } = useFormContext(); const { errors } = useFormState({ control, name: 'tag', exact: true });"
    ),
    sample(
      "import { useFormState } from 'react-hook-form'; const { isSubmitting, isDirty } = useFormState({ control });"
    ),
    sample(
      "import { useForm } from 'react-hook-form'; const form = useForm(); useEffect(function syncDraft() { const sub = form.watch(function onEdit(_values, info) { return info; }); return function stop() { sub.unsubscribe(); }; }, [form]);"
    ),
    sample('const watcher = store.watch();'),
  ],
  invalid: [
    rejected("import { useWatch } from 'react-hook-form'; const all = useWatch();", /Scope `useWatch`/),
    rejected("import { useWatch } from 'react-hook-form'; const all = useWatch({ control });", /Scope `useWatch`/),
    rejected(
      "import { useWatch } from 'react-hook-form'; const all = useWatch({ control, name: undefined });",
      /Scope `useWatch`/
    ),
    rejected("import { useFormContext } from 'react-hook-form'; const { watch } = useFormContext();", /Use `useWatch/),
    rejected("import { useForm } from 'react-hook-form'; const { watch } = useForm();", /Use `useWatch/),
    rejected(
      "import { useForm } from 'react-hook-form'; const form = useForm(); const tag = form.watch('tag');",
      /Use `useWatch/
    ),
    rejected(
      "import { useForm } from 'react-hook-form'; const form = useForm(); const all = form.watch();",
      /Use `useWatch/
    ),
    rejected(
      "import { useFormContext } from 'react-hook-form'; const { formState } = useFormContext();",
      /Do not read `formState` from `useFormContext\(\)`/
    ),
    rejected(
      "import { useFormContext } from 'react-hook-form'; const errors = useFormContext().formState.errors;",
      /Do not read `formState` from `useFormContext\(\)`/
    ),
    rejected(
      "import { useFormContext } from 'react-hook-form'; const context = useFormContext(); const errors = context.formState.errors;",
      /Do not read `formState` from `useFormContext\(\)`/
    ),
    rejected(
      "import { useFormContext } from 'react-hook-form'; const context = useFormContext(); const { formState } = context;",
      /Do not read `formState` from `useFormContext\(\)`/
    ),
    rejected(
      "import { useFormState } from 'react-hook-form'; const { errors } = useFormState({ control });",
      /Scope `useFormState` with `name`/
    ),
    rejected(
      "import { useFormState } from 'react-hook-form'; const { dirtyFields } = useFormState();",
      /Scope `useFormState` with `name`/
    ),
    rejected(
      "import { useFormState } from 'react-hook-form'; const state = useFormState({ control }); const touched = state.touchedFields;",
      /Scope `useFormState` with `name`/
    ),
    rejected(
      "import { useFormState } from 'react-hook-form'; const errors = useFormState({ control }).errors;",
      /Scope `useFormState` with `name`/
    ),
  ],
});

tester.run('no-duplicate-form-field-state', plugin.rules['no-duplicate-form-field-state'], {
  valid: [
    sample('const [open, setOpen] = useState(false);'),
    sample("const [query, setQuery] = useState('');"),
    sample(
      "import { useForm } from 'react-hook-form'; const [revealed, setRevealed] = useState(false); const form = useForm(); const el = <Input {...form.register('tag')} />;"
    ),
    sample(
      "import { useForm } from 'react-hook-form'; const form = useForm(); const el = <input type='radio' value='5m' {...form.register('interval')} />;"
    ),
    sample(
      "import { useForm } from 'react-hook-form'; const form = useForm(); const [open, setOpen] = useState(() => isFilledGroup(form.getValues('tls')));"
    ),
    sample(
      "import { useSearch } from '@tanstack/react-router'; const search = useSearch({ strict: false }); const el = <SearchInput defaultValue={search.q ?? ''} />;"
    ),
    sample(
      "import { useForm } from 'react-hook-form'; const form = useForm(); useEffect(function applyQueryDefault() { form.setValue('device', queryDevice); }, [form, queryDevice]);"
    ),
  ],
  invalid: [
    rejected(
      "import { useForm } from 'react-hook-form'; const form = useForm(); const [tag, setTag] = useState(form.getValues('tag'));",
      /Keep form field values in React Hook Form/
    ),
    rejected(
      "import { useForm } from 'react-hook-form'; const form = useForm(); const [tag, setTag] = useState(() => form.getValues('tag'));",
      /Keep form field values in React Hook Form/
    ),
    rejected(
      "import { useWatch } from 'react-hook-form'; const watched = 'a'; const [tag, setTag] = useState(useWatch({ control, name: 'tag' }));",
      /Keep form field values in React Hook Form/
    ),
    rejected(
      "import { useSearch } from '@tanstack/react-router'; const search = useSearch({ strict: false }); const [q, setQ] = useState(search.q ?? '');",
      /Keep committed URL filter values in router search params/
    ),
    rejected(
      "import { useSearch } from '@tanstack/react-router'; const { q } = useSearch({ strict: false }); const [text, setText] = useState(q);",
      /Keep committed URL filter values in router search params/
    ),
    rejected(
      "import { useForm } from 'react-hook-form'; const [tag, setTag] = useState(''); const form = useForm(); const el = <Input value={tag} {...form.register('tag')} />;",
      /Do not mix controlled `value`\/`checked` props with `register\(\)`/
    ),
    rejected(
      "import { useForm } from 'react-hook-form'; const [enabled, setEnabled] = useState(false); const form = useForm(); const el = <input type='checkbox' checked={enabled} {...form.register('enabled')} />;",
      /Do not mix controlled `value`\/`checked` props with `register\(\)`/
    ),
    rejected(
      "import { useForm } from 'react-hook-form'; const [tag, setTag] = useState(''); const form = useForm(); useEffect(function mirrorTag() { form.setValue('tag', tag); }, [form, tag]);",
      /Do not mirror React `useState` into React Hook Form/
    ),
  ],
});
