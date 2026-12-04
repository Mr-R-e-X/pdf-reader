import { afterAll, describe, expect, test } from "bun:test";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { assembleBlocks, parsePdf, shutdownPool, type ReadingBlock } from "../src/index.ts";

afterAll(() => shutdownPool());

async function blocksOf(bytes: Uint8Array): Promise<ReadingBlock[]> {
  const doc = await parsePdf(bytes, { concurrency: 1 });
  return assembleBlocks(doc.pages);
}

function draw(
  page: PDFPage,
  font: PDFFont,
  lines: string[],
  x: number,
  top: number,
  size = 10,
  pitch = 12,
) {
  lines.forEach((text, i) => page.drawText(text, { x, y: 792 - top - i * pitch, size, font }));
}

describe("layout on a real two-column paper (4449.pdf)", () => {
  const blocksPromise = Bun.file(`${import.meta.dir}/../fixtures/4449.pdf`)
    .arrayBuffer()
    .then((buf) => blocksOf(new Uint8Array(buf)));

  test("reads the left column before the right one", async () => {
    const blocks = await blocksPromise;
    const texts = blocks.map((b) => b.text);
    const leftStart = texts.findIndex((t) => t.startsWith("The computation takes a set of input"));
    const rightStart = texts.findIndex((t) => t.startsWith("Even though the previous pseudo-code"));
    const leftEnd = texts.findIndex((t) => t.startsWith("In addition, the user writes code"));
    expect(leftStart).toBeGreaterThan(-1);
    expect(leftEnd).toBeGreaterThan(leftStart);
    expect(rightStart).toBeGreaterThan(leftEnd);
  });

  test("doesn't glue text across the column gutter", async () => {
    const blocks = await blocksPromise;
    expect(blocks.some((b) => b.text.includes("list(k2,v2)produces"))).toBe(false);
  });

  test("joins hyphenated words across lines and pages", async () => {
    const blocks = await blocksPromise;
    // "Sec-" ends page 1, "tion 7 discusses" starts page 2.
    const joined = blocks.find((b) => b.text.includes("Section 7 discusses"));
    expect(joined).toBeDefined();
    expect(joined!.pageStart).toBe(1);
    expect(joined!.pageEnd).toBe(2);
    expect(blocks.some((b) => b.text.includes("associated implementation"))).toBe(true);
  });

  test("drops running footers and page numbers", async () => {
    const blocks = await blocksPromise;
    expect(blocks.some((b) => b.text.startsWith("To appear in OSDI"))).toBe(false);
    expect(blocks.some((b) => /^\d+$/.test(b.text.trim()))).toBe(false);
  });

  test("detects headings with levels", async () => {
    const blocks = await blocksPromise;
    const heading = (text: string) => blocks.find((b) => b.kind === "heading" && b.text === text);
    expect(heading("MapReduce: Simplified Data Processing on Large Clusters")?.level).toBe(1);
    expect(heading("2 Programming Model")?.level).toBe(2);
    expect(heading("2.2 Types")?.level).toBe(2);
    expect(heading("3 Implementation")).toBeDefined();
  });

  test("keeps bold run-in leads inside their paragraph", async () => {
    const blocks = await blocksPromise;
    const para = blocks.find((b) => b.text.startsWith("Count of URL Access Frequency:"));
    expect(para?.kind).toBe("paragraph");
    expect(para?.text).toContain("The map function processes logs");
  });

  test("keeps the pseudo-code as a code block with its indentation", async () => {
    const blocks = await blocksPromise;
    const code = blocks.find((b) => b.kind === "code" && b.text.startsWith("map(String key"));
    expect(code?.text).toBe(
      [
        "map(String key, String value):",
        "  // key: document name",
        "  // value: document contents",
        "  for each word w in value:",
        '    EmitIntermediate(w, "1");',
        "",
        "reduce(String key, Iterator values):",
        "  // key: a word",
        "  // values: a list of counts",
        "  int result = 0;",
        "  for each v in values:",
        "    result += ParseInt(v);",
        "  Emit(AsString(result));",
      ].join("\n"),
    );
  });

  test("marks bold leads, italics, and inline code", async () => {
    const blocks = await blocksPromise;
    const marked = (start: string) => {
      const b = blocks.find((x) => x.text.startsWith(start))!;
      return (b.marks ?? []).map((m) => [m.style, b.text.slice(m.from, m.to)]);
    };
    expect(marked("Distributed Grep:")).toContainEqual(["bold", "Distributed Grep:"]);
    expect(marked("In addition, the user writes code")).toContainEqual([
      "italic",
      "mapreduce specification",
    ]);
    expect(marked("The map function emits each word")).toContainEqual(["code", "map"]);
  });

  test("renders figures as images with their captions as text", async () => {
    const blocks = await blocksPromise;
    const figure1 = blocks.find((b) => b.kind === "figure" && b.pageStart === 3);
    expect(figure1?.figure).toMatchObject({ page: 3, index: 0 });
    expect(figure1!.figure!.width).toBeGreaterThan(800);
    expect(blocks[figure1!.seq + 1]).toMatchObject({
      kind: "caption",
      text: "Figure 1: Execution overview",
    });
    // Diagram labels are in the image, not in the text.
    expect(blocks.some((b) => b.text === "User Program" || b.text.startsWith("worker"))).toBe(
      false,
    );
    expect(blocks.find((b) => b.text.startsWith("Table 1:"))?.kind).toBe("caption");
  });

  test("seq numbers are dense and ordered", async () => {
    const blocks = await blocksPromise;
    blocks.forEach((b, i) => expect(b.seq).toBe(i));
  });
});

