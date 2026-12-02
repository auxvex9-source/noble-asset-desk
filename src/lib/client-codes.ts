// The six withdrawal verification codes, in the exact order the client
// must enter them during a withdrawal (Jim, 2026-12-02). The admin sets
// each client's codes from the admin panel (Client codes); a code left
// blank is not required for that client.
export const CODE_STEPS = [
  { key: "cot", label: "COT Code" },
  { key: "imf", label: "IMF Code" },
  { key: "tax", label: "TAX Code" },
  { key: "apt", label: "APT Code" },
  { key: "nrt", label: "NRT Code" },
  { key: "pin", label: "Pin Number" },
] as const;

export type CodeStepKey = (typeof CODE_STEPS)[number]["key"];

export type ClientCodes = Record<CodeStepKey, string>;

export const EMPTY_CODES: ClientCodes = {
  cot: "",
  imf: "",
  tax: "",
  apt: "",
  nrt: "",
  pin: "",
};
