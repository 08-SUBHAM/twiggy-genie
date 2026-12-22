import { describe, expect, it } from "vitest";
import {
  generatePlaintextToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from "@/lib/auth";
import { getCityCenter, normalizeCity } from "@/lib/cities";
import { EvalTokenSchema } from "@/lib/validation";

describe("Phase 1 auth & city foundations", () => {
  it("hashes and verifies passwords with random salts", () => {
    const h1 = hashPassword("supersecret123");
    const h2 = hashPassword("supersecret123");
    expect(h1).not.toBe(h2);
    expect(verifyPassword("supersecret123", h1)).toBe(true);
    expect(verifyPassword("wrongpassword", h1)).toBe(false);
  });

  it("generates prefixed bearer tokens and hashes deterministically", () => {
    const token = generatePlaintextToken("mcp_bearer");
    expect(token.startsWith("twg_")).toBe(true);
    expect(token.length).toBeGreaterThan(32);
    expect(hashToken(token)).toBe(hashToken(token));
    expect(hashToken(token)).not.toBe(token);
  });

  it("normalizes supported cities and returns city centre coordinates", () => {
    expect(normalizeCity("bangalore")).toBe("Bengaluru");
    expect(normalizeCity("Hyderabad")).toBe("Hyderabad");
    expect(normalizeCity("Atlantis")).toBeNull();

    const blr = getCityCenter("Bengaluru");
    expect(blr).not.toBeNull();
    expect(blr?.lat).toBeCloseTo(12.9716, 3);
    expect(blr?.lng).toBeCloseTo(77.5946, 3);
  });

  it("validates POST /api/eval/token payloads and defaults budget to 500", () => {
    const ok = EvalTokenSchema.parse({
      diet: "jain",
      allergens: ["peanut"],
      city: "Mumbai",
    });
    expect(ok.budget).toBe(500);
    expect(ok.diet).toBe("jain");

    const bad = EvalTokenSchema.safeParse({
      diet: "carnivore",
      allergens: [],
      city: "Mumbai",
    });
    expect(bad.success).toBe(false);
  });
});
