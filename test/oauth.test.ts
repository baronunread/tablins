import { expect, test } from "bun:test";
import { authorizeUrl, credFromToken, newAttempt, parsePasted, requireIdToken, REDIRECT_URI, SCOPE } from "../src/chatgpt";
import { challengeOf } from "../src/pkce";
import { openrouterUrl } from "../src/auth";

const DEV = "123e4567-e89b-42d3-a456-426614174000";

test("PKCE S256 challenge matches the RFC 7636 example", async () => {
  expect(await challengeOf("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
});
test("a new attempt has a verifier, a matching challenge, state and nonce", async () => {
  const a = await newAttempt();
  expect(a.challenge).toBe(await challengeOf(a.verifier));
  expect(new Set([a.state, a.nonce, a.verifier]).size).toBe(3);
  expect(a.verifier.length).toBeGreaterThanOrEqual(43);
});
test("ChatGPT authorize URL carries the dynamic client, loopback redirect, scope and PKCE", async () => {
  const a = await newAttempt();
  const u = new URL(authorizeUrl(a, DEV.toUpperCase()));
  expect(u.origin + u.pathname).toBe("https://auth.openai.com/api/accounts/authorize");
  const p = u.searchParams;
  expect(p.get("client_id")).toBe("dynamic_agent_client");
  expect(p.get("agent_name_hint")).toBe("tablins");
  expect(p.get("ext_agent_host_id")).toBe("urn:uuid:" + DEV);
  expect(p.get("redirect_uri")).toBe("http://127.0.0.1:1455/auth/callback");
  expect(p.get("resource")).toBe("https://api.openai.com/v1");
  expect(p.get("scope")).toBe(SCOPE);
  expect(p.get("scope")).toContain("chatgpt.tokens.use.direct");
  expect(p.get("response_type")).toBe("code");
  expect(p.get("code_challenge_method")).toBe("S256");
  expect(p.get("code_challenge")).toBe(a.challenge);
  expect(p.get("state")).toBe(a.state);
  expect(p.get("nonce")).toBe(a.nonce);
});
test("pasted callback: code, state and client id come out", () => {
  expect(parsePasted(`  ${REDIRECT_URI}?code=abc&state=S&client_id=app_1 `, "S")).toEqual({ code: "abc", clientId: "app_1" });
});
test("pasted callback: rejects a wrong state, a missing client id or code, an error, and the wrong address", () => {
  expect(() => parsePasted(`${REDIRECT_URI}?code=abc&state=X&client_id=c`, "S")).toThrow(/different sign-in/);
  expect(() => parsePasted(`${REDIRECT_URI}?code=abc&state=S`, "S")).toThrow(/client id/);
  expect(() => parsePasted(`${REDIRECT_URI}?state=S&client_id=c`, "S")).toThrow(/authorization code/);
  expect(() => parsePasted(`${REDIRECT_URI}?error=access_denied&state=S`, "S")).toThrow(/access_denied/);
  expect(() => parsePasted("https://evil.example/auth/callback?code=a&state=S&client_id=c", "S")).toThrow(/should start with/);
  expect(() => parsePasted("not a url", "S")).toThrow(/Paste the full address/);
});
const ok = { access_token: "at", refresh_token: "rt", scope: "openid chatgpt.tokens.use.direct", expires_in: 3600, id_token: "id" };
test("token response becomes a credential that expires 3 minutes early", () => {
  expect(credFromToken(ok, "app_1", 1000)).toEqual({ access: "at", refresh: "rt", expires: 1000 + 3600_000 - 180_000, clientId: "app_1", scopes: ["openid", "chatgpt.tokens.use.direct"] });
});
test("token response validation", () => {
  expect(() => credFromToken({ ...ok, scope: "openid" }, "c")).toThrow(/chatgpt.tokens.use.direct/);
  expect(() => credFromToken({ ...ok, expires_in: 0 }, "c")).toThrow(/expires_in/);
  expect(() => credFromToken({ ...ok, access_token: "" }, "c")).toThrow(/access_token/);
  expect(() => credFromToken({ ...ok, refresh_token: undefined }, "c")).toThrow(/refresh_token/);
  expect(() => credFromToken(null, "c")).toThrow(/object/);
  expect(() => requireIdToken({})).toThrow(/ID token/);
  expect(() => requireIdToken(ok)).not.toThrow();
});
test("OpenRouter sign-in URL: callback keeps our state, PKCE S256", () => {
  const u = new URL(openrouterUrl("CH", "ST", "https://app.example").toString());
  expect(u.origin + u.pathname).toBe("https://openrouter.ai/auth");
  expect(u.searchParams.get("callback_url")).toBe("https://app.example/auth/callback?state=ST");
  expect(u.searchParams.get("code_challenge")).toBe("CH");
  expect(u.searchParams.get("code_challenge_method")).toBe("S256");
});
