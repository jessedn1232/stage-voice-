export type VoiceGender = "female" | "male";

export function isVoiceGender(value: unknown): value is VoiceGender {
  return value === "female" || value === "male";
}
