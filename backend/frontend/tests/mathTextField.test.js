import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import { splitMathDisplay } from "../src/utils/mathDisplay.js";

let server;
let renderText;
let renderStudentText;
let MathTextField;
let QuestionBankEditor;
let AdvancedQuestionAuthoring;
let PYQText;
let PaperMathText;
let renderPaperText;

before(async () => {
  server = await createServer({
    root: path.resolve(import.meta.dirname, ".."),
    configFile: false,
    plugins: [
      {
        name: "test-private-math-renderer",
        enforce: "pre",
        transform(code, id) {
          // Exercise the production renderer without adding a public export
          // solely for tests or copying its implementation into the test.
          if (/\/src\/pages\/(AdminNavtaTest|NavtaTestPage)\.jsx$/.test(id.replaceAll("\\", "/"))) {
            return `${code}\nexport { renderNavtaContent };`;
          }
          if (id.replaceAll("\\", "/").endsWith("/src/pages/QuestionPaperBuilder.jsx")) {
            return code + "\nexport { PaperMathText, renderPaperText };";
          }
        },
      },
      react(),
    ],
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
  });
  ({ renderNavtaContent: renderText } = await server.ssrLoadModule("/src/pages/AdminNavtaTest.jsx"));
  ({ renderNavtaContent: renderStudentText } = await server.ssrLoadModule("/src/pages/NavtaTestPage.jsx"));
  ({ default: MathTextField } = await server.ssrLoadModule("/src/components/MathTextField.jsx"));
  ({ default: QuestionBankEditor } = await server.ssrLoadModule("/src/components/QuestionBankEditor.jsx"));
  ({ default: AdvancedQuestionAuthoring } = await server.ssrLoadModule("/src/components/AdvancedQuestionAuthoring.jsx"));
  ({ PYQText } = await server.ssrLoadModule("/src/components/PYQQuestions.jsx"));
  ({ PaperMathText, renderPaperText } = await server.ssrLoadModule("/src/pages/QuestionPaperBuilder.jsx"));
});

after(async () => { await server?.close(); });

const chemistryQuestion = String.raw`$2\text{NOBr}(g) ⇌ 2\text{NO}(g) + \text{Br}_2(g)$. If nitrosyl bromide (NOBr) is $40\%$ dissociated at a certain temp. and a total pressure of $0.30\text{ atm}$, $K_p$ for the reaction is`;

function visibleText(markup) {
  return markup
    .replace(/<textarea\b[^>]*\bhidden=""[^>]*>[\s\S]*?<\/textarea>/g, "")
    .replace(/<input\b[^>]*\bhidden=""[^>]*>/g, "")
    .replace(/<annotation\b[^>]*>[\s\S]*?<\/annotation>/g, "")
    .replace(/<[^>]+>/g, "");
}

function decodeText(value) {
  return value.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
}

function assertNoVisibleCodes(markup) {
  assert.doesNotMatch(visibleText(markup), /\\[A-Za-z%]|\$|\{[^}]*\}/);
  assert.doesNotMatch(markup, /katex-error/);
}

test("screenshot chemistry formula renders while its editable source stays intact", () => {
  const markup = renderToStaticMarkup(React.createElement(MathTextField, {
    value: chemistryQuestion,
    renderText,
    required: true,
    onChange() {},
  }));
  assert.match(markup, /class="katex"/);
  assert.match(markup, /role="region" aria-label="Formatted text"/);
  assert.match(markup, /Edit text \/ formula/);
  const input = markup.match(/<textarea\b([^>]*)>([\s\S]*?)<\/textarea>/);
  assert.match(input[1], /hidden=""/);
  assert.equal(decodeText(input[2]), chemistryQuestion, "saving/editing retains the exact imported source");
  assertNoVisibleCodes(markup);
});

