export type ProfessionalSetupInput = {
  name: string;
  firmName: string;
  practiceAreas: readonly string[];
  otherText: string;
};

export function validateProfessionalSetup(input: ProfessionalSetupInput): string | null {
  if (!input.name.trim()) return "Enter your name.";
  if (!input.firmName.trim()) return "Enter your firm name.";
  if (input.practiceAreas.length === 0 && !input.otherText.trim()) {
    return "Choose at least one practice area, or describe it under Other.";
  }
  return null;
}
