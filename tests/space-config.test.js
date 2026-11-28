import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";

const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
const front = readme.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";

describe("HF Space config (APP_CREATION_GUIDE §11.1)", () => {
  it("has front matter", () => expect(front).not.toBe(""));
  it("is a static Space with OAuth and a Vite build", () => {
    expect(front).toMatch(/^sdk: static$/m);
    expect(front).toMatch(/^hf_oauth: true$/m);
    expect(front).toMatch(/^app_file: dist\/index\.html$/m);
  });
  it("has the mandatory catalog tags", () => {
    expect(front).toMatch(/- reachy_mini$/m);
    expect(front).toMatch(/- reachy_mini_js_app$/m);
  });
  it("keeps short_description within 60 characters", () => {
    const sd = front.match(/^short_description: (.*)$/m)?.[1] ?? "";
    expect(sd.length).toBeGreaterThan(0);
    expect([...sd].length).toBeLessThanOrEqual(60);
  });
  it("commits public/icon.svg", () => {
    expect(existsSync(new URL("../public/icon.svg", import.meta.url))).toBe(true);
  });
});
