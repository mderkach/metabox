export interface VerifiedTargetHandle {
  count: () => Promise<number> | number;
  isVisible: () => Promise<boolean> | boolean;
  isEnabled: () => Promise<boolean> | boolean;
  getAttribute: (name: string) => Promise<string | null> | string | null;
}

export interface TargetDescriptor {
  readonly role: string;
  readonly name: string;
}

export interface TargetEffectCheck {
  readonly effective: boolean;
  readonly summary: string;
}

/**
 * Rejects missing, ambiguous, hidden or disabled targets before any measurement window begins.
 */
export async function verifyInteractiveTarget(
  locator: VerifiedTargetHandle,
  descriptor: TargetDescriptor
): Promise<void> {
  const label = `${descriptor.role} "${descriptor.name}"`;
  const matchCount = await locator.count();
  if (matchCount === 0) {
    throw new Error(`[RENDER TARGET] Missing target: ${label}`);
  }
  if (matchCount > 1) {
    throw new Error(`[RENDER TARGET] Ambiguous target (${String(matchCount)} matches): ${label}`);
  }

  const visible = await locator.isVisible();
  if (!visible) {
    throw new Error(`[RENDER TARGET] Hidden target: ${label}`);
  }

  const [enabled, ariaDisabled] = await Promise.all([locator.isEnabled(), locator.getAttribute('aria-disabled')]);
  if (!enabled || ariaDisabled === 'true') {
    throw new Error(`[RENDER TARGET] Disabled target: ${label}`);
  }
}

/**
 * Executes a real browser interaction against a verified target and fails if no observable
 * value, focus, disclosure or draft effect occurred.
 */
export async function runVerifiedTargetAction(
  locator: VerifiedTargetHandle,
  descriptor: TargetDescriptor,
  act: () => Promise<void> | void,
  checkEffect: () => Promise<TargetEffectCheck> | TargetEffectCheck
): Promise<TargetEffectCheck> {
  await verifyInteractiveTarget(locator, descriptor);
  await act();
  const outcome = await checkEffect();
  if (!outcome.effective) {
    throw new Error(
      `[RENDER TARGET] Ineffective action on ${descriptor.role} "${descriptor.name}": ${outcome.summary}`
    );
  }
  return outcome;
}
