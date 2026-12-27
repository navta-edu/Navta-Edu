import StructuredQuestionCreator, { MatchColumnsView } from '../components/StructuredQuestions';
import MatchColumnsEditor, { emptyMatchColumns, validMatchColumns } from '../components/MatchColumnsEditor';
import { matchingStem } from '../utils/matchingColumns';
import { useAuth } from '../context/AuthContext';
import { selectedInstitution } from '../utils/institutionAccess';
import useReviewDraft, { ReviewDraftBar } from '../hooks/useReviewDraft';
import { useLocation, useNavigate } from 'react-router-dom';
import { changeScanFormat, newScanQuestion, scanError, setScanImages, uploadReviewImage } from '../utils/scanReview';
import { getAuthenticatedHeaders } from '../utils/portalTest';
import { Database, PenLine, ListTree, FileUp, SlidersHorizontal } from 'lucide-react';
import { QUESTION_FORMATS } from '../utils/questionFormats';
import React, {
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";

import katex from "katex";
import NavtaScoringSettings from "../components/NavtaScoringSettings";
import "katex/dist/katex.min.css";
import "katex/contrib/mhchem";
import AdvancedQuestionAuthoring from "../components/AdvancedQuestionAuthoring";
import QuestionBankEditor from "../components/QuestionBankEditor";
import MathTextField from "../components/MathTextField";
import { firstMissingImportRange, importFailure, importRecoveryMessage, partialImportNotice } from "../utils/navtaImport";
import useImportCooldown from "../hooks/useImportCooldown";
import usePdfScanCheck from '../hooks/usePdfScanCheck';
import usePreparedPdf from '../hooks/usePreparedPdf';
import PdfScanCheck from '../components/PdfScanCheck';
import { SCHOOL_CHAPTERS, SCHOOL_SUBJECT_EXAMS, classesForPreparation, examsForPreparation } from '../utils/schoolSyllabus';
import QuestionAttachments, { getQuestionAttachments, questionAttachmentRequest } from "../components/QuestionAttachments";

const questionStatusLabels = {
  draft: "Draft",
  review: "In review",
  published: "Published",
  archived: "Archived",
};

const questionWorkflowActions = {
  draft: [["review", "Send to review"], ["published", "Publish"], ["archived", "Archive"]],
  review: [["draft", "Return to draft"], ["published", "Publish"], ["archived", "Archive"]],
  published: [["draft", "Return to draft"], ["archived", "Archive"]],
  archived: [["draft", "Restore as draft"]],
};

// =====================================================
// NAVTA CLASSIFICATION DATA
// =====================================================

export const SUBJECT_EXAMS = {
  Physics: ["NEET", "JEE", "Boards"],
  Chemistry: ["NEET", "JEE", "Boards"],
  Maths: ["JEE", "Boards"],
  Biology: ["NEET", "Boards"],
  ...SCHOOL_SUBJECT_EXAMS,
};

export const DIFFICULTIES = [
  "Easy",
  "Medium",
  "Hard",
];

export const CLASSES = ["Class 6","Class 7","Class 8","Class 9","Class 10","Class 11","Class 12"];

export const CHAPTERS = {
  Physics: {
    "Class 11": [
      "Units and Measurements",
      "Motion in a Straight Line",
      "Motion in a Plane",
      "Laws of Motion",
      "Work, Energy and Power",
      "System of Particles and Rotational Motion",
      "Gravitation",
      "Mechanical Properties of Solids",
      "Mechanical Properties of Fluids",
      "Thermal Properties of Matter",
      "Thermodynamics",
      "Kinetic Theory",
      "Oscillations",
      "Waves",
    ],

    "Class 12": [
      "Electric Charges and Fields",
      "Electrostatic Potential and Capacitance",
      "Current Electricity",
      "Moving Charges and Magnetism",
      "Magnetism and Matter",
      "Electromagnetic Induction",
      "Alternating Current",
      "Electromagnetic Waves",
      "Ray Optics and Optical Instruments",
      "Wave Optics",
      "Dual Nature of Radiation and Matter",
      "Atoms",
      "Nuclei",
      "Semiconductor Electronics",
    ],
  },

  Chemistry: {
    "Class 11": [
      "Some Basic Concepts of Chemistry",
      "Structure of Atom",
      "Classification of Elements and Periodicity in Properties",
      "Chemical Bonding and Molecular Structure",
      "Thermodynamics",
      "Equilibrium",
      "Redox Reactions",
      "Organic Chemistry: Some Basic Principles and Techniques",
      "Hydrocarbons",
    ],

    "Class 12": [
      "Solutions",
      "Electrochemistry",
      "Chemical Kinetics",
      "The d- and f-Block Elements",
      "Coordination Compounds",
      "Haloalkanes and Haloarenes",
      "Alcohols, Phenols and Ethers",
      "Aldehydes, Ketones and Carboxylic Acids",
      "Amines",
      "Biomolecules",
    ],
  },

  Maths: {
    "Class 11": [
      "Sets",
      "Relations and Functions",
      "Trigonometric Functions",
      "Complex Numbers and Quadratic Equations",
      "Linear Inequalities",
      "Permutations and Combinations",
      "Binomial Theorem",
      "Sequences and Series",
      "Straight Lines",
      "Conic Sections",
      "Introduction to Three Dimensional Geometry",
      "Limits and Derivatives",
      "Statistics",
      "Probability",
    ],

    "Class 12": [
      "Relations and Functions",
      "Inverse Trigonometric Functions",
      "Matrices",
      "Determinants",
      "Continuity and Differentiability",
      "Applications of Derivatives",
      "Integrals",
      "Applications of Integrals",
      "Differential Equations",
      "Vector Algebra",
      "Three Dimensional Geometry",
      "Linear Programming",
      "Probability",
    ],
  },

  Biology: {
    "Class 11": [
      "The Living World",
      "Biological Classification",
      "Plant Kingdom",
      "Animal Kingdom",
      "Morphology of Flowering Plants",
      "Anatomy of Flowering Plants",
      "Structural Organisation in Animals",
      "Cell: The Unit of Life",
      "Biomolecules",
      "Cell Cycle and Cell Division",
      "Photosynthesis in Higher Plants",
      "Respiration in Plants",
      "Plant Growth and Development",
      "Breathing and Exchange of Gases",
      "Body Fluids and Circulation",
      "Excretory Products and their Elimination",
      "Locomotion and Movement",
      "Neural Control and Coordination",
      "Chemical Coordination and Integration",
    ],

    "Class 12": [
      "Sexual Reproduction in Flowering Plants",
      "Human Reproduction",
      "Reproductive Health",
      "Principles of Inheritance and Variation",
      "Molecular Basis of Inheritance",
      "Evolution",
      "Human Health and Disease",
      "Microbes in Human Welfare",
      "Biotechnology: Principles and Processes",
      "Biotechnology and its Applications",
      "Organisms and Populations",
      "Ecosystem",
      "Biodiversity and Conservation",
    ],
  },
};

// =====================================================
// EMPTY MANUAL QUESTION FORM
// =====================================================

for (const [subject, byClass] of Object.entries(SCHOOL_CHAPTERS)) {
  CHAPTERS[subject] = { ...(CHAPTERS[subject] || {}), ...byClass };
}

const assertionReasonChoices = {
  optionA: "Both the assertion and the reason are true, and the reason correctly explains the assertion.",
  optionB: "Both the assertion and the reason are true, but the reason does not explain the assertion.",
  optionC: "The assertion is true, but the reason is false.",
  optionD: "The assertion is false, but the reason is true.",
  correctAnswer: "",
};

const emptyForm = {
  subject: "",
  exam: "",
  classLevel: "",
  chapter: "",
  difficulty: "",
  questionType: "mcq", responseFormat: "mcq",
  questionFormat: "standard",
  question: "",
  assertion: "",
  reason: "",
  casePassage: "",
  assertionChoices: assertionReasonChoices,
  optionA: "",
  optionB: "",
  optionC: "",
  optionD: "",
  correctAnswer: "",
  modelAnswer: "",
  keyPoints: "",
  maxMarks: "",
  evaluationInstructions: "",
  explanation: "",
};

function getManualQuestionText(form) {
  if (form.questionFormat === "assertion-reason") {
    const assertion = form.assertion.trim();
    const reason = form.reason.trim();
    return assertion && reason
      ? `Assertion (A): ${assertion}\n\nReason (R): ${reason}`
      : "";
  }

  const question = form.question.trim();
  if (form.questionFormat === "case-study") {
    const passage = form.casePassage.trim();
    return passage && question
      ? `Case study: ${passage}\n\nQuestion: ${question}`
      : "";
  }

  return question;
}

// =====================================================
// EMPTY AI IMPORT HINTS
// =====================================================

const emptyImportHints = {
  subject: "",
  exam: "",
  classLevel: "",
  chapter: "",
};

const emptyPdfImportRange = { startPage: "", endPage: "" };
const maxImportFileBytes = 30 * 1024 * 1024;

function parsePdfImportPage(value) {
  if (!value) return null;
  const page = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(page) || page < 1) {
    throw new Error("Enter a positive whole number for each page.");
  }
  return page;
}

// =====================================================
// ADMIN AUTH HELPERS
// =====================================================

function buildAdminHeaders(extraHeaders = {}) {
  return getAuthenticatedHeaders(extraHeaders);
}

// =====================================================
// NAVTA FINAL UNIVERSAL SCIENCE + MATH RENDERER
// =====================================================
//
// Robust for Physics, Chemistry, Maths and Biology.
//
// Key improvements:
// - Uses KaTeX directly with strict parsing.
// - Renders powers, subscripts, roots, fractions,
//   summations, products, limits, integrals and vectors.
// - Renders complete matrices/determinants with KaTeX.
// - Normalizes common Gemini/OCR mistakes.
// - Supports chemistry \ce{} and \pu{} via mhchem.
// - Converts nC_r style combinations to \binom{n}{r}.
// - Never exposes raw broken LaTeX to students.
// =====================================================

const NAVTA_LATEX_COMMANDS =
  "begin|end|sum|prod|int|iint|iiint|oint|lim|frac|dfrac|tfrac|sqrt|binom|cdot|times|div|alpha|beta|gamma|delta|epsilon|varepsilon|theta|vartheta|lambda|mu|nu|xi|pi|rho|sigma|tau|phi|varphi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Phi|Psi|Omega|sin|cos|tan|cot|sec|csc|log|ln|exp|det|text|mathrm|mathbf|mathit|mathbb|mathcal|left|right|neq|ne|leq|geq|approx|equiv|sim|propto|pm|mp|infty|vec|overrightarrow|overleftarrow|hat|bar|dot|ddot|partial|nabla|rightarrow|leftarrow|leftrightarrow|Rightarrow|Leftarrow|Leftrightarrow|therefore|because|in|notin|subset|subseteq|supset|supseteq|cup|cap|emptyset|forall|exists|degree|circ|angle|perp|parallel|ce|pu|underline|quad|qquad|enspace|thinspace";

function normaliseNavtaArrowSymbols(input = "") {
  let value = String(input ?? "");

  // Repair common JSON/AI/OCR damage first.
  value = value
    .replace(/\r(?=ightarrow\b)/g, "→")
    .replace(/\r(?=ightleftharpoons\b)/g, "⇌");

  const replacements = [
    [/\\\\rightleftharpoons\b/g, "⇌"],
    [/\\rightleftharpoons\b/g, "⇌"],
    [/\brightleftharpoons\b/g, "⇌"],
    [/\bightleftharpoons\b/g, "⇌"],

    [/\\\\leftrightharpoons\b/g, "⇋"],
    [/\\leftrightharpoons\b/g, "⇋"],
    [/\bleftrightharpoons\b/g, "⇋"],

    [/\\\\longleftrightarrow\b/g, "↔"],
    [/\\longleftrightarrow\b/g, "↔"],
    [/\blongleftrightarrow\b/g, "↔"],

    [/\\\\longrightarrow\b/g, "→"],
    [/\\longrightarrow\b/g, "→"],
    [/\blongrightarrow\b/g, "→"],

    [/\\\\longleftarrow\b/g, "←"],
    [/\\longleftarrow\b/g, "←"],
    [/\blongleftarrow\b/g, "←"],

    [/\\\\leftrightarrow\b/g, "↔"],
    [/\\leftrightarrow\b/g, "↔"],
    [/\bleftrightarrow\b/g, "↔"],

    [/\\\\rightarrow\b/g, "→"],
    [/\\rightarrow\b/g, "→"],
    [/\brightarrow\b/g, "→"],
    [/\bightarrow\b/g, "→"],

    [/\\\\leftarrow\b/g, "←"],
    [/\\leftarrow\b/g, "←"],
    [/\bleftarrow\b/g, "←"],

    [/\\\\Rightarrow\b/g, "⇒"],
    [/\\Rightarrow\b/g, "⇒"],
    [/\bRightarrow\b/g, "⇒"],

    [/\\\\Leftarrow\b/g, "⇐"],
    [/\\Leftarrow\b/g, "⇐"],
    [/\bLeftarrow\b/g, "⇐"],

    [/\\\\Leftrightarrow\b/g, "⇔"],
    [/\\Leftrightarrow\b/g, "⇔"],
    [/\bLeftrightarrow\b/g, "⇔"],
  ];

  replacements.forEach(([pattern, symbol]) => {
    value = value.replace(pattern, symbol);
  });

  // Collapse duplicate directional arrows introduced when AI/PDF extraction
  // supplies both a LaTeX arrow command and an already-rendered arrow.
  // Keep equilibrium/reversible arrows (⇌, ⇋, ↔, ⇔) unchanged.
  value = value
    .replace(/→(?:\s*→)+/g, "→")
    .replace(/←(?:\s*←)+/g, "←")
    .replace(/⇒(?:\s*⇒)+/g, "⇒")
    .replace(/⇐(?:\s*⇐)+/g, "⇐");

  return value;
}

function repairUnsupportedNavtaCommands(input = "") {
  return String(input ?? "")
    // Gemini sometimes emits \e for Euler's number / electron text.
    // KaTeX does not define \e, so render it as an ordinary e.
    .replace(/\\e(?![A-Za-z])/g, "e");
}

function repairLegacyNavtaLatex(input = "") {
  return String(input ?? "")
    .replace(/\r(?=ight\b)/g, "\\right")
    .replace(/\f(?=rac\b)/g, "\\frac")
    .replace(/\x08(?=egin\b)/g, "\\begin")
    .replace(/\t(?=heta\b)/g, "\\theta")
    .replace(/\t(?=imes\b)/g, "\\times")
    .replace(/\n(?=abla\b)/g, "\\nabla")
    .replace(/\n(?=eq\b)/g, "\\neq")
    .replace(/\n(?=u\b)/g, "\\nu");
}

function repairUnicodeScriptsInsideMath(input = "") {
  const subscriptMap = {
    "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4",
    "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9",
    "₊": "+", "₋": "-", "₌": "=", "₍": "(", "₎": ")",
  };

  const superscriptMap = {
    "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4",
    "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9",
    "⁺": "+", "⁻": "-", "⁼": "=", "⁽": "(", "⁾": ")",
  };

  return String(input ?? "")
    .replace(/[₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎]+/g, (match) => {
      const content = [...match]
        .map((character) => subscriptMap[character] || character)
        .join("");
      return `_{${content}}`;
    })
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾]+/g, (match) => {
      const content = [...match]
        .map((character) => superscriptMap[character] || character)
        .join("");
      return `^{${content}}`;
    });
}

function repairAccidentalSingleLetterLatexCommands(input = "") {
  // Gemini/OCR can emit \\K, \\C, \\A, \\G before a subscript,
  // superscript or delimiter. KaTeX treats those as commands.
  // Remove only an isolated one-letter command; valid commands such
  // as \\Gamma, \\frac, \\oplus, \\uparrow remain untouched.
  return String(input ?? "").replace(
    /\\([A-Za-z])(?=[_^+\-=(),.;:{}\[\]\s]|$)/g,
    "$1"
  );
}

function repairUnknownSingleLetterCommands(input = "") {
  // A lone backslash + Latin letter (for example \\x, \\K, \\A) is almost
  // always damage introduced by PDF extraction / JSON escaping. None of the
  // supported NAVTA math commands are one-letter commands. Keep escaped
  // backslashes (matrix row separators) untouched and turn only genuinely
  // unknown one-letter commands back into their literal variable.
  return String(input ?? "").replace(
    /(^|[^\\])\\([A-Za-z])(?![A-Za-z])/g,
    (_, prefix, letter) => `${prefix}${letter}`
  );
}

function hasBalancedNavtaBraces(input = "") {
  let depth = 0;
  const value = String(input ?? "");

  for (let index = 0; index < value.length; index += 1) {
    if (value[index] === "\\\\") {
      index += 1;
      continue;
    }
    if (value[index] === "{") depth += 1;
    if (value[index] === "}") depth -= 1;
    if (depth < 0) return false;
  }

  return depth === 0;
}

function repairBrokenMatrixRowSeparators(input = "") {
  const matrixEnvironmentPattern =
    /\\begin\{(matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|smallmatrix|array|cases|aligned|gathered)\}([\s\S]*?)\\end\{\1\}/g;

  return String(input ?? "").replace(
    matrixEnvironmentPattern,
    (fullMatch, environment, body) => {
      let repairedBody = "";
      let rowStart = 0;
      let cursor = 0;

      while (cursor < body.length) {
        // Preserve a correct LaTeX row separator exactly as-is.
        if (body[cursor] === "\\" && body[cursor + 1] === "\\") {
          repairedBody += "\\\\";
          cursor += 2;
          rowStart = repairedBody.length;
          continue;
        }

        // Gemini/JSON sometimes collapses a matrix row separator from "\\\\"
        // to a single slash before the first variable of the next row:
        //
        //   p+a & q+b & r+c \q+c & r+a & p+b
        //
        // If the current row already contains column separators (&), an
        // otherwise-invalid one-letter command is treated as the missing row
        // separator plus that variable. This fixes \q, \r, \p, etc. without
        // touching valid commands such as \frac, \sqrt, \alpha or \Gamma.
        if (body[cursor] === "\\") {
          const rest = body.slice(cursor);
          const oneLetterMatch = rest.match(
            /^\\([A-Za-z])(?=[_^+\-=(),.;:{}\[\]\s&]|$)/
          );

          if (oneLetterMatch) {
            const currentRow = repairedBody.slice(rowStart);
            const ampersandCount = (currentRow.match(/&/g) || []).length;

            if (ampersandCount > 0) {
              repairedBody += `\\\\ ${oneLetterMatch[1]}`;
              cursor += oneLetterMatch[0].length;
              rowStart = repairedBody.length;
              continue;
            }
          }
        }

        repairedBody += body[cursor];
        cursor += 1;
      }

      return `\\begin{${environment}}${repairedBody}\\end{${environment}}`;
    }
  );
}

function repairNavtaMathSegment(input = "") {
  let value = repairUnicodeScriptsInsideMath(input);
  value = repairBrokenMatrixRowSeparators(value);
  value = repairAccidentalSingleLetterLatexCommands(value);
  value = repairUnknownSingleLetterCommands(value);
  return value;
}

function normaliseNavtaLatex(input = "") {
  let value = repairUnsupportedNavtaCommands(
    repairLegacyNavtaLatex(
      normaliseNavtaArrowSymbols(input)
    )
  )
    .replace(/```(?:latex|tex|math)?/gi, "")
    .replace(/```/g, "")
    .replace(/\u00a0/g, " ")
    .replace(/\r\n?/g, "\n")
    .trim();

  if (!value) {
    return "";
  }

  // Convert Gemini/JSON double-escaped LaTeX commands
  // while preserving matrix row separators \\.
  value = value.replace(
    new RegExp(
      `\\\\\\\\(?=(?:${NAVTA_LATEX_COMMANDS})\\b)`,
      "g"
    ),
    "\\"
  );

  // Repair "\ sum" -> "\sum".
  value = value.replace(
    /\\\s+(?=[A-Za-z])/g,
    "\\"
  );

  // Common command aliases / OCR output.
  value = value
    .replace(/\\cdotp\b/g, "\\cdot")
    .replace(/\\operatorname\s*\{C\}/g, "C")
    .replace(/\\operatorname\s*\{sin\}/gi, "\\sin")
    .replace(/\\operatorname\s*\{cos\}/gi, "\\cos")
    .replace(/\\operatorname\s*\{tan\}/gi, "\\tan")
    .replace(/\\operatorname\s*\{cot\}/gi, "\\cot");

  // =====================================================
  // REPAIR COMBINATION / NCR NOTATION
  // =====================================================
  //
  // Gemini/OCR may produce any of:
  //
  // ^nC_r
  // ^nC_{r+1}
  // {}^nC_r
  // nC_r
  // n C_r
  //
  // The leading ^ in ^nC_r is NOT an exponent by
  // itself; it is old-style nCr notation. Remove it
  // completely and convert to valid KaTeX:
  //
  // \binom{n}{r}
  //
  // This fixes the "^binomnr" corruption that appeared
  // inside determinants and summations.
  // =====================================================

  value = value
    .replace(
      /\{\}\^\{?([A-Za-z0-9+\-]+)\}?\s*C_\{([^{}]+)\}/g,
      "\\binom{$1}{$2}"
    )
    .replace(
      /\{\}\^\{?([A-Za-z0-9+\-]+)\}?\s*C_([A-Za-z0-9+\-]+)/g,
      "\\binom{$1}{$2}"
    )
    .replace(
      /\^\{?([A-Za-z0-9+\-]+)\}?\s*C_\{([^{}]+)\}/g,
      "\\binom{$1}{$2}"
    )
    .replace(
      /\^\{?([A-Za-z0-9+\-]+)\}?\s*C_([A-Za-z0-9+\-]+)/g,
      "\\binom{$1}{$2}"
    )
    .replace(
      /\b([A-Za-z0-9]+)\s*C_\{([^{}]+)\}/g,
      "\\binom{$1}{$2}"
    )
    .replace(
      /\b([A-Za-z0-9]+)\s*C_([A-Za-z0-9+\-]+)/g,
      "\\binom{$1}{$2}"
    );

  // Make unbraced powers/subscripts safer when Gemini
  // emits simple command or alphanumeric operands.
  value = value
    .replace(
      /\^\\([A-Za-z]+)\b/g,
      "^{\\$1}"
    )
    .replace(
      /_\\([A-Za-z]+)\b/g,
      "_{\\$1}"
    );

  return value.trim();
}


// =====================================================
// NAVTA PHYSICS-SPECIFIC LATEX REPAIR
// =====================================================
//
// Additive only: the existing universal renderer above is left unchanged.
// This repairs common Physics AI/PDF notation damage before review/import,
// especially vectors, unit vectors, magnitudes, dot/cross products and
// escaped LaTeX. It runs ONLY when the classified subject is Physics.
// =====================================================

