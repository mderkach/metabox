// oxlint plugin (jsPlugins, alpha) with project rules that are absent from the ready-made
// sets. FSD boundaries live separately — tools/fsdBoundaries.js.
const QUERY_HOOKS = new Set(['useQuery', 'useSuspenseQuery', 'useInfiniteQuery']);
const EFFECT_HOOKS = new Set(['useEffect', 'useLayoutEffect', 'useInsertionEffect']);
const RHF_FORM_HOOKS = new Set(['useForm', 'useFormContext']);
const RHF_VALUE_READERS = new Set(['useWatch', 'watch', 'getValues']);
const FIELD_SCOPED_FORM_STATE_KEYS = new Set(['errors', 'dirtyFields', 'touchedFields', 'validatingFields']);

const FUNCTION_TYPES = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const NON_CALLBACK_WATCH_ARGS = new Set(['Literal', 'TemplateLiteral', 'ArrayExpression', 'ObjectExpression']);

function calleeName(node) {
  if (!node) return null;
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'MemberExpression' && node.property.type === 'Identifier') return node.property.name;

  return null;
}

function propertyName(property) {
  if (property?.type !== 'Property') return null;
  if (property.key.type === 'Identifier') return property.key.name;
  if (property.key.type === 'Literal' && typeof property.key.value === 'string') return property.key.value;

  return null;
}

function hasWatchNameOption(options) {
  if (options?.type !== 'ObjectExpression') return false;

  return options.properties.some((property) => {
    if (property.type === 'SpreadElement') return true;
    if (propertyName(property) !== 'name') return false;

    return !(property.value.type === 'Identifier' && property.value.name === 'undefined');
  });
}

function isInsideEffectCallback(node) {
  let current = node.parent;

  while (current) {
    if (
      current.type === 'CallExpression' &&
      EFFECT_HOOKS.has(calleeName(current.callee)) &&
      current.arguments[0] !== undefined
    ) {
      return true;
    }
    current = current.parent;
  }

  return false;
}

function unwrapInitializer(node) {
  if (!node) return null;
  if (node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression') {
    if (node.body.type !== 'BlockStatement') return node.body;
    const [first] = node.body.body;

    return first?.type === 'ReturnStatement' ? first.argument : null;
  }

  return node;
}

function isDirectRhfValueRead(node) {
  if (!node || typeof node !== 'object' || typeof node.type !== 'string') return false;
  if (node.type === 'CallExpression') {
    return RHF_VALUE_READERS.has(calleeName(node.callee));
  }
  if (node.type === 'ChainExpression') {
    return isDirectRhfValueRead(node.expression);
  }
  if (node.type === 'LogicalExpression' && (node.operator === '??' || node.operator === '||')) {
    return isDirectRhfValueRead(node.left);
  }

  return false;
}

function isCheckableInput(attributes) {
  for (const attribute of attributes) {
    if (
      attribute.type === 'JSXAttribute' &&
      attribute.name.type === 'JSXIdentifier' &&
      attribute.name.name === 'type' &&
      attribute.value?.type === 'Literal' &&
      (attribute.value.value === 'radio' || attribute.value.value === 'checkbox')
    ) {
      return true;
    }
  }

  return false;
}

/** @returns {boolean} */
function readsSearchBinding(node, searchObjects, searchFields) {
  if (!node) return false;
  if (node.type === 'Identifier') return searchFields.has(node.name);
  if (node.type === 'MemberExpression' && node.object.type === 'Identifier') {
    return searchObjects.has(node.object.name);
  }
  if (node.type === 'ChainExpression') {
    return readsSearchBinding(node.expression, searchObjects, searchFields);
  }
  if (node.type === 'LogicalExpression' || node.type === 'BinaryExpression') {
    if (readsSearchBinding(node.left, searchObjects, searchFields)) return true;

    return readsSearchBinding(node.right, searchObjects, searchFields);
  }

  return false;
}

function isNamedFunction(node) {
  if (!node) return true;
  if (node.type === 'Identifier' || node.type === 'MemberExpression') return true;

  return node.type === 'FunctionExpression' && Boolean(node.id);
}

/**
 * The `return` of the function itself, without returns of functions nested in it: cleanup has its own
 * rule, and a callback passed further inside has nothing to do with the effect.
 */
function ownReturns(node, found = []) {
  if (Array.isArray(node)) {
    for (const item of node) ownReturns(item, found);

    return found;
  }

  // Only AST nodes: they have a `type`. Other fields are positions, a reference to
  // the parent and service data; walking them means looping on `parent`.
  if (!node || typeof node !== 'object' || typeof node.type !== 'string') return found;
  if (FUNCTION_TYPES.has(node.type)) return found;
  if (node.type === 'ReturnStatement') found.push(node);

  for (const key of Object.keys(node)) {
    if (key !== 'parent') ownReturns(node[key], found);
  }

  return found;
}

