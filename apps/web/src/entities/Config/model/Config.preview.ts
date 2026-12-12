import { maskJsoncText } from './Config.secrets';

export function maskConfigPreviewLines(text: string): ReadonlyMap<number, string> {
  const { text: maskedText, hasHiddenContent } = maskJsoncText(text, []);
  const replacements = new Map<number, string>();
  if (!hasHiddenContent) return replacements;

  const sourceLines = text.split('\n');
  const maskedLines = maskedText.split('\n');

  for (let index = 0; index < sourceLines.length; index += 1) {
    const maskedLine = maskedLines[index];
    if (maskedLine !== sourceLines[index]) {
      replacements.set(index + 1, maskedLine);
    }
  }

  return replacements;
}