function normaliseNavtaPhysicsLatex(
  input = "",
  subject = ""
) {
  let value = String(input ?? "");

  if (
    String(subject || "")
      .trim()
      .toLowerCase() !== "physics"
  ) {
    return value;
  }

  if (!value) {
    return "";
  }

  const repairPhysicsMath = (segment = "") => {
    let math = String(segment ?? "");

    // Unicode combining-vector notation: P⃗, v⃗, A⃗ -> \vec{P}, etc.
    math = math.replace(
      /([A-Za-z])\u20D7/g,
      (_, symbol) => `\\vec{${symbol}}`
    );

    // Common Gemini/OCR vector forms.
    math = math
      .replace(
        /\\vec\s*\(\s*([A-Za-z])\s*\)/g,
        "\\vec{$1}"
      )
      .replace(
        /\\vec\s+([A-Za-z])\b/g,
        "\\vec{$1}"
      )
      .replace(
        /(?<!\\)\bvec\s*\{\s*([A-Za-z])\s*\}/g,
        "\\vec{$1}"
      )
      .replace(
        /(?<!\\)\bvec\s*\(\s*([A-Za-z])\s*\)/g,
        "\\vec{$1}"
      );

    // Unit-vector repairs: \hat(i), \hat i, hat{i} -> \hat{i}.
    math = math
      .replace(
        /\\hat\s*\(\s*([ijkxyz])\s*\)/gi,
        "\\hat{$1}"
      )
      .replace(
        /\\hat\s+([ijkxyz])\b/gi,
        "\\hat{$1}"
      )
      .replace(
        /(?<!\\)\bhat\s*\{\s*([ijkxyz])\s*\}/gi,
        "\\hat{$1}"
      )
      .replace(
        /(?<!\\)\bhat\s*\(\s*([ijkxyz])\s*\)/gi,
        "\\hat{$1}"
      );

    // Make valid Physics vector notation visually explicit.
    // KaTeX's short \\vec accent can be extremely subtle at the small
    // review-card font size. Use \\overrightarrow for Physics vectors so
    // P, Q, A, B, v, etc. visibly carry a vector arrow.
    math = math.replace(
      /\\vec\s*\{\s*([^{}]+?)\s*\}/g,
      "\\overrightarrow{$1}"
    );

    // Long-vector OCR variants.
    math = math
      .replace(
        /\\overrightarrow\s*\(\s*([A-Za-z]+)\s*\)/g,
        "\\overrightarrow{$1}"
      )
      .replace(
        /\\overleftarrow\s*\(\s*([A-Za-z]+)\s*\)/g,
        "\\overleftarrow{$1}"
      );

    // Physics operation aliases frequently returned as words.
    math = math
      .replace(
        /\\dotproduct\b/gi,
        "\\cdot"
      )
      .replace(
        /\\crossproduct\b/gi,
        "\\times"
      );

    // Repair magnitude bars when AI writes | \vec{P} |.
    math = math.replace(
      /\|\s*(\\(?:vec|overrightarrow)\{[^{}]+\})\s*\|/g,
      "\\lvert $1 \\rvert"
    );

    // Make common derivative notation valid when braces are omitted.
    math = math
      .replace(
        /\\frac\s+d([A-Za-z])\s+d([A-Za-z])/g,
        "\\frac{d$1}{d$2}"
      )
      .replace(
        /\\frac\s+\\partial\s*([A-Za-z])\s+\\partial\s*([A-Za-z])/g,
        "\\frac{\\partial $1}{\\partial $2}"
      );

    return math;
  };

  // Repair only mathematical regions when delimiters already exist.
  value = value
    .split(/(\$\$[\s\S]*?\$\$|\$[\s\S]*?\$)/g)
    .map((part) => {
      if (
        part.startsWith("$$") &&
        part.endsWith("$$")
      ) {
        return `$$${repairPhysicsMath(
          part.slice(2, -2)
        )}$$`;
      }

      if (
        part.startsWith("$") &&
        part.endsWith("$")
      ) {
        return `$${repairPhysicsMath(
          part.slice(1, -1)
        )}$`;
      }

      // Preserve prose, but repair Unicode vector combining marks because
      // these are unambiguous Physics notation even outside $...$.
      return part.replace(
        /([A-Za-z])\u20D7/g,
        (_, symbol) => `$\\vec{${symbol}}$`
      );
    })
    .join("");

  // Improve readability between adjacent inline equations and prose.
  value = value
    .replace(/\$(and|or|with|where|if|then)\$/gi, "$ $1 $")
    .replace(/\$\s*(and|or|with|where|if|then)(?=\$)/gi, "$ $1 ")
    .replace(/(and|or|with|where|if|then)\s*\$/gi, "$1 $");

  return value;
}

