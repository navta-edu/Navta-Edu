const test = require("node:test");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const { createCanvas, loadImage } = require("@napi-rs/canvas");
const { renderPdfPages, renderSelectedPdfPages } = require("../services/navtaPdfVisualService");
const { getQuestionImageLayers } = require("../services/navtaPdfWatermark");

// A real PDF containing a pale watermark layer and a separate question layer.
// Verify rendered pixels, so disabling an unrelated or all layers cannot pass.
function layeredPdf() {
  const content = [
    "1 1 1 rg 0 0 100 100 re f",
    "/OC /WM BDC 0.8 g 0 0 50 100 re f EMC",
    "/OC /Question BDC",
    "0 0 0 rg 60 20 8 60 re f",
    "1 0 0 rg 72 20 8 60 re f",
    "0.9 g 84 20 8 60 re f EMC",
  ].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [5 0 R 6 0 R] /D << /Order [5 0 R 6 0 R] /ON [5 0 R 6 0 R] >> >> >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << /Properties << /WM 5 0 R /Question 6 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    "<< /Type /OCG /Name (Water-mark) >>",
    "<< /Type /OCG /Name (Question diagrams and labels) >>",
  ];
  let pdf = "%PDF-1.7\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  pdf += offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

async function assertCleanPage(buffer) {
  const img = await loadImage(buffer);
  const canvas = createCanvas(img.width, img.height);
  const context = canvas.getContext("2d");
  context.drawImage(img, 0, 0);
  const pixel = (x) => [...context.getImageData(Math.round(img.width * x), Math.round(img.height * 0.5), 1, 1).data];
  assert.deepEqual(pixel(0.25), [255, 255, 255, 255], "watermark is hidden");
  assert.deepEqual(pixel(0.64), [0, 0, 0, 255], "dark question ink remains");
  assert.deepEqual(pixel(0.76), [255, 0, 0, 255], "colored diagram remains");
  const pale = pixel(0.88);
  assert.ok(pale[0] >= 228 && pale[0] <= 231, "pale labels are not erased by AI import");
}

test("AI import hides watermark layers and preserves question artwork", async () => {
  const rendered = await renderPdfPages({ buffer: layeredPdf(), scale: 2 });
  assert.equal(rendered.renderedPages, 1);
  await assertCleanPage(rendered.pages[0].buffer);
});

test("selected-page image rendering also hides watermark layers", async () => {
  const rendered = await renderSelectedPdfPages({ buffer: layeredPdf(), pageNumbers: [1], scale: 2 });
  assert.equal(rendered.renderedPages, 1);
  await assertCleanPage(rendered.pages[0].buffer);
});

test("Tocho book scans hide PDF watermark layers and preserve question artwork", async () => {
  const { openBook } = require("../services/tochoScan");
  const book = await openBook(layeredPdf(), "pdf");
  try {
    assert.equal(book.total, 1);
    const page = await book.read(1);
    await assertCleanPage(page.buffer);
  } finally {
    await book.close();
  }
});

test("manual crops hide only named watermark layers", async () => {
  const { getQuestionCropLayers } = await import(pathToFileURL(path.resolve(__dirname, "../frontend/src/utils/pdfQuestionCrop.js")).href);
  for (const getLayers of [getQuestionImageLayers, getQuestionCropLayers]) {
    const hidden = [];
    const config = {
      getGroups: () => ({ wm: { name: "Page_watermarks" }, question: { name: "Question" }, pale: { name: "Background diagram" } }),
      setVisibility: (...args) => hidden.push(args),
    };
    assert.equal(await getLayers({ getOptionalContentConfig: async () => config }), config);
    assert.deepEqual(hidden, [["wm", false, false]]);
    assert.equal(await getLayers({}), null);
    assert.equal(await getLayers({ getOptionalContentConfig: async () => { throw new Error("damaged metadata"); } }), null);
  }
});

test("manual gray cleanup preserves dark ink, colors and original pixel source", async () => {
  const { removeLightGrayWatermark } = await import(pathToFileURL(path.resolve(__dirname, "../frontend/src/utils/pdfQuestionCrop.js")).href);
  const source = new Uint8ClampedArray([
    240, 240, 240, 255,
    205, 205, 205, 255,
    30, 30, 30, 255,
    220, 100, 80, 255,
  ]);
  const preview = new Uint8ClampedArray(source);
  removeLightGrayWatermark({ data: preview }, 230);
  assert.deepEqual([...preview.slice(0, 4)], [255, 255, 255, 255]);
  assert.deepEqual([...preview.slice(4)], [...source.slice(4)]);
  assert.deepEqual([...source.slice(0, 4)], [240, 240, 240, 255], "original can be regenerated when cleanup is disabled");
});
