import { describe, expect, it } from "vitest";
import { acceptAdminSecret } from "./admin-login";

describe("admin access secret", () => {
  it("bootstraps only the first admin account", () => {
    expect(acceptAdminSecret({ accountExists: false, passwordMatchesStored: false, passwordMatchesSecret: true })).toBe("bootstrap");
    expect(acceptAdminSecret({ accountExists: false, passwordMatchesStored: false, passwordMatchesSecret: false })).toBe("reject");
  });

  it("requires the stored password once the admin account exists", () => {
    expect(acceptAdminSecret({ accountExists: true, passwordMatchesStored: true, passwordMatchesSecret: true })).toBe("sign-in");
    expect(acceptAdminSecret({ accountExists: true, passwordMatchesStored: true, passwordMatchesSecret: false })).toBe("sign-in");
    expect(acceptAdminSecret({ accountExists: true, passwordMatchesStored: false, passwordMatchesSecret: true })).toBe("reject");
    expect(acceptAdminSecret({ accountExists: true, passwordMatchesStored: false, passwordMatchesSecret: false })).toBe("reject");
  });
});
