import { describe, expect, it } from "vitest";
import { isShowHtmlCall, readShowHtmlCall } from "../shared/recognize";

const html = "<svg viewBox='0 0 10 10'><circle cx='5' cy='5' r='4'/></svg>";

describe("readShowHtmlCall", () => {
  it("reads a Claude MCP call", () => {
    const data = readShowHtmlCall({
      name: "mcp__paseo__show_html",
      mcp: { server: "paseo", tool: "show_html" },
      status: "completed",
      detail: { type: "unknown", input: { html, title: "Circle" }, output: null },
    });
    expect(data).toEqual({ html, title: "Circle" });
  });

  it("reads a running call once its input is complete", () => {
    const data = readShowHtmlCall({
      name: "mcp__paseo__show_html",
      mcp: { server: "paseo", tool: "show_html" },
      status: "running",
      detail: { type: "unknown", input: { html, height: 420 }, output: null },
    });
    expect(data).toEqual({ html, height: 420 });
  });

  it("recognizes ACP and native spellings without mcp identity", () => {
    for (const name of ["mcp_paseo_show_html", "paseo.show_html", "show_html"]) {
      expect(isShowHtmlCall({ name, status: "completed", detail: {} })).toBe(true);
    }
    expect(isShowHtmlCall({ name: "show_html_later", status: "completed", detail: {} })).toBe(false);
  });

  it("parses input that arrives as a JSON string", () => {
    const data = readShowHtmlCall({
      name: "show_html",
      status: "completed",
      detail: { type: "unknown", input: JSON.stringify({ html }), output: null },
    });
    expect(data).toEqual({ html });
  });

  it("keeps Paseo's row for other tools, failures and incomplete input", () => {
    const base = { name: "mcp__paseo__show_html", mcp: { server: "paseo", tool: "show_html" } };
    expect(
      readShowHtmlCall({ name: "Bash", status: "completed", detail: { type: "shell" } }),
    ).toBeUndefined();
    expect(
      readShowHtmlCall({ ...base, status: "failed", detail: { type: "unknown", input: { html } } }),
    ).toBeUndefined();
    expect(
      readShowHtmlCall({ ...base, status: "running", detail: { type: "unknown", input: {} } }),
    ).toBeUndefined();
    expect(
      readShowHtmlCall({ ...base, status: "running", detail: { type: "unknown", input: "{\"ht" } }),
    ).toBeUndefined();
  });
});

describe("show_widget calls", () => {
  it("reads Claude's widget call and turns its title into a caption", () => {
    const item = {
      name: "mcp__paseo__show_widget",
      mcp: { server: "paseo", tool: "show_widget" },
      status: "completed",
      detail: {
        type: "unknown",
        input: { title: "plate_bending_mode", widget_code: "<svg/>", loading_messages: ["Bending the plate"] },
      },
    };
    expect(readShowHtmlCall(item)).toEqual({ html: "<svg/>", title: "Plate bending mode" });
  });

  it("recognizes the tool by name when there is no MCP field", () => {
    const item = { name: "paseo.show_widget", status: "completed", detail: { input: '{"title":"a","widget_code":"<p/>"}' } };
    expect(readShowHtmlCall(item)).toEqual({ html: "<p/>", title: "A" });
    expect(readShowHtmlCall({ ...item, name: "show_widgets" })).toBeUndefined();
  });
});