export default {
  meta: { name: 'project', version: '1.0.0' },
  rules: {
    // An effect outlives the call: it lands in the error stack, in the React profiler and
    // in the debugger. An anonymous arrow is called there by the component name, so
    // on a screen with three effects it is unclear which one fired.
    'named-effect': {
      meta: { type: 'problem', schema: [] },
      create(context) {
        return {
          CallExpression(node) {
            if (!EFFECT_HOOKS.has(calleeName(node.callee))) return;

            const [callback] = node.arguments;
            if (!callback) return;

            if (!isNamedFunction(callback)) {
              context.report({
                node: callback,
                message:
                  'The effect callback is named: `useEffect(function syncStreams() {…})` or a function reference.',
              });

              return;
            }

            for (const statement of ownReturns(callback.body)) {
              if (isNamedFunction(statement.argument)) continue;

              context.report({
                node: statement.argument,
                message: 'The effect cleanup is named: `return function closeStream() {…}` or a function reference.',
              });
            }
          },
        };
      },
    },

    // Query.md: the useQuery return is not destructured — the object is needed whole further
    // down the code. The ready query/no-rest-destructuring catches only `...rest`.
    'no-query-destructuring': {
      meta: { type: 'problem', schema: [] },
      create(context) {
        return {
          VariableDeclarator(node) {
            if (node.id?.type !== 'ObjectPattern') return;
            if (node.init?.type !== 'CallExpression') return;
            if (!QUERY_HOOKS.has(calleeName(node.init.callee))) return;

            context.report({
              node: node.id,
              message: 'Do not destructure the query return: the query object is needed whole further on.',
            });
          },
        };
      },
    },

    // Root `watch()` and `useFormContext().formState` subscribe the owning `useForm` hook,
    // waking the whole form subtree on unrelated keystrokes.
    'scoped-form-subscriptions': {
      meta: { type: 'problem', schema: [] },
      create(context) {
        let usesRhf = false;
        const formContextObjects = new Set();
        const unscopedFormStateObjects = new Set();

        return {
          ImportDeclaration(node) {
            if (node.source.value === 'react-hook-form') {
              usesRhf = true;
            }
          },

          VariableDeclarator(node) {
            if (!usesRhf) return;

            if (node.id?.type === 'Identifier' && node.init?.type === 'CallExpression') {
              const hook = calleeName(node.init.callee);
              if (hook === 'useFormContext') {
                formContextObjects.add(node.id.name);
              } else if (hook === 'useFormState' && !hasWatchNameOption(node.init.arguments[0])) {
                unscopedFormStateObjects.add(node.id.name);
              }

              return;
            }

            if (node.id?.type !== 'ObjectPattern') return;

            if (node.init?.type === 'Identifier' && formContextObjects.has(node.init.name)) {
              for (const property of node.id.properties) {
                const key = propertyName(property);
                if (key === 'watch') {
                  context.report({
                    node: property,
                    message:
                      'Use `useWatch({ control, name })` for render subscriptions, or `form.watch(callback)` inside an effect.',
                  });
                } else if (key === 'formState') {
                  context.report({
                    node: property,
                    message:
                      'Do not read `formState` from `useFormContext()`: subscribe locally with `useFormState({ control, name })`.',
                  });
                }
              }

              return;
            }

            if (node.init?.type === 'Identifier' && unscopedFormStateObjects.has(node.init.name)) {
              for (const property of node.id.properties) {
                const key = propertyName(property);
                if (key !== null && FIELD_SCOPED_FORM_STATE_KEYS.has(key)) {
                  context.report({
                    node: property,
                    message:
                      'Scope `useFormState` with `name` when subscribing to `errors`, `dirtyFields`, `touchedFields`, or `validatingFields`.',
                  });
                }
              }

              return;
            }

            if (node.init?.type !== 'CallExpression') return;
            const hook = calleeName(node.init.callee);

            if (hook === 'useFormState' && !hasWatchNameOption(node.init.arguments[0])) {
              for (const property of node.id.properties) {
                const key = propertyName(property);
                if (key !== null && FIELD_SCOPED_FORM_STATE_KEYS.has(key)) {
                  context.report({
                    node: property,
                    message:
                      'Scope `useFormState` with `name` when subscribing to `errors`, `dirtyFields`, `touchedFields`, or `validatingFields`.',
                  });
                }
              }

              return;
            }

            if (!RHF_FORM_HOOKS.has(hook)) return;

            for (const property of node.id.properties) {
              const key = propertyName(property);
              if (key === 'watch') {
                context.report({
                  node: property,
                  message:
                    'Use `useWatch({ control, name })` for render subscriptions, or `form.watch(callback)` inside an effect.',
                });
              } else if (hook === 'useFormContext' && key === 'formState') {
                context.report({
                  node: property,
                  message:
                    'Do not read `formState` from `useFormContext()`: subscribe locally with `useFormState({ control, name })`.',
                });
              }
            }
          },

          MemberExpression(node) {
            if (!usesRhf || node.property.type !== 'Identifier') return;

            const isFormContextObject =
              (node.object.type === 'CallExpression' && calleeName(node.object.callee) === 'useFormContext') ||
              (node.object.type === 'Identifier' && formContextObjects.has(node.object.name));

            if (isFormContextObject && node.property.name === 'formState') {
              context.report({
                node: node.property,
                message:
                  'Do not read `formState` from `useFormContext()`: subscribe locally with `useFormState({ control, name })`.',
              });

              return;
            }

            const isUnscopedFormStateObject =
              (node.object.type === 'CallExpression' &&
                calleeName(node.object.callee) === 'useFormState' &&
                !hasWatchNameOption(node.object.arguments[0])) ||
              (node.object.type === 'Identifier' && unscopedFormStateObjects.has(node.object.name));

            if (isUnscopedFormStateObject && FIELD_SCOPED_FORM_STATE_KEYS.has(node.property.name)) {
              context.report({
                node: node.property,
                message:
                  'Scope `useFormState` with `name` when subscribing to `errors`, `dirtyFields`, `touchedFields`, or `validatingFields`.',
              });
            }
          },

          CallExpression(node) {
            if (!usesRhf) return;
            const name = calleeName(node.callee);

            if (name === 'useWatch') {
              if (!hasWatchNameOption(node.arguments[0])) {
                context.report({
                  node,
                  message: 'Scope `useWatch` to explicit field name(s): `useWatch({ control, name })`.',
                });
              }

              return;
            }

            if (name !== 'watch') return;

            const [first] = node.arguments;
            const isCallbackSubscription =
              first !== undefined && !NON_CALLBACK_WATCH_ARGS.has(first.type) && isInsideEffectCallback(node);

            if (!isCallbackSubscription) {
              context.report({
                node,
                message:
                  'Use `useWatch({ control, name })` for render subscriptions, or `form.watch(callback)` inside an effect.',
              });
            }
          },
        };
      },
    },

    // Mirroring form or URL filter values into `useState`, or mixing `value`/`checked` with
    // `register()`, creates a second owner that desynchronizes on reset and external updates.
    'no-duplicate-form-field-state': {
      meta: { type: 'problem', schema: [] },
      create(context) {
        let usesRhf = false;
        const stateValues = new Set();
        const searchObjects = new Set();
        const searchFields = new Set();

        return {
          ImportDeclaration(node) {
            if (node.source.value === 'react-hook-form') {
              usesRhf = true;
            }
          },

          VariableDeclarator(node) {
            if (node.init?.type === 'CallExpression' && calleeName(node.init.callee) === 'useSearch') {
              if (node.id.type === 'Identifier') {
                searchObjects.add(node.id.name);
              } else if (node.id.type === 'ObjectPattern') {
                for (const property of node.id.properties) {
                  if (property.type === 'Property' && property.value.type === 'Identifier') {
                    searchFields.add(property.value.name);
                  }
                }
              }

              return;
            }

            if (node.init?.type !== 'CallExpression' || calleeName(node.init.callee) !== 'useState') return;

            if (node.id.type === 'ArrayPattern' && node.id.elements[0]?.type === 'Identifier') {
              stateValues.add(node.id.elements[0].name);
            }

            const initial = unwrapInitializer(node.init.arguments[0]);
            if (!initial) return;

            if (usesRhf && isDirectRhfValueRead(initial)) {
              context.report({
                node: node.init,
                message: 'Keep form field values in React Hook Form; do not copy them into `useState`.',
              });

              return;
            }

            if (readsSearchBinding(initial, searchObjects, searchFields)) {
              context.report({
                node: node.init,
                message:
                  'Keep committed URL filter values in router search params; do not duplicate them in `useState`.',
              });
            }
          },

          JSXOpeningElement(node) {
            if (!usesRhf) return;

            const checkable = isCheckableInput(node.attributes);
            let registerSpread = null;
            let controlledAttr = null;

            for (const attribute of node.attributes) {
              if (
                attribute.type === 'JSXSpreadAttribute' &&
                attribute.argument.type === 'CallExpression' &&
                calleeName(attribute.argument.callee) === 'register'
              ) {
                registerSpread = attribute;
              } else if (
                attribute.type === 'JSXAttribute' &&
                attribute.name.type === 'JSXIdentifier' &&
                (attribute.name.name === 'checked' || (!checkable && attribute.name.name === 'value'))
              ) {
                controlledAttr = attribute;
              }
            }

            if (registerSpread !== null && controlledAttr !== null) {
              context.report({
                node: controlledAttr,
                message:
                  'Do not mix controlled `value`/`checked` props with `register()`: keep one owner for the field.',
              });
            }
          },

          CallExpression(node) {
            if (!usesRhf || calleeName(node.callee) !== 'setValue') return;
            if (!isInsideEffectCallback(node)) return;

            const valueArg = node.arguments[1];
            if (valueArg?.type === 'Identifier' && stateValues.has(valueArg.name)) {
              context.report({
                node,
                message:
                  'Do not mirror React `useState` into React Hook Form via `setValue()` in an effect; let the form own the field.',
              });
            }
          },
        };
      },
    },
  },
};
