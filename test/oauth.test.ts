import { expect, test } from "bun:test";
import { challengeOf } from "../src/pkce";
import { openrouterUrl } from "../src/auth";

test("PKCE S256 challenge matches the RFC 7636 example", async () => {
  expect(await challengeOf("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  );
});
test("OpenRouter sign-in URL: callback keeps our state, PKCE S256", () => {
  const u = new URL(openrouterUrl("CH", "ST", "https://app.example").toString());
  expect(u.origin + u.pathname).toBe("https://openrouter.ai/auth");
  expect(u.searchParams.get("callback_url")).toBe("https://app.example/auth/callback?state=ST");
  expect(u.searchParams.get("code_challenge")).toBe("CH");
  expect(u.searchParams.get("code_challenge_method")).toBe("S256");
});
