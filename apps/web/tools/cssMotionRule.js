import valueParser from 'postcss-value-parser';
import stylelint from 'stylelint';

const RULE_NAME = 'metabox/no-heavy-motion';
const { report, ruleMessages, validateOptions } = stylelint.utils;

const MOTION_PROPERTIES = new Set([
  'opacity',
  'rotate',
  'scale',
  'transform',
  'translate',
  'background-color',
  'border-color',
  'color',
  'fill',
  'outline-color',
  'stroke',
  'text-decoration-color',
]);
const SHORTHAND_MODIFIERS = new Set([
  'allow-discrete',
  'ease',
  'ease-in',
  'ease-in-out',
  'ease-out',
  'linear',
  'normal',
  'step-end',
  'step-start',
]);
const SHORTHAND_FUNCTIONS = new Set(['calc', 'clamp', 'cubic-bezier', 'linear', 'max', 'min', 'steps']);

const messages = ruleMessages(RULE_NAME, {
  explicit: 'Name the property in each transition. An omitted property defaults to all',
  shorthandVariable: 'Use transition-property and put variable durations or easing in separate declarations',
  /** @param {string} property */
  property: (property) => `Avoid animating "${property}". Use transform or opacity for motion`,
});

function normalizeProperty(property) {
  return property.toLowerCase().replace(/^-(?:webkit|moz|ms|o)-/, '');
}

function isShorthandModifier(node) {
  const token = node.value.toLowerCase();
  if (node.type === 'function') return SHORTHAND_FUNCTIONS.has(token);
  const unit = valueParser.unit(token);
  return SHORTHAND_MODIFIERS.has(token) || (unit && (unit.unit === 's' || unit.unit === 'ms'));
}

function getTransitionItems(value, shorthand) {
  const items = [[]];
  for (const node of valueParser(value).nodes) {
    if (node.type === 'space' || node.type === 'comment') continue;
    if (node.type === 'div' && node.value === ',') {
      items.push([]);
    } else if (!shorthand || !isShorthandModifier(node)) {
      items.at(-1).push(node);
    }
  }
  return items;
}

function isInsideKeyframes(declaration) {
  for (let ancestor = declaration.parent; ancestor; ancestor = ancestor.parent) {
    if (ancestor.type === 'atrule' && /^(?:-\w+-)?keyframes$/i.test(ancestor.name)) return true;
  }
  return false;
}

function startsImplicitTransition(declaration) {
  const hasExplicitTransition = declaration.parent?.nodes.some(
    (node) => node.type === 'decl' && ['transition', 'transition-property'].includes(normalizeProperty(node.prop))
  );
  if (hasExplicitTransition) return false;

  return getTransitionItems(declaration.value, false).some((item) =>
    item.some((node) => {
      const unit = valueParser.unit(node.value);
      return !unit || Number(unit.number) !== 0;
    })
  );
}

function cssMotionRule(enabled) {
  return (root, result) => {
    if (!validateOptions(result, RULE_NAME, { actual: enabled, possible: [true] })) return;

    root.walkDecls((declaration) => {
      const property = normalizeProperty(declaration.prop);
      if (isInsideKeyframes(declaration)) {
        if (property === 'animation-timing-function' || MOTION_PROPERTIES.has(property)) return;
        report({ result, ruleName: RULE_NAME, node: declaration, message: messages.property(property) });
        return;
      }
      if (property === 'transition-duration' && startsImplicitTransition(declaration)) {
        report({ result, ruleName: RULE_NAME, node: declaration, message: messages.explicit });
        return;
      }
      if (property !== 'transition' && property !== 'transition-property') return;

      for (const item of getTransitionItems(declaration.value, property === 'transition')) {
        if (item.length === 0) {
          report({ result, ruleName: RULE_NAME, node: declaration, message: messages.explicit });
        }
        for (const node of item) {
          if (property === 'transition' && node.type === 'function' && node.value.toLowerCase() === 'var') {
            report({ result, ruleName: RULE_NAME, node: declaration, message: messages.shorthandVariable });
            continue;
          }
          const candidate = normalizeProperty(valueParser.stringify(node));
          if (candidate === 'none' || MOTION_PROPERTIES.has(candidate)) continue;
          report({ result, ruleName: RULE_NAME, node: declaration, message: messages.property(candidate) });
        }
      }
    });
  };
}

export default stylelint.createPlugin(RULE_NAME, cssMotionRule);
