// PKCE and random values with WebCrypto only: no store, no window, so bun test can import it.
export const b64url = (b: Uint8Array) =>
  btoa(String.fromCharCode(...b))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
export const rand = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));
export const challengeOf = async (verifier: string) =>
  b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
export type Pkce = { verifier: string; challenge: string; state: string };
export async function makePkce(): Promise<Pkce> {
  const verifier = rand(48);
  return { verifier, challenge: await challengeOf(verifier), state: rand(18) };
}