describe("layout on synthetic pages", () => {
  test("paragraphs, headings, lists, running header, and cross-page continuation", async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.TimesRoman);
    const bold = await pdf.embedFont(StandardFonts.TimesRomanBold);

    for (let n = 1; n <= 3; n++) {
      const page = pdf.addPage([612, 792]);
      page.drawText("My Book Title", { x: 260, y: 770, size: 9, font }); // running header
      page.drawText(String(n), { x: 300, y: 30, size: 9, font }); // page number
      if (n === 1) {
        page.drawText("Chapter One", { x: 72, y: 700, size: 20, font: bold });
        draw(
          page,
          font,
          [
            "The first paragraph starts here and runs across the full width of the text",
            "block so that it looks like ordinary justified prose in a printed book and",
            "it ends on this shorter line.",
          ],
          72,
          130,
        );
        draw(
          page,
          font,
          [
            "   An indented second paragraph begins on this line and keeps going for a",
            "while longer, with a hyphenated word at the end of this particular exam-",
            "ple line, and then it carries on until the very bottom of the page where",
            "the sentence is cut off by the page break and continues on the next",
          ],
          72,
          166,
        );
      } else if (n === 2) {
        draw(
          page,
          font,
          ["page without a capital letter, which means it belongs to the same paragraph."],
          72,
          72,
        );
        page.drawText("A Section", { x: 72, y: 792 - 110, size: 14, font: bold });
        draw(page, font, ["• first bullet item", "• second bullet item"], 72, 130);
      } else {
        draw(page, font, ["Final page text."], 72, 72);
      }
    }

    const blocks = await blocksOf(await pdf.save());
    const texts = blocks.map((b) => b.text);

    expect(texts).not.toContain("My Book Title");
    expect(texts.some((t) => /^\d$/.test(t))).toBe(false);

    expect(blocks[0]).toMatchObject({ kind: "heading", level: 1, text: "Chapter One" });
    expect(blocks[1]!.kind).toBe("paragraph");
    expect(blocks[1]!.text.endsWith("it ends on this shorter line.")).toBe(true);

    const second = blocks[2]!;
    expect(second.text).toContain("particular example line");
    expect(second.text).toContain("continues on the next page without a capital letter");
    expect(second.pageStart).toBe(1);
    expect(second.pageEnd).toBe(2);

    expect(blocks[3]).toMatchObject({ kind: "heading", text: "A Section" });
    expect(blocks[4]).toMatchObject({ kind: "list-item", text: "• first bullet item" });
    expect(blocks[5]).toMatchObject({ kind: "list-item", text: "• second bullet item" });
    expect(blocks[6]).toMatchObject({ kind: "paragraph", text: "Final page text.", pageStart: 3 });
    expect(blocks).toHaveLength(7);
  });
});

