// The user's settings. Stored as one JSON row in the Home agent; secrets (API keys, WHOOP client secret) live in Worker secrets instead.

export type Settings = {
  timezone: string;
  plan: { kcal: number; proteinG: number };
  heightCm: number;
  age: number;
  startWeight?: number;
  targetWeight?: number;
  morningTime: string; // HH:MM local
};

export const defaultSettings = (): Settings => ({
  timezone: "UTC",
  plan: { kcal: 2000, proteinG: 150 },
  heightCm: 180,
  age: 30,
  morningTime: "07:30",
});