function humaniseNavtaLatex(input = "") {
  let value =
    normaliseNavtaLatex(
      input
    );

  if (!value) {
    return "";
  }

  const replacements = [
    [/\\alpha\b/g, "α"],
    [/\\beta\b/g, "β"],
    [/\\gamma\b/g, "γ"],
    [/\\delta\b/g, "δ"],
    [/\\epsilon\b/g, "ε"],
    [/\\varepsilon\b/g, "ε"],
    [/\\theta\b/g, "θ"],
    [/\\vartheta\b/g, "ϑ"],
    [/\\lambda\b/g, "λ"],
    [/\\mu\b/g, "μ"],
    [/\\nu\b/g, "ν"],
    [/\\xi\b/g, "ξ"],
    [/\\pi\b/g, "π"],
    [/\\rho\b/g, "ρ"],
    [/\\sigma\b/g, "σ"],
    [/\\tau\b/g, "τ"],
    [/\\phi\b/g, "φ"],
    [/\\varphi\b/g, "ϕ"],
    [/\\psi\b/g, "ψ"],
    [/\\omega\b/g, "ω"],
    [/\\Gamma\b/g, "Γ"],
    [/\\Delta\b/g, "Δ"],
    [/\\Theta\b/g, "Θ"],
    [/\\Lambda\b/g, "Λ"],
    [/\\Pi\b/g, "Π"],
    [/\\Sigma\b/g, "Σ"],
    [/\\Phi\b/g, "Φ"],
    [/\\Psi\b/g, "Ψ"],
    [/\\Omega\b/g, "Ω"],
    [/\\cdot\b/g, "·"],
    [/\\times\b/g, "×"],
    [/\\div\b/g, "÷"],
    [/\\pm\b/g, "±"],
    [/\\mp\b/g, "∓"],
    [/\\leq\b/g, "≤"],
    [/\\geq\b/g, "≥"],
    [/\\neq\b/g, "≠"],
    [/\\ne\b/g, "≠"],
    [/\\approx\b/g, "≈"],
    [/\\equiv\b/g, "≡"],
    [/\\propto\b/g, "∝"],
    [/\\infty\b/g, "∞"],
    [/\\rightarrow\b/g, "→"],
    [/\\leftarrow\b/g, "←"],
    [/\\leftrightarrow\b/g, "↔"],
    [/\\Rightarrow\b/g, "⇒"],
    [/\\Leftarrow\b/g, "⇐"],
    [/\\Leftrightarrow\b/g, "⇔"],
    [/\\therefore\b/g, "∴"],
    [/\\because\b/g, "∵"],
    [/\\perp\b/g, "⊥"],
    [/\\parallel\b/g, "∥"],
    [/\\angle\b/g, "∠"],
    [/\\circ\b/g, "°"],
  ];

  for (
    const [
      pattern,
      replacement
    ] of replacements
  ) {
    value =
      value.replace(
        pattern,
        replacement
      );
  }

  // Imported answer blanks can appear outside math delimiters.
  value = value
    .replace(/\\underline\s*\{(?:\s|\\(?:quad|qquad|enspace|thinspace)\b)*\}/g, "________")
    .replace(/\\underline\s*\{([^{}]*)\}/g, "$1")
    .replace(/\\(?:quad|qquad|enspace|thinspace)\b/g, " ")
    .replace(
      /\\sum_\{([^{}]+)\}\^\{([^{}]+)\}/g,
      "Σ[$1→$2]"
    )
    .replace(
      /\\prod_\{([^{}]+)\}\^\{([^{}]+)\}/g,
      "Π[$1→$2]"
    )
    .replace(
      /\\int_\{([^{}]+)\}\^\{([^{}]+)\}/g,
      "∫[$1→$2]"
    )
    .replace(
      /\\binom\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g,
      "C($1,$2)"
    )
    .replace(
      /\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g,
      "($1)/($2)"
    )
    .replace(
      /\\sqrt\s*\{([^{}]+)\}/g,
      "√($1)"
    )
    .replace(
      /\\(?:text|textrm|textbf|mathrm|mathbf|mathit|mathbb|mathcal|ce|pu)\s*\{([^{}]*)\}/g,
      "$1"
    )
    .replace(
      /\\begin\{[^{}]+\}|\\end\{[^{}]+\}/g,
      ""
    )
    .replace(
      /\\\\/g,
      " ; "
    )
    .replace(/&/g, " ")
    .replace(
      /\\([A-Za-z]+)\b/g,
      "$1"
    )
    .replace(/\\([%_$#{}])/g, "$1")
    .replace(/[{}]/g, "")
    .replace(
      /\s{2,}/g,
      " "
    );

  return value.trim();
}

function navtaKatexHtml(
  math,
  displayMode = false
) {
  const cleaned =
    repairNavtaMathSegment(
      normaliseNavtaLatex(
        math
      )
    );

  if (!cleaned) {
    return null;
  }

  // Do not send structurally broken expressions to KaTeX. The readable
  // fallback is safer for old AI imports with truncated braces.
  if (!hasBalancedNavtaBraces(cleaned)) {
    return null;
  }

  try {
    return katex.renderToString(
      cleaned,
      {
        displayMode,
        // Parse strictly here and catch failures silently below. This prevents
        // malformed historical AI/OCR LaTeX from creating KaTeX error markup
        // or repeatedly flooding DevTools.
        throwOnError: true,
        strict: "ignore",
        trust: false,
        output: "htmlAndMathml",
      }
    );
  } catch (
    error
  ) {
    // Never flood the browser console for malformed historical AI/OCR math.
    // The component below will use its readable fallback instead.
    return null;
  }
}

function NavtaMath({
  math = "",
  display = false,
  className = "",
}) {
  const html =
    navtaKatexHtml(
      math,
      display
    );

  if (!html) {
    const fallback =
      humaniseNavtaLatex(
        math
      );

    return display ? (
      <div
        className={
          className
        }
        style={{
          whiteSpace:
            "pre-wrap",
          overflowX:
            "auto",
          maxWidth:
            "100%"
        }}
      >
        {fallback}
      </div>
    ) : (
      <span
        className={
          className
        }
        style={{
          whiteSpace:
            "pre-wrap"
        }}
      >
        {fallback}
      </span>
    );
  }

  if (display) {
    return (
      <div
        className={
          className
        }
        style={{
          overflowX:
            "auto",
          maxWidth:
            "100%",
          margin:
            "8px 0"
        }}
        dangerouslySetInnerHTML={{
          __html: html
        }}
      />
    );
  }

  return (
    <span
      className={
        className
      }
      style={{
        display:
          "inline-block",
        verticalAlign:
          "middle",
        maxWidth:
          "100%"
      }}
      dangerouslySetInnerHTML={{
        __html: html
      }}
    />
  );
}

function wrapBareNavtaLatex(
  input = ""
) {
  let value =
    String(
      input ?? ""
    );

  // If Gemini forgot $ around a full matrix/determinant,
  // wrap only that environment.
  value = value.replace(
    /(?<!\$)(\\begin\{(?:matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|smallmatrix|cases|array|aligned|gathered)\}[\s\S]*?\\end\{(?:matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|smallmatrix|cases|array|aligned|gathered)\})(?!\$)/g,
    (math) =>
      `$${math}$`
  );

  return value;
}

function renderNavtaContent(
  input = ""
) {
  let value =
    normaliseNavtaLatex(
      input
    );

  if (!value) {
    return null;
  }

  value = value
    .replace(
      /\\\[([\s\S]*?)\\\]/g,
      (_, math) =>
        `$$${math}$$`
    )
    .replace(
      /\\\(([\s\S]*?)\\\)/g,
      (_, math) =>
        `$${math}$`
    );

  value =
    wrapBareNavtaLatex(
      value
    );

  const parts =
    value.split(
      /(\$\$[\s\S]*?\$\$|\$[\s\S]*?\$)/g
    );

  return parts.map(
    (
      part,
      index
    ) => {
      if (!part) {
        return null;
      }

      if (
        part.startsWith(
          "$$"
        ) &&
        part.endsWith(
          "$$"
        )
      ) {
        return (
          <NavtaMath
            key={`block-${index}`}
            math={
              part.slice(
                2,
                -2
              )
            }
            display
          />
        );
      }

      if (
        part.startsWith(
          "$"
        ) &&
        part.endsWith(
          "$"
        )
      ) {
        return (
          <NavtaMath
            key={`inline-${index}`}
            math={
              part.slice(
                1,
                -1
              )
            }
          />
        );
      }

      // Plain prose should remain untouched. If raw LaTeX
      // commands leak into prose, show a readable fallback.
      if (
        /\\(?:[A-Za-z]+|[%_$#{}])/.test(
          part
        )
      ) {
        return (
          <React.Fragment
            key={`text-${index}`}
          >
            {humaniseNavtaLatex(
              part
            )}
          </React.Fragment>
        );
      }

      return (
        <React.Fragment
          key={`text-${index}`}
        >
          {part}
        </React.Fragment>
      );
    }
  );
}



// =====================================================
// NAVTA SIMPLE SUBSCRIPT / SUPERSCRIPT NORMALIZER
// =====================================================
// Converts simple OCR/Gemini notation such as:
// SiCl_4 -> SiCl₄
// NH_4^+ -> NH₄⁺
// SO_4^{2-} -> SO₄²⁻
// x^2 -> x²
//
// Complex LaTeX such as \frac, matrices, integrals, etc.
// is left untouched for the existing KaTeX renderer.
// =====================================================

const NAVTA_SUBSCRIPT_MAP = {
  "0": "₀",
  "1": "₁",
  "2": "₂",
  "3": "₃",
  "4": "₄",
  "5": "₅",
  "6": "₆",
  "7": "₇",
  "8": "₈",
  "9": "₉",
  "+": "₊",
  "-": "₋",
  "=": "₌",
  "(": "₍",
  ")": "₎",
};

const NAVTA_SUPERSCRIPT_MAP = {
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
  "+": "⁺",
  "-": "⁻",
  "=": "⁼",
  "(": "⁽",
  ")": "⁾",
};

const convertNavtaScriptCharacters = (
  value,
  map
) =>
  String(value ?? "")
    .split("")
    .map(
      (character) =>
        map[character] || character
    )
    .join("");

const formatNavtaSimpleScripts = (
  input = ""
) => {
  const source = String(input ?? "");

  if (!source) {
    return "";
  }

  const formatPlainText = (plainText) => {
    let value = String(plainText ?? "");

    value = value.replace(
      /_\{([0-9+\-=()]+)\}/g,
      (_, content) =>
        convertNavtaScriptCharacters(
          content,
          NAVTA_SUBSCRIPT_MAP
        )
    );

    value = value.replace(
      /_([0-9+\-=()]+)/g,
      (_, content) =>
        convertNavtaScriptCharacters(
          content,
          NAVTA_SUBSCRIPT_MAP
        )
    );

    value = value.replace(
      /\^\{([0-9+\-=()]+)\}/g,
      (_, content) =>
        convertNavtaScriptCharacters(
          content,
          NAVTA_SUPERSCRIPT_MAP
        )
    );

    value = value.replace(
      /\^([0-9+\-=()]+)/g,
      (_, content) =>
        convertNavtaScriptCharacters(
          content,
          NAVTA_SUPERSCRIPT_MAP
        )
    );

    return value;
  };

  // Never convert LaTeX _{...} or ^{...} inside $...$ / $$...$$
  // to Unicode scripts. KaTeX should receive real LaTeX there.
  return source
    .split(/(\$\$[\s\S]*?\$\$|\$[\s\S]*?\$)/g)
    .map((part) => {
      if (
        (part.startsWith("$$") && part.endsWith("$$")) ||
        (part.startsWith("$") && part.endsWith("$"))
      ) {
        return part;
      }

      return formatPlainText(part);
    })
    .join("");
};


const NAVTA_VISUAL_MARKER =
  "[[NAVTA_VISUAL]]";

function getNavtaQuestionImage(question = {}) {
  // The student portal supports several legacy image shapes. The admin bank
  // must use the same saved image data rather than relying only on hasVisual.
  const candidates = [
    question?.questionImage,
    question?.image,
    question?.diagram,
    question?.visual,
    question?.originalAIQuestionImage,
    question?.imageData,
    question?.diagramData,
    question?.questionImageUrl,
    question?.imageUrl,
    question?.diagramUrl,
    question?.visualUrl,
  ];

  if (Array.isArray(question?.questionImages)) {
    candidates.push(...question.questionImages);
  }
  if (Array.isArray(question?.images)) {
    candidates.push(...question.images);
  }

  const toImage = (candidate) => {
    if (typeof candidate === "string") {
      const value = candidate.trim();
      if (!value) return null;
      // Direct URL, data URL, or base64 image.
      if (/^(https?:|\/|data:image\/|blob:)/i.test(value)) {
        return { url: value, altText: question?.visualDescription || "Question diagram" };
      }
      if (/^[A-Za-z0-9+/=\r\n]+$/.test(value) && value.length > 100) {
        return { url: `data:image/png;base64,${value.replace(/\s/g, "")}`, altText: question?.visualDescription || "Question diagram" };
      }
      return null;
    }
    if (!candidate || typeof candidate !== "object") return null;
    const url = String(
      candidate.url || candidate.src || candidate.secure_url ||
      candidate.imageUrl || candidate.imageURL || candidate.dataUrl ||
      candidate.dataURI || candidate.base64 || candidate.path || candidate.location || ""
    ).trim();
    if (!url) return null;
    const normalizedUrl = /^data:image\//i.test(url) || /^(https?:|\/|blob:)/i.test(url)
      ? url
      : (/^[A-Za-z0-9+/=\r\n]+$/.test(url) && url.length > 100
          ? `data:image/png;base64,${url.replace(/\s/g, "")}`
          : url);
    return {
      ...candidate,
      url: normalizedUrl,
      altText: String(candidate.altText || candidate.alt || question?.visualDescription || "Question diagram"),
    };
  };

  for (const candidate of candidates) {
    const image = toImage(candidate);
    if (image?.url) return { ...image, visualType: question?.visualType || "image" };
  }

  // Some imports keep the image nested in a crop/source object.
  for (const candidate of [question?.imageCrop, question?.imageSource, question?.visualSource]) {
    const image = toImage(candidate);
    if (image?.url) return { ...image, visualType: question?.visualType || "image" };
  }
  return null;
}

function NavtaVisual({
  image,
  className = "",
  shellClassName = "",
}) {
  return (
    <div
      className={
        shellClassName
      }
      style={{
        width: "100%",
        display: "flex",
        justifyContent: "center",
        margin: "12px 0 16px",
      }}
    >
      <img
        src={image.url}
        alt={image.altText || "Question image"}
        className={className}
        loading="eager"
        decoding="async"
        style={{
          display: "block",
          maxWidth: "100%",
          width: "auto",
          height: "auto",
          maxHeight: "420px",
          objectFit: "contain",
        }}
        onError={(event) => {
          event.currentTarget.style.display =
            "none";
        }}
      />
    </div>
  );
}

function NavtaQuestionContent({
  question,
  visualClassName = "",
  visualShellClassName = "",
}) {
  const text = matchingStem(String(question?.question || ''), question.matchColumns);

  const images = getQuestionAttachments(question);
  const fallback = images.length ? null : getNavtaQuestionImage(question);
  if (fallback) images.push(fallback);
  const imageOnly = images.length > 0 && question.imageCropSource === "admin-pdf-crop";
  const [beforeVisual, ...afterParts] = text.split(NAVTA_VISUAL_MARKER);

  return (
    <>
      {!imageOnly && renderNavtaContent(images.length ? beforeVisual : [beforeVisual, ...afterParts].join(""))}
      {images.map(image => <NavtaVisual key={image.url} image={image} className={visualClassName} shellClassName={visualShellClassName} />)}
      {!imageOnly && images.length > 0 && renderNavtaContent(afterParts.join(""))}
      <MatchColumnsView columns={question.matchColumns}/>
    </>
  );
}


// =====================================================
// MAIN COMPONENT
// =====================================================

export default function AdminNavtaTest() {
  const studioLocation = useLocation();
  const studioNavigate = useNavigate();
  const studioViews = [
    {id:'bank',label:'Question Bank',hash:'#navta-question-bank',icon:Database},
    {id:'manual',label:'Create Question',hash:'#manual-question-entry',icon:PenLine},
    {id:'advanced',label:'Advanced Formats',hash:'#advanced-question-entry',icon:ListTree},
    {id:'import',label:'Scan & Import',hash:'#ai-import',icon:FileUp},
    {id:'marking',label:'Marking Rules',hash:'#marking-rules',icon:SlidersHorizontal},
  ];
  const studioView = studioViews.find(view => view.hash === studioLocation.hash)?.id || 'bank';
  const bookImport = new URLSearchParams(window.location.search).get("bookImport") || "";
  const [adminNavtaIsDarkMode, setAdminNavtaIsDarkMode] =
    useState(() => {
      if (typeof document === "undefined") return true;
      return document.documentElement.classList.contains("dark");
    });

  useEffect(() => {
    if (typeof document === "undefined") return undefined;

    const readTheme = () => {
      const html = document.documentElement;
      const body = document.body;
      const storedTheme =
        localStorage.getItem("theme") ||
        localStorage.getItem("navta-theme") ||
        "";

      const explicitLight =
        html.classList.contains("light") ||
        body.classList.contains("light") ||
        html.getAttribute("data-theme") === "light" ||
        body.getAttribute("data-theme") === "light" ||
        storedTheme === "light";

      const explicitDark =
        html.classList.contains("dark") ||
        body.classList.contains("dark") ||
        html.getAttribute("data-theme") === "dark" ||
        body.getAttribute("data-theme") === "dark" ||
        storedTheme === "dark";

      if (explicitLight) {
        setAdminNavtaIsDarkMode(false);
        return;
      }

      if (explicitDark) {
        setAdminNavtaIsDarkMode(true);
        return;
      }

      // NAVTA's normal theme implementation uses the root .dark class.
      // When that class is absent, treat the site as light mode.
      setAdminNavtaIsDarkMode(false);
    };

    readTheme();

    const observer = new MutationObserver(readTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });

    window.addEventListener("storage", readTheme);

    return () => {
      observer.disconnect();
      window.removeEventListener("storage", readTheme);
    };
  }, []);


  // ===================================================
  // MANUAL QUESTION STATE
  // ===================================================

  const [form, setForm] =
    useState(emptyForm);
  const [manualAttachments, setManualAttachments] = useState([]);

  const isWrittenQuestion = form.exam === "Boards" && form.questionType !== "mcq";
  const isAssertionReason = form.questionFormat === "assertion-reason";
  const isCaseStudy = form.questionFormat === "case-study";
  const choiceFields = isAssertionReason ? form.assertionChoices : form;

  const [message, setMessage] =
    useState("");

  const [messageType, setMessageType] =
    useState("");

  const [loading, setLoading] =
    useState(false);

  // ===================================================
  // AI IMPORT STATE
  // ===================================================

  const [importFile, setImportFile] =
    useState(null);
  const importFileInputRef = useRef(null);
  const importInFlightRef = useRef(false);
  const importReplacementApprovalRef = useRef(null);
  const [importJobId, setImportJobId] = useState("");
  const [importRetryable, setImportRetryable] = useState(false);
  const { retrySeconds, beginCooldown } = useImportCooldown();
  const [pdfImportRange, setPdfImportRange] = useState(emptyPdfImportRange);
  const [importDocumentInfo, setImportDocumentInfo] = useState(null);
  const isPdfImport = /\.pdf$/i.test(importFile?.name || "");

  const [
    importHints,
    setImportHints
  ] = useState(
    emptyImportHints
  );

  const importPdfCheck = usePdfScanCheck(importFile, { target: 'question-studio', subject: importHints.subject, ...pdfImportRange });

  const [
    importLoading,
    setImportLoading
  ] = useState(false);

  const [
    approveLoading,
    setApproveLoading
  ] = useState(false);

  const [
    importMessage,
    setImportMessage
  ] = useState("");

  const [
    importMessageType,
    setImportMessageType
  ] = useState("");

  const [
    acceptedQuestions,
    setAcceptedQuestions
  ] = useState([]);

  const [
    droppedQuestions,
    setDroppedQuestions
  ] = useState([]);

  const [
    importSummary,
    setImportSummary
  ] = useState({
    detected: 0,
    accepted: 0,
    dropped: 0,
  });

  const [
    activeImportTab,
    setActiveImportTab
  ] = useState("accepted");
  const { user } = useAuth();
  const [imageUploading, setImageUploading] = useState(false);
  const [reviewCursor, setReviewCursor] = useState(null);
  const reviewDraft = useReviewDraft({
    ownerId: user?._id || user?.id, institutionId: selectedInstitution(), scope: 'studio:' + bookImport,
    active: Boolean(importJobId || acceptedQuestions.length || droppedQuestions.length),
    value: { importFile, importJobId, importHints, pdfImportRange, importDocumentInfo, acceptedQuestions,
      droppedQuestions, activeImportTab, importSummary, reviewCursor },
    onRestore: saved => {
      setImportFile(saved.importFile);
      setImportJobId(saved.importJobId);
      setImportHints(saved.importHints);
      setPdfImportRange(saved.pdfImportRange);
      setImportDocumentInfo(saved.importDocumentInfo);
      setAcceptedQuestions(saved.acceptedQuestions);
      setDroppedQuestions(saved.droppedQuestions);
      setActiveImportTab(saved.activeImportTab);
      setImportSummary(saved.importSummary);
      setReviewCursor(saved.reviewCursor);
      setImportRetryable(false);
      setImportMessage(saved.importJobId ? 'Use Recheck analysis to reconnect to this scan without uploading again.' : 'Your last review is open.');
      setImportMessageType('success');
      if (saved.activeImportTab === 'accepted') scrollToReview(saved.reviewCursor ?? saved.acceptedQuestions[0]?._importReviewId);
    }
  });
  const importBusy = importLoading || approveLoading || imageUploading;
  const waitingReview = reviewDraft.pending?.value;

  function scrollToReview(id) {
    if (id == null) return;
    requestAnimationFrame(() => document.getElementById('scan-review-' + id)?.scrollIntoView({ block: 'center' }));
  }

  function addReviewQuestion(format, droppedIndex) {
    const dropped = droppedQuestions[droppedIndex];
    const fresh = newScanQuestion(importHints, acceptedQuestions.at(-1), format);
    const row = dropped ? {
      ...fresh, ...dropped, _importReviewId: fresh._importReviewId, drop: false, dropReason: '', needsReview: true
    } : fresh;
    setAcceptedQuestions(current => [...current, row]);
    if (dropped) setDroppedQuestions(current => current.filter((_, index) => index !== droppedIndex));
    setImportSummary(current => ({ ...current, accepted: acceptedQuestions.length + 1,
      dropped: droppedQuestions.length - (dropped ? 1 : 0) }));
    setActiveImportTab('accepted');
    setReviewCursor(row._importReviewId);
    scrollToReview(row._importReviewId);
  }

  async function changeReviewImages(question, next) {
    if (importInFlightRef.current) return;
    const uploading = next.some(item => item.file);
    if (uploading) {
      importInFlightRef.current = true;
      setImageUploading(true);
    }
    try {
      const images = [];
      for (const item of next) {
        images.push(item.file ? { ...await uploadReviewImage(item.file), altText: item.altText || '' } : item);
      }
      setAcceptedQuestions(rows => rows.map(row => row._importReviewId === question._importReviewId
        ? { ...setScanImages(row, images), attachmentError: '' } : row));
    } catch (error) {
      setAcceptedQuestions(rows => rows.map(row => row._importReviewId === question._importReviewId
        ? { ...row, attachmentError: error.message } : row));
    } finally {
      if (uploading) {
        importInFlightRef.current = false;
        setImageUploading(false);
      }
    }
  }

  // ===================================================
  // SAVED QUESTION BANK MANAGEMENT
  // ===================================================

  const [
    savedQuestions,
    setSavedQuestions
  ] = useState([]);

  const [
    questionBankLoading,
    setQuestionBankLoading
  ] = useState(false);

  const [
    questionBankMessage,
    setQuestionBankMessage
  ] = useState("");

  const [
    deletingQuestionId,
    setDeletingQuestionId
  ] = useState("");

  const [
    deletingFilteredQuestions,
    setDeletingFilteredQuestions
  ] = useState(false);

  const [bankDialog, setBankDialog] = useState(null);
  const [bankAction, setBankAction] = useState("");
  const [bankDuplicates, setBankDuplicates] = useState([]);
  const [bankPagination, setBankPagination] = useState({ page: 1, pageCount: 1, total: 0 });
  const [appliedQuestionFilters, setAppliedQuestionFilters] = useState({});
  const bankRequest = useRef(0);

  // ===================================================
  // ADMIN IMAGE CROP EDITOR
  // ===================================================

  const [imageCropEditor, setImageCropEditor] = useState(null);
  const [imageCropSaving, setImageCropSaving] = useState(false);
  const [imageCropMessage, setImageCropMessage] = useState("");

  const [
    questionFilters,
    setQuestionFilters
  ] = useState({
    subject: "",
    exam: "",
    classLevel: "",
    chapter: "",
    difficulty: "",
    questionType: "", responseFormat: "",
    workflowStatus: bookImport ? "draft" : "",
    search: "",
    bookImport,
  });

  // ===================================================
  // SAVED QUESTION BANK HELPERS
  // ===================================================

  const fetchSavedQuestions =
    async (
      filters = questionFilters,
      page = 1
    ) => {
      const requestId = ++bankRequest.current;
      setQuestionBankLoading(
        true
      );

      setQuestionBankMessage(
        ""
      );
      setBankDuplicates([]);

      try {
        const params =
          new URLSearchParams({ page: String(page), pageSize: "25" });

        Object.entries(
          filters
        ).forEach(
          ([key, value]) => {
            if (
              String(
                value || ""
              ).trim()
            ) {
              params.set(
                key,
                String(
                  value
                ).trim()
              );
            }
          }
        );

        const query =
          params.toString();

        const response =
          await fetch(
            `/api/navta-test/questions${
              query
                ? `?${query}`
                : ""
            }`,
            {
              method: "GET",
              credentials:
                "include",
              headers:
                buildAdminHeaders(),
            }
          );

        let data = {};

        try {
          data =
            await response.json();
        } catch {
          data = {};
        }

        if (!response.ok) {
          throw new Error(
            data.message ||
              "Unable to load NAVTA TEST questions."
          );
        }

        if (requestId !== bankRequest.current) return;
        const questions = Array.isArray(data.questions) ? data.questions : data.data || [];
        setSavedQuestions(questions);
        setAppliedQuestionFilters(filters);
        setBankPagination({ page: data.page || 1, pageCount: data.pageCount || 1, total: data.total ?? questions.length });
      } catch (error) {
        if (requestId !== bankRequest.current) return;
        console.error(
          "NAVTA question bank load error:",
          error
        );

        setSavedQuestions(
          []
        );

        setQuestionBankMessage(
          error.message ||
            "Unable to load NAVTA TEST questions."
        );
      } finally {
        if (requestId === bankRequest.current) setQuestionBankLoading(false);
      }
    };

  const requestBankAction = async (question, path, body, attachments = null) => {
    const payload = { updatedAt: question.updatedAt ?? null, version: question.__v ?? null, ...body };
    const request = body
      ? attachments === null
        ? { body: JSON.stringify(payload), headers: { "Content-Type": "application/json" } }
        : questionAttachmentRequest(payload, attachments, true)
      : {};
    const response = await fetch(`/api/navta-test/questions/${question._id}${path}`, {
      method: body ? "PATCH" : "GET",
      credentials: "include",
      body: request.body,
      headers: buildAdminHeaders(request.headers),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "The question could not be updated.");
    return data;
  };

  const saveBankQuestion = async (question, changes, attachments) => {
    const data = await requestBankAction(question, "", { changes }, attachments);
    setBankDialog(null);
    await fetchSavedQuestions(appliedQuestionFilters, bankPagination.page);
    setBankDuplicates(data.duplicates || []);
    setQuestionBankMessage("Question changes saved.");
  };

  const changeBankWorkflow = async (question, workflowStatus) => {
    setBankAction(question._id);
    setBankDuplicates([]);
    try {
      await requestBankAction(question, "/workflow", { workflowStatus });
      await fetchSavedQuestions(appliedQuestionFilters, bankPagination.page);
      setQuestionBankMessage(`${question.caseStudy?.id ? "Case study" : "Question"} status changed to ${questionStatusLabels[workflowStatus].toLowerCase()}.`);
    } catch (error) {
      setQuestionBankMessage(error.message);
    } finally {
      setBankAction("");
    }
  };

  const checkBankDuplicates = async (question) => {
    setBankAction(question._id);
    setBankDuplicates([]);
    try {
      const data = await requestBankAction(question, "/duplicates");
      setBankDuplicates(data.duplicates || []);
      setQuestionBankMessage(data.duplicates?.length ? "Possible duplicates found." : "No matching questions found.");
      document.getElementById("navta-question-bank-results")?.scrollIntoView({ block: "nearest" });
    } catch (error) {
      setQuestionBankMessage(error.message);
    } finally {
      setBankAction("");
    }
  };

  const deleteSavedQuestion =
    async (
      question
    ) => {
      const questionId =
        question?._id ||
        question?.id;

      if (!questionId) {
        setQuestionBankMessage(
          "This question cannot be deleted because its ID is missing."
        );

        return;
      }

      const confirmed =
        window.confirm(
          "Delete this NAVTA TEST question permanently? This action cannot be undone."
        );

      if (!confirmed) {
        return;
      }

      setDeletingQuestionId(
        String(
          questionId
        )
      );

      setQuestionBankMessage(
        ""
      );

      try {
        const response =
          await fetch(
            `/api/navta-test/questions/${questionId}`,
            {
              method:
                "DELETE",
              credentials:
                "include",
              headers:
                buildAdminHeaders(),
            }
          );

        let data = {};

        try {
          data =
            await response.json();
        } catch {
          data = {};
        }

        if (!response.ok) {
          throw new Error(
            data.message ||
              "Unable to delete this question."
          );
        }

        await fetchSavedQuestions(appliedQuestionFilters, bankPagination.page);
        setQuestionBankMessage(
          data.message ||
            "Question deleted successfully."
        );
      } catch (error) {
        console.error(
          "NAVTA question delete error:",
          error
        );

        setQuestionBankMessage(
          error.message ||
            "Unable to delete this question."
        );
      } finally {
        setDeletingQuestionId(
          ""
        );
      }
    };

  // ===================================================
  // BULK DELETE FILTERED QUESTIONS
  // ===================================================

  const getActiveQuestionFilters =
    (
      filters = questionFilters
    ) => {
      return Object.fromEntries(
        Object.entries(
          filters
        )
          .map(
            ([key, value]) => [
              key,
              String(
                value || ""
              ).trim(),
            ]
          )
          .filter(
            (
              [
                ,
                value
              ]
            ) =>
              Boolean(
                value
              )
          )
      );
    };

  const getFilterDescription =
    (
      filters
    ) => {
      const labels = {
        subject:
          "Subject",
        exam:
          "Preparation",
        classLevel:
          "Class",
        chapter:
          "Chapter",
        difficulty:
          "Difficulty",
        questionType:
          "Question Type",
        workflowStatus:
          "Status",
        search:
          "Question search",
      };

      return Object.entries(
        filters
      )
        .map(
          ([key, value]) =>
            `${labels[key] || key}: ${value}`
        )
        .join("\n");
    };

  const deleteFilteredQuestions =
    async () => {
      const activeFilters =
        getActiveQuestionFilters();

      const filterEntries =
        Object.entries(
          activeFilters
        );

      if (
        filterEntries.length ===
        0
      ) {
        setQuestionBankMessage(
          "Select at least one filter before using bulk delete."
        );

        return;
      }

      const filterDescription =
        getFilterDescription(
          activeFilters
        );

      const subjectOnlyDelete =
        Boolean(
          activeFilters.subject
        ) &&
        filterEntries.length ===
          1;

      const warning =
        subjectOnlyDelete
          ? `Permanently delete all standalone ${activeFilters.subject} questions?\n\n${filterDescription}\n\nThis action cannot be undone.`
          : `Permanently delete standalone NAVTA TEST questions matching these filters?\n\n${filterDescription}\n\nThis action cannot be undone.`;

      const confirmed =
        window.confirm(
          warning
        );

      if (
        !confirmed
      ) {
        return;
      }

      setDeletingFilteredQuestions(
        true
      );

      setQuestionBankMessage(
        ""
      );

      try {
        const params =
          new URLSearchParams();

        filterEntries.forEach(
          ([key, value]) => {
            params.set(
              key,
              value
            );
          }
        );

        const response =
          await fetch(
            `/api/navta-test/questions/bulk?${params.toString()}`,
            {
              method:
                "DELETE",

              credentials:
                "include",

              headers:
                buildAdminHeaders(),
            }
          );

        let data = {};

        try {
          data =
            await response.json();
        } catch {
          data = {};
        }

        if (
          !response.ok
        ) {
          throw new Error(
            data.message ||
              "Unable to delete the filtered questions."
          );
        }

        await fetchSavedQuestions(
          questionFilters
        );
        setQuestionBankMessage(
          data.message || `${data.deletedCount || 0} filtered question(s) deleted successfully.`
        );
      } catch (
        error
      ) {
        console.error(
          "NAVTA filtered question delete error:",
          error
        );

        setQuestionBankMessage(
          error.message ||
            "Unable to delete the filtered questions."
        );
      } finally {
        setDeletingFilteredQuestions(
          false
        );
      }
    };

  const updateQuestionFilter =
    (
      field,
      value
    ) => {
      setQuestionFilters(
        (previous) => ({
          ...previous,
          [field]:
            value,
          ...(field ===
          "subject"
            ? {
                exam: "",
                classLevel:
                  "",
                chapter: "",
              }
            : {}),
          ...(field ===
          "classLevel"
            ? {
                chapter: "",
              }
            : {}),
        })
      );
    };

  const clearQuestionFilters =
    () => {
      const cleared = {
        subject: "",
        exam: "",
        classLevel: "",
        chapter: "",
        difficulty: "",
        questionType: "",
        workflowStatus: "",
        search: "",
      };

      setQuestionFilters(
        cleared
      );

      fetchSavedQuestions(
        cleared
      );
    };

  useEffect(() => {
    fetchSavedQuestions();
    // Initial question-bank load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ===================================================
  // MANUAL FORM HELPERS
  // ===================================================

  const updateField = (
    field,
    value
  ) => {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  const updateChoiceField = (field, value) => {
    if (!isAssertionReason) {
      updateField(field, value);
      return;
    }

    setForm((previous) => ({
      ...previous,
      assertionChoices: { ...previous.assertionChoices, [field]: value },
    }));
  };

  const handleQuestionTypeChange = (responseFormat) => {
    const questionType = QUESTION_FORMATS.find(format => format[0] === responseFormat)?.[2] || 'mcq';
    setForm((previous) => ({
      ...previous,
      questionType,
      responseFormat,
      questionFormat: questionType !== 'mcq' && ['assertion-reason', 'matching'].includes(previous.questionFormat)
        ? 'standard' : previous.questionFormat,
      maxMarks: previous.questionType === questionType ? previous.maxMarks : '',
    }));
  };

  const handleSubjectChange = (
    value
  ) => {
    setForm((previous) => ({
      ...previous,
      subject: value,
      exam: "",
      classLevel: "",
      chapter: "",
      questionType: "mcq", responseFormat: "mcq",
    }));

    setMessage("");
  };

  const handleClassChange = (
    value
  ) => {
    setForm((previous) => ({
      ...previous,
      classLevel: value,
      chapter: "",
      exam: examsForPreparation(previous.subject, value).includes(previous.exam) ? previous.exam : '',
    }));
  };

  const handleExamChange = (
    value
  ) => {
    setForm((previous) => ({
      ...previous,
      exam: value,
      classLevel: classesForPreparation(previous.subject, value).includes(previous.classLevel) ? previous.classLevel : '',
      chapter: classesForPreparation(previous.subject, value).includes(previous.classLevel) ? previous.chapter : '',
      questionType: "mcq", responseFormat: "mcq",
      optionA: "",
      optionB: "",
      optionC: "",
      optionD: "",
      correctAnswer: "",
      assertionChoices: assertionReasonChoices,
      modelAnswer: "",
      keyPoints: "",
      maxMarks: "",
      evaluationInstructions: "",
    }));
  };

  const availableExams =
    form.subject ? examsForPreparation(form.subject, form.classLevel) : [];

  const availableChapters =
    form.subject &&
    form.classLevel
      ? CHAPTERS[
          form.subject
        ]?.[
          form.classLevel
        ] || []
      : [];

  // ===================================================
  // MANUAL QUESTION SUBMIT
  // ===================================================

  const submitQuestion =
    async (event) => {
      event.preventDefault();
      const workflowStatus = event.nativeEvent?.submitter?.value === "draft" ? "draft" : "published";
    if (form.questionFormat === 'matching' && !validMatchColumns(form.matchColumns)) {
      setMessage('Complete 2–10 entries per column. Each label must be unique within its column.');
      setMessageType('error');
      return;
    }
    const questionText = getManualQuestionText(form);
      if (!questionText) {
        const requiredFields = {
          standard: "Enter the question.",
          "assertion-reason": "Enter both the assertion and the reason.",
          "case-study": "Enter the case study passage and its question.",
        };
        setMessage(requiredFields[form.questionFormat]);
        setMessageType("error");
        return;
      }

      setLoading(true);
      setMessage("");
      setMessageType("");

      try {
        const request = questionAttachmentRequest({
                  workflowStatus,
                  subject:
                    form.subject,

                  exam:
                    form.exam,

                  classLevel:
                    form.classLevel,

                  chapter:
                    form.chapter,

                  difficulty:
                    form.difficulty,

                  questionType:
                    form.exam ===
                    "Boards"
                      ? form.questionType
                      : "mcq",

      responseFormat: form.questionFormat === 'standard' ? (form.responseFormat || form.questionType) : form.questionFormat,
      ...(form.questionFormat === 'matching' && { matchColumns: form.matchColumns }),
                  question:
                    questionText,

                  options:
                    form.exam !==
                      "Boards" ||
                    form.questionType ===
                      "mcq"
                      ? [
                          choiceFields.optionA.trim(),
                          choiceFields.optionB.trim(),
                          choiceFields.optionC.trim(),
                          choiceFields.optionD.trim(),
                        ]
                      : [],

                  correctAnswer:
                    form.exam !==
                      "Boards" ||
                    form.questionType ===
                      "mcq"
                      ? Number(
                          choiceFields.correctAnswer
                        )
                      : undefined,

                  modelAnswer:
                    form.exam ===
                      "Boards" &&
                    form.questionType !==
                      "mcq"
                      ? form.modelAnswer.trim()
                      : "",

                  keyPoints:
                    form.exam ===
                      "Boards" &&
                    form.questionType !==
                      "mcq"
                      ? form.keyPoints
                          .split(
                            "\n"
                          )
                          .map(
                            (
                              item
                            ) =>
                              item.trim()
                          )
                          .filter(
                            Boolean
                          )
                      : [],

      maxMarks: form.maxMarks === '' ? undefined : Number(form.maxMarks),
      customMarks: !isWrittenQuestion && form.maxMarks !== '',

                  evaluationInstructions:
                    form.exam ===
                      "Boards" &&
                    form.questionType !==
                      "mcq"
                      ? form.evaluationInstructions.trim()
                      : "",

                  explanation:
                    form.explanation.trim(),
        }, manualAttachments);
        const response = await fetch("/api/navta-test/questions", {
          method: "POST",
          headers: buildAdminHeaders(request.headers),
          body: request.body,
        });

        let data = {};

        try {
          data =
            await response.json();
        } catch {
          data = {};
        }

        if (!response.ok) {
          throw new Error(
            data.message ||
              "Failed to add question. Please try again."
          );
        }

        const duplicateWarning = data.duplicates?.length ? ` ${data.duplicates.length} possible duplicate(s) found in the bank.` : "";
        setMessage(data.duplicateSkipped ? 'An exact copy already exists. The existing question was kept.' : `${workflowStatus === "draft" ? "Question saved as a draft." : "Question published."}${duplicateWarning}`);

        setMessageType(
          "success"
        );

        await fetchSavedQuestions();

        setForm(
          emptyForm
        );
        setManualAttachments([]);
      } catch (error) {
        console.error(
          "Navta TEST admin error:",
          error
        );

        setMessage(
          error.message ||
            "Unable to add question."
        );

        setMessageType(
          "error"
        );
      } finally {
        setLoading(false);
      }
    };

  // ===================================================
  // AI IMPORT HELPERS
  // ===================================================

  const updateImportHint = (
    field,
    value
  ) => {
    setImportHints(
      (previous) => {
        if (
          field ===
          "subject"
        ) {
          return {
            ...previous,
            subject:
              value,
            exam: "",
            classLevel: "",
            chapter: "",
          };
        }

        if (
          field ===
          "classLevel"
        ) {
          return {
            ...previous,
            classLevel:
              value,
            chapter: "",
            exam: examsForPreparation(previous.subject, value).includes(previous.exam) ? previous.exam : '',
          };
        }

        return {
          ...previous,
          [field]:
            value,
        };
      }
    );
  };

  const availableImportExams =
    importHints.subject ? examsForPreparation(importHints.subject, importHints.classLevel) : [];

  const availableImportChapters =
    importHints.subject &&
    importHints.classLevel
      ? CHAPTERS[
          importHints.subject
        ]?.[
          importHints.classLevel
        ] || []
      : [];

  // ===================================================
  // AI ACCURACY / REVIEW HELPERS
  // ===================================================

  const normaliseConfidence = (value) => {
    const number = Number(value);

    if (!Number.isFinite(number)) {
      return null;
    }

    // Gemini/backends sometimes return 92 instead of 0.92.
    if (number > 1 && number <= 100) {
      return Math.max(0, Math.min(1, number / 100));
    }

    return Math.max(0, Math.min(1, number));
  };

  const getQuestionReviewState = (question = {}) => {
    const chapterConfidence =
      normaliseConfidence(question.chapterConfidence);

    const answerConfidence =
      normaliseConfidence(question.answerConfidence);

    const classificationConfidence =
      normaliseConfidence(
        question.classificationConfidence ??
          question.overallConfidence
      );

    const chapterNeedsReview =
      chapterConfidence !== null &&
      chapterConfidence < 0.9;

    const answerNeedsReview =
      answerConfidence !== null &&
      answerConfidence < 0.85;

    const classificationNeedsReview =
      classificationConfidence !== null &&
      classificationConfidence < 0.9;

    return {
      chapterConfidence,
      answerConfidence,
      classificationConfidence,
      needsReview:
        Boolean(question.needsReview) ||
        Boolean(question.needsAnswerReview) ||
        chapterNeedsReview ||
        answerNeedsReview ||
        classificationNeedsReview,
    };
  };

  const normaliseAcceptedImportQuestion = (question = {}) => {
    const subject =
      importHints.subject ||
      question.subject ||
      "";

    const exam = ["short", "long"].includes(question.questionType)
      ? "Boards"
      : importHints.exam || question.exam || "";

    const classLevel =
      importHints.classLevel ||
      question.classLevel ||
      "";

    const allowedChapters =
      subject && classLevel
        ? CHAPTERS[subject]?.[classLevel] || []
        : [];

    const requestedChapter =
      importHints.chapter ||
      question.chapter ||
      "";

    // Never allow Gemini to silently invent a chapter name.
    // A manually selected chapter is authoritative. Otherwise
    // the AI chapter must exactly match the NAVTA whitelist.
    const chapter = importHints.chapter
      ? importHints.chapter
      : allowedChapters.includes(requestedChapter)
        ? requestedChapter
        : "";

    const reviewState =
      getQuestionReviewState(question);

    const matching = question.responseFormat === 'matching' || Boolean(question.matchColumns?.left?.length);
    return {
      ...question,
      ...(matching && { responseFormat: 'matching', questionType: 'mcq' }),
      question:
        formatNavtaSimpleScripts(
          normaliseNavtaPhysicsLatex(
            normaliseNavtaArrowSymbols(
              matchingStem(question.question, question.matchColumns)
            ),
            subject
          )
        ),

      options:
        Array.isArray(question.options)
          ? question.options.map(
              (option) =>
                formatNavtaSimpleScripts(
                  normaliseNavtaPhysicsLatex(
                    normaliseNavtaArrowSymbols(
                      option
                    ),
                    subject
                  )
                )
            )
          : [],

      explanation:
        formatNavtaSimpleScripts(
          normaliseNavtaPhysicsLatex(
            normaliseNavtaArrowSymbols(
              question.explanation
            ),
            subject
          )
        ),

      modelAnswer:
        formatNavtaSimpleScripts(
          normaliseNavtaPhysicsLatex(
            normaliseNavtaArrowSymbols(
              question.modelAnswer
            ),
            subject
          )
        ),

      keyPoints:
        Array.isArray(question.keyPoints)
          ? question.keyPoints.map(
              (point) =>
                formatNavtaSimpleScripts(
                  normaliseNavtaPhysicsLatex(
                    point,
                    subject
                  )
                )
            )
          : [],

      subject,
      exam,
      classLevel,
      chapter,
      needsReview:
        reviewState.needsReview ||
        Boolean(
          subject &&
            classLevel &&
            requestedChapter &&
            !chapter
        ),
      invalidChapter:
        Boolean(
          subject &&
            classLevel &&
            requestedChapter &&
            !chapter
        ),
    };
  };

  // ===================================================
  // AI ANALYZE FILE
  // ===================================================

  const clearImportReview = () => {
    importReplacementApprovalRef.current = null;
    setReviewCursor(null);
    setAcceptedQuestions([]);
    setDroppedQuestions([]);
    setImportSummary({ detected: 0, accepted: 0, dropped: 0 });
    setImportDocumentInfo(null);
    setActiveImportTab("accepted");
  };

  const preparedPdfMessage = usePreparedPdf('question-studio', (file, metadata) => {
    if (importInFlightRef.current || importJobId || acceptedQuestions.length || droppedQuestions.length) {
      throw new Error('Save or clear the current question review before loading another prepared PDF.');
    }
    setImportFile(file); setImportJobId(''); setImportRetryable(false); clearImportReview();
    setPdfImportRange(metadata.range || emptyPdfImportRange);
    setImportHints({ ...emptyImportHints, ...Object.fromEntries(['subject', 'classLevel', 'exam', 'chapter'].filter(key => typeof metadata[key] === 'string').map(key => [key, metadata[key]])) });
  });

  const chooseImportFile = (event) => {
    if (importInFlightRef.current) return;
    const file = event.target.files?.[0];
    if (!file) return;

    let error = "";
    if (!/\.(pdf|docx|txt)$/i.test(file.name)) {
      error = "Choose a PDF, DOCX or TXT file.";
    } else if (file.size === 0 || file.size > maxImportFileBytes) {
      error = "Choose a file larger than 0 bytes and no larger than 30 MB.";
    }
    if (error) {
      event.target.value = "";
      setImportMessage(error + " Your current file and review have been kept.");
      setImportMessageType("error");
      return;
    }
    if ((acceptedQuestions.length || droppedQuestions.length) && !window.confirm("Replace the selected file and clear its question review? Save or review these questions first. Questions from different files are not combined automatically.")) {
      event.target.value = "";
      return;
    }
    if (importJobId && !window.confirm("An analysis may still be running. Switch to a different file and stop checking that analysis?")) {
      event.target.value = "";
      return;
    }
    reviewDraft.discard();
    setImportFile(file);
    setImportJobId("");
    setImportRetryable(false);
    setPdfImportRange(emptyPdfImportRange);
    clearImportReview();
    setImportMessage("");
    setImportMessageType("");
  };

  const analyzeImportFile =
    async () => {
      if (importInFlightRef.current || retrySeconds > 0) return;
      if (!importJobId && isPdfImport && !importPdfCheck.approved) {
        setImportMessage(importPdfCheck.message); setImportMessageType('error'); return;
      }
      if (!importFile) {
        setImportMessage(
          "Please choose a PDF, DOCX or TXT file."
        );

        setImportMessageType(
          "error"
        );

        return;
      }

      let startPage = null;
      let endPage = null;
      if (isPdfImport) {
        try {
          startPage = parsePdfImportPage(pdfImportRange.startPage);
          endPage = parsePdfImportPage(pdfImportRange.endPage);
          if (startPage !== null && endPage !== null && startPage > endPage) {
            throw new Error("The last page must be on or after the first page.");
          }
        } catch (error) {
          setImportMessage(error.message);
          setImportMessageType("error");
          return;
        }
      }

      if (acceptedQuestions.length || droppedQuestions.length) {
        const sourceKey = JSON.stringify([pdfImportRange, importHints]);
        const approved = importReplacementApprovalRef.current;
        const sameApproval = approved?.file === importFile && approved?.sourceKey === sourceKey &&
          approved?.accepted === acceptedQuestions && approved?.dropped === droppedQuestions;
        if (!sameApproval && !window.confirm("Save or review the current questions first. If this analysis succeeds, its result will replace the current review. If it fails, your current review will be kept. Continue?")) return;
        importReplacementApprovalRef.current = { file: importFile, sourceKey, accepted: acceptedQuestions, dropped: droppedQuestions };
      }
      importInFlightRef.current = true;
      setImportLoading(true);
      setImportRetryable(false);
      setImportMessage(importJobId ? "Reconnecting to the existing analysis…" : "Uploading your file…");
      setImportMessageType("success");

      const wait = (milliseconds) =>
        new Promise((resolve) =>
          setTimeout(resolve, milliseconds)
        );

      const applyImportResult = (
        data = {}
      ) => {
        const acceptedRaw =
          Array.isArray(
            data.acceptedQuestions
          )
            ? data.acceptedQuestions
            : [];

        const accepted =
          acceptedRaw.map((question, index) => ({
            ...normaliseAcceptedImportQuestion(question),
        _importReviewId: index
      }));
      setReviewCursor(accepted[0]?._importReviewId ?? null);

        const dropped =
          Array.isArray(
            data.droppedQuestions
          )
            ? data.droppedQuestions.map(
                (question) => ({
                  ...question,
                  question:
                    formatNavtaSimpleScripts(
                      question.question
                    ),
                  options:
                    Array.isArray(
                      question.options
                    )
                      ? question.options.map(
                          (option) =>
                            formatNavtaSimpleScripts(
                              option
                            )
                        )
                      : [],
                  explanation:
                    formatNavtaSimpleScripts(
                      question.explanation
                    ),
                })
              )
            : [];

        setAcceptedQuestions(
          accepted
        );

        setDroppedQuestions(
          dropped
        );
        setImportDocumentInfo(
          isPdfImport && data.documentInfo
            ? { ...data.documentInfo, selectedRange: startPage !== null || endPage !== null }
            : null
        );

        setImportSummary({
          detected:
            data.summary
              ?.detected ??
            accepted.length +
              dropped.length,

          accepted:
            data.summary
              ?.accepted ??
            accepted.length,

          dropped:
            data.summary
              ?.dropped ??
            dropped.length,
        });

        setActiveImportTab(
          accepted.length > 0
            ? "accepted"
            : "dropped"
        );

        const partialNotice = partialImportNotice(data.documentInfo);
        setImportMessage(partialNotice ? "Partial analysis ready. Review the retained questions and the stop reason below." : data.message || "AI analysis completed.");

        setImportMessageType(
          partialNotice ? "warning" : "success"
        );
      };

      try {
        const formData =
          new FormData();

        formData.append(
          "file",
          importFile
        );
        if (startPage !== null) formData.append("startPage", String(startPage));
        if (endPage !== null) formData.append("endPage", String(endPage));

        if (
          importHints.subject
        ) {
          formData.append(
            "subject",
            importHints.subject
          );
        }

        if (
          importHints.exam
        ) {
          formData.append(
            "exam",
            importHints.exam
          );
        }

        if (
          importHints.classLevel
        ) {
          formData.append(
            "classLevel",
            importHints.classLevel
          );
        }

        if (
          importHints.chapter
        ) {
          formData.append(
            "chapter",
            importHints.chapter
          );
        }

        const fetchWithNetworkRetry = async (
          url,
          options,
          { retries = 3, retryDelay = 1800 } = {}
        ) => {
          let lastError = null;

          for (let attempt = 0; attempt <= retries; attempt += 1) {
            try {
              return await fetch(url, options);
            } catch (error) {
              lastError = error;
              const errorText = String(error?.message || "").toLowerCase();
              const isNetworkError =
                error instanceof TypeError ||
                errorText.includes("failed to fetch") ||
                errorText.includes("network");

              if (!isNetworkError || attempt >= retries) throw error;

              setImportMessage(
                `Network changed. Reconnecting to NAVTA AI... (${attempt + 1}/${retries})`
              );
              setImportMessageType("success");
              await wait(retryDelay * (attempt + 1));
            }
          }

          throw lastError || new Error("Unable to connect to NAVTA AI.");
        };

        let data = {};
        let jobId = importJobId;
        if (!jobId) {
        const response =
          await fetch(
            "/api/navta-test/import",
            {
              method: "POST",
              credentials: "include",
              headers: buildAdminHeaders(),
              body: formData,
            }
          );

        try {
          data =
            await response.json();
        } catch {
          data = {};
        }

        if (!response.ok) {
          throw importFailure(data, { status: response.status });
        }

        // Backward compatibility:
        // older/synchronous backend can still return questions immediately.
        if (
          Array.isArray(
            data.acceptedQuestions
          ) ||
          Array.isArray(
            data.droppedQuestions
          )
        ) {
          applyImportResult(
            data
          );
          return;
        }

        jobId =
          String(
            data.jobId || ""
          ).trim();

        if (!jobId) {
          throw new Error(
            "NAVTA AI started but no import job ID was returned."
          );
        }
        setImportJobId(jobId);
        }

        setImportMessage(
          data.message ||
            "NAVTA AI analysis started. Processing your file..."
        );

        setImportMessageType(
          "success"
        );

        // Poll every 2 seconds for up to ~15 minutes.
        const maxPolls = 450;
        const pollDeadline = Date.now() + 15 * 60 * 1000;

        for (
          let pollIndex = 0;
          pollIndex < maxPolls && Date.now() < pollDeadline;
          pollIndex += 1
        ) {
          await wait(2000);

          let jobResponse;

          try {
            jobResponse =
              await fetchWithNetworkRetry(
                `/api/navta-test/import/jobs/${encodeURIComponent(
                  jobId
                )}`,
                {
                  method: "GET",
                  credentials: "include",
                  headers: buildAdminHeaders(),
                },
                { retries: 3, retryDelay: 1500 }
              );
          } catch (pollNetworkError) {
            const errorText = String(
              pollNetworkError?.message || ""
            ).toLowerCase();

            if (
              pollNetworkError instanceof TypeError ||
              errorText.includes("failed to fetch") ||
              errorText.includes("network")
            ) {
              setImportMessage(
                "NAVTA AI is still processing. Network reconnecting..."
              );
              setImportMessageType("success");
              continue;
            }

            throw pollNetworkError;
          }

          let jobData = {};

          try {
            jobData =
              await jobResponse.json();
          } catch {
            jobData = {};
          }

          if (
            !jobResponse.ok
          ) {
            throw importFailure(jobData, { status: jobResponse.status, terminal: [404, 410].includes(jobResponse.status) });
          }

          const status =
            String(
              jobData.status || ""
            )
              .trim()
              .toLowerCase();

          if (
            status ===
            "completed"
          ) {
            setImportJobId("");
            // Support both:
            // { status, acceptedQuestions, ... }
            // and { status, result: { acceptedQuestions, ... } }
            const finalData =
              jobData.result &&
              typeof jobData.result ===
                "object"
                ? {
                    ...jobData.result,
                    message:
                      jobData.message ||
                      jobData.result
                        .message ||
                      "AI analysis completed.",
                  }
                : jobData;

            applyImportResult(
              finalData
            );

            return;
          }

          if (
            status === "failed"
          ) {
            throw importFailure(jobData, { terminal: true });
          }

          if (
            status ===
              "queued" ||
            status ===
              "processing"
          ) {
            const progress = jobData.progress;
            const detail = progress?.message || jobData.message || "NAVTA AI is analysing your file.";
            const completed = progress?.completedPages;
            const total = progress?.totalPages;
            const pageProgress = Number.isInteger(completed) && Number.isInteger(total) && total > 0
              ? ` Pages processed: ${completed} of ${total}.`
              : "";
            setImportMessage(detail + pageProgress);

            setImportMessageType(
              "success"
            );

            continue;
          }

          // A completed payload may occasionally arrive without a status.
          if (
            Array.isArray(
              jobData.acceptedQuestions
            ) ||
            Array.isArray(
              jobData.droppedQuestions
            )
          ) {
            setImportJobId("");
            applyImportResult(
              jobData
            );

            return;
          }
        }

        throw new Error(
          "Analysis is still pending. Choose Recheck analysis to reconnect to this job without uploading again."
        );
      } catch (error) {
        console.error(
          "NAVTA AI import error:",
          error
        );

        if (error.terminal) setImportJobId("");
        const failure = importFailure(error);
        setImportRetryable(failure.retryable);
        beginCooldown(failure.retryable ? failure.retryAfter : 0);
        setImportMessage(
          error instanceof TypeError
            ? "Connection interrupted. Recheck the existing analysis if it has already started."
            : importRecoveryMessage(error, Boolean(importFile))
        );

        setImportMessageType(
          "error"
        );
      } finally {
        importInFlightRef.current = false;
        setImportLoading(
          false
        );
      }
    };

  // ===================================================
  // UPDATE ACCEPTED AI QUESTION
  // ===================================================

  const updateAcceptedQuestion =
    (
      index,
      field,
      value
    ) => {
      setAcceptedQuestions(
        (previous) =>
          previous.map(
            (
              question,
              questionIndex
            ) => {
              if (
                questionIndex !==
                index
              ) {
                return question;
              }

              let updated = field === 'format'
                ? changeScanFormat(question, value)
                : { ...question, [field]: value };
              if (field === 'maxMarks') {
                updated.marksEstimated = false;
                updated.customMarks = updated.questionType === 'mcq' && value !== '';
              }
              if (field === 'exam' && value !== 'Boards' && updated.questionType !== 'mcq') {
                updated = changeScanFormat(updated, 'mcq');
              }
              updated.importValidationError = '';

              if (
                field ===
                "subject"
              ) {
                updated = {
                  ...updated,
                  exam: "",
                  classLevel:
                    "",
                  chapter: "",
                };
              }

              if (
                field ===
                "classLevel"
              ) {
                updated = {
                  ...updated,
                  chapter: "",
                };
              }

              if (
                field ===
                  "exam" &&
                value !==
                  "Boards"
              ) {
                updated = {
                  ...updated,
                  questionType:
                    "mcq",
                  modelAnswer:
                    "",
                  keyPoints:
                    [],
                };
              }

              return updated;
            }
          )
      );
    };

  // ===================================================
  // UPDATE AI OPTION
  // ===================================================

  const updateAcceptedOption =
    (
      questionIndex,
      optionIndex,
      value
    ) => {
      setAcceptedQuestions(
        (previous) =>
          previous.map(
            (
              question,
              index
            ) => {
              if (
                index !==
                questionIndex
              ) {
                return question;
              }

              const options =
                Array.isArray(
                  question.options
                )
                  ? [
                      ...question.options,
                    ]
                  : [
                      "",
                      "",
                      "",
                      "",
                    ];

              options[
                optionIndex
              ] = value;

              return {
                ...question,
                options,
              };
            }
          )
      );
    };

  // ===================================================
  // REMOVE ACCEPTED QUESTION
  // ===================================================

  const removeAcceptedQuestion =
    (index) => {
      const removed =
        acceptedQuestions[
          index
        ];

    if (reviewCursor === removed?._importReviewId) {
      setReviewCursor((acceptedQuestions[index + 1] || acceptedQuestions[index - 1])?._importReviewId ?? null);
    }
      setAcceptedQuestions(
        (previous) =>
          previous.filter(
            (
              _,
              questionIndex
            ) =>
              questionIndex !==
              index
          )
      );

      setDroppedQuestions(
        (previous) => [
          ...previous,
          {
            ...removed,
            drop: true,
            dropReason:
              "Removed manually by admin during review.",
          },
        ]
      );

      setImportSummary(
        (previous) => ({
          detected:
            previous.detected,

          accepted:
            Math.max(
              0,
              previous.accepted -
                1
            ),

          dropped:
            previous.dropped +
            1,
        })
      );
    };

  // ===================================================
  // APPROVE ACCEPTED QUESTIONS
  // ===================================================

  const approveAcceptedQuestions =
    async (workflowStatus) => {
      if (importInFlightRef.current) return;
      if (
        acceptedQuestions.length ===
        0
      ) {
        setImportMessage(
          "There are no accepted questions to approve."
        );

        setImportMessageType(
          "error"
        );

        return;
      }

    const problem = acceptedQuestions.findIndex(question => scanError(question));
    if (problem >= 0) {
      const current = acceptedQuestions[problem];
      setAcceptedQuestions(rows => rows.map((row, index) => index === problem
        ? { ...row, needsReview: true, importValidationError: scanError(row) } : row));
      scrollToReview(current._importReviewId);
      setImportMessage('Question ' + (problem + 1) + ' · ' + scanError(current));
      setImportMessageType('error');
      return;
    }
      importInFlightRef.current = true;
      setApproveLoading(
        true
      );

      setImportMessage(
        ""
      );

      try {
        const response =
          await fetch(
            "/api/navta-test/import/confirm",
            {
              method:
                "POST",

              credentials:
                "include",

              headers:
                buildAdminHeaders({
                  "Content-Type":
                    "application/json",
                }),

              body:
                JSON.stringify({
                  workflowStatus,
              questions: acceptedQuestions.map(({ _importReviewId, attachmentError, ...question }) => ({
                ...question, maxMarks: question.maxMarks === '' ? undefined : question.maxMarks
              })),
                }),
            }
          );

        let data = {};

        try {
          data =
            await response.json();
        } catch {
          data = {};
        }

        if (!response.ok) {
          const reason = data.rejectedQuestions?.[0]?.reasons?.join(" ");
          throw new Error(reason || data.message || "Failed to import approved questions.");
        }

        const rejected =
          Array.isArray(
            data.rejectedQuestions
          )
            ? data.rejectedQuestions
            : [];

        const remaining = rejected.flatMap(item => {
          const question = acceptedQuestions[item.index];
          if (!question) return [];
          return [{ ...question, importValidationError: item.reasons?.join(" ") || item.reason || "Check this question before saving again." }];
        });
      setAcceptedQuestions(remaining);
      setReviewCursor(remaining[0]?._importReviewId ?? null);
      if (!remaining.length && !droppedQuestions.length) reviewDraft.discard();
      setImportSummary(previous => ({ ...previous, accepted: remaining.length }));

        setImportMessage(
          data.message ||
            "Questions imported successfully."
        );

        setImportMessageType(
          "success"
        );

        await fetchSavedQuestions();
      } catch (error) {
        console.error(
          "NAVTA AI confirm error:",
          error
        );

        setImportMessage(
          error.message ||
            "Unable to import approved questions."
        );

        setImportMessageType(
          "error"
        );
      } finally {
        importInFlightRef.current = false;
        setApproveLoading(
          false
        );
      }
    };

  // ===================================================
  // RESET AI IMPORT
  // ===================================================

  const resetAIImport = () => {
    if (importInFlightRef.current) return;
    if ((importJobId || acceptedQuestions.length || droppedQuestions.length) &&
        !window.confirm('Discard the current review and local draft? This stops tracking any running scan.')) return;
    reviewDraft.discard();
    if (importFileInputRef.current) importFileInputRef.current.value = "";
    setImportJobId("");
    setImportRetryable(false);
    setImportFile(
      null
    );

    setImportHints(
      emptyImportHints
    );

    setPdfImportRange(emptyPdfImportRange);
    clearImportReview();

    setImportMessage(
      ""
    );

    setImportMessageType(
      ""
    );

  };

  const prepareMissingPdfRange = () => {
    if (importInFlightRef.current || importJobId) return;
    const range = firstMissingImportRange(importDocumentInfo);
    if (!range) return;
    if (!window.confirm("Review and save the current questions first. Prepare pages " + range.startPage + "–" + range.endPage + " for a separate scan? This only fills the page range; it does not start analysis or combine results.")) return;
    setPdfImportRange({ startPage: String(range.startPage), endPage: String(range.endPage) });
    importReplacementApprovalRef.current = null;
    setImportRetryable(false);
    setImportMessage("Pages " + range.startPage + "–" + range.endPage + " are ready for a separate scan. Your current review is still here. Save or review it before starting the next analysis.");
    setImportMessageType("warning");
  };

  // ===================================================
  // ADMIN QUESTION IMAGE CROP HELPERS
  // Supports both:
  // 1. AI Review questions BEFORE import
  // 2. Saved MongoDB questions AFTER import
  // ===================================================

  const getEditableQuestionImage = (question = {}) => {
    const primary =
      question?.questionImage;

    if (
      typeof primary === "string" &&
      primary.trim()
    ) {
      return {
        url: primary.trim(),
        altText:
          String(
            question?.visualDescription ||
              question?.questionNumber ||
              "NAVTA question visual"
          ).trim() ||
          "NAVTA question visual",
      };
    }

    if (
      primary &&
      typeof primary === "object" &&
      String(primary.url || "").trim()
    ) {
      return {
        ...primary,
        url: String(primary.url).trim(),
        altText:
          String(
            primary.altText ||
              question?.visualDescription ||
              question?.questionNumber ||
              "NAVTA question visual"
          ).trim() ||
          "NAVTA question visual",
      };
    }

    const extra =
      Array.isArray(question?.questionImages)
        ? question.questionImages.find(
            (image) =>
              (typeof image === "string" &&
                image.trim()) ||
              (image &&
                typeof image === "object" &&
                String(image.url || "").trim())
          )
        : null;

    if (typeof extra === "string") {
      return {
        url: extra.trim(),
        altText:
          String(
            question?.visualDescription ||
              question?.questionNumber ||
              "NAVTA question visual"
          ).trim() ||
          "NAVTA question visual",
      };
    }

    if (extra?.url) {
      return {
        ...extra,
        url: String(extra.url).trim(),
        altText:
          String(
            extra.altText ||
              question?.visualDescription ||
              question?.questionNumber ||
              "NAVTA question visual"
          ).trim() ||
          "NAVTA question visual",
      };
    }

    return null;
  };

  const openImageCropEditor = (question) => {
    const questionId =
      question?._id ||
      question?.id;

    const image =
      getEditableQuestionImage(
        question
      );

    if (!questionId || !image?.url) {
      setQuestionBankMessage(
        "This question does not have an editable saved image."
      );
      return;
    }

    setImageCropMessage("");

    setImageCropEditor({
      mode: "saved",
      questionId:
        String(questionId),
      imageUrl: image.url,
      altText:
        image.altText ||
        "NAVTA question visual",
      crop: {
        x: 0.05,
        y: 0.05,
        width: 0.9,
        height: 0.9,
      },
      dragStart: null,
    });
  };

  const openReviewImageCropEditor = (question, index, image, imageIndex) => {

    if (!image?.url) {
      setImportMessage(
        "This AI review question does not have an editable image."
      );
      setImportMessageType(
        "error"
      );
      return;
    }

    setImageCropMessage("");

    setImageCropEditor({
      mode: "review",
      reviewIndex: index,
      imageIndex,
      imageUrl: image.url,
      image,
      altText:
        image.altText ||
        "NAVTA question visual",
      crop: {
        x: 0.05,
        y: 0.05,
        width: 0.9,
        height: 0.9,
      },
      dragStart: null,
    });
  };

  const closeImageCropEditor = () => {
    if (imageCropSaving) return;

    setImageCropEditor(null);
    setImageCropMessage("");
  };

  const getCropPoint = (event) => {
    const rect =
      event.currentTarget.getBoundingClientRect();

    return {
      x: Math.max(
        0,
        Math.min(
          1,
          (event.clientX - rect.left) /
            rect.width
        )
      ),
      y: Math.max(
        0,
        Math.min(
          1,
          (event.clientY - rect.top) /
            rect.height
        )
      ),
    };
  };

  const beginCropSelection = (
    event
  ) => {
    if (
      !imageCropEditor ||
      imageCropSaving
    ) {
      return;
    }

    event.currentTarget.setPointerCapture?.(
      event.pointerId
    );

    const point =
      getCropPoint(event);

    setImageCropEditor(
      (previous) => ({
        ...previous,
        dragStart: point,
        crop: {
          x: point.x,
          y: point.y,
          width: 0.001,
          height: 0.001,
        },
      })
    );
  };

  const moveCropSelection = (
    event
  ) => {
    if (
      !imageCropEditor?.dragStart ||
      imageCropSaving
    ) {
      return;
    }

    const point =
      getCropPoint(event);

    const start =
      imageCropEditor.dragStart;

    setImageCropEditor(
      (previous) => ({
        ...previous,
        crop: {
          x: Math.min(
            start.x,
            point.x
          ),
          y: Math.min(
            start.y,
            point.y
          ),
          width: Math.max(
            0.001,
            Math.abs(
              point.x - start.x
            )
          ),
          height: Math.max(
            0.001,
            Math.abs(
              point.y - start.y
            )
          ),
        },
      })
    );
  };

  const endCropSelection = () =>
    setImageCropEditor(
      (previous) =>
        previous
          ? {
              ...previous,
              dragStart: null,
            }
          : previous
    );

  const resetCropSelection = () =>
    setImageCropEditor(
      (previous) =>
        previous
          ? {
              ...previous,
              crop: {
                x: 0.05,
                y: 0.05,
                width: 0.9,
                height: 0.9,
              },
              dragStart: null,
            }
          : previous
    );

  const applyImageCrop = async () => {
    if (!imageCropEditor) {
      return;
    }

    const { crop } =
      imageCropEditor;

    if (
      !crop ||
      crop.width < 0.01 ||
      crop.height < 0.01
    ) {
      setImageCropMessage(
        "Draw a larger crop area first."
      );
      return;
    }

    setImageCropSaving(true);
    setImageCropMessage("");

    try {
      // =============================================
      // PRE-IMPORT AI REVIEW CROP
      // =============================================
      if (
        imageCropEditor.mode ===
        "review"
      ) {
        const reviewIndex =
          Number(
            imageCropEditor.reviewIndex
          );

        const currentQuestion =
          acceptedQuestions[
            reviewIndex
          ];

        const imageIndex = imageCropEditor.imageIndex ?? 0;
        const currentImage = getQuestionAttachments(currentQuestion)[imageIndex] || getEditableQuestionImage(currentQuestion);

        if (
          !currentQuestion ||
          !currentImage?.url
        ) {
          throw new Error(
            "The AI review image is no longer available."
          );
        }

        const response =
          await fetch(
            "/api/navta-test/import/crop-image",
            {
              method: "POST",
              credentials:
                "include",
              headers:
                buildAdminHeaders({
                  "Content-Type":
                    "application/json",
                }),
              body:
                JSON.stringify({
                  image:
                    currentImage,
                  sourcePage:
                    currentImage.sourcePage ||
                    currentQuestion.sourcePage ||
                    currentQuestion
                      ?.sourceDocument
                      ?.pageNumber ||
                    null,
                  crop,
                }),
            }
          );

        let data = {};

        try {
          data =
            await response.json();
        } catch {
          data = {};
        }

        if (!response.ok) {
          throw new Error(
            data.message ||
              "Unable to crop this AI review image."
          );
        }

        const nextImage =
          data.questionImage;

        if (!nextImage?.url) {
          throw new Error(
            "The crop service did not return a valid image."
          );
        }

        setAcceptedQuestions(
          (previous) =>
            previous.map(
              (item, itemIndex) => {
                if (
                  itemIndex !==
                  reviewIndex
                ) {
                  return item;
                }

              const images = getQuestionAttachments(item);
              const original = images[imageIndex]?.originalCrop || currentImage;
              images[imageIndex] = { ...nextImage, altText: currentImage.altText || nextImage.altText, originalCrop: original };
              return {
                ...item,
                questionImage: images[0],
                questionImages: images,
                ...(imageIndex === 0 && {
                  originalAIQuestionImage: item.originalAIQuestionImage || original,
                  imageCropSource: data.imageCropSource || 'admin-ai-crop', adminImageCrop: data.crop || crop
                }),
                hasVisual: true,
                visualType: item.visualType && item.visualType !== 'none' ? item.visualType : 'other',
              };
              }
            )
        );

        setImportMessage(
          "Question image cropped successfully. Review it, then use Approve & Import."
        );
        setImportMessageType(
          "success"
        );
        setImageCropEditor(null);
        return;
      }

      // =============================================
      // SAVED QUESTION CROP
      // =============================================
      if (
        !imageCropEditor.questionId
      ) {
        throw new Error(
          "Saved question ID is missing."
        );
      }

      const response =
        await fetch(
          `/api/navta-test/questions/${imageCropEditor.questionId}/crop-ai-image`,
          {
            method: "POST",
            credentials:
              "include",
            headers:
              buildAdminHeaders({
                "Content-Type":
                  "application/json",
              }),
            body:
              JSON.stringify({
                crop,
              }),
          }
        );

      let data = {};

      try {
        data =
          await response.json();
      } catch {
        data = {};
      }

      if (!response.ok) {
        throw new Error(
          data.message ||
            "Unable to crop this image."
        );
      }

      await fetchSavedQuestions(
        questionFilters
      );

      setQuestionBankMessage(
        "Question image cropped successfully."
      );

      setImageCropEditor(null);
    } catch (error) {
      console.error(
        "NAVTA admin image crop error:",
        error
      );

      setImageCropMessage(
        error.message ||
          "Unable to crop this image."
      );
    } finally {
      setImageCropSaving(false);
    }
  };

  const resetReviewQuestionImage = (question, index, imageIndex) => {
    const images = getQuestionAttachments(question);
    const original = images[imageIndex]?.originalCrop || (imageIndex === 0 && question.originalAIQuestionImage);
    if (!original) return;
    images[imageIndex] = typeof original === 'string' ? { url: original } : original;
    setAcceptedQuestions(rows => rows.map((item, i) => i === index
      ? { ...item, questionImage: images[0], questionImages: images,
          ...(imageIndex === 0 && { imageCropSource: 'ai', originalAIQuestionImage: null, adminImageCrop: undefined }) }
      : item));
    setImportMessage('Original image restored.');
    setImportMessageType('success');
  };

  const resetSavedQuestionImage = async (
    question
  ) => {
    const questionId =
      question?._id ||
      question?.id;

    if (!questionId) return;

    try {
      const response =
        await fetch(
          `/api/navta-test/questions/${questionId}/reset-ai-image`,
          {
            method: "POST",
            credentials:
              "include",
            headers:
              buildAdminHeaders({
                "Content-Type":
                  "application/json",
              }),
          }
        );

      let data = {};

      try {
        data =
          await response.json();
      } catch {
        data = {};
      }

      if (!response.ok) {
        throw new Error(
          data.message ||
            "Unable to reset this image."
        );
      }

      await fetchSavedQuestions(
        questionFilters
      );

      setQuestionBankMessage(
        "Question image reset to the original AI crop."
      );
    } catch (error) {
      console.error(
        "NAVTA admin image reset error:",
        error
      );

      setQuestionBankMessage(
        error.message ||
          "Unable to reset this image."
      );
    }
  };

  // ===================================================
  // IMPORT REVIEW AVAILABLE?
  // ===================================================

  const hasImportResults =
    useMemo(
      () =>
        acceptedQuestions.length >
          0 ||
        droppedQuestions.length >
          0 ||
        importSummary.detected >
          0,
      [
        acceptedQuestions,
        droppedQuestions,
        importSummary,
      ]
    );
  const missingImportRange = firstMissingImportRange(importDocumentInfo);

  // ===================================================
  // RENDER
  // ===================================================

  return (
    <>
      <style>{`
        * {
          box-sizing: border-box;
        }

        .admin-navta-test-page {
          min-height: 100vh;
          padding: 40px 24px;
          background: #0b1220;
          color: #ffffff;
        }

        .admin-navta-test-container {
          width: 100%;
          max-width: 1100px;
          margin: 0 auto;
        }

        .admin-navta-test-title {
          margin: 0;
          font-size: 32px;
          font-weight: 800;
        }

        .admin-navta-test-subtitle {
          margin-top: 8px;
          margin-bottom: 32px;
          color: #94a3b8;
          line-height: 1.6;
        }

        .admin-navta-test-card {
          padding: 30px;
          border: 1px solid #243047;
          border-radius: 18px;
          background: #111827;
          margin-bottom: 28px;
        }

        .admin-navta-form-section {
          margin-bottom: 30px;
        }

        .admin-navta-section-title {
          margin: 0 0 16px;
          font-size: 17px;
          color: #e2e8f0;
        }

        .admin-navta-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 16px;
        }

        .admin-navta-grid.three {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }

        .admin-navta-grid.four {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }

        .admin-navta-field {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .admin-navta-field.full {
          grid-column: 1 / -1;
        }

        .admin-navta-label {
          font-size: 13px;
          font-weight: 700;
          color: #cbd5e1;
        }

        .admin-navta-input,
        .admin-navta-select,
        .admin-navta-textarea {
          width: 100%;
          padding: 13px 14px;
          border: 1px solid #334155;
          border-radius: 10px;
          outline: none;
          background: #0f172a;
          color: #ffffff;
          font-size: 15px;
          transition:
            border-color 0.2s ease,
            box-shadow 0.2s ease;
        }

        .admin-navta-input:focus,
        .admin-navta-select:focus,
        .admin-navta-textarea:focus {
          border-color: #0ea5e9;
          box-shadow:
            0 0 0 3px rgba(14, 165, 233, 0.12);
        }

        .admin-navta-select:disabled,
        .admin-navta-input:disabled {
          cursor: not-allowed;
          opacity: 0.5;
        }

        .admin-navta-textarea {
          min-height: 120px;
          resize: vertical;
          font-family: inherit;
        }

        .admin-navta-explanation {
          min-height: 100px;
        }

        .admin-navta-submit {
          width: 100%;
          margin-top: 6px;
          padding: 15px 20px;
          border: none;
          border-radius: 11px;
          background: #079de0;
          color: #ffffff;
          font-size: 15px;
          font-weight: 800;
          cursor: pointer;
          transition:
            transform 0.2s ease,
            background 0.2s ease;
        }

        .admin-navta-submit:hover:not(:disabled) {
          background: #0284c7;
          transform: translateY(-1px);
        }

        .admin-navta-submit:disabled {
          cursor: not-allowed;
          opacity: 0.6;
        }

        .admin-navta-secondary-button {
          padding: 12px 18px;
          border: 1px solid #334155;
          border-radius: 10px;
          background: #0f172a;
          color: #cbd5e1;
          font-weight: 700;
          cursor: pointer;
        }

        .admin-navta-secondary-button:hover {
          border-color: #0ea5e9;
          color: #ffffff;
        }

        .admin-navta-danger-button {
          padding: 9px 12px;
          border: 1px solid rgba(239, 68, 68, 0.35);
          border-radius: 9px;
          background: rgba(239, 68, 68, 0.1);
          color: #fca5a5;
          font-weight: 700;
          cursor: pointer;
        }

        .admin-navta-message {
          margin-top: 20px;
          padding: 14px 16px;
          border-radius: 10px;
          font-size: 14px;
          font-weight: 600;
        }

        .admin-navta-message.success {
          border: 1px solid rgba(34, 197, 94, 0.35);
          background: rgba(34, 197, 94, 0.12);
          color: #86efac;
        }

        .admin-navta-message.error {
          border: 1px solid rgba(239, 68, 68, 0.35);
          background: rgba(239, 68, 68, 0.12);
          color: #fca5a5;
        }
        .admin-navta-message.warning {
          border: 1px solid rgba(245, 158, 11, 0.45);
          background: rgba(245, 158, 11, 0.12);
          color: #fcd34d;
        }

        .admin-navta-info {
          margin-bottom: 25px;
          padding: 14px 16px;
          border: 1px solid #243047;
          border-radius: 10px;
          background: #0f172a;
          color: #94a3b8;
          font-size: 13px;
          line-height: 1.6;
        }

        .admin-navta-ai-card {
          position: relative;
          overflow: hidden;
          border-color: rgba(14, 165, 233, 0.35);
          background:
            radial-gradient(
              circle at top right,
              rgba(14, 165, 233, 0.14),
              transparent 35%
            ),
            #111827;
        }

        .admin-navta-ai-badge {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 7px 11px;
          border-radius: 999px;
          background: rgba(14, 165, 233, 0.12);
          color: #7dd3fc;
          font-size: 12px;
          font-weight: 800;
          margin-bottom: 12px;
        }

        .admin-navta-file-box {
          padding: 18px;
          border: 1px dashed #475569;
          border-radius: 14px;
          background: rgba(15, 23, 42, 0.72);
        }

        .admin-navta-upload-row {
          display: flex;
          align-items: center;
          gap: 14px;
          margin-top: 10px;
          flex-wrap: wrap;
        }

        .admin-navta-upload-button {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-height: 42px;
          padding: 11px 18px;
          border: 1px solid rgba(14, 165, 233, 0.55);
          border-radius: 10px;
          background: linear-gradient(135deg, #0ea5e9, #2563eb);
          color: #ffffff;
          font-size: 13px;
          font-weight: 800;
          cursor: pointer;
          transition: transform 0.2s ease, box-shadow 0.2s ease, opacity 0.2s ease;
        }

        .admin-navta-upload-button:hover {
          transform: translateY(-1px);
          box-shadow: 0 8px 20px rgba(14, 165, 233, 0.2);
        }

        .admin-navta-file-input {
          position: absolute;
          width: 1px;
          height: 1px;
          padding: 0;
          margin: -1px;
          overflow: hidden;
          clip: rect(0, 0, 0, 0);
          white-space: nowrap;
          border: 0;
        }

        .admin-navta-upload-file-status {
          color: #94a3b8;
          font-size: 13px;
          word-break: break-word;
        }

        .admin-navta-file-name {
          margin-top: 10px;
          color: #7dd3fc;
          font-size: 13px;
          font-weight: 700;
        }

        .admin-navta-import-actions {
          display: flex;
          gap: 12px;
          margin-top: 18px;
          flex-wrap: wrap;
        }

        .admin-navta-ai-button {
          flex: 1;
          min-width: 220px;
          padding: 14px 18px;
          border: none;
          border-radius: 11px;
          background:
            linear-gradient(
              135deg,
              #0284c7,
              #7c3aed
            );
          color: #ffffff;
          font-size: 14px;
          font-weight: 800;
          cursor: pointer;
        }

        .admin-navta-ai-button:disabled {
          cursor: not-allowed;
          opacity: 0.55;
        }

        .admin-navta-summary-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 12px;
          margin-top: 22px;
        }

        .admin-navta-summary-box {
          padding: 16px;
          border: 1px solid #334155;
          border-radius: 12px;
          background: #0f172a;
          text-align: center;
        }

        .admin-navta-summary-label {
          margin: 0;
          font-size: 11px;
          text-transform: uppercase;
          letter-spacing: 0.08em;
          color: #64748b;
          font-weight: 800;
        }

        .admin-navta-summary-value {
          margin: 6px 0 0;
          font-size: 24px;
          font-weight: 900;
          color: #ffffff;
        }

        .admin-navta-summary-value.accepted {
          color: #4ade80;
        }

        .admin-navta-summary-value.dropped {
          color: #fb7185;
        }

        .admin-navta-tabs {
          display: flex;
          gap: 8px;
          margin-top: 24px;
          border-bottom: 1px solid #334155;
          overflow-x: auto;
        }

        .admin-navta-tab {
          padding: 11px 14px;
          border: none;
          border-bottom: 2px solid transparent;
          background: transparent;
          color: #94a3b8;
          font-weight: 800;
          cursor: pointer;
          white-space: nowrap;
        }

        .admin-navta-tab.active {
          color: #ffffff;
          border-bottom-color: #0ea5e9;
        }

        .admin-navta-review-list {
          display: flex;
          flex-direction: column;
          gap: 16px;
          margin-top: 20px;
        }

        .admin-navta-review-question {
          padding: 20px;
          border: 1px solid #334155;
          border-radius: 14px;
          background: rgba(15, 23, 42, 0.72);
        }

        .admin-navta-review-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 12px;
          margin-bottom: 16px;
        }

        .admin-navta-review-number {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 30px;
          height: 30px;
          padding: 0 8px;
          border-radius: 9px;
          background: #0284c7;
          color: #ffffff;
          font-size: 12px;
          font-weight: 900;
        }

        .admin-navta-review-text {
          margin: 0;
          flex: 1;
          color: #f8fafc;
          font-size: 15px;
          font-weight: 700;
          line-height: 1.6;
        }

        .admin-navta-rendered-question {
          min-width: 0;
          overflow-wrap: anywhere;
        }

        .admin-navta-question-preview-image-shell {
          width: 100%;
          margin-bottom: 14px;
          padding: 10px;
          border: 1px solid #334155;
          border-radius: 12px;
          background: #ffffff;
          overflow: hidden;
        }

        .admin-navta-question-preview-image {
          display: block;
          width: 100%;
          height: auto;
          max-height: 520px;
          object-fit: contain;
          object-position: left center;
        }

        .admin-navta-math-inline {
          display: inline-block;
          max-width: 100%;
          vertical-align: middle;
        }

        .admin-navta-math-block {
          width: 100%;
          margin: 8px 0;
          overflow-x: auto;
          overflow-y: hidden;
          -webkit-overflow-scrolling: touch;
        }

        .admin-navta-math-block .katex-display {
          margin: 0.45em 0;
          text-align: left;
        }

        .admin-navta-math-fallback {
          white-space: pre-wrap;
          overflow-wrap: anywhere;
          font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
          font-size: 13px;
          color: #fbbf24;
        }

        .admin-navta-option-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
          margin-top: 12px;
        }

        .admin-navta-drop-card {
          padding: 18px;
          border: 1px solid rgba(239, 68, 68, 0.28);
          border-radius: 13px;
          background: rgba(127, 29, 29, 0.12);
        }

        .admin-navta-drop-question {
          margin: 0;
          color: #f8fafc;
          font-weight: 700;
          line-height: 1.6;
        }

        .admin-navta-drop-reason {
          margin: 10px 0 0;
          color: #fca5a5;
          font-size: 13px;
          line-height: 1.5;
        }

        .admin-navta-approve {
          width: 100%;
          margin-top: 22px;
          padding: 15px 18px;
          border: none;
          border-radius: 11px;
          background: #16a34a;
          color: #ffffff;
          font-size: 15px;
          font-weight: 900;
          cursor: pointer;
        }

        .admin-navta-approve:hover:not(:disabled) {
          background: #15803d;
        }

        .admin-navta-approve:disabled {
          cursor: not-allowed;
          opacity: 0.55;
        }

        .admin-navta-empty-state {
          padding: 30px;
          text-align: center;
          color: #64748b;
          border: 1px dashed #334155;
          border-radius: 12px;
          margin-top: 18px;
        }

        .admin-navta-bank-toolbar {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 12px;
          margin-bottom: 16px;
        }

        .admin-navta-bank-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          margin: 14px 0 18px;
        }

        .admin-navta-bank-refresh,
        .admin-navta-bank-clear,
        .admin-navta-bank-delete-filtered {
          border: 1px solid #334155;
          border-radius: 10px;
          padding: 10px 14px;
          font-weight: 800;
          cursor: pointer;
        }

        .admin-navta-bank-refresh {
          background: #0284c7;
          color: #ffffff;
          border-color: #0284c7;
        }

        .admin-navta-bank-clear {
          background: #0f172a;
          color: #cbd5e1;
        }

        .admin-navta-bank-delete-filtered {
          background: rgba(239, 68, 68, 0.12);
          color: #fca5a5;
          border-color: rgba(239, 68, 68, 0.45);
        }

        .admin-navta-bank-delete-filtered:hover:not(:disabled) {
          background: rgba(239, 68, 68, 0.2);
          border-color: #ef4444;
          color: #ffffff;
        }

        .admin-navta-bank-delete-filtered:disabled {
          cursor: not-allowed;
          opacity: 0.5;
        }

        .admin-navta-bank-list {
          display: grid;
          gap: 14px;
        }

        .admin-navta-bank-card {
          border: 1px solid #243047;
          border-radius: 14px;
          background: #0f172a;
          padding: 18px;
        }

        .admin-navta-bank-meta {
          display: flex;
          flex-wrap: wrap;
          gap: 7px;
          margin-bottom: 10px;
        }

        .admin-navta-bank-pill {
          padding: 5px 9px;
          border: 1px solid #334155;
          border-radius: 999px;
          color: #cbd5e1;
          font-size: 11px;
          font-weight: 800;
        }

        .admin-navta-bank-question {
          margin: 0;
          color: #f8fafc;
          line-height: 1.65;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
        }

        .admin-navta-bank-options {
          margin: 12px 0 0;
          padding-left: 20px;
          color: #cbd5e1;
          line-height: 1.7;
        }

        .admin-navta-delete-question {
          margin-top: 14px;
          border: 1px solid #ef4444;
          border-radius: 10px;
          padding: 10px 14px;
          background: rgba(239, 68, 68, 0.12);
          color: #fca5a5;
          font-weight: 800;
          cursor: pointer;
        }

        .admin-navta-delete-question:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }

        .admin-navta-image-actions { display: flex; flex-wrap: wrap; gap: 10px; margin: 12px 0 16px; }
        .admin-navta-image-edit-button, .admin-navta-image-reset-button { border: 1px solid #475569; border-radius: 10px; padding: 9px 13px; color: #f8fafc; background: #172033; font-weight: 800; cursor: pointer; }
        .admin-navta-image-edit-button:hover, .admin-navta-image-reset-button:hover { border-color: #38bdf8; }
        .admin-navta-crop-backdrop { position: fixed; inset: 0; z-index: 9999; display: flex; align-items: center; justify-content: center; padding: 20px; background: rgba(2, 6, 23, 0.86); }
        .admin-navta-crop-modal { width: min(920px, 100%); max-height: 94vh; overflow: auto; border: 1px solid #334155; border-radius: 16px; padding: 18px; background: #0f172a; box-shadow: 0 24px 70px rgba(0,0,0,.45); }
        .admin-navta-crop-title { margin: 0 0 6px; font-size: 20px; }
        .admin-navta-crop-help { margin: 0 0 14px; color: #94a3b8; font-size: 13px; }
        .admin-navta-crop-stage { position: relative; width: fit-content; max-width: 100%; margin: 0 auto; overflow: hidden; border: 1px solid #475569; border-radius: 12px; background: #fff; cursor: crosshair; touch-action: none; user-select: none; }
        .admin-navta-crop-stage img { display: block; max-width: 100%; max-height: 65vh; width: auto; height: auto; pointer-events: none; }
        .admin-navta-crop-selection { position: absolute; border: 3px solid #38bdf8; background: rgba(56,189,248,.12); box-shadow: 0 0 0 9999px rgba(2,6,23,.55); pointer-events: none; }
        .admin-navta-crop-footer { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 10px; margin-top: 16px; }
        .admin-navta-crop-message { margin-top: 12px; color: #fca5a5; font-weight: 700; }

        @media (max-width: 800px) {
          .admin-navta-bank-toolbar {
            grid-template-columns: 1fr;
          }
          .admin-navta-grid,
          .admin-navta-grid.three,
          .admin-navta-grid.four,
          .admin-navta-summary-grid,
          .admin-navta-option-grid {
            grid-template-columns: 1fr;
          }

          .admin-navta-field.full {
            grid-column: auto;
          }

          .admin-navta-review-header {
            flex-direction: column;
          }
        }


        /* =================================================
           ADMIN NAVTA TEST — REAL LIGHT MODE
           Driven by the component's live theme state.
        ================================================= */
        .admin-navta-test-page.admin-navta-light {
          background: #f8fafc !important;
          color: #0f172a !important;
        }

        .admin-navta-light .admin-navta-test-title,
        .admin-navta-light .admin-navta-section-title,
        .admin-navta-light h1,
        .admin-navta-light h2,
        .admin-navta-light h3,
        .admin-navta-light h4,
        .admin-navta-light strong {
          color: #0f172a !important;
        }

        .admin-navta-light .admin-navta-test-subtitle {
          color: #64748b !important;
        }

        .admin-navta-light .admin-navta-test-card {
          background: #ffffff !important;
          border-color: #d7e0ea !important;
          color: #0f172a !important;
          box-shadow: 0 12px 32px rgba(15, 23, 42, 0.06) !important;
        }

        .admin-navta-light .admin-navta-ai-card {
          border-color: #bae6fd !important;
          background:
            radial-gradient(
              circle at top right,
              rgba(14, 165, 233, 0.10),
              transparent 35%
            ),
            #f0f9ff !important;
        }

        .admin-navta-light .admin-navta-label {
          color: #334155 !important;
        }

        .admin-navta-light .admin-navta-input,
        .admin-navta-light .admin-navta-select,
        .admin-navta-light .admin-navta-textarea {
          background: #ffffff !important;
          color: #0f172a !important;
          border-color: #cbd5e1 !important;
          color-scheme: light;
        }

        .admin-navta-light .admin-navta-input::placeholder,
        .admin-navta-light .admin-navta-textarea::placeholder {
          color: #94a3b8 !important;
        }

        .admin-navta-light .admin-navta-info {
          background: #f8fafc !important;
          color: #475569 !important;
          border-color: #dbe3ec !important;
        }

        .admin-navta-light .admin-navta-ai-badge {
          background: #e0f2fe !important;
          color: #0369a1 !important;
        }

        .admin-navta-light .admin-navta-file-box {
          background: #ffffff !important;
          color: #334155 !important;
          border-color: #94a3b8 !important;
        }

        .admin-navta-light .admin-navta-secondary-button {
          background: #ffffff !important;
          color: #334155 !important;
          border-color: #cbd5e1 !important;
        }

        .admin-navta-light .admin-navta-secondary-button:hover {
          color: #0369a1 !important;
          border-color: #0ea5e9 !important;
        }

        .admin-navta-light .admin-navta-message.success {
          background: #ecfdf5 !important;
          color: #047857 !important;
          border-color: #86efac !important;
        }

        .admin-navta-light .admin-navta-message.error {
          background: #fef2f2 !important;
          color: #b91c1c !important;
          border-color: #fecaca !important;
        }
        .admin-navta-light .admin-navta-message.warning {
          background: #fffbeb !important;
          color: #92400e !important;
          border-color: #fcd34d !important;
        }

        .admin-navta-light .admin-navta-import-summary-card,
        .admin-navta-light .admin-navta-import-question-card,
        .admin-navta-light .admin-navta-bank-card {
          background: #ffffff !important;
          color: #0f172a !important;
          border-color: #d7e0ea !important;
        }

        .admin-navta-light .admin-navta-import-summary-label,
        .admin-navta-light .admin-navta-import-question-meta,
        .admin-navta-light .admin-navta-bank-meta,
        .admin-navta-light .admin-navta-bank-options {
          color: #64748b !important;
        }

        .admin-navta-light .admin-navta-import-tabs {
          border-color: #cbd5e1 !important;
        }

        .admin-navta-light .admin-navta-import-tab {
          color: #64748b !important;
        }

        .admin-navta-light .admin-navta-import-tab.active {
          color: #0284c7 !important;
        }

        .admin-navta-light .admin-navta-image-edit-button,
        .admin-navta-light .admin-navta-image-reset-button {
          background: #ffffff !important;
          color: #334155 !important;
          border-color: #cbd5e1 !important;
        }

        .admin-navta-light select option {
          background: #ffffff !important;
          color: #0f172a !important;
        }


        /* =================================================
           LIGHT MODE — QUESTION BANK READABILITY
        ================================================= */
        .admin-navta-light .admin-navta-bank-card {
          background: #ffffff !important;
          border-color: #d7e0ea !important;
          color: #0f172a !important;
        }

        .admin-navta-light .admin-navta-bank-card,
        .admin-navta-light .admin-navta-bank-card p,
        .admin-navta-light .admin-navta-bank-card div,
        .admin-navta-light .admin-navta-bank-card span:not(.admin-navta-bank-badge),
        .admin-navta-light .admin-navta-bank-card strong {
          color: #334155 !important;
        }

        .admin-navta-light .admin-navta-bank-question {
          color: #0f172a !important;
          opacity: 1 !important;
        }

        .admin-navta-light .admin-navta-bank-question strong,
        .admin-navta-light .admin-navta-bank-question span,
        .admin-navta-light .admin-navta-bank-question p,
        .admin-navta-light .admin-navta-bank-question .katex,
        .admin-navta-light .admin-navta-bank-question .katex * {
          color: #0f172a !important;
          opacity: 1 !important;
        }

        .admin-navta-light .admin-navta-bank-options,
        .admin-navta-light .admin-navta-bank-options li,
        .admin-navta-light .admin-navta-bank-options p,
        .admin-navta-light .admin-navta-bank-options span,
        .admin-navta-light .admin-navta-bank-options .katex,
        .admin-navta-light .admin-navta-bank-options .katex * {
          color: #475569 !important;
          opacity: 1 !important;
        }

        .admin-navta-light .admin-navta-bank-meta {
          color: #64748b !important;
        }

        .admin-navta-light .admin-navta-bank-badge {
          background: #ffffff !important;
          color: #64748b !important;
          border-color: #94a3b8 !important;
          opacity: 1 !important;
        }

        .admin-navta-light .admin-navta-bank-card button.admin-navta-danger-button {
          background: #fff1f2 !important;
          color: #ef4444 !important;
          border-color: #f87171 !important;
          opacity: 1 !important;
        }

        .admin-navta-light .admin-navta-bank-card button.admin-navta-danger-button:hover {
          background: #fee2e2 !important;
          color: #dc2626 !important;
          border-color: #ef4444 !important;
        }


        .admin-navta-light .admin-navta-bank-card > div:not(.admin-navta-bank-meta),
        .admin-navta-light .admin-navta-bank-card > p {
          color: #0f172a !important;
          opacity: 1 !important;
        }

        @media (max-width: 700px) {
          .admin-navta-test-page {
            padding: 22px 14px;
          }

          .admin-navta-test-title {
            font-size: 26px;
          }

          .admin-navta-test-card {
            padding: 20px 15px;
          }
        }

        @media (max-width: 640px) {
          .admin-navta-upload-row {
            align-items: stretch;
            flex-direction: column;
          }

          .admin-navta-upload-button {
            width: 100%;
          }
        }
      `}</style>

      <div
        className={`admin-navta-test-page ${
          adminNavtaIsDarkMode
            ? "admin-navta-dark"
            : "admin-navta-light"
        }`}
      >
        <div className="admin-navta-test-container">

          <h1 className="admin-navta-test-title">
            Question Studio
          </h1>

          <p className="admin-navta-test-subtitle">
            Manage NAVTA TEST questions, create new formats, and scan files in one workspace.
          </p>
          <nav aria-label="Question Studio tools" className="admin-studio-navigation">
            {studioViews.map(view => {const Icon=view.icon;return <button key={view.id} type="button" aria-pressed={studioView===view.id} onClick={() => studioNavigate({pathname:'/admin/navta-test',hash:view.hash})}><Icon size={16} aria-hidden="true" />{view.label}</button>;})}
          </nav>
        {studioView !== 'import' && waitingReview && (
          <button type="button" className="admin-navta-secondary-button my-3" onClick={() => studioNavigate({ ...studioLocation, hash: '#ai-import' })}>
            Continue scanned questions · {waitingReview.importFile?.name || 'Unsaved review'}
          </button>
        )}

          {/* =================================================
              AI IMPORT
          ================================================= */}

          <div hidden={studioView !== 'marking'}><NavtaScoringSettings buildHeaders={buildAdminHeaders} /></div>

          <div hidden={studioView !== 'import'}>

          <div className="admin-navta-test-card admin-navta-ai-card">

            <div className="admin-navta-ai-badge">
              ✨ NAVTA AI QUESTION IMPORT
            </div>

            <h2 className="admin-navta-section-title">
              Upload Question File
            </h2>

            <div className="admin-navta-info">
              Scan MCQs, Match the Following, short and long answers. Check each question, image and mark before you save. Exact copies are skipped.
            </div>
            <ReviewDraftBar draft={reviewDraft} disabled={importBusy}
              subtitle={waitingReview && [(waitingReview.importFile?.name || 'Question review'),
                waitingReview.acceptedQuestions.length + (waitingReview.acceptedQuestions.length === 1 ? ' question' : ' questions'),
                waitingReview.importJobId && 'Scan in progress'].filter(Boolean).join(' · ')} />
            <fieldset disabled={Boolean(waitingReview) || !reviewDraft.ready} className="m-0 min-w-0 border-0 p-0">

            <div className="admin-navta-file-box">

              <label className="admin-navta-label">
                Select PDF, DOCX or TXT
              </label>

              <div className="admin-navta-upload-row">
                <label
                  htmlFor="navta-ai-file-upload"
                  className="admin-navta-upload-button"
                >
                  Upload PDF / File
                </label>

                <input
                  id="navta-ai-file-upload"
                  type="file"
                  accept=".pdf,.docx,.txt"
                  className="admin-navta-file-input"
                  ref={importFileInputRef}
                  disabled={importBusy}
                  onChange={chooseImportFile}
                />

                <span className="admin-navta-upload-file-status">
                  {importFile
                    ? importFile.name
                    : "No file selected"}
                </span>
              </div>

              {importFile && (
                <div className="admin-navta-file-name">
                  Selected: {importFile.name}
                </div>
              )}
            </div>

            {isPdfImport && (
              <fieldset className="mt-4">
                <legend className="admin-navta-label">PDF pages to scan</legend>
                <p id="navta-import-range-help" className="mb-2 text-sm">
                  Leave the first or last page blank to start at the beginning or continue to the end.
                </p>
                <div className="admin-navta-grid">
                  <div className="admin-navta-field">
                    <label htmlFor="navta-import-start-page" className="admin-navta-label">First page</label>
                    <input
                      id="navta-import-start-page"
                      className="admin-navta-input"
                      inputMode="numeric"
                      value={pdfImportRange.startPage}
                      placeholder="Beginning of PDF"
                      aria-describedby="navta-import-range-help"
                      disabled={importBusy || Boolean(importJobId)}
                      onChange={(event) => setPdfImportRange({ ...pdfImportRange, startPage: event.target.value })}
                    />
                  </div>
                  <div className="admin-navta-field">
                    <label htmlFor="navta-import-end-page" className="admin-navta-label">Last page</label>
                    <input
                      id="navta-import-end-page"
                      className="admin-navta-input"
                      inputMode="numeric"
                      value={pdfImportRange.endPage}
                      placeholder="End of PDF"
                      aria-describedby="navta-import-range-help"
                      disabled={importBusy || Boolean(importJobId)}
                      onChange={(event) => setPdfImportRange({ ...pdfImportRange, endPage: event.target.value })}
                    />
                  </div>
                </div>
              </fieldset>
            )}

            <div
              className="admin-navta-grid four"
              style={{
                marginTop: "18px",
              }}
            >

              <div className="admin-navta-field">
                <label className="admin-navta-label">
                  Subject Hint
                </label>

                <select
                  className="admin-navta-select"
                  disabled={importBusy || Boolean(importJobId)}
                  value={
                    importHints.subject
                  }
                  onChange={(event) =>
                    updateImportHint(
                      "subject",
                      event.target.value
                    )
                  }
                >
                  <option value="">
                    Auto Detect
                  </option>

                  {Object.keys(
                    SUBJECT_EXAMS
                  ).map(
                    (subject) => (
                      <option
                        key={subject}
                        value={subject}
                      >
                        {subject}
                      </option>
                    )
                  )}
                </select>
              </div>

              <div className="admin-navta-field">
                <label className="admin-navta-label">
                  Preparation Hint
                </label>

                <select
                  className="admin-navta-select"
                  value={
                    importHints.exam
                  }
                  onChange={(event) =>
                    updateImportHint(
                      "exam",
                      event.target.value
                    )
                  }
                  disabled={
                    importBusy || Boolean(importJobId) || !importHints.subject
                  }
                >
                  <option value="">
                    Auto Detect
                  </option>

                  {availableImportExams.map(
                    (exam) => (
                      <option
                        key={exam}
                        value={exam}
                      >
                        {exam}
                      </option>
                    )
                  )}
                </select>
              </div>

              <div className="admin-navta-field">
                <label className="admin-navta-label">
                  Class Hint
                </label>

                <select
                  className="admin-navta-select"
                  value={
                    importHints.classLevel
                  }
                  onChange={(event) =>
                    updateImportHint(
                      "classLevel",
                      event.target.value
                    )
                  }
                  disabled={
                    importBusy || Boolean(importJobId) || !importHints.subject
                  }
                >
                  <option value="">
                    Auto Detect
                  </option>

                  {classesForPreparation(importHints.subject, importHints.exam).map(
                    (item) => (
                      <option
                        key={item}
                        value={item}
                      >
                        {item}
                      </option>
                    )
                  )}
                </select>
              </div>

              <div className="admin-navta-field">
                <label className="admin-navta-label">
                  Chapter Hint
                </label>

                <select
                  className="admin-navta-select"
                  value={
                    importHints.chapter
                  }
                  onChange={(event) =>
                    updateImportHint(
                      "chapter",
                      event.target.value
                    )
                  }
                  disabled={
                    importBusy || Boolean(importJobId) || !importHints.subject ||
                    !importHints.classLevel
                  }
                >
                  <option value="">
                    Auto Detect
                  </option>

                  {availableImportChapters.map(
                    (chapter) => (
                      <option
                        key={chapter}
                        value={chapter}
                      >
                        {chapter}
                      </option>
                    )
                  )}
                </select>
              </div>

            </div>

            <PdfScanCheck file={importFile} target="question-studio" subject={importHints.subject} check={importPdfCheck}
              metadata={{ ...importHints, range: pdfImportRange }} preparedMessage={preparedPdfMessage}
              disabled={importBusy || Boolean(importJobId) || acceptedQuestions.length > 0 || droppedQuestions.length > 0} />
            <div className="admin-navta-import-actions">

              <button
                type="button"
                className="admin-navta-ai-button"
                onClick={
                  analyzeImportFile
                }
                disabled={
                  importBusy ||
                  !importFile || retrySeconds > 0
                  || (!importJobId && isPdfImport && !importPdfCheck.approved)
                }
              >
                {retrySeconds > 0 ? `Retry in ${retrySeconds}s` : importLoading
                  ? "NAVTA AI is analysing..."
                  : importJobId ? "Recheck analysis" : importRetryable ? "Retry analysis" : "Analyse with NAVTA AI"}
              </button>

              <button
                type="button"
                className="admin-navta-secondary-button"
                onClick={
                  resetAIImport
                }
                disabled={importBusy}
              >
                Reset Import
              </button>

            </div>

            {importLoading && (acceptedQuestions.length > 0 || droppedQuestions.length > 0) && <p role="status" className="admin-navta-help">Your current review is kept until a new result is ready. It will stay here if analysis fails.</p>}
            {importMessage && (
              <div
                className={`admin-navta-message ${importMessageType}`}
                role={importMessageType === "error" ? "alert" : "status"}
              >
                {importMessage}
              </div>
            )}

            {importDocumentInfo && (
              <div className="admin-navta-info">
                {partialImportNotice(importDocumentInfo) && <div role="alert"><strong>Partial result — review before importing</strong><p>{partialImportNotice(importDocumentInfo)}</p></div>}
                <p>Scanned {importDocumentInfo.scannedPages ?? importDocumentInfo.renderedPages} of {importDocumentInfo.totalPages} PDF pages.</p>
                {(importDocumentInfo.selectedRange || importDocumentInfo.truncated) &&
                  importDocumentInfo.startPage && importDocumentInfo.endPage && (
                  <p>
                    {importDocumentInfo.truncated ? "Page range attempted" : "Selected page range"}:{" "}
                    {importDocumentInfo.startPage}–{importDocumentInfo.endPage}.
                  </p>
                )}
                {importDocumentInfo.truncated && (
                  <p>This scan reached its page limit. Select another page range to scan the remaining pages.</p>
                )}
                {Array.isArray(importDocumentInfo.failedPages) && importDocumentInfo.failedPages.length > 0 && (
                  <p>Pages that could not be scanned: {importDocumentInfo.failedPages.join(", ")}.</p>
                )}
                {importDocumentInfo.verificationIncomplete && <p>Some question verification did not finish. Check the questions marked for review against the original PDF before saving or publishing.</p>}
                {missingImportRange && <button type="button" className="admin-navta-secondary-button" disabled={importBusy || Boolean(importJobId)} onClick={prepareMissingPdfRange}>Prepare missing pages {missingImportRange.startPage}–{missingImportRange.endPage}</button>}
              </div>
            )}

            <div className="my-4 flex flex-wrap gap-2">
              <button type="button" className="admin-navta-secondary-button" disabled={importBusy || Boolean(importJobId)}
                onClick={() => addReviewQuestion('mcq')}>+ Add question</button>
              <button type="button" className="admin-navta-secondary-button" disabled={importBusy || Boolean(importJobId)}
                onClick={() => addReviewQuestion('matching')}>+ Match the Following</button>
            </div>

            {hasImportResults && (
              <fieldset disabled={importBusy} aria-label="Questions awaiting review" style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
                <div className="admin-navta-summary-grid">

                  <div className="admin-navta-summary-box">
                    <p className="admin-navta-summary-label">
                      Detected
                    </p>

                    <p className="admin-navta-summary-value">
                      {
                        importSummary.detected
                      }
                    </p>
                  </div>

                  <div className="admin-navta-summary-box">
                    <p className="admin-navta-summary-label">
                      Accepted
                    </p>

                    <p className="admin-navta-summary-value accepted">
                      {
                        acceptedQuestions.length
                      }
                    </p>
                  </div>

                  <div className="admin-navta-summary-box">
                    <p className="admin-navta-summary-label">
                      Dropped
                    </p>

                    <p className="admin-navta-summary-value dropped">
                      {
                        droppedQuestions.length
                      }
                    </p>
                  </div>

                </div>

                <div className="admin-navta-tabs">

                  <button
                    type="button"
                    className={`admin-navta-tab ${
                      activeImportTab ===
                      "accepted"
                        ? "active"
                        : ""
                    }`}
                    onClick={() =>
                      setActiveImportTab(
                        "accepted"
                      )
                    }
                  >
                    Accepted Questions (
                    {
                      acceptedQuestions.length
                    }
                    )
                  </button>

                  <button
                    type="button"
                    className={`admin-navta-tab ${
                      activeImportTab ===
                      "dropped"
                        ? "active"
                        : ""
                    }`}
                    onClick={() =>
                      setActiveImportTab(
                        "dropped"
                      )
                    }
                  >
                    Dropped Questions (
                    {
                      droppedQuestions.length
                    }
                    )
                  </button>

                </div>

                {/* =========================================
                    ACCEPTED QUESTIONS
                ========================================= */}

                {activeImportTab ===
                  "accepted" && (
                  <>
                    {acceptedQuestions.length ===
                    0 ? (
                      <div className="admin-navta-empty-state">
                        No accepted questions are waiting for approval.
                      </div>
                    ) : (
                      <fieldset className="admin-navta-review-list" disabled={approveLoading} aria-label="Edit accepted questions">

                        {acceptedQuestions.map(
                          (
                            question,
                            index
                          ) => {
                            const questionExams = question.subject ? examsForPreparation(question.subject, question.classLevel) : [];

                            const questionChapters =
                              question.subject &&
                              question.classLevel
                                ? CHAPTERS[
                                    question.subject
                                  ]?.[
                                    question.classLevel
                                  ] || []
                                : [];

                      const type = question.questionType || "mcq";
                      const reviewImages = getQuestionAttachments(question);
                      const legacyImage = !reviewImages.length && getEditableQuestionImage(question);
                      if (legacyImage?.url) reviewImages.push(legacyImage);

                            return (
                              <div
                          key={question._importReviewId}
                          id={'scan-review-' + question._importReviewId}
                          onFocusCapture={() => setReviewCursor(question._importReviewId)}
                          className="admin-navta-review-question scroll-mt-24"
                              >

                                <div className="admin-navta-review-header">

                                  <span className="admin-navta-review-number">
                                    {index + 1}
                                  </span>

                                  <div className="admin-navta-review-text">
                                    <div className="admin-navta-rendered-question">
                                      <NavtaQuestionContent
                                        question={question}
                                        visualClassName="admin-navta-question-preview-image"
                                        visualShellClassName="admin-navta-question-preview-image-shell"
                                      />
                                    </div>
                                  </div>

                                  <button
                                    type="button"
                                    className="admin-navta-danger-button"
                                    onClick={() =>
                                      removeAcceptedQuestion(
                                        index
                                      )
                                    }
                                  >
                              Remove
                                  </button>

                                </div>

                                {(question.importValidationError || question.visualWarning || question.visualReviewReason) && (
                                  <p className="mb-2 text-sm font-medium text-amber-700 dark:text-amber-300">
                                    {question.importValidationError || question.visualWarning || question.visualReviewReason}
                                  </p>
                                )}

                          <QuestionAttachments images={reviewImages}
                            disabled={importBusy}
                            onChange={images => changeReviewImages(question, images)}
                            onCrop={(image, imageIndex) => openReviewImageCropEditor(question, index, image, imageIndex)} />
                          {question.attachmentError && <p role="alert" className="my-2 text-rose-600 dark:text-rose-300">{question.attachmentError}</p>}
                          {reviewImages.map((image, i) => (image.originalCrop || (i === 0 && question.originalAIQuestionImage)) &&
                            <button type="button" key={image.url} className="admin-navta-image-reset-button"
                              onClick={() => resetReviewQuestionImage(question, index, i)}>Restore original image {i + 1}</button>)}

                                <div className="admin-navta-grid three">

                                  <div className="admin-navta-field">
                                    <label className="admin-navta-label">
                                      Subject
                                    </label>

                                    <select
                                      className="admin-navta-select"
                                      value={
                                        question.subject ||
                                        ""
                                      }
                                      onChange={(event) =>
                                        updateAcceptedQuestion(
                                          index,
                                          "subject",
                                          event.target.value
                                        )
                                      }
                                    >
                                      <option value="">
                                        Select Subject
                                      </option>

                                      {Object.keys(
                                        SUBJECT_EXAMS
                                      ).map(
                                        (
                                          subject
                                        ) => (
                                          <option
                                            key={
                                              subject
                                            }
                                            value={
                                              subject
                                            }
                                          >
                                            {
                                              subject
                                            }
                                          </option>
                                        )
                                      )}
                                    </select>
                                  </div>

                                  <div className="admin-navta-field">
                                    <label className="admin-navta-label">
                                      Preparation
                                    </label>

                                    <select
                                      className="admin-navta-select"
                                      value={
                                        question.exam ||
                                        ""
                                      }
                                      onChange={(event) =>
                                        updateAcceptedQuestion(
                                          index,
                                          "exam",
                                          event.target.value
                                        )
                                      }
                                      disabled={
                                        !question.subject
                                      }
                                    >
                                      <option value="">
                                        Select Preparation
                                      </option>

                                      {questionExams.map(
                                        (
                                          exam
                                        ) => (
                                          <option
                                            key={
                                              exam
                                            }
                                            value={
                                              exam
                                            }
                                          >
                                            {
                                              exam
                                            }
                                          </option>
                                        )
                                      )}
                                    </select>
                                  </div>

                                  <div className="admin-navta-field">
                                    <label className="admin-navta-label">
                                      Class
                                    </label>

                                    <select
                                      className="admin-navta-select"
                                      value={
                                        question.classLevel ||
                                        ""
                                      }
                                      onChange={(event) =>
                                        updateAcceptedQuestion(
                                          index,
                                          "classLevel",
                                          event.target.value
                                        )
                                      }
                                    >
                                      <option value="">
                                        Select Class
                                      </option>

                                      {classesForPreparation(question.subject, question.exam).map(
                                        (
                                          item
                                        ) => (
                                          <option
                                            key={
                                              item
                                            }
                                            value={
                                              item
                                            }
                                          >
                                            {
                                              item
                                            }
                                          </option>
                                        )
                                      )}
                                    </select>
                                  </div>

                                  <div className="admin-navta-field">
                                    <label className="admin-navta-label">
                                      Chapter
                                    </label>

                                    <select
                                      className="admin-navta-select"
                                      value={
                                        question.chapter ||
                                        ""
                                      }
                                      onChange={(event) =>
                                        updateAcceptedQuestion(
                                          index,
                                          "chapter",
                                          event.target.value
                                        )
                                      }
                                      disabled={
                                        !question.subject ||
                                        !question.classLevel
                                      }
                                    >
                                      <option value="">
                                        Select Chapter
                                      </option>

                                      {questionChapters.map(
                                        (
                                          chapter
                                        ) => (
                                          <option
                                            key={
                                              chapter
                                            }
                                            value={
                                              chapter
                                            }
                                          >
                                            {
                                              chapter
                                            }
                                          </option>
                                        )
                                      )}
                                    </select>
                                  </div>

                                  <div className="admin-navta-field">
                                    <label className="admin-navta-label">
                                      Difficulty
                                    </label>

                                    <select
                                      className="admin-navta-select"
                                      value={
                                        question.difficulty ||
                                        ""
                                      }
                                      onChange={(event) =>
                                        updateAcceptedQuestion(
                                          index,
                                          "difficulty",
                                          event.target.value
                                        )
                                      }
                                    >
                                      <option value="">
                                        Select Difficulty
                                      </option>

                                      {DIFFICULTIES.map(
                                        (
                                          level
                                        ) => (
                                          <option
                                            key={
                                              level
                                            }
                                            value={
                                              level
                                            }
                                          >
                                            {
                                              level
                                            }
                                          </option>
                                        )
                                      )}
                                    </select>
                                  </div>

                                  <div className="admin-navta-field">
                                    <label className="admin-navta-label">
                                      Question Type
                                    </label>

                              <select className="admin-navta-select" aria-label={'Question ' + (index + 1) + ' type'}
                                value={question.responseFormat === 'matching' ? 'matching' : type}
                                onChange={event => updateAcceptedQuestion(index, 'format', event.target.value)}>
                                <option value="mcq">MCQ</option>
                                <option value="matching">Match the Following</option>
                                {question.exam === 'Boards' && <>
                                  <option value="short">Short Answer</option>
                                  <option value="long">Long Answer</option>
                                </>}
                              </select>
                                  </div>

                                </div>

                                <div
                                  className="admin-navta-field full"
                                  style={{
                                    marginTop:
                                      "16px",
                                  }}
                                >
                                  <label className="admin-navta-label">
                                    Question Text
                                  </label>

                                  <MathTextField renderText={renderNavtaContent}
                                    className="admin-navta-textarea"
                                    value={
                                      question.question ||
                                      ""
                                    }
                                    onChange={(event) =>
                                      updateAcceptedQuestion(
                                        index,
                                        "question",
                                        event.target.value
                                      )
                                    }
                                  />
                                </div>

                          {question.responseFormat === 'matching' &&
                            <MatchColumnsEditor value={question.matchColumns}
                              onChange={columns => updateAcceptedQuestion(index, 'matchColumns', columns)}/>}
                          {/* MCQ */}

                                {type ===
                                  "mcq" && (
                                  <>
                                    <div className="admin-navta-option-grid">

                                      {[0, 1, 2, 3].map(
                                        (
                                          optionIndex
                                        ) => (
                                          <div
                                            key={
                                              optionIndex
                                            }
                                            className="admin-navta-field"
                                          >
                                            <label className="admin-navta-label">
                                              Option{" "}
                                              {String.fromCharCode(
                                                65 +
                                                  optionIndex
                                              )}
                                            </label>

                                            <MathTextField renderText={renderNavtaContent} multiline={false}
                                              className="admin-navta-input"
                                              value={
                                                question
                                                  .options?.[
                                                  optionIndex
                                                ] ||
                                                ""
                                              }
                                              onChange={(event) =>
                                                updateAcceptedOption(
                                                  index,
                                                  optionIndex,
                                                  event
                                                    .target
                                                    .value
                                                )
                                              }
                                            />
                                          </div>
                                        )
                                      )}

                                    </div>

                                    <div
                                      className="admin-navta-field"
                                      style={{
                                        marginTop:
                                          "14px",
                                      }}
                                    >
                                      <label className="admin-navta-label">
                                        Correct Answer
                                      </label>

                                      <select
                                        className="admin-navta-select"
                                value={Number.isInteger(question.correctAnswer) ? String(question.correctAnswer) : ''}
                                onChange={event => updateAcceptedQuestion(index, 'correctAnswer',
                                  event.target.value === '' ? null : Number(event.target.value))}
                                      >
                                        <option value="">
                                          Select Correct Answer
                                        </option>

                                        <option value="0">
                                          Option A
                                        </option>

                                        <option value="1">
                                          Option B
                                        </option>

                                        <option value="2">
                                          Option C
                                        </option>

                                        <option value="3">
                                          Option D
                                        </option>
                                      </select>
                                    </div>
                                  </>
                                )}

                                {/* WRITTEN */}

                                {type !==
                                  "mcq" && (
                                  <>
                                    <div
                                      className="admin-navta-field"
                                      style={{
                                        marginTop:
                                          "14px",
                                      }}
                                    >
                                      <label className="admin-navta-label">
                                        Model Answer
                                      </label>

                                      <MathTextField renderText={renderNavtaContent}
                                        className="admin-navta-textarea"
                                        value={
                                          question.modelAnswer ||
                                          ""
                                        }
                                        onChange={(event) =>
                                          updateAcceptedQuestion(
                                            index,
                                            "modelAnswer",
                                            event.target.value
                                          )
                                        }
                                      />
                                    </div>

                                    <div
                                      className="admin-navta-field"
                                      style={{
                                        marginTop:
                                          "14px",
                                      }}
                                    >
                                      <label className="admin-navta-label">
                                        Key Points
                                      </label>

                                      <MathTextField renderText={renderNavtaContent}
                                        className="admin-navta-textarea"
                                        value={question.keyPoints?.join("\n") || ""}
                                        onChange={(event) =>
                                          updateAcceptedQuestion(
                                            index,
                                            "keyPoints",
                                            event.target.value.split("\n")
                                          )
                                        }
                                      />
                                    </div>

                                    <label className="admin-navta-field mt-3.5">
                                      <span className="admin-navta-label">Marking instructions (optional)</span>
                                      <MathTextField renderText={renderNavtaContent} className="admin-navta-textarea" value={question.evaluationInstructions || ""} onChange={event => updateAcceptedQuestion(index, "evaluationInstructions", event.target.value)} />
                                    </label>
                                    {(!question.modelAnswer?.trim() || !question.keyPoints?.some(point => point.trim())) && (
                                      <p className="mt-2 text-sm">You can save this as a draft. Add a model answer and key points before publishing.</p>
                                    )}
                                  </>
                                )}

                                <label className="admin-navta-field mt-3.5">
                                  <span className="admin-navta-label">Maximum marks</span>
                            <input className="admin-navta-input" type="number" min="1" step="any"
                              placeholder={type === 'mcq' ? 'Use exam marking rules' : 'Maximum marks'}
                              value={question.maxMarks ?? ''} onChange={event => updateAcceptedQuestion(index, "maxMarks", event.target.value)} />
                            {type === 'mcq' && <span className="text-sm">Edit marks to override the exam rule. Clear the field to use the default.</span>}
                                  {question.marksEstimated && typeof question.maxMarks === "number" && (
                                    <span className="text-sm">Suggested marks. Review against the original paper.</span>
                                  )}
                                </label>

                                <div
                                  className="admin-navta-field"
                                  style={{
                                    marginTop:
                                      "14px",
                                  }}
                                >
                                  <label className="admin-navta-label">
                                    AI Explanation / Feedback
                                  </label>

                                  <MathTextField renderText={renderNavtaContent}
                                    className="admin-navta-textarea admin-navta-explanation"
                                    value={
                                      question.explanation ||
                                      ""
                                    }
                                    onChange={(event) =>
                                      updateAcceptedQuestion(
                                        index,
                                        "explanation",
                                        event.target.value
                                      )
                                    }
                                  />
                                </div>

                                {(() => {
                                  const reviewState =
                                    getQuestionReviewState(
                                      question
                                    );

                                  const formatConfidence =
                                    (value) =>
                                      value === null
                                        ? "N/A"
                                        : `${Math.round(
                                            value * 100
                                          )}%`;

                                  const difficultyConfidence =
                                    normaliseConfidence(
                                      question.difficultyConfidence
                                    );

                                  return (
                                    <div
                                      style={{
                                        marginTop: "14px",
                                        padding: "12px 14px",
                                        borderRadius: "10px",
                                        border: reviewState.needsReview
                                          ? "1px solid rgba(245, 158, 11, 0.35)"
                                          : "1px solid #243047",
                                        background: reviewState.needsReview
                                          ? "rgba(245, 158, 11, 0.08)"
                                          : "rgba(15, 23, 42, 0.6)",
                                        color: "#94a3b8",
                                        fontSize: "12px",
                                        lineHeight: 1.7,
                                      }}
                                    >
                                      <div
                                        style={{
                                          display: "flex",
                                          justifyContent: "space-between",
                                          gap: "12px",
                                          flexWrap: "wrap",
                                          marginBottom: "6px",
                                        }}
                                      >
                                        <strong
                                          style={{
                                            color: reviewState.needsReview
                                              ? "#fbbf24"
                                              : "#86efac",
                                          }}
                                        >
                                          {reviewState.needsReview
                                            ? "Manual review recommended"
                                            : "AI confidence looks good"}
                                        </strong>

                                        {question.invalidChapter && (
                                          <strong
                                            style={{
                                              color: "#fca5a5",
                                            }}
                                          >
                                            Invalid AI chapter cleared
                                          </strong>
                                        )}
                                      </div>

                                      Chapter: {formatConfidence(
                                        reviewState.chapterConfidence
                                      )}
                                      {" • "}
                                      Answer: {formatConfidence(
                                        reviewState.answerConfidence
                                      )}
                                      {" • "}
                                      Classification: {formatConfidence(
                                        reviewState.classificationConfidence
                                      )}
                                      {" • "}
                                      Difficulty: {formatConfidence(
                                        difficultyConfidence
                                      )}
                                    </div>
                                  );
                                })()}

                              </div>
                            );
                          }
                        )}

                      </fieldset>
                    )}

                    <button
                      type="button"
                      className="admin-navta-approve"
                      onClick={() => approveAcceptedQuestions("published")}
                      disabled={
                        importBusy ||
                        acceptedQuestions.length ===
                          0
                      }
                    >
                      {approveLoading
                        ? "Importing Approved Questions..."
                        : `Approve & Import ${acceptedQuestions.length} Questions`}
                    </button>
                    <button
                      type="button"
                      className="admin-navta-secondary-button ml-2"
                      onClick={() => approveAcceptedQuestions("draft")}
                      disabled={importBusy || acceptedQuestions.length === 0}
                    >
                      Save as drafts
                    </button>
                  </>
                )}

                {/* =========================================
                    DROPPED QUESTIONS
                ========================================= */}

                {activeImportTab ===
                  "dropped" && (
                  <>
                    {droppedQuestions.length ===
                    0 ? (
                      <div className="admin-navta-empty-state">
                        No questions were dropped.
                      </div>
                    ) : (
                      <div className="admin-navta-review-list">

                        {droppedQuestions.map(
                          (
                            question,
                            index
                          ) => (
                            <div
                              key={
                                `${question.question}-${index}`
                              }
                              className="admin-navta-drop-card"
                            >
                              <div className="admin-navta-drop-question">
                                <strong>
                                  {index + 1}.{" "}
                                </strong>
                                {renderNavtaContent(
                                  question.question ||
                                    "Unrecognised question"
                                )}
                              </div>

                              <p className="admin-navta-drop-reason">
                                <strong>
                                  Reason:
                                </strong>{" "}
                                {question.dropReason ||
                                  question.reason ||
                                  "Question failed NAVTA validation."}
                              </p>
                          <button type="button" className="admin-navta-secondary-button mt-2"
                            onClick={() => addReviewQuestion(question.responseFormat || question.questionType || 'mcq', index)}>Restore for editing</button>
                            </div>
                          )
                        )}

                      </div>
                    )}
                  </>
                )}

              </fieldset>
            )}
            </fieldset>

          </div>

          {/* =================================================
              MANAGE UPLOADED QUESTIONS
          ================================================= */}

          </div>
          <div hidden={studioView !== 'bank'} id="navta-question-bank" className="admin-navta-test-card scroll-mt-24">
            <div className="admin-navta-form-section">
              <h2 className="admin-navta-section-title">
                Question Bank
              </h2>

              <p className="admin-navta-help">
                Showing {savedQuestions.length} of {bankPagination.total} matching questions.
              </p>
            <a className="my-3 inline-flex font-semibold text-blue-700 underline dark:text-sky-300" href="/admin/question-duplicates">
              Check and remove older duplicates
            </a>

              <div className="admin-navta-bank-toolbar">
                <input
                  type="search"
                  className="admin-navta-input"
                  aria-label="Search saved questions"
                  placeholder="Search question text"
                  value={questionFilters.search}
                  onChange={event => updateQuestionFilter("search", event.target.value)}
                  onKeyDown={event => { if (event.key === "Enter") fetchSavedQuestions(); }}
                />
                <select
                  className="admin-navta-select"
                  aria-label="Question status"
                  value={questionFilters.workflowStatus}
                  onChange={event => updateQuestionFilter("workflowStatus", event.target.value)}
                >
                  <option value="">All statuses</option>
                  {Object.entries(questionStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                <select
                  className="admin-navta-select"
                  value={questionFilters.subject}
                  onChange={(event) =>
                    updateQuestionFilter(
                      "subject",
                      event.target.value
                    )
                  }
                >
                  <option value="">
                    All Subjects
                  </option>

                  {Object.keys(
                    SUBJECT_EXAMS
                  ).map(
                    (subject) => (
                      <option
                        key={subject}
                        value={subject}
                      >
                        {subject}
                      </option>
                    )
                  )}
                </select>

                <select
                  className="admin-navta-select"
                  value={questionFilters.exam}
                  onChange={(event) =>
                    updateQuestionFilter(
                      "exam",
                      event.target.value
                    )
                  }
                  disabled={
                    !questionFilters.subject
                  }
                >
                  <option value="">
                    All Preparations
                  </option>

                  {(questionFilters.subject ? examsForPreparation(questionFilters.subject, questionFilters.classLevel) : []).map(
                    (exam) => (
                      <option
                        key={exam}
                        value={exam}
                      >
                        {exam}
                      </option>
                    )
                  )}
                </select>

                <select
                  className="admin-navta-select"
                  value={questionFilters.classLevel}
                  onChange={(event) =>
                    updateQuestionFilter(
                      "classLevel",
                      event.target.value
                    )
                  }
                >
                  <option value="">
                    All Classes
                  </option>

                  {(questionFilters.subject ? classesForPreparation(questionFilters.subject, questionFilters.exam) : CLASSES).map(
                    (item) => (
                      <option
                        key={item}
                        value={item}
                      >
                        {item}
                      </option>
                    )
                  )}
                </select>

                <select
                  className="admin-navta-select"
                  value={questionFilters.chapter}
                  onChange={(event) =>
                    updateQuestionFilter(
                      "chapter",
                      event.target.value
                    )
                  }
                  disabled={
                    !questionFilters.subject ||
                    !questionFilters.classLevel
                  }
                >
                  <option value="">
                    All Chapters
                  </option>

                  {(questionFilters.subject &&
                  questionFilters.classLevel
                    ? CHAPTERS[
                        questionFilters.subject
                      ]?.[
                        questionFilters.classLevel
                      ] || []
                    : []
                  ).map(
                    (chapterName) => (
                      <option
                        key={chapterName}
                        value={chapterName}
                      >
                        {chapterName}
                      </option>
                    )
                  )}
                </select>

                <select
                  className="admin-navta-select"
                  value={questionFilters.difficulty}
                  onChange={(event) =>
                    updateQuestionFilter(
                      "difficulty",
                      event.target.value
                    )
                  }
                >
                  <option value="">
                    All Difficulties
                  </option>

                  {DIFFICULTIES.map(
                    (item) => (
                      <option
                        key={item}
                        value={item}
                      >
                        {item}
                      </option>
                    )
                  )}
                </select>

                <select
                  className="admin-navta-select"
                  value={questionFilters.questionType}
                  onChange={(event) =>
                    updateQuestionFilter(
                      "questionType",
                      event.target.value
                    )
                  }
                >
                  <option value="">
                    All Question Types
                  </option>
                  <option value="mcq">
                    MCQ
                  </option>
                  <option value="short">
                    Short Answer
                  </option>
                  <option value="long">
                    Long Answer
                  </option>
                </select>
                <select className="admin-navta-select" aria-label="Question format" value={questionFilters.responseFormat||''} onChange={e=>updateQuestionFilter('responseFormat',e.target.value)}><option value="">All question formats</option>{QUESTION_FORMATS.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select>
              </div>

              <div className="admin-navta-bank-actions">
                <button
                  type="button"
                  className="admin-navta-bank-refresh"
                  onClick={() =>
                    fetchSavedQuestions()
                  }
                  disabled={
                    questionBankLoading
                  }
                >
                  {questionBankLoading
                    ? "Loading..."
                    : "Apply Filters / Refresh"}
                </button>

                <button
                  type="button"
                  className="admin-navta-bank-clear"
                  onClick={
                    clearQuestionFilters
                  }
                >
                  Clear Filters
                </button>

                <button
                  type="button"
                  className="admin-navta-bank-delete-filtered"
                  onClick={
                    deleteFilteredQuestions
                  }
                  disabled={
                    deletingFilteredQuestions ||
                    questionBankLoading ||
                    Object.values(
                      questionFilters
                    ).every(
                      (value) =>
                        !String(
                          value || ""
                        ).trim()
                    )
                  }
                  title={
                    Object.values(
                      questionFilters
                    ).some(
                      (value) =>
                        String(
                          value || ""
                        ).trim()
                    )
                      ? "Delete every saved question matching the selected filters"
                      : "Select at least one filter first"
                  }
                >
                  {deletingFilteredQuestions
                    ? "Deleting..."
                    : "Delete Filtered Questions"}
                </button>
              </div>

              <div id="navta-question-bank-results" role="status">
                {questionBankMessage && <div className="admin-navta-message">{questionBankMessage}</div>}
                {bankDuplicates.length > 0 && (
                  <ul className="mt-3 space-y-2 rounded-xl border border-amber-300 p-3 dark:border-amber-700">
                    {bankDuplicates.map(duplicate => (
                      <li key={duplicate._id} className="text-sm">
                        <strong>{questionStatusLabels[duplicate.workflowStatus]}</strong> · {duplicate.chapter}<br />
                        {duplicate.question === NAVTA_VISUAL_MARKER ? "PDF image question" : duplicate.question}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {questionBankLoading ? (
                <div className="admin-navta-empty-state">
                  Loading saved questions...
                </div>
              ) : savedQuestions.length === 0 ? (
                <div className="admin-navta-empty-state">
                  No saved NAVTA TEST questions match the current filters.
                </div>
              ) : (
                <div className="admin-navta-bank-list">
                  {savedQuestions.map(
                    (
                      question,
                      index
                    ) => {
                      const questionId =
                        question?._id ||
                        question?.id ||
                        `${index}`;
                      const status = question.workflowStatus || (question.isActive === false ? "archived" : "published");
                      const actions = questionWorkflowActions[status] || [];

                      return (
                        <div
                          key={
                            String(
                              questionId
                            )
                          }
                          className="admin-navta-bank-card"
                        >
                          <div className="admin-navta-bank-meta">
                            <span className="admin-navta-bank-pill">{questionStatusLabels[status]}</span>
                            {question.caseStudy?.id && (
                              <span className="admin-navta-bank-pill">Case study · {question.caseStudy.order + 1} of {question.caseStudy.size}</span>
                            )}
                            {question.answerMode === "numeric" && <span className="admin-navta-bank-pill">Numerical</span>}
                            {question.answerMode === "multiple" && <span className="admin-navta-bank-pill">Multiple correct</span>}
                            {question.subject && (
                              <span className="admin-navta-bank-pill">
                                {question.subject}
                              </span>
                            )}

                            {question.exam && (
                              <span className="admin-navta-bank-pill">
                                {question.exam}
                              </span>
                            )}

                            {question.classLevel && (
                              <span className="admin-navta-bank-pill">
                                {question.classLevel}
                              </span>
                            )}

                            {question.chapter && (
                              <span className="admin-navta-bank-pill">
                                {question.chapter}
                              </span>
                            )}

                            {question.difficulty && (
                              <span className="admin-navta-bank-pill">
                                {question.difficulty}
                              </span>
                            )}

                            {question.questionType && (
                              <span className="admin-navta-bank-pill">
                                {String(
                                  question.questionType
                                ).toUpperCase()}
                              </span>
                            )}
                          </div>

                          <div className="admin-navta-bank-question">
                            <NavtaQuestionContent
                              question={question}
                              visualClassName="admin-navta-question-preview-image"
                              visualShellClassName="admin-navta-question-preview-image-shell"
                            />
                          </div>

                          {getNavtaQuestionImage(question)?.url && (
                            <div className="admin-navta-image-actions">
                              <button type="button" className="admin-navta-image-edit-button" onClick={() => openImageCropEditor(question)}>Crop first image</button>
                              {question.originalAIQuestionImage?.url && <button type="button" className="admin-navta-image-reset-button" onClick={() => resetSavedQuestionImage(question)}>Restore original crop</button>}
                            </div>
                          )}

                          {Array.isArray(
                            question.options
                          ) &&
                            question.options.length >
                              0 && (
                            <ol className="admin-navta-bank-options">
                              {question.options.map(
                                (
                                  option,
                                  optionIndex
                                ) => (
                                  <li
                                    key={
                                      optionIndex
                                    }
                                  >
                                    {renderNavtaContent(
                                      option ||
                                        ""
                                    )}
                                  </li>
                                )
                              )}
                            </ol>
                          )}

                          <div className="admin-navta-bank-actions" aria-label="Question actions">
                            <button type="button" className="admin-navta-secondary-button" onClick={() => setBankDialog({ question, mode: "preview" })}>Student preview</button>
                            <button type="button" className="admin-navta-secondary-button" onClick={() => setBankDialog({ question, mode: "edit" })} disabled={Boolean(bankAction)}>Edit question</button>
                            <button type="button" className="admin-navta-secondary-button" onClick={() => checkBankDuplicates(question)} disabled={Boolean(bankAction)}>Check duplicates</button>
                            {actions.map(([next, label]) => (
                              <button key={next} type="button" className="admin-navta-secondary-button" disabled={Boolean(bankAction)} onClick={() => changeBankWorkflow(question, next)}>
                                {label}{question.caseStudy?.id ? " case study" : ""}
                              </button>
                            ))}
                          </div>
                          {!question.caseStudy?.id && <button
                            type="button"
                            className="admin-navta-delete-question"
                            onClick={() =>
                              deleteSavedQuestion(
                                question
                              )
                            }
                            disabled={
                              deletingQuestionId ===
                              String(
                                questionId
                              )
                            }
                          >
                            {deletingQuestionId ===
                            String(
                              questionId
                            )
                              ? "Deleting..."
                              : "Delete Question"}
                          </button>}
                        </div>
                      );
                    }
                  )}
                </div>
              )}
              {bankPagination.pageCount > 1 && (
                <nav className="mt-4 flex items-center justify-center gap-3" aria-label="Question bank pages">
                  <button type="button" className="admin-navta-secondary-button" disabled={questionBankLoading || bankPagination.page <= 1} onClick={() => fetchSavedQuestions(appliedQuestionFilters, bankPagination.page - 1)}>Previous</button>
                  <span>Page {bankPagination.page} of {bankPagination.pageCount}</span>
                  <button type="button" className="admin-navta-secondary-button" disabled={questionBankLoading || bankPagination.page >= bankPagination.pageCount} onClick={() => fetchSavedQuestions(appliedQuestionFilters, bankPagination.page + 1)}>Next</button>
                </nav>
              )}
            </div>
          </div>

          {/* =================================================
              MANUAL ENTRY
          ================================================= */}

          <div hidden={studioView !== 'advanced'}><AdvancedQuestionAuthoring
            renderText={renderNavtaContent}
            subjects={SUBJECT_EXAMS}
            classes={CLASSES}
            chapters={CHAPTERS}
            difficulties={DIFFICULTIES}
            buildHeaders={buildAdminHeaders}
            onSaved={fetchSavedQuestions}
          /></div>
          {studioView==='manual'&&<StructuredQuestionCreator onSaved={()=>fetchSavedQuestions(appliedQuestionFilters,1)}/>}
          <div hidden={studioView !== 'manual'} id="manual-question-entry" className="admin-navta-test-card scroll-mt-24" tabIndex={-1}>

            <form
              onSubmit={
                submitQuestion
              }
            >

              <div className="admin-navta-form-section">

                <h2 className="admin-navta-section-title">
                  Manual Question Classification
                </h2>

                <div className="admin-navta-grid">

                  <div className="admin-navta-field">
                    <label className="admin-navta-label">
                      Subject
                    </label>

                    <select
                      className="admin-navta-select"
                      value={
                        form.subject
                      }
                      onChange={(event) =>
                        handleSubjectChange(
                          event.target.value
                        )
                      }
                      required
                    >
                      <option value="">
                        Select Subject
                      </option>

                      {Object.keys(
                        SUBJECT_EXAMS
                      ).map(
                        (
                          subject
                        ) => (
                          <option
                            key={
                              subject
                            }
                            value={
                              subject
                            }
                          >
                            {
                              subject
                            }
                          </option>
                        )
                      )}
                    </select>
                  </div>

                  <div className="admin-navta-field">
                    <label className="admin-navta-label">
                      Preparation
                    </label>

                    <select
                      className="admin-navta-select"
                      value={
                        form.exam
                      }
                      onChange={(event) =>
                        handleExamChange(
                          event.target.value
                        )
                      }
                      disabled={
                        !form.subject
                      }
                      required
                    >
                      <option value="">
                        Select Preparation
                      </option>

                      {availableExams.map(
                        (
                          exam
                        ) => (
                          <option
                            key={
                              exam
                            }
                            value={
                              exam
                            }
                          >
                            {
                              exam
                            }
                          </option>
                        )
                      )}
                    </select>
                  </div>

                  <div className="admin-navta-field">
                    <label className="admin-navta-label">
                      Class
                    </label>

                    <select
                      className="admin-navta-select"
                      value={
                        form.classLevel
                      }
                      onChange={(event) =>
                        handleClassChange(
                          event.target.value
                        )
                      }
                      disabled={
                        !form.subject
                      }
                      required
                    >
                      <option value="">
                        Select Class
                      </option>

                      {classesForPreparation(form.subject, form.exam).map(
                        (
                          item
                        ) => (
                          <option
                            key={
                              item
                            }
                            value={
                              item
                            }
                          >
                            {
                              item
                            }
                          </option>
                        )
                      )}
                    </select>
                  </div>

                  <div className="admin-navta-field">
                    <label className="admin-navta-label">
                      Chapter
                    </label>

                    <select
                      className="admin-navta-select"
                      value={
                        form.chapter
                      }
                      onChange={(event) =>
                        updateField(
                          "chapter",
                          event.target.value
                        )
                      }
                      disabled={
                        !form.subject ||
                        !form.classLevel
                      }
                      required
                    >
                      <option value="">
                        Select Chapter
                      </option>

                      {availableChapters.map(
                        (
                          chapter
                        ) => (
                          <option
                            key={
                              chapter
                            }
                            value={
                              chapter
                            }
                          >
                            {
                              chapter
                            }
                          </option>
                        )
                      )}
                    </select>
                  </div>

                  <div className="admin-navta-field full">
                    <label className="admin-navta-label">
                      Difficulty
                    </label>

                    <select
                      className="admin-navta-select"
                      value={
                        form.difficulty
                      }
                      onChange={(event) =>
                        updateField(
                          "difficulty",
                          event.target.value
                        )
                      }
                      required
                    >
                      <option value="">
                        Select Difficulty
                      </option>

                      {DIFFICULTIES.map(
                        (
                          level
                        ) => (
                          <option
                            key={
                              level
                            }
                            value={
                              level
                            }
                          >
                            {
                              level
                            }
                          </option>
                        )
                      )}
                    </select>
                  </div>

                  {form.exam ===
                    "Boards" && (
                    <div className="admin-navta-field full">
                      <label className="admin-navta-label" htmlFor="manual-question-response-type">
                        Response Type
                      </label>

                      <select
                        id="manual-question-response-type"
                        className="admin-navta-select"
                        value={
                          form.responseFormat || form.questionType
                        }
                        onChange={(event) =>
                          handleQuestionTypeChange(event.target.value)
                        }
                        required
                      >
                        {QUESTION_FORMATS.filter(([value]) => ['mcq','very-short','short','long','essay','fill-blank','true-false'].includes(value)).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                    </div>
                  )}

                </div>
              </div>

              {/* QUESTION */}

              <div className="admin-navta-form-section">

                <h2 className="admin-navta-section-title">
                  Question
                </h2>

                <div className="admin-navta-grid">

                  <div className="admin-navta-field full">
                    <label className="admin-navta-label" htmlFor="manual-question-format">
                      Question Format
                    </label>
                    <select
                      id="manual-question-format"
                      className="admin-navta-select"
                      value={form.questionFormat}
                      onChange={event => {
                        const questionFormat = event.target.value;
                        setForm(previous => ({ ...previous, questionFormat,
                          ...(questionFormat === 'matching' && { matchColumns: previous.matchColumns || emptyMatchColumns() }) }));
                      }}
                    >
                      <option value="standard">Standard</option>
                      <option value="matching" disabled={isWrittenQuestion}>Match the Following (MCQ)</option>
                      <option value="assertion-reason" disabled={isWrittenQuestion}>
                        Assertion and Reason (MCQ)
                      </option>
                      <option value="case-study">Case Study</option>
                    </select>
                  </div>

                  {isAssertionReason ? (
                    [["assertion", "Assertion (A)"], ["reason", "Reason (R)"]].map(([field, label]) => (
                      <div key={field} className="admin-navta-field full">
                        <label className="admin-navta-label" htmlFor={`manual-question-${field}`}>
                          {label}
                        </label>
                        <MathTextField renderText={renderNavtaContent}
                          id={`manual-question-${field}`}
                          className="admin-navta-textarea"
                          value={form[field]}
                          onChange={(event) => updateField(field, event.target.value)}
                          required
                        />
                      </div>
                    ))
                  ) : (
                    <>
                      {isCaseStudy && (
                        <div className="admin-navta-field full">
                          <label className="admin-navta-label" htmlFor="manual-question-passage">
                            Case Study Passage
                          </label>
                          <MathTextField renderText={renderNavtaContent}
                            id="manual-question-passage"
                            className="admin-navta-textarea"
                            value={form.casePassage}
                            onChange={(event) => updateField("casePassage", event.target.value)}
                            required
                          />
                        </div>
                      )}
                      <div className="admin-navta-field full">
                        <label className="admin-navta-label" htmlFor="manual-question-text">
                          {isCaseStudy ? "Question About the Passage" : "Question"}
                        </label>
                        <MathTextField renderText={renderNavtaContent}
                          id="manual-question-text"
                          className="admin-navta-textarea"
                          value={form.question}
                          onChange={(event) => updateField("question", event.target.value)}
                          required
                        />
                      </div>
                    </>
                  )}

                  {form.questionFormat === 'matching' && <div className="admin-navta-field full">
                    <MatchColumnsEditor value={form.matchColumns} onChange={value => updateField('matchColumns', value)} />
                  </div>}
                  <div className="admin-navta-field full">
                    <QuestionAttachments images={manualAttachments} onChange={setManualAttachments} disabled={loading} />
                  </div>

                  {!isWrittenQuestion && (
                    <>
                      {[
                        "A",
                        "B",
                        "C",
                        "D",
                      ].map(
                        (
                          letter
                        ) => {
                          const key =
                            `option${letter}`;

                          return (
                            <div
                              key={
                                letter
                              }
                              className="admin-navta-field"
                            >
                              <label className="admin-navta-label" htmlFor={`manual-question-${key}`}>
                                Option{" "}
                                {
                                  letter
                                }
                              </label>

                              <MathTextField renderText={renderNavtaContent} multiline={isAssertionReason}
                                id={`manual-question-${key}`}
                                className={isAssertionReason ? "admin-navta-textarea" : "admin-navta-input"}
                                placeholder={`Enter Option ${letter}`}
                                value={choiceFields[key]}
                                onChange={(event) =>
                                  updateChoiceField(
                                    key,
                                    event.target.value
                                  )
                                }
                                required
                              />
                            </div>
                          );
                        }
                      )}

                      <div className="admin-navta-field full">
                        <label className="admin-navta-label" htmlFor="manual-question-correct-answer">
                          Correct Answer
                        </label>

                        <select
                          id="manual-question-correct-answer"
                          className="admin-navta-select"
                          value={choiceFields.correctAnswer}
                          onChange={(event) =>
                            updateChoiceField(
                              "correctAnswer",
                              event.target.value
                            )
                          }
                          required
                        >
                          <option value="">
                            Select Correct Answer
                          </option>

                          <option value="0">
                            Option A
                          </option>

                          <option value="1">
                            Option B
                          </option>

                          <option value="2">
                            Option C
                          </option>

                          <option value="3">
                            Option D
                          </option>
                      </select>
                    </div>
                    <label className="admin-navta-field">
                      <span className="admin-navta-label">Marks for this question</span>
                      <input className="admin-navta-input" type="number" min="1" step="any"
                        placeholder="Use exam marking rules" value={form.maxMarks}
                        onChange={e => updateField('maxMarks', e.target.value)}/>
                      <span className="text-xs">Leave blank to use the exam’s marking rules.</span>
                    </label>
                  </>
                  )}

                  {isWrittenQuestion && (
                      <>
                        <div className="admin-navta-field full">
                          <label className="admin-navta-label" htmlFor="manual-question-model-answer">
                            Model Answer
                          </label>

                          <MathTextField renderText={renderNavtaContent}
                            id="manual-question-model-answer"
                            className="admin-navta-textarea"
                            placeholder="Enter the model / ideal answer"
                            value={
                              form.modelAnswer
                            }
                            onChange={(event) =>
                              updateField(
                                "modelAnswer",
                                event.target.value
                              )
                            }
                            required
                          />
                        </div>

                        <div className="admin-navta-field full">
                          <label className="admin-navta-label" htmlFor="manual-question-key-points">
                            Key Points
                          </label>

                          <MathTextField renderText={renderNavtaContent}
                            id="manual-question-key-points"
                            className="admin-navta-textarea"
                            placeholder={
                              "Enter one key point per line\nExample:\nDefinition\nFormula\nCorrect unit"
                            }
                            value={
                              form.keyPoints
                            }
                            onChange={(event) =>
                              updateField(
                                "keyPoints",
                                event.target.value
                              )
                            }
                            required
                          />
                        </div>

                        <div className="admin-navta-field">
                          <label className="admin-navta-label" htmlFor="manual-question-maximum-marks">
                            Maximum Marks
                          </label>

                          <input
                            id="manual-question-maximum-marks"
                            type="number"
                            min="1" step="any"
                            className="admin-navta-input"
                            placeholder="Total available marks, e.g. 5"
                            value={
                              form.maxMarks
                            }
                            onChange={(event) =>
                              updateField(
                                "maxMarks",
                                event.target.value
                              )
                            }
                            required
                          />
                        </div>

                        <div className="admin-navta-field full">
                          <label className="admin-navta-label" htmlFor="manual-question-marking-scheme">
                            Custom Marking Scheme (Optional)
                          </label>

                          <MathTextField renderText={renderNavtaContent}
                            id="manual-question-marking-scheme"
                            className="admin-navta-textarea"
                            rows={3}
                            placeholder="For 5 marks, award 1 for the definition, 2 for the method, and 2 for the result."
                            value={
                              form.evaluationInstructions
                            }
                            onChange={(event) =>
                              updateField(
                                "evaluationInstructions",
                                event.target.value
                              )
                            }
                          />
                        </div>
                      </>
                    )}

                  <div className="admin-navta-field full">
                    <label className="admin-navta-label" htmlFor="manual-question-explanation">
                      Explanation / Feedback
                    </label>

                    <MathTextField renderText={renderNavtaContent}
                      id="manual-question-explanation"
                      className="admin-navta-textarea admin-navta-explanation"
                      placeholder={
                        isWrittenQuestion
                          ? "Feedback shown after AI evaluation"
                          : "Shown to the student only after a wrong MCQ answer"
                      }
                      value={
                        form.explanation
                      }
                      onChange={(event) =>
                        updateField(
                          "explanation",
                          event.target.value
                        )
                      }
                      required
                    />
                  </div>

                </div>
              </div>

              <button
                type="submit"
                className="admin-navta-submit"
                disabled={
                  loading
                }
              >
                {loading
                  ? "Adding Question..."
                  : "Publish question"}
              </button>
              <button type="submit" value="draft" className="admin-navta-secondary-button ml-2" disabled={loading}>
                Save as draft
              </button>

            </form>

            {message && (
              <div
                className={`admin-navta-message ${messageType}`}
              >
                {message}
              </div>
            )}

          </div>

        </div>
      </div>

      {bankDialog && (
        <QuestionBankEditor
          key={`${bankDialog.question._id}-${bankDialog.mode}`}
          question={bankDialog.question}
          mode={bankDialog.mode}
          onClose={() => setBankDialog(null)}
          onSave={saveBankQuestion}
          renderText={renderNavtaContent}
          renderQuestion={question => <NavtaQuestionContent question={question} visualClassName="admin-navta-question-preview-image" visualShellClassName="admin-navta-question-preview-image-shell" />}
        />
      )}

      {imageCropEditor && (
        <div className="admin-navta-crop-backdrop" role="dialog" aria-modal="true" aria-label="Crop question image">
          <div className="admin-navta-crop-modal">
            <h2 className="admin-navta-crop-title">Edit / Crop Question Image</h2>
            <p className="admin-navta-crop-help">Drag across the image to select exactly what should remain, then press Apply Crop.</p>
            <div className="admin-navta-crop-stage" onPointerDown={beginCropSelection} onPointerMove={moveCropSelection} onPointerUp={endCropSelection} onPointerCancel={endCropSelection}>
              <img src={imageCropEditor.imageUrl} alt={imageCropEditor.altText} draggable="false" />
              <div className="admin-navta-crop-selection" style={{ left: `${imageCropEditor.crop.x * 100}%`, top: `${imageCropEditor.crop.y * 100}%`, width: `${imageCropEditor.crop.width * 100}%`, height: `${imageCropEditor.crop.height * 100}%` }} />
            </div>
            {imageCropMessage && <div className="admin-navta-crop-message">{imageCropMessage}</div>}
            <div className="admin-navta-crop-footer">
              <button type="button" className="admin-navta-image-reset-button" onClick={resetCropSelection} disabled={imageCropSaving}>Reset Selection</button>
              <button type="button" className="admin-navta-image-reset-button" onClick={closeImageCropEditor} disabled={imageCropSaving}>Cancel</button>
              <button type="button" className="admin-navta-approve" onClick={applyImageCrop} disabled={imageCropSaving}>{imageCropSaving ? "Applying Crop..." : "Apply Crop"}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
