import { expect, test } from "bun:test";
import { backgrounded, serverCommand } from "../src/computer";

test("foreground web servers are recognised", () => {
  for (const c of [
    "python3 -m http.server 3000",
    "cd ~/site && python3 -m http.server 8080 --bind 0.0.0.0",
    "npx serve -l 3000 .",
    "npx -y http-server -p 3000",
    "npm run dev",
    "node server.js",
    "bun run start",
    "php -S 0.0.0.0:3000",
  ])
    expect(serverCommand(c)).toBe(true);
});
test("a bare trailing & is still a foreground server (its output stays open)", () => {
  expect(serverCommand("cd ~/site && npx serve -l 3000 &")).toBe(true);
  expect(serverCommand("python3 -m http.server 3000 &")).toBe(true);
  expect(backgrounded("npx serve -l 3000 &")).toContain("sh -c 'npx serve -l 3000' >");
});
test("already-backgrounded servers and normal commands are left alone", () => {
  for (const c of [
    "nohup python3 -m http.server 3000 > /tmp/x.log 2>&1 &",
    "setsid npm run dev > /tmp/dev.log 2>&1",
    "ls -la",
    "cat index.html",
    "npm install",
    "curl -s localhost:3000",
  ])
    expect(serverCommand(c)).toBe(false);
});
test("backgrounding quotes the command for sh -c", () => {
  const b = backgrounded("echo 'hi' && python3 -m http.server 3000");
  expect(b).toContain("sh -c 'echo '\\''hi'\\'' && python3 -m http.server 3000' > /tmp/server.log");
  expect(b).toContain("setsid -f");
});