describe("figure detection", () => {
  test("finds a diagram even when the page paints a background behind all text", async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.TimesRoman);
    const page = pdf.addPage([612, 792]);
    // Background panel behind the whole text area (some publishers do this).
    page.drawRectangle({ x: 55, y: 66, width: 503, height: 672, color: rgb(1, 1, 1) });

    draw(
      page,
      font,
      [
        "This paragraph sits above the diagram and is long enough to be ordinary text.",
        "It continues on a second line so it reads like a normal paragraph of prose.",
      ],
      72,
      80,
    );

    // A small diagram: boxes joined by lines, with labels.
    const boxes = [
      { x: 120, y: 520, label: "client" },
      { x: 280, y: 520, label: "server" },
      { x: 440, y: 520, label: "disk" },
    ];
    for (const b of boxes) {
      page.drawRectangle({
        x: b.x,
        y: b.y,
        width: 70,
        height: 30,
        borderColor: rgb(0, 0, 0),
        borderWidth: 1,
      });
      page.drawText(b.label, { x: b.x + 15, y: b.y + 11, size: 8, font });
    }
    page.drawLine({ start: { x: 190, y: 535 }, end: { x: 280, y: 535 }, thickness: 1 });
    page.drawLine({ start: { x: 350, y: 535 }, end: { x: 440, y: 535 }, thickness: 1 });
    page.drawText("Figure 1: A small system", { x: 250, y: 500, size: 10, font });

    draw(page, font, ["Text after the figure continues here as a normal paragraph."], 72, 330);

    const blocks = await blocksOf(await pdf.save());
    const figure = blocks.find((b) => b.kind === "figure");
    expect(figure).toBeDefined();
    expect(blocks[figure!.seq + 1]).toMatchObject({
      kind: "caption",
      text: "Figure 1: A small system",
    });
    // The labels are in the image, not the text.
    expect(blocks.some((b) => ["client", "server", "disk"].includes(b.text))).toBe(false);
    expect(blocks.some((b) => b.text.startsWith("This paragraph sits above"))).toBe(true);
  });
});

describe("columns with different font sizes", () => {
  test("a references column beside a code column reads left then right", async () => {
    const pdf = await PDFDocument.create();
    const times = await pdf.embedFont(StandardFonts.TimesRoman);
    const courier = await pdf.embedFont(StandardFonts.Courier);
    const page = pdf.addPage([612, 792]);

    // Left column: 9pt references (fewer characters than the code).
    const refs = Array.from(
      { length: 10 },
      (_, i) => `[${i + 1}] Author ${i + 1}. A paper title, 2004.`,
    );
    draw(page, times, refs, 72, 80, 9, 22);
    // Right column: a long 8pt monospace listing (the most common size).
    const code = Array.from({ length: 40 }, (_, i) =>
      i % 5 === 0 ? `void step${i}() {` : `  run_task(${i}, buffer_${i});`,
    );
    draw(page, courier, code, 316, 76, 8, 11);

    const blocks = await blocksOf(await pdf.save());
    const lastRef = blocks.findIndex((b) => b.text.startsWith("[10]"));
    const codeBlock = blocks.findIndex((b) => b.kind === "code");
    expect(lastRef).toBeGreaterThan(-1);
    expect(codeBlock).toBeGreaterThan(lastRef);
    // All references come first, each as its own list item.
    expect(blocks.slice(0, 10).map((b) => b.kind)).toEqual(Array(10).fill("list-item"));
    // The listing is one block, nothing interleaved.
    expect(blocks.filter((b) => b.kind === "code")).toHaveLength(1);
    expect(blocks[codeBlock]!.text.split("\n")).toHaveLength(40);
  });
});
