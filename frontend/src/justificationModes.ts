export const justificationModes = {
  perceptual: "Perceptual",
  wordSpacing: "Word spacing",
  tracking: "Tracking",
  balancedWordSpacing: "Balanced word spacing",
} as const;

export type JustificationMode = keyof typeof justificationModes;

export function isJustificationMode(
  value: unknown,
): value is JustificationMode {
  return typeof value === "string" && Object.hasOwn(justificationModes, value);
}
