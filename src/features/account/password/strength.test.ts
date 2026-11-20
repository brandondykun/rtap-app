import { passwordStrength } from "./strength";

const EMAIL = "viper1@ridgeline.team";

describe("passwordStrength", () => {
  it("refuses a password under 8 characters", () => {
    const s = passwordStrength("short1!", EMAIL);
    expect(s).toMatchObject({
      allowed: false,
      level: 0,
      label: "Too short",
      reason: "At least 8 characters.",
    });
  });

  it("refuses a common password", () => {
    const s = passwordStrength("password123", EMAIL);
    expect(s).toMatchObject({
      allowed: false,
      label: "Not allowed",
      reason: "Too common.",
    });
    expect(s.level).toBeLessThan(3);
  });

  it("refuses a common password regardless of case and padding", () => {
    expect(passwordStrength("  PassWord123 ", EMAIL).reason).toBe(
      "Too common.",
    );
  });

  it("refuses all digits", () => {
    const s = passwordStrength("12345678901", EMAIL);
    expect(s).toMatchObject({
      allowed: false,
      reason: "Can't be only numbers.",
    });
    expect(s.level).toBeLessThan(3);
  });

  it("refuses a password built from the email", () => {
    for (const pw of [
      "viper1ridgeline",
      "Ridgeline-2049-x",
      "viper1@ridgeline.team",
      "iper1@ridgeline.tea",
    ]) {
      const s = passwordStrength(pw, EMAIL);
      expect(s).toMatchObject({
        allowed: false,
        reason: "Too close to your email.",
      });
      expect(s.level).toBeLessThan(3);
    }
  });

  it("refuses a password over 128 characters", () => {
    const s = passwordStrength("aB3-".repeat(33), EMAIL);
    expect(s).toMatchObject({
      allowed: false,
      reason: "At most 128 characters.",
    });
    expect(s.level).toBeLessThan(3);
    expect(passwordStrength("aB3-xQ9z".repeat(16), EMAIL).allowed).toBe(true);
  });

  it("allows a long varied passphrase as Good or better", () => {
    const s = passwordStrength("Tr4il-Ridge-Night", EMAIL);
    expect(s.allowed).toBe(true);
    expect(s.level).toBeGreaterThanOrEqual(3);
    expect(s.reason).toBeUndefined();
  });

  it("rates a plain 8 character password Weak", () => {
    expect(passwordStrength("qzxvkmpw", EMAIL)).toMatchObject({
      allowed: true,
      level: 1,
      label: "Weak",
    });
  });

  it("rates a repeated-character password Weak", () => {
    expect(passwordStrength("aaaaaaaaaaaaaaaaaaaa", EMAIL).level).toBe(1);
  });

  it("never reaches Good for a refused password", () => {
    const refused = [
      "",
      "a",
      "password",
      "qwertyuiop",
      "1234567890123456",
      "viper1viper1viper1",
      "x".repeat(200),
    ];
    for (const pw of refused) {
      const s = passwordStrength(pw, EMAIL);
      expect(s.allowed).toBe(false);
      expect(s.level).toBeLessThan(3);
    }
  });

  it("works with an empty email", () => {
    expect(passwordStrength("Tr4il-Ridge-Night", "").allowed).toBe(true);
  });

  it("does not refuse passwords for containing the email's domain labels", () => {
    for (const pw of ["Compass-Trail-9", "my-computer-is-slow"]) {
      expect(passwordStrength(pw, "bob@gmail.com").allowed).toBe(true);
    }
    expect(passwordStrength("viper1ridgeline", EMAIL)).toMatchObject({
      allowed: false,
      reason: "Too close to your email.",
    });
  });

  it("splits the email the way the server does, letters with accents included", () => {
    // Django splits on \W, which keeps letters like ç: "françoise" is one part, and this password is close to it.
    const email = "françoise@example.com";
    expect(passwordStrength("Esioçnarf!12", email)).toMatchObject({
      allowed: false,
      reason: "Too close to your email.",
    });
    expect(passwordStrength("Esioçnarf!12", email).level).toBeLessThan(3);
    expect(passwordStrength("Tr4il-Ridge-Night", email).allowed).toBe(true);
  });
});
