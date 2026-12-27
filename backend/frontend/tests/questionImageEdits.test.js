import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import path from "node:path";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { validateImages, replaceImage, imagePoint, cropEdges, cropPixels, cropImageFile } from "../src/utils/questionImageEdits.js";
import { appendCropAnswer } from "../src/utils/cropQuestionSubmission.js";
import {
  bankMarks, changeBankFormat, editableBankFormat, editableBankFormats, editableBankText, visualMarker,
} from "../src/utils/bankQuestionEdits.js";

const columns = {
  leftTitle: "Column A", rightTitle: "Column B",
  left: [{ label: "A", text: "Heat" }, { label: "B", text: "Force" }],
  right: [{ label: "1", text: "Newton" }, { label: "2", text: "Joule" }],
};
const image = { url: "https://example.com/graph.png", publicId: "old-image", altText: "Graph" };
const replacement = new File(["test"], "new.png", { type: "image/png" });
const details = { question: "", explanation: "", maxMarks: "", options: ["", "", "", ""], matchColumns: columns };
let server;
let Editor;
let request;

before(async () => {
  server = await createServer({
    root: path.resolve(import.meta.dirname, ".."),
    configFile: false,
    plugins: [react()],
    appType: "custom", server: { middlewareMode: true }, logLevel: "silent",
  });
  ({ default: Editor } = await server.ssrLoadModule("/src/components/QuestionBankEditor.jsx"));
  ({ questionAttachmentRequest: request } = await server.ssrLoadModule("/src/components/QuestionAttachments.jsx"));
});
after(async () => { await server?.close(); });

test("bank editor offers matching only on single MCQs and preserves structured case constraints", () => {
  const offersMatching = question => editableBankFormats(question).some(([format]) => format === "matching");
  assert.ok(offersMatching({ questionType: "mcq" }));
  for (const question of [{ questionType: "short" }, { answerMode: "numeric" }, { answerMode: "multiple" }, { caseParts: [{}] }]) {
    assert.equal(offersMatching(question), false);
  }
  const draft = changeBankFormat({ responseFormat: "true-false-objective", options: ["True","False"] }, "matching");
  assert.deepEqual(draft.options, ["", "", "", ""]);
  assert.equal(draft.correctAnswer, "");
  assert.equal(editableBankFormat({ responseFormat: "mcq", matchColumns: columns }), "matching");
  assert.ok(editableBankFormats({ responseFormat: "matching", answerMode: "single" }).some(([v]) => v === "mcq"));
});

test("editing old matching questions strips only the exact auto-generated table, never original text", () => {
  const question = "Match the following.\n\nColumn A\nA. Heat\nB. Force\n\nColumn B\n1. Newton\n2. Joule";
  assert.equal(editableBankText({ question, matchColumns: columns }), "Match the following.");
  assert.equal(editableBankText({ question: question + " extra", matchColumns: columns }), question + " extra");
  assert.equal(editableBankText({ question: visualMarker }), "");
});

test("saved questions distinguish an explicit single mark from the default rules and support fractional marks", () => {
  assert.deepEqual(bankMarks({ maxMarks: "1", customMarks: true }, false), { maxMarks: 1, customMarks: true });
  assert.deepEqual(bankMarks({ maxMarks: "1" }, false), { maxMarks: 1, customMarks: false });
  assert.deepEqual(bankMarks({ maxMarks: "2.5" }, true), { maxMarks: 2.5 });
  assert.deepEqual(bankMarks({ caseParts: [{ marks: "1" }, { marks: 3 }] }, true), { maxMarks: 4 });
});

test("matching crops support printed options or four entered choices plus custom marks", () => {
  let form = new FormData();
  appendCropAnswer(form, "matching", details, "0");
  assert.equal(form.get("responseFormat"), "matching");
  assert.equal(form.get("questionType"), "mcq");
  assert.equal(form.get("optionD"), "D");
  assert.equal(form.get("customMarks"), "false");
  assert.deepEqual(JSON.parse(form.get("matchColumns")), columns);
  form = new FormData();
  appendCropAnswer(form, "matching", { ...details, options: ["A-1", "A-2", "B-1", "B-2"], maxMarks: "3.5" }, "1");
  assert.equal(form.get("optionB"), "A-2");
  assert.equal(form.get("correctAnswer"), "1");
  assert.equal(form.get("customMarks"), "true");
  assert.equal(form.get("maxMarks"), "3.5");
  assert.throws(() => appendCropAnswer(new FormData(), "matching", { ...details, matchColumns: null }, "0"), /both columns/);
  assert.throws(() => appendCropAnswer(new FormData(), "matching", { ...details, options: ["A-2", "", "", ""] }, "0"), /four different/);
});

