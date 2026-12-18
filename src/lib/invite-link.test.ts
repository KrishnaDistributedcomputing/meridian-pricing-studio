import { describe, expect, it } from "vitest";
import { inviteTokenFrom } from "./invite-link";

describe("inviteTokenFrom", () => {
  const token = "2O14Br-okFdHeKJyO_5rQXqq0qZxrKtm";
  it("reads the token from a full invite link, with or without extras", () => {
    expect(inviteTokenFrom(`https://pricing.azuretools.wiki/join/${token}`)).toBe(token);
    expect(inviteTokenFrom(`  https://pricing.azuretools.wiki/join/${token}?utm=x  `)).toBe(token);
    expect(inviteTokenFrom(token)).toBe(token);
  });
  it("rejects anything that is not an invite", () => {
    expect(inviteTokenFrom("https://pricing.azuretools.wiki/login")).toBeNull();
    expect(inviteTokenFrom("/join/short")).toBeNull();
    expect(inviteTokenFrom("")).toBeNull();
  });
});
