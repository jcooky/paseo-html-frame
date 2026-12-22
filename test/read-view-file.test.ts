import { mkdtemp, mkdir, rm, symlink, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PART_BYTES, readViewFile } from "../server/read-view-file";
import { loadViewFile } from "../shared/load-view-file";
import { MAX_FILE_BYTES } from "../shared/show-html";

let base: string;
let root: string;

beforeAll(async () => {
  base = await mkdtemp(path.join(tmpdir(), "html-frame-"));
  root = path.join(base, "workspace");
  await mkdir(path.join(root, "out"), { recursive: true });
  await writeFile(path.join(root, "out", "plot.html"), "<p>plot</p>");
  await writeFile(path.join(root, "notes.txt"), "secret");
  await writeFile(path.join(root, "big.html"), "x");
  await truncate(path.join(root, "big.html"), MAX_FILE_BYTES + 1);
  await writeFile(path.join(base, "outside.html"), "<p>outside</p>");
  await symlink(path.join(base, "outside.html"), path.join(root, "escape.html"));
  await mkdir(path.join(root, "dir.html"));
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

describe("readViewFile", () => {
  it("reads an HTML file inside the directory, by relative or absolute path", async () => {
    const relative = await readViewFile(root, "out/plot.html");
    expect(relative).toMatchObject({ ok: true, html: "<p>plot</p>" });
    const absolute = await readViewFile(root, path.join(root, "out", "plot.html"));
    expect(absolute).toMatchObject({ ok: true, html: "<p>plot</p>" });
  });

  it("refuses files outside the directory, including through symlinks and ..", async () => {
    expect(await readViewFile(root, path.join(base, "outside.html"))).toMatchObject({
      ok: false,
      reason: "outside-workspace",
    });
    expect(await readViewFile(root, "../outside.html")).toMatchObject({
      ok: false,
      reason: "outside-workspace",
    });
    expect(await readViewFile(root, "escape.html")).toMatchObject({
      ok: false,
      reason: "outside-workspace",
    });
  });

  it("refuses other file types, missing files, directories and large files", async () => {
    expect(await readViewFile(root, "notes.txt")).toMatchObject({ ok: false, reason: "not-html" });
    expect(await readViewFile(root, "/etc/passwd")).toMatchObject({ ok: false, reason: "not-html" });
    expect(await readViewFile(root, "missing.html")).toMatchObject({ ok: false, reason: "not-found" });
    expect(await readViewFile(root, "dir.html")).toMatchObject({ ok: false, reason: "not-found" });
    expect(await readViewFile(root, "big.html")).toMatchObject({ ok: false, reason: "too-large" });
  });
});

describe("files read in parts", () => {
  const load = (file: string) =>
    loadViewFile(({ path: requested, offset }) => readViewFile(root, requested, offset), "agent", file);

  it("come back whole, with no character cut at a part's end", async () => {
    // One, two, three and four byte characters, so each part ends inside a different one.
    for (const [name, lead] of [["a", ""], ["b", "x"], ["c", "xx"], ["d", "xxx"]] as const) {
      const html = lead + "가é𝛔z".repeat(Math.ceil((PART_BYTES * 2.5) / 10));
      await writeFile(path.join(root, `parts-${name}.html`), html);
      const loaded = await load(`parts-${name}.html`);
      expect(loaded.ok && loaded.html === html).toBe(true);
    }
  });

  it("end for bytes that are not UTF-8, and for an empty file", async () => {
    await writeFile(path.join(root, "latin.html"), Buffer.alloc(PART_BYTES + 10, 0xe9));
    expect(await load("latin.html")).toMatchObject({ ok: true });
    await writeFile(path.join(root, "bare.html"), Buffer.alloc(PART_BYTES + 10, 0x80));
    expect(await load("bare.html")).toMatchObject({ ok: true });
    await writeFile(path.join(root, "empty.html"), "");
    expect(await load("empty.html")).toEqual({ ok: true, html: "" });
  });

  it("are not mixed from two versions", async () => {
    const file = path.join(root, "changing.html");
    await writeFile(file, "a".repeat(PART_BYTES + 10));
    const loaded = await loadViewFile(
      async ({ path: requested, offset }) => {
        const part = await readViewFile(root, requested, offset);
        await writeFile(file, "b".repeat(PART_BYTES + 20));
        return part;
      },
      "agent",
      "changing.html",
    );
    expect(loaded).toMatchObject({ ok: false, message: expect.stringContaining("changed while") });
  });

  it("report a refusal", async () => {
    expect(await load("../outside.html")).toMatchObject({ ok: false, message: expect.stringContaining("outside") });
  });
});

describe("Codex reference to an example page", () => {
  it("resolves to the page the agent wrote", async () => {
    const { parseBlocks } = await import("../shared/blocks");
    const examples = path.resolve(__dirname, "..", "examples");
    const reply = `See \ue200visualize\ue202${JSON.stringify({ path: path.join(examples, "plate-3d.html"), mode: "wide" })}\ue201`;
    const file = parseBlocks(reply, "complete")!.find((block) => block.type === "file");
    expect(file).toMatchObject({ path: path.join(examples, "plate-3d.html"), wide: true });
    const read = await readViewFile(path.resolve(examples, ".."), (file as { path: string }).path);
    expect(read).toMatchObject({ ok: true });
    expect((read as { html: string }).html).toContain("OrbitControls");
  });
});
