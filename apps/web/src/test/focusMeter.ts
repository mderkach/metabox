export interface FocusStop {
  element: HTMLElement;
  key: string;
  name: string;
  drawn: boolean;
  outlined: boolean;
  ringContrast: number | null;
}

export interface IconContrast {
  name: string;
  contrast: number;
}

const SRGB = { Max: 255, Knee: 0.040_45, Slope: 12.92, Offset: 0.055, Scale: 1.055, Gamma: 2.4, Flare: 0.05 } as const;
const LUMA = [0.2126, 0.7152, 0.0722] as const;
const SPREAD_INDEX = 3;
const NAME_LENGTH = 60;
const LOOK = ['outlineStyle', 'outlineColor', 'outlineWidth', 'boxShadow', 'borderColor', 'backgroundColor'] as const;
const CONTROLS =
  'button, a[href], input, select, textarea, [role="button"], [role="link"], [role="checkbox"], [role="switch"]';
const COLOR = /[a-z]+\([^)]*\)/;

type RgbaTuple = [number, number, number, number];
type RgbTuple = [number, number, number];

let sharedCanvas: HTMLCanvasElement | null = null;
const colorCache = new Map<string, RgbaTuple>();

function getCanvas(): HTMLCanvasElement {
  if (sharedCanvas === null) {
    sharedCanvas = document.createElement('canvas');
    sharedCanvas.width = 1;
    sharedCanvas.height = 1;
  }
  return sharedCanvas;
}

function rgba(color: string): RgbaTuple {
  const cached = colorCache.get(color);
  if (cached !== undefined) return cached;

  const context = getCanvas().getContext('2d', { willReadFrequently: true });
  if (context === null) return [0, 0, 0, 0];

  context.clearRect(0, 0, 1, 1);
  context.fillStyle = '#000';
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const { data } = context.getImageData(0, 0, 1, 1);
  const resolved: RgbaTuple = [data[0], data[1], data[2], data[3] / SRGB.Max];
  colorCache.set(color, resolved);

  return resolved;
}

function over(top: RgbaTuple, bottom: RgbTuple): RgbTuple {
  const alpha = top[3];
  return [
    top[0] * alpha + bottom[0] * (1 - alpha),
    top[1] * alpha + bottom[1] * (1 - alpha),
    top[2] * alpha + bottom[2] * (1 - alpha),
  ];
}

function backdrop(from: Element | null): RgbTuple | null {
  const layers: RgbaTuple[] = [];

  for (let node: Element | null = from; node !== null; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.backgroundImage !== 'none') return null;

    const fill = rgba(style.backgroundColor);
    if (fill[3] > 0) layers.push(fill);
    if (fill[3] === 1) break;
  }

  return layers.reduceRight<RgbTuple>((below, layer) => over(layer, below), [SRGB.Max, SRGB.Max, SRGB.Max]);
}

function luminance(color: RgbTuple): number {
  return color.reduce((sum, value, index) => {
    const c = value / SRGB.Max;
    const linear = c <= SRGB.Knee ? c / SRGB.Slope : ((c + SRGB.Offset) / SRGB.Scale) ** SRGB.Gamma;

    return sum + linear * LUMA[index];
  }, 0);
}

function measureContrast(color: string, element: Element | null, opacity = 1): number | null {
  const behind = backdrop(element);
  if (behind === null) return null;

  const [r, g, b, a] = rgba(color);
  const foreground = luminance(over([r, g, b, a * opacity], behind));
  const background = luminance(behind);
  const light = Math.max(foreground, background);
  const dark = Math.min(foreground, background);

  return (light + SRGB.Flare) / (dark + SRGB.Flare);
}

function elementName(element: Element): string {
  const label = element.getAttribute('aria-label') ?? element.textContent.trim().slice(0, NAME_LENGTH);
  return `${element.tagName.toLowerCase()} "${label}"`;
}

function focusRing(style: CSSStyleDeclaration): { color: string; inset: boolean; spread: number } | undefined {
  return style.boxShadow.split(/,(?![^(]*\))/).flatMap((layer) => {
    const color = COLOR.exec(layer)?.[0];
    const spread = Number.parseFloat(layer.replace(COLOR, '').trim().split(/\s+/)[SPREAD_INDEX] ?? '0');
    if (color === undefined || spread <= 0 || rgba(color)[3] <= 0) return [];

    return [{ color, inset: layer.includes('inset'), spread }];
  })[0];
}

