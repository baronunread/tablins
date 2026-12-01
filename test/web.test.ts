import { expect, test } from "bun:test";
import { lastJson, realUrl, webScripts } from "../src/webtools";

test("Bing tracking links unwrap to the real URL; other links stay", () => {
  expect(
    realUrl(
      "https://www.bing.com/ck/a?!&&p=d27&u=a1aHR0cHM6Ly92aWV3d2Fyc2F3LmNvbS9iYWtlcmllcy13YXJzYXcv&ntb=1",
    ),
  ).toBe("https://viewwarsaw.com/bakeries-warsaw/");
  expect(realUrl("https://example.com/x")).toBe("https://example.com/x");
  expect(realUrl("https://www.bing.com/ck/a?u=a1bm90LWEtdXJs")).toBe(
    "https://www.bing.com/ck/a?u=a1bm90LWEtdXJs",
  ); // decodes to a non-URL
});
test("agent-browser eval output (a JSON string literal) parses", () => {
  expect(lastJson('noise\n"[{\\"t\\":\\"A\\",\\"u\\":\\"https://a\\",\\"s\\":\\"\\"}]"\n')).toEqual(
    [{ t: "A", u: "https://a", s: "" }],
  );
  expect(lastJson("nothing here")).toBeNull();
});
test("queries and URLs are shell-quoted", () => {
  const s = webScripts.search("it's $(rm -rf ~)");
  expect(s).not.toContain("$(rm");
  expect(webScripts.read("https://x.test/a'b")).toContain("'\\''");
});