test("ordinary MCQ and written crop payloads keep their respective grading fields", () => {
  const mcq = new FormData();
  appendCropAnswer(mcq, "mcq", { ...details, maxMarks: "1" }, "3");
  assert.equal(mcq.get("customMarks"), "true");
  assert.equal(mcq.has("matchColumns"), false);
  assert.throws(() => appendCropAnswer(new FormData(), "mcq", { ...details, maxMarks: "0" }, "0"), /at least 1/);
  assert.throws(() => appendCropAnswer(new FormData(), "mcq", details, ""), /correct answer/);
  const theory = new FormData();
  appendCropAnswer(theory, "short", { ...details, question: "Why?", modelAnswer: "Explanation", evaluationInstructions: "", keyPoints: "one\ntwo" }, "");
  assert.equal(theory.get("maxMarks"), "3");
  assert.deepEqual(theory.getAll("keyPoints"), ["one", "two"]);
  assert.equal(theory.has("customMarks"), false);
});

test("replacing a saved image keeps its order and description without leaking its old URL or metadata", () => {
  const keep = { url: "https://example.com/other.png", altText: "Table" };
  const replaced = replaceImage([image, keep], 0, replacement);
  assert.equal(replaced[0].file, replacement);
  assert.equal(replaced[0].altText, image.altText);
  assert.equal(replaced[0].publicId, undefined);
  assert.equal(replaced[0].url, undefined);
  assert.equal(replaced[1], keep);
  const upload = request({ changes: { maxMarks: 4 } }, replaced, true);
  assert.deepEqual(JSON.parse(upload.body.get("payload")).changes.attachments, [{ fileIndex: 0, altText: "Graph" }, keep]);
  assert.equal(upload.body.get("images").name, "new.png");
  assert.deepEqual(JSON.parse(request({ changes: {} }, [], true).body).changes.attachments, []);
  assert.equal(validateImages([replacement], 4), "");
  assert.match(validateImages([replacement], 5), /4 images/);
  assert.match(validateImages([{ type: "image/svg+xml", size: 1 }], 1), /PNG/);
  assert.match(validateImages([{ type: "image/png", size: 6 * 1024 * 1024 }], 1), /5 MB/);
});

test("crop coordinates clamp on touch, work in reverse and map to the original pixel size", async () => {
  const rect = { left: 10, top: 20, width: 100, height: 50 };
  const edges = cropEdges(imagePoint({ clientX: 120, clientY: 60 }, rect), imagePoint({ clientX: 30, clientY: 0 }, rect));
  assert.deepEqual(cropPixels(edges, 1000, 500), { x: 200, y: 0, w: 800, h: 400 });
  await assert.rejects(cropImageFile({ naturalWidth: 1, naturalHeight: 1 }, edges), /larger area/);
  await assert.rejects(cropImageFile({ naturalWidth: 9000, naturalHeight: 9000 }, edges), /smaller area/);
});

test("the saved question editor exposes matching columns, image actions and custom marks together", () => {
  const markup = renderToStaticMarkup(React.createElement(Editor, {
    question: { question: "Match", questionType: "mcq", responseFormat: "matching", matchColumns: columns,
      questionImage: image, options: ["A","B","C","D"], customMarks: true, maxMarks: 3 },
    mode: "edit", onClose() {}, onSave() {}, renderText: text => text,
  }));
  for (const expected of ["Match the Following", "Left entry 1", "Heat", "Right entry 2", "Joule", "Crop image 1",
    "Replace image 1", "Remove image 1", "Maximum marks", "Use these marks"]) assert.ok(markup.includes(expected), expected);
});