function tabbable(element: Element): element is HTMLElement {
  return (
    element instanceof HTMLElement &&
    element.tabIndex >= 0 &&
    element.isConnected &&
    !element.matches(':disabled, [aria-hidden="true"], [aria-hidden="true"] *, [inert] *') &&
    element.checkVisibility({ visibilityProperty: true })
  );
}

export function createFocusMeter() {
  const keys = new WeakMap<Element, string>();
  let nextKey = 0;
  let expected = new Map<string, HTMLElement>();

  function keyOf(element: HTMLElement): string {
    if (element instanceof HTMLInputElement && element.type === 'radio' && element.name !== '') {
      return `radio:${element.name}`;
    }

    const existing = keys.get(element);
    if (existing !== undefined) return existing;

    const assigned = `element:${String(nextKey)}`;
    nextKey += 1;
    keys.set(element, assigned);
    return assigned;
  }

  return {
    snapshotTabStops(): number {
      // oxlint-disable-next-line testing-library/no-node-access -- tab-stop audit inspects every live focusable element on the screen.
      const all = [...document.querySelectorAll('*')].filter(tabbable);
      expected = new Map(all.map((element) => [keyOf(element), element]));
      return expected.size;
    },

    missedTabStops(visited: readonly string[]): string[] {
      const seen = new Set(visited);
      return [...expected]
        .filter(([key, element]) => !seen.has(key) && tabbable(element))
        .map(([, element]) => elementName(element));
    },

    describeFocus(): FocusStop | null {
      const element = document.activeElement;
      if (!(element instanceof HTMLElement) || element === document.body) return null;

      const focused = getComputedStyle(element);
      const look = LOOK.map((prop) => focused[prop]);
      const outlined = focused.outlineStyle !== 'none' && Number.parseFloat(focused.outlineWidth) > 0;
      const ring = outlined ? undefined : focusRing(focused);
      const mark = outlined ? focused.outlineColor : ring?.color;
      const inset = outlined ? Number.parseFloat(focused.outlineOffset) < 0 : (ring?.inset ?? false);
      const ringContrast = mark === undefined ? null : measureContrast(mark, inset ? element : element.parentElement);

      element.blur();
      const plain = getComputedStyle(element);
      const drawn = LOOK.some((prop, position) => plain[prop] !== look[position]);
      element.focus();

      return { element, key: keyOf(element), name: elementName(element), drawn, outlined, ringContrast };
    },

    untabbableControls(): string[] {
      // oxlint-disable-next-line testing-library/no-node-access -- audits all interactive controls for unreachable tabIndex < 0.
      return [...document.querySelectorAll<HTMLElement>(CONTROLS)]
        .filter(
          (control) =>
            control.tabIndex < 0 &&
            !control.matches(':disabled, [aria-hidden="true"], [aria-hidden="true"] *, [inert] *') &&
            control.checkVisibility()
        )
        .filter((control) => {
          // oxlint-disable-next-line testing-library/no-node-access -- roving tabindex checks sibling controls in the composite group.
          const siblings = control.parentElement?.parentElement?.querySelectorAll<HTMLElement>(control.tagName) ?? [];
          return ![...siblings].some((sibling) => sibling.tabIndex >= 0);
        })
        .map(elementName);
    },

    iconContrasts(): IconContrast[] {
      // oxlint-disable-next-line testing-library/no-node-access -- audits icon-only interactive controls across the rendered screen.
      return [...document.querySelectorAll<HTMLElement>('button, a[href]')]
        .filter((control) => {
          // oxlint-disable-next-line testing-library/no-node-access -- checks for decorative SVG inside icon-only buttons/links.
          return (
            control.checkVisibility() && control.textContent.trim() === '' && control.querySelector('svg') !== null
          );
        })
        .flatMap((control) => {
          // oxlint-disable-next-line testing-library/no-node-access -- reads computed color of the icon SVG.
          const svg = control.querySelector('svg');
          if (svg === null) return [];
          const style = getComputedStyle(svg);
          const value = measureContrast(style.color, control, Number.parseFloat(style.opacity));

          return value === null ? [] : [{ name: elementName(control), contrast: value }];
        });
    },
  };
}

export function measureTextContrast(element: HTMLElement): number | null {
  const style = getComputedStyle(element);
  return measureContrast(style.color, element, Number.parseFloat(style.opacity));
}
