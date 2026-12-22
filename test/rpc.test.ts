import { describe, expect, it } from "vitest";
import { readViewFileRpc } from "../shared/rpc";

describe("readViewFileRpc", () => {
  it("has a name Paseo accepts", () => {
    expect(readViewFileRpc.name).toMatch(/^[a-z][a-z0-9._-]*$/);
  });

  it("validates both outcomes", () => {
    expect(readViewFileRpc.output.parse({ ok: true, path: "/a.html", html: "<p/>", version: "1-4", next: null }).ok).toBe(true);
    expect(() => readViewFileRpc.output.parse({ ok: false, reason: "nope", message: "x" })).toThrow();
  });
});
