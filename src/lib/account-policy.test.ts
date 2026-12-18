import { describe, expect, it } from "vitest";
import { cleanEmail, passwordError, passwordRules, usernameError, usernameRules } from "./account-policy";

describe("username policy", () => {
  it("accepts a normal enterprise username and stores it lowercase", () => {
    expect(usernameError("Alex.Chen")).toBeNull();
    expect(usernameError("maria_lopez")).toBeNull();
    expect(usernameError("jo-anne2")).toBeNull();
    expect(usernameRules("Alex.Chen").every((rule) => rule.pass)).toBe(true);
  });

  it("rejects short, malformed, consecutive, and reserved names", () => {
    expect(usernameError("ab")).toMatch(/4 to 32/);
    expect(usernameError("1alex")).toMatch(/start with a letter/);
    expect(usernameError("alex.")).toMatch(/end with a letter or number/);
    expect(usernameError("alex..chen")).toMatch(/in a row/);
    expect(usernameError("alex__chen")).toMatch(/in a row/);
    expect(usernameError("alex--chen")).toMatch(/in a row/);
    expect(usernameError("alex._chen")).toMatch(/in a row/);
    expect(usernameError("has space")).toMatch(/letters, numbers/i);
    expect(usernameError("Admin")).toMatch(/reserved/);
    expect(usernameError("ADMINISTRATOR")).toMatch(/reserved/);
    expect(usernameError("meridian")).toMatch(/reserved/);
    expect(usernameError("null")).toMatch(/reserved/);
    expect(usernameError("undefined")).toMatch(/reserved/);
    expect(usernameError("a".repeat(33))).toMatch(/4 to 32/);
  });
});

describe("password policy", () => {
  const username = "alex.chen";

  it("accepts a long mixed password that avoids the username", () => {
    const password = "Correct-Horse1!";
    expect(passwordError(password, username)).toBeNull();
    expect(passwordRules(password, username).every((rule) => rule.pass)).toBe(true);
  });

  it("rejects missing classes, edges, the username, length, and common passwords", () => {
    expect(passwordError("Short1!a", username)).toMatch(/12 to 128/);
    expect(passwordError("alllowercase12!", username)).toMatch(/uppercase/);
    expect(passwordError("ALLUPPERCASE12!", username)).toMatch(/lowercase/);
    expect(passwordError("NoNumbersHere!!", username)).toMatch(/number/);
    expect(passwordError("NoSpecials1234", username)).toMatch(/special/);
    expect(passwordError(" AzurePrice#2026", username)).toMatch(/space/);
    expect(passwordError("AzurePrice#2026 ", username)).toMatch(/space/);
    expect(passwordError("Alex.Chen-Secure1!", username)).toMatch(/username/);
    expect(passwordError(`${"A".repeat(129)}a1!`, username)).toMatch(/12 to 128/);
    expect(passwordError("Password123!", username)).toMatch(/common/);
    expect(passwordError("Admin123456!", username)).toMatch(/common/);
    expect(passwordError("Qwerty123456!", username)).toMatch(/common/);
    expect(passwordError("Welcome12345!", username)).toMatch(/common/);
  });

  it("checks email shape without requiring one", () => {
    expect(cleanEmail("")).toEqual({ ok: true, email: "" });
    expect(cleanEmail("Alex@Example.com")).toEqual({ ok: true, email: "alex@example.com" });
    expect(cleanEmail("not-an-email").ok).toBe(false);
  });
});

describe("profile names", () => {
  it("are always Title Case", async () => {
    const { cleanDisplayName, titleCaseName } = await import("./account-policy");
    expect(cleanDisplayName("  krishna   KUMAR ")).toBe("Krishna Kumar");
    expect(cleanDisplayName("mary-jane o'brien")).toBe("Mary-Jane O'Brien");
    expect(cleanDisplayName("ÉLODIE dupont")).toBe("Élodie Dupont");
    expect(cleanDisplayName("")).toBe("");
    expect(titleCaseName("Alex Chen")).toBe("Alex Chen");
  });
});
