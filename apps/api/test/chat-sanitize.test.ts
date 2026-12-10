import { describe, expect, it } from "vitest";
import { neutralizeMarkers, plainLabel } from "../src/chat/sanitize.ts";

/**
 * specs/017 T027 — model text neutralization (FR-GC-02, D13). Model text can never form a citation badge
 * `[[n]]` or the Computed marker, whatever the order of neutralization steps. Pure unit.
 */

const BADGE = /\[\[\d+\]\]/;

describe("SAN: recombination bypasses & idempotency", () => {
  it("SAN-R2-01: '[(computed)[1]]' cannot become a badge after the marker is neutralized", () => {
    for (const input of [
      "[(computed)[1]]",
      "[(computed)[1](computed)]",
      "[( Computed )[7]( COMPUTED )]",
    ]) {
      const out = neutralizeMarkers(input);
      expect(out, input).not.toMatch(BADGE);
      expect(out, input).not.toContain("(Computed)");
    }
  });

  it("SAN-R2-02: '[<[1]>]' cannot become a badge through neutralizeMarkers or plainLabel", () => {
    expect(neutralizeMarkers("[<[1]>]")).not.toMatch(BADGE);
    const label = plainLabel("sd [<[1]>] ( Computed )", 80);
    expect(label).not.toMatch(BADGE);
    expect(label).not.toContain("(Computed)");
    expect(plainLabel("x [\u0001[1]\u0001] [2]", 80)).not.toMatch(BADGE);
  });

  it("SAN-R2-03: property — idempotent, never a badge, never '(Computed)' (2,000 generated strings)", () => {
    const alphabet = [
      "[",
      "]",
      "[[",
      "]]",
      "(",
      ")",
      "<",
      ">",
      "computed",
      "Computed",
      "COMPUTED",
      " ",
      "\t",
      "\u0001",
      "\n",
      "1",
      "42",
      "x",
    ];
    let seed = 0x2f6e2b1;
    const rand = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32;
    for (let i = 0; i < 2000; i++) {
      const input = Array.from(
        { length: 1 + Math.floor(rand() * 24) },
        () => alphabet[Math.floor(rand() * alphabet.length)],
      ).join("");
      const once = neutralizeMarkers(input);
      expect(neutralizeMarkers(once), JSON.stringify(input)).toBe(once);
      expect(once, JSON.stringify(input)).not.toMatch(BADGE);
      expect(once, JSON.stringify(input)).not.toContain("(Computed)");
      expect(once.toLowerCase(), JSON.stringify(input)).not.toMatch(/\(\s*computed\s*\)/);
    }
  });
});
