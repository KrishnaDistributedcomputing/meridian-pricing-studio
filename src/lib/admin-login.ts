export function acceptAdminSecret(input: {
  accountExists: boolean;
  passwordMatchesStored: boolean;
  passwordMatchesSecret: boolean;
}): "bootstrap" | "sign-in" | "reject" {
  if (!input.accountExists) return input.passwordMatchesSecret ? "bootstrap" : "reject";
  if (input.passwordMatchesStored) return "sign-in";
  return "reject";
}