test("old circular-motion questions and options separate prose from vectors in every preview", () => {
  const question = String.raw`A particle with velocity$\overrightarrow{v}$and acceleration$\vec{a}$. Which is true?`;
  const option = String.raw`$\vec{v}$is a constant,$\overrightarrow{a}$is not a constant`;
  for (const render of [
    renderText, renderStudentText,
    text => React.createElement(PYQText, { text }),
    value => React.createElement(PaperMathText, { value }),
  ]) {
    const stem = renderToStaticMarkup(React.createElement(React.Fragment, null, render(question)));
    assertNoVisibleCodes(stem);
    assert.match(stem, /velocity <span/);
    assert.match(stem, /<\/span> and acceleration <span/);
    assert.match(stem, /<\/span>\. Which is true\?/);
    const answer = renderToStaticMarkup(React.createElement(MathTextField, {
      value: option, multiline: false, renderText: render, onChange() {},
    }));
    assert.equal(decodeText(answer.match(/<input\b[^>]*\bvalue="([^"]*)"/)[1]), option);
    assertNoVisibleCodes(answer);
    assert.match(answer, /<\/span> is a constant, <span/);
    assert.match(answer, /<\/span> is not a constant/);
  }
  assert.equal(renderPaperText(option), String.raw`$\vec{v}$ is a constant, $\overrightarrow{a}$ is not a constant`);
});

test("inline spacing preserves punctuation, scripts, units, equations, line breaks and existing gaps", () => {
  const spaced = value => splitMathDisplay(value).join("");
  assert.equal(spaced("Find$x$and$y$, then " + "\\(z\\)is known."), "Find $x$ and $y$, then \\(z\\) is known.");
  assert.equal(spaced("यदि$x$है, तो$y$?"), "यदि $x$ है, तो $y$?");
  assert.equal(spaced("is$40\\%$dissociated"), "is $40\\%$ dissociated");
  for (const source of [
    "H$_2$O and Na$_2$CO$_3$", "($x$), $x$-axis, $x$y, x$\\theta$ and 2$\\pi$r.",
    "At $10\\,\\mathrm{m/s}$,  $v$ is 5 m/s.\n$x$ = $y$.", "$x$% and $40$°C",
    "Given$$a=b$$find $a$.", "Only $100.", "The file is sample_A.csv.",
  ]) assert.equal(spaced(source), source);
});

test("an empty required question remains visible and directly editable", () => {
  const markup = renderToStaticMarkup(React.createElement(MathTextField, {
    value: "",
    renderText,
    required: true,
    placeholder: "Enter the question",
    onChange() {},
  }));
  assert.match(markup, /<textarea[^>]*required=""[^>]*><\/textarea>/);
  assert.doesNotMatch(markup, /hidden=""|Formatted text|Edit text \/ formula/);
});

test("single-line formula options retain their exact submitted value", () => {
  const value = String.raw`$\frac{K_p}{0.30}$`;
  const markup = renderToStaticMarkup(React.createElement(MathTextField, {
    value,
    multiline: false,
    renderText,
    name: "optionA",
    onChange() {},
  }));
  const input = markup.match(/<input\b[^>]*>/)[0];
  assert.match(input, /name="optionA"/);
  assert.match(input, /hidden=""/);
  assert.equal(decodeText(markup.match(/<input\b[^>]*\bvalue="([^"]*)"/)[1]), value);
  assertNoVisibleCodes(markup);
});

test("bare imported text commands and escaped percent use a readable fallback", () => {
  for (const source of [String.raw`Nitrosyl bromide \text{NOBr} is 40\% dissociated.`, String.raw`$\frac{1}{2$ with \text{Br} and 40\%`]) {
    const markup = renderToStaticMarkup(React.createElement(React.Fragment, null, renderText(source)));
    assertNoVisibleCodes(markup);
    assert.match(visibleText(markup), /40%/);
    assert.match(visibleText(markup), /NOBr|Br/);
  }
});

test("student questions also render the chemistry formula and bare imported commands", () => {
  for (const source of [chemistryQuestion, String.raw`Nitrosyl bromide \text{NOBr} is 40\% dissociated.`]) {
    const markup = renderToStaticMarkup(React.createElement(React.Fragment, null, renderStudentText(source)));
    assertNoVisibleCodes(markup);
    assert.match(visibleText(markup), /NOBr/);
  }
});

test("read-only formula preview keeps its source and disables the edit action", () => {
  const markup = renderToStaticMarkup(React.createElement(MathTextField, {
    value: chemistryQuestion,
    renderText,
    readOnly: true,
  }));
  assert.match(markup, /<textarea[^>]*readOnly=""/);
  assert.match(markup, /<button[^>]*disabled=""[^>]*>Edit text \/ formula<\/button>/);
  assert.equal(decodeText(markup.match(/<textarea\b[^>]*>([\s\S]*?)<\/textarea>/)[1]), chemistryQuestion);
  assertNoVisibleCodes(markup);
});

test("saved-question editor previews every imported theory-answer field", () => {
  const question = {
    _id: "test-question",
    questionType: "short",
    question: chemistryQuestion,
    explanation: String.raw`$K_p = \frac{p_{NO}^2p_{Br_2}}{p_{NOBr}^2}$`,
    modelAnswer: String.raw`$K_p = 0.30\text{ atm}$`,
    keyPoints: [String.raw`$40\%$ dissociation`],
    evaluationInstructions: String.raw`Use $K_p$ correctly.`,
  };
  const markup = renderToStaticMarkup(React.createElement(QuestionBankEditor, {
    question,
    mode: "edit",
    renderText,
    onSave() {},
    onClose() {},
  }));
  assert.equal((markup.match(/aria-label="Formatted text"/g) || []).length, 5);
  const sourceFields = [...markup.matchAll(/<textarea\b[^>]*>([\s\S]*?)<\/textarea>/g)].map(match => decodeText(match[1]));
  assert.deepEqual(sourceFields, [question.question, question.explanation, question.modelAnswer, question.keyPoints.join("\n"), question.evaluationInstructions]);
  assertNoVisibleCodes(markup);
});

test("advanced authoring leaves new required question and explanation fields editable", () => {
  const markup = renderToStaticMarkup(React.createElement(AdvancedQuestionAuthoring, {
    subjects: {},
    classes: [],
    chapters: {},
    difficulties: [],
    renderText,
  }));
  assert.equal((markup.match(/<textarea/g) || []).length, 2);
  assert.doesNotMatch(markup, /hidden=""|Formatted text/);
});


test("the reported chemistry question ends with a readable answer blank", () => {
  for (const render of [renderText, renderStudentText]) {
    for (const suffix of [String.raw` is \underline{\quad\quad\quad}`, String.raw` is \\underline{\\quad\\quad\\quad}`]) {
      const source = chemistryQuestion + suffix;
      const markup = renderToStaticMarkup(React.createElement(MathTextField, { value: source, renderText: render, onChange() {} }));
      assertNoVisibleCodes(markup);
      assert.match(visibleText(markup), /is ________Edit text \/ formula$/);
      assert.doesNotMatch(visibleText(markup), /underline|quad/);
      assert.equal(decodeText(markup.match(/<textarea\b[^>]*>([\s\S]*?)<\/textarea>/)[1]), source);
    }
  }
});

test("bare underline text and spacing stay readable while delimited math keeps KaTeX", () => {
  for (const render of [renderText, renderStudentText]) {
    const markup = renderToStaticMarkup(React.createElement(React.Fragment, null, render(String.raw`Find \underline{NOBr}\qquad then $\underline{x}$`)));
    assertNoVisibleCodes(markup);
    assert.match(visibleText(markup), /Find NOBr then/);
    assert.doesNotMatch(visibleText(markup), /underline|quad/);
    assert.match(markup, /class="katex"/);
  }
});

test("PDF scan formula fields use a formatted preview and keep exact editable source", () => {
  const markup = renderToStaticMarkup(React.createElement(MathTextField, {
    value: chemistryQuestion,
    renderText: text => React.createElement(PYQText, { text }),
    onChange() {},
  }));
  assert.match(markup, /class="katex"/);
  assertNoVisibleCodes(markup);
  assert.equal(decodeText(markup.match(/<textarea\b[^>]*>([\s\S]*?)<\/textarea>/)[1]), chemistryQuestion);
});

test("PYQ readers hide malformed and bare OCR formatting codes without changing source", () => {
  for (const source of [
    String.raw`NOBr is 40\% dissociated. Find \text{Kp}.`,
    String.raw`$\frac{1}{2$ with \text{Br} and 40\%`,
    String.raw`Find \underline{\quad\quad\quad} after $\\text{NOBr}$`,
  ]) {
    const markup = renderToStaticMarkup(React.createElement(PYQText, { text: source }));
    assertNoVisibleCodes(markup);
    assert.doesNotMatch(visibleText(markup), /underline|quad|textNOBr|frac12|textBr/);
  }
});

test("plain PYQ prose keeps currency, file names, line breaks and underscores", () => {
  const source = 'A lab budget is $100.\nUse sample_A and report.csv.';
  const markup = renderToStaticMarkup(React.createElement(PYQText, { text: source }));
  assert.equal(decodeText(visibleText(markup)), source);
});
