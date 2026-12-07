import PaperFormatting from '../components/PaperFormatting';
import {CasePartsView,MatchColumnsView} from '../components/StructuredQuestions';
import {paperLayout,paperSection} from '../utils/paperLayout';
import PaperDrafts from '../components/PaperDrafts';
import React, {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';

import {
  Search,
  FileText,
  CheckCircle2,
  Circle,
  X,
  ArrowUp,
  ArrowDown,
  Printer,
  RotateCcw,
  BookOpen,
  SlidersHorizontal,
  ClipboardList,
  GraduationCap,
  Clock3,
  Award,
  Database,
  ChevronDown,
  RefreshCw
} from 'lucide-react';

import katex from 'katex';
import 'katex/dist/katex.min.css';
import 'katex/contrib/mhchem';
import { getAuthenticatedHeaders } from '../utils/portalTest';
import { getQuestionAttachments } from '../components/QuestionAttachments';
import { QUESTION_FORMATS, questionFormat, formatLabel, sectionLetter, compatibleFormats, usedQuestionIds, canUseAlternative } from '../utils/questionFormats';

// =====================================================
// FILTER VALUES
// =====================================================

const SUBJECTS = [
  'Physics',
  'Chemistry',
  'Maths',
  'Biology'
];

const EXAMS = [
  'NEET',
  'JEE',
  'Boards'
];

const CLASSES = ["Class 6","Class 7","Class 8","Class 9","Class 10","Class 11","Class 12"];

const DIFFICULTIES = [
  'Easy',
  'Medium',
  'Hard'
];

const QUESTION_TYPES = [
  {
    value: 'mcq',
    label: 'MCQ / Objective'
  },
  {
    value: 'short',
    label: 'Short Answer'
  },
  {
    value: 'long',
    label: 'Long Answer'
  }
];

// =====================================================
// HELPERS
// =====================================================

function normalizeQuestionType(type) {
  if (!type) {
    return 'mcq';
  }

  const value =
    String(type)
      .trim()
      .toLowerCase();

  if (
    [
      'short',
      'short answer',
      'short-answer',
      'short_answer'
    ].includes(value)
  ) {
    return 'short';
  }

  if (
    [
      'long',
      'long answer',
      'long-answer',
      'long_answer'
    ].includes(value)
  ) {
    return 'long';
  }

  return 'mcq';
}

function getQuestionTypeLabel(type) {
  const value =
    normalizeQuestionType(type);

  if (value === 'short') {
    return 'Short Answer';
  }

  if (value === 'long') {
    return 'Long Answer';
  }

  return 'MCQ';
}

function getDefaultMarks(question) {
  const marks =
    Number(question?.maxMarks);

  if (
    Number.isFinite(marks) &&
    marks > 0
  ) {
    return marks;
  }

  const type =
    normalizeQuestionType(
      question?.questionType
    );

  if (type === 'short') {
    return 3;
  }

  if (type === 'long') {
    return 5;
  }

  return 1;
}

function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll(
      "'",
      '&#039;'
    );
}

// NAVTA TEST-compatible LaTeX normalization and question visual helpers.
// Keep these transformations aligned with NavtaTestPage.jsx so the teacher
// paper uses the same saved question content and common LaTeX repairs.
const NAVTA_LATEX_COMMANDS =
  "begin|end|sum|prod|int|iint|iiint|oint|lim|frac|dfrac|tfrac|sqrt|binom|cdot|times|div|alpha|beta|gamma|delta|epsilon|varepsilon|theta|vartheta|lambda|mu|nu|xi|pi|rho|sigma|tau|phi|varphi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Phi|Psi|Omega|sin|cos|tan|cot|sec|csc|log|ln|exp|det|text|mathrm|mathbf|mathit|mathbb|mathcal|left|right|neq|ne|leq|geq|approx|equiv|sim|propto|pm|mp|infty|vec|overrightarrow|overleftarrow|hat|bar|dot|ddot|partial|nabla|rightarrow|leftarrow|leftrightarrow|Rightarrow|Leftarrow|Leftrightarrow|therefore|because|in|notin|subset|subseteq|supset|supseteq|cup|cap|emptyset|forall|exists|degree|circ|angle|perp|parallel|ce|pu";

const escapedCommands = new RegExp(
  '\\\\+(begin|end)(?=\\{(?:[pbBvV]?matrix|smallmatrix|cases|array|aligned|alignedat|gathered|split)\\})' +
  '|\\\\{2,}(?=(?:' + NAVTA_LATEX_COMMANDS + ')\\b)',
  'g'
);

function normaliseNavtaLatex(input = '') {
  let value = String(input ?? '')
    .replace(/```(?:latex|tex|math)?/gi, '')
    .replace(/```/g, '')
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .trim();

  if (!value) return '';

  // Repair extra escapes in imported commands without removing matrix rows.
  let rowDepth = 0;
  value = value.replace(escapedCommands, (match, boundary) => {
    if (boundary === 'begin') {
      rowDepth += 1;
      return rowDepth === 1 ? '\\begin' : match;
    }
    if (boundary === 'end') {
      rowDepth = Math.max(0, rowDepth - 1);
      return '\\end';
    }
    return rowDepth ? match : '\\';
  });
  value = value.replace(/\\{2,}(?=[()[\]$])/g, '\\');
  value = value.replace(/(?<!\\)\\[ \t]+(?=[A-Za-z])/g, '\\');
  value = value
    .replace(/\\cdotp\b/g, '\\cdot')
    .replace(/\\operatorname\s*\{C\}/g, 'C')
    .replace(/\\operatorname\s*\{sin\}/gi, '\\sin')
    .replace(/\\operatorname\s*\{cos\}/gi, '\\cos')
    .replace(/\\operatorname\s*\{tan\}/gi, '\\tan')
    .replace(/\\operatorname\s*\{cot\}/gi, '\\cot');

  // Match NAVTA TEST's combinations notation repairs.
  value = value
    .replace(/\{\}\^\{?([A-Za-z0-9+\-]+)\}?\s*C_\{([^{}]+)\}/g, '\\binom{$1}{$2}')
    .replace(/\{\}\^\{?([A-Za-z0-9+\-]+)\}?\s*C_([A-Za-z0-9+\-]+)/g, '\\binom{$1}{$2}')
    .replace(/\^\{?([A-Za-z0-9+\-]+)\}?\s*C_\{([^{}]+)\}/g, '\\binom{$1}{$2}')
    .replace(/\^\{?([A-Za-z0-9+\-]+)\}?\s*C_([A-Za-z0-9+\-]+)/g, '\\binom{$1}{$2}')
    .replace(/\b([A-Za-z0-9]+)\s*C_\{([^{}]+)\}/g, '\\binom{$1}{$2}')
    .replace(/\b([A-Za-z0-9]+)\s*C_([A-Za-z0-9+\-]+)/g, '\\binom{$1}{$2}')
    .replace(/\^\\([A-Za-z]+)\b/g, '^{\\$1}')
    .replace(/_\\([A-Za-z]+)\b/g, '_{\\$1}');

  // Repair unambiguous common OCR shorthand fractions only. Do not guess at
  // damaged expressions such as frac-x where the intended denominator is unknown.
  const commonFractions = {
    frac12: '\\frac{1}{2}', frac13: '\\frac{1}{3}', frac14: '\\frac{1}{4}',
    frac23: '\\frac{2}{3}', frac34: '\\frac{3}{4}', frac16: '\\frac{1}{6}',
    fracπ2: '\\frac{\\pi}{2}', fracpi2: '\\frac{\\pi}{2}',
    fracπ3: '\\frac{\\pi}{3}', fracπ4: '\\frac{\\pi}{4}'
  };
  for (const [bad, good] of Object.entries(commonFractions)) {
    value = value.replace(new RegExp(`(?<![A-Za-z])\\\\?${bad}(?![A-Za-z0-9])`, 'g'), good);
  }

  // Standardize MathJax delimiter variants while retaining existing $ delimiters.
  value = value
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, math) => `$$${math}$$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_, math) => `$${math}$`)
    .replace(/\\dfrac\b/g, '\\frac')
    .replace(/\\tfrac\b/g, '\\frac');

  // MathJax reports a visible "Missing or unrecognized delimiter for \right"
  // when imported questions contain malformed sizing commands. The sizing is
  // optional, so remove these commands while preserving the delimiters themselves.
  value = value
    .replace(/\\left\b\s*/g, '')
    .replace(/\\right\b\s*/g, '')
    .replace(/\\middle\b\s*/g, '');

  // Repair common unescaped fraction spellings from OCR/imported records.
  value = value
    .replace(/(^|[^\\A-Za-z])frac(?=\s*\{)/g, '$1\\frac')
    .replace(/\\dfrac\b/g, '\\frac')
    .replace(/\\tfrac\b/g, '\\frac');

  return value.trim();
}

function getQuestionImage(question) {
  // Keep the same image field priority as NAVTA TEST, while tolerating older
  // question-bank records and alternate API serialization shapes.
  const candidates = [
    question?.questionImage?.url,
    question?.questionImage?.src,
    question?.questionImage?.data,
    question?.questionImage?.imageUrl,
    question?.questionImage?.path,
    question?.questionImage?.secure_url,
    question?.questionImage?.image,
    question?.questionImageUrl,
    question?.image_url,
    question?.diagram_url,
    question?.fileUrl,
    question?.fileURL,
    question?.file_url,
    question?.publicUrl,
    question?.secure_url,
    question?.imageData,
    question?.imageBase64,
    question?.questionImageData,
    ...(Array.isArray(question?.questionImages)
      ? question.questionImages.flatMap((item) => [
          item?.url, item?.src, item?.data, item?.imageUrl,
          item?.path, item?.secure_url, item?.image
        ])
      : []),
    question?.imageUrl,
    question?.imageURL,
    question?.diagramUrl,
    question?.diagramURL,
    question?.visualUrl,
    question?.visualURL,
    question?.visualImage?.url,
    question?.visualImage?.src,
    question?.diagramImage?.url,
    question?.diagramImage?.src,
    question?.image?.url,
    question?.image?.src,
    question?.image?.data,
    question?.image?.imageUrl,
    question?.image?.path,
    question?.diagram?.url,
    question?.diagram?.src,
    question?.diagram?.data,
    question?.visual?.url,
    question?.visual?.src,
    question?.visual?.data,
    question?.imageData,
    question?.diagramData,
    question?.visualData,
    question?.imageBase64,
    question?.questionImageData,
    question?.screenshotUrl,
    question?.questionScreenshot,
    question?.croppedImageUrl,
    question?.cropImage?.url,
    question?.sourceImage?.url
  ];

  const toUsableUrl = (value) => {
    if (typeof value !== 'string') return '';
    const candidate = value.trim();
    if (!candidate || /^\[+\s*NAVTA[\s_-]*VISUAL\s*\]+$/i.test(candidate)) return '';
    if (/^(https?:\/\/|data:image\/|blob:)/i.test(candidate)) return candidate;
    if (/^[A-Za-z0-9+/=\r\n]+$/.test(candidate) && candidate.length > 300) {
      return `data:image/png;base64,${candidate.replace(/\s/g, '')}`;
    }
    // Resolve root-relative and relative upload paths against the current host.
    if (/^(\/|\.\/|\.\.\/|uploads\/|upload\/|images\/|storage\/)/i.test(candidate)) {
      try { return new URL(candidate, window.location.origin).href; } catch { return ''; }
    }
    return '';
  };

  for (const item of candidates) {
    const values = item && typeof item === 'object'
      ? [item.url, item.src, item.data, item.imageUrl, item.path, item.secure_url, item.image]
      : [item];
    for (const value of values) {
      const url = toUsableUrl(value);
      if (url) return url;
    }
  }

  // Last-resort lookup for API versions that wrap image metadata differently.
  // Restrict recursion to image-related property names to avoid mistaking text
  // or unrelated document URLs for a question diagram.
  const seen = new Set();
  const visit = (value, depth = 0) => {
    if (!value || typeof value !== 'object' || depth > 4 || seen.has(value)) return '';
    seen.add(value);
    for (const [key, child] of Object.entries(value)) {
      if (/(image|diagram|visual|screenshot|crop|figure|illustration)/i.test(key)) {
        const direct = toUsableUrl(typeof child === 'string' ? child : '');
        if (direct) return direct;
        if (child && typeof child === 'object') {
          for (const nested of [child.url, child.src, child.data, child.imageUrl, child.path, child.secure_url]) {
            const url = toUsableUrl(nested);
            if (url) return url;
          }
          const deep = visit(child, depth + 1);
          if (deep) return deep;
        }
      } else if (child && typeof child === 'object') {
        const deep = visit(child, depth + 1);
        if (deep) return deep;
      }
    }
    return '';
  };
  return visit(question);
}

function stripVisualMarker(value) {
  return String(value ?? '').replace(/\[+\s*NAVTA[\s_-]*VISUAL\s*\]+/gi, '').trim();
}

function getQuestionDisplay(question) {
  const rawText = String(question.paperQuestion ?? question.question ?? '').trim();
  const text = stripVisualMarker(rawText);
  const isCrop = question.imageCropSource === 'admin-pdf-crop' || (!text && rawText !== '');
  const images = getQuestionAttachments(question);
  if (!images.length) {
    const url = getQuestionImage(question);
    if (url) images.push({ url, altText: isCrop ? 'Cropped question' : 'Question diagram' });
  }
  const imageOnly = isCrop && images.length > 0;
  const options = Array.isArray(question.options) ? question.options : [];
  const hasPrintedOptions = isCrop && options.length === 4 &&
    options.every((option, index) => option === 'ABCD'[index]);

  return {
    text: imageOnly ? '' : text || (images.length ? '' : 'Question image unavailable.'),
    images,
    imageOnly,
    options: hasPrintedOptions ? [] : options
  };
}

function QuestionImage({ src, alt }) {
  return src ? (
    <img
 loading="lazy"
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      className="mt-2 block h-auto max-w-full rounded-md bg-white"
    />
  ) : null;
}

function SelectedQuestionPreview({ question }) {
  const { text, images } = getQuestionDisplay(question);
  return (
    <div className="min-w-0 flex-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
      {question.sourceReference?.type==='pyq'&&<p className="mb-2 text-primary-600">Actual PYQ · {question.sourceReference.examAuthority} · {question.sourceReference.year}</p>}<PaperMathText value={text} /><CasePartsView parts={question.caseParts}/><MatchColumnsView columns={question.matchColumns}/>
      {images.map(image => <QuestionImage key={image.url} src={image.url} alt={image.altText || 'Question diagram'} />)}
    </div>
  );
}

function preparePaperMath(value = '') {
  let text = normaliseNavtaLatex(stripVisualMarker(value));
  text = text.replace(/<br\s*\/?\s*>/gi, '\n');
  if (/^Assertion\s*\(A\)\s*:/i.test(text)) {
    text = text
      .replace(/^Assertion\s*\(A\)\s*:\s*/i, 'Assertion (A): ')
      .replace(/\s*Reason\s*\(R\)\s*:\s*/i, '\nReason (R): ');
  }

  // Imported question-bank strings sometimes contain TeX commands without math
  // delimiters, or have only one side of a \( ... \) delimiter. Repair those
  // cases before HTML escaping so MathJax receives a balanced math expression.
  const hasLatexCommand = /\\(?:frac|dfrac|tfrac|sqrt|root|text|mathrm|mathbf|mathit|mathbb|mathcal|operatorname|left|right|middle|sin|cos|tan|cot|sec|csc|log|ln|int|sum|prod|binom|cdot|times|pi|theta|alpha|beta|gamma|infty|lim|neq|leq|geq|approx|pm|mp|overline|underline|vec|partial|nabla|begin|end)\b/i.test(text);
  const hasDollarDelimiter = /\$\$?[\s\S]*?\$\$?/.test(text);
  const hasParenDelimiter = /\\\(|\\\)/.test(text);
  const hasBracketDelimiter = /\\\[|\\\]/.test(text);

  if (hasParenDelimiter) {
    const opens = (text.match(/\\\(/g) || []).length;
    const closes = (text.match(/\\\)/g) || []).length;
    if (opens > closes) text += '\\)'.repeat(opens - closes);
    else if (closes > opens) text = '\\('.repeat(closes - opens) + text;
  } else if (hasBracketDelimiter) {
    const opens = (text.match(/\\\[/g) || []).length;
    const closes = (text.match(/\\\]/g) || []).length;
    if (opens > closes) text += '\\]'.repeat(opens - closes);
    else if (closes > opens) text = '\\['.repeat(closes - opens) + text;
  } else if (hasLatexCommand && !hasDollarDelimiter) {
    // Options are usually short math expressions. Wrapping the whole option is
    // safer than rendering only a leading fraction and leaving trailing terms raw.
    text = `\\(${text}\\)`;
  }

  return text;
}

const paperMathSegments = /(\$\$[\s\S]+?\$\$|(?<!\\)\$(?!\$)(?:\\[\s\S]|[^$\\])+\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\])/g;

const PaperMathText = memo(function PaperMathText({ value, preserveLineBreaks = false }) {
  const text = preparePaperMath(value);
  const showLineBreaks = preserveLineBreaks || text.startsWith('Assertion (A):');
  return (
    <span className={showLineBreaks ? 'whitespace-pre-wrap' : 'whitespace-normal'}>
      {text.split(paperMathSegments).map((part, index) => {
        if (index % 2 === 0) return part;

        const displayMode = part.startsWith('$$') || part.startsWith('\\[');
        const delimiterLength = part.startsWith('\\') || displayMode ? 2 : 1;
        const equation = part.slice(delimiterLength, -delimiterLength);
        try {
          const html = katex.renderToString(equation, {
            displayMode,
            throwOnError: true,
            strict: 'ignore',
            trust: false
          });
          return (
            <span
              key={index}
              className={displayMode ? 'block max-w-full overflow-x-auto overflow-y-hidden' : 'inline-block max-w-full overflow-x-auto overflow-y-hidden align-middle'}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        } catch {
          return <span key={index}>[Equation unavailable]</span>;
        }
      })}
    </span>
  );
});

function renderPaperText(value = '') {
  return escapeHtml(preparePaperMath(value));
}

// =====================================================
// AUTH HEADER
//
// This supports common NAVTA local-storage token names.
// If your API utility already injects Authorization,
// you can later move this into utils/api.js.
// =====================================================

function getAuthHeaders() {
  return getAuthenticatedHeaders({ Accept: 'application/json' });
}

// =====================================================
// MAIN COMPONENT
// =====================================================

export default function QuestionPaperBuilder() {
  const [
    questions,
    setQuestions
  ] = useState([]);

  const [
    chapters,
    setChapters
  ] = useState([]);

  const [
    loading,
    setLoading
  ] = useState(true);

  const [
    error,
    setError
  ] = useState('');

  const [
    selectedQuestions,
    setSelectedQuestions
  ] = useState([]);

  const [
    filters,
    setFilters
  ] = useState({
    sourceMode:'bank',pyqExam:'',pyqYear:'',responseFormat:'',
    subject: '',
    exam: '',
    classLevel: '',
    chapter: '',
    difficulty: '',
    questionType: '',
    search: ''
  });

  const [
    paperDetails,
    setPaperDetails
  ] = useState({
    instituteName:
      'NAVTA',

    title:
      'Question Paper',

    examName: '',

    subject: '',

    classLevel: '',

    date: '',

    duration: '60',

    instructions:
      'Attempt all questions. Read each question carefully before answering.'
  });

  const [paperDraftDirty,setPaperDraftDirty]=useState(false);
  const [bankPage,setBankPage]=useState(1),[bankTotal,setBankTotal]=useState(0),[bankPages,setBankPages]=useState(0);const bankRequest=useRef(0);
  useEffect(()=>{setBankPage(1);},[JSON.stringify(filters)]);
  const [choosingFor, setChoosingFor] = useState(null);
  const [replacementSearch, setReplacementSearch] = useState('');
  const [showSections, setShowSections] = useState(true);
  const chooserSlot = selectedQuestions.find(question => question._id === choosingFor?.id);
  const candidates = chooserSlot ? questions.filter(candidate => canUseAlternative(chooserSlot, candidate, selectedQuestions,choosingFor?.mode==='replace') &&
    (candidate.question || '').toLowerCase().includes(replacementSearch.toLowerCase())) : [];
  function chooseQuestion(candidate) {
    setSelectedQuestions(current => current.map(slot => {
      if (slot._id !== choosingFor?.id || !canUseAlternative(slot, candidate, current,choosingFor.mode==='replace')) return slot;
      if (choosingFor.mode === 'or') return { ...slot, orQuestion: candidate };
      return { ...candidate, paperMarks: slot.paperMarks, paperFormat: slot.paperFormat, orQuestion: slot.orQuestion };
    }));
    setChoosingFor(null);
  }
  function updatePaperFormat(id, value) {
    setSelectedQuestions(current => current.map(slot => slot._id === id ? { ...slot, paperFormat: value } : slot));
  }
  function organiseSections() {
    const layout=paperLayout(paperDetails);const order = value => layout.preset==='board'?paperSection(value,layout).order:QUESTION_FORMATS.findIndex(format => format[0] === questionFormat(value));
    setSelectedQuestions(current => [...current].sort((a,b) => order(a) - order(b)));
  }

  // ===================================================
  // LOAD QUESTION BANK
  // ===================================================

  const loadQuestionBank =
    async () => {
      const requestId=++bankRequest.current;
      try {
        setLoading(true);
        setError('');

        const params =
          new URLSearchParams({page:String(bankPage),limit:'25'});

        if (filters.subject) {
          params.set(
            'subject',
            filters.subject
          );
        }

        if (filters.exam) {
          params.set(
            'exam',
            filters.exam
          );
        }

        if (
          filters.classLevel
        ) {
          params.set(
            'classLevel',
            filters.classLevel
          );
        }

        if (filters.chapter) {
          params.set(
            'chapter',
            filters.chapter
          );
        }

        if (
          filters.difficulty
        ) {
          params.set(
            'difficulty',
            filters.difficulty
          );
        }

        if (
          filters.questionType
        ) {
          params.set(
            'questionType',
            filters.questionType
          );
        }

        if (
          filters.search.trim()
        ) {
          params.set(
            'search',
            filters.search.trim()
          );
        }

        for(const key of ['sourceMode','pyqExam','pyqYear','responseFormat'])if(filters[key])params.set(key,filters[key]);
        const query =
          params.toString();

        const url =
          query
            ? `/api/teacher/question-bank?${query}`
            : '/api/teacher/question-bank';

        const response =
          await fetch(
            url,
            {
              method: 'GET',

              credentials:
                'include',

              headers:
                getAuthHeaders()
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
              'Unable to load NAVTA question bank.'
          );
        }

        if(requestId!==bankRequest.current)return;
        setBankTotal(data.total||0);setBankPages(data.pages||0);
        setQuestions(
          Array.isArray(
            data.questions
          )
            ? data.questions
            : []
        );

        setChapters(
          Array.isArray(
            data.chapters
          )
            ? data.chapters
            : []
        );
      } catch (error) {
        if(requestId!==bankRequest.current)return;
        console.error(
          'PAPER BUILDER ERROR:',
          error
        );

        setQuestions([]);
        setChapters([]);

        setError(
          error.message ||
            'Unable to load NAVTA question bank.'
        );
      } finally {
        if(requestId===bankRequest.current)setLoading(false);
      }
    };

  // ===================================================
  // AUTOMATIC REFRESH
  // ===================================================

  useEffect(() => {
    const timer =
      setTimeout(() => {
        loadQuestionBank();
      }, 250);

    return () =>
      clearTimeout(timer);
  }, [
    filters.subject,
    filters.exam,
    filters.classLevel,
    filters.chapter,
    filters.difficulty,
    filters.questionType,
    filters.search,filters.sourceMode,filters.pyqExam,filters.pyqYear,filters.responseFormat,bankPage
  ]);

  // ===================================================
  // FILTER CHANGE
  // ===================================================

  const setFilter = (
    key,
    value
  ) => {
    setFilters(
      (previous) => ({
        ...previous,
        [key]: value
      })
    );
  };

  const setPrimaryFilter = (
    key,
    value
  ) => {
    setFilters(
      (previous) => ({
        ...previous,
        [key]: value,
        chapter: ''
      })
    );
  };

  const resetFilters = () => {
    setFilters({
      sourceMode:'bank',pyqExam:'',pyqYear:'',responseFormat:'',
      subject: '',
      exam: '',
      classLevel: '',
      chapter: '',
      difficulty: '',
      questionType: '',
      search: ''
    });
  };

  // ===================================================
  // SELECT QUESTION
  // ===================================================

  const isSelected = (id) =>
    usedQuestionIds(selectedQuestions).has(id);

  const toggleQuestion = (
    question
  ) => {
    setSelectedQuestions(
      (previous) => {
        if (
          previous.some(
            (item) =>
              item._id ===
              question._id
          )
        ) {
          return previous.filter(
            (item) =>
              item._id !==
              question._id
          );
        }

        if (usedQuestionIds(previous).has(question._id)) return previous;
        return [
          ...previous,
          {
            ...question,

            paperMarks:
              getDefaultMarks(
                question
              )
          }
        ];
      }
    );
  };

  const selectAll = () => {
    setSelectedQuestions(
      (previous) => {
        const ids =
          usedQuestionIds(previous);

        const additional =
          questions
            .filter(
              (question) =>
                !ids.has(
                  question._id
                )
            )
            .map(
              (question) => ({
                ...question,

                paperMarks:
                  getDefaultMarks(
                    question
                  )
              })
            );

        return [
          ...previous,
          ...additional
        ];
      }
    );
  };

  const removeQuestion = (
    id
  ) => {
    setSelectedQuestions(
      (previous) =>
        previous.filter(
          (item) =>
            item._id !== id
        )
    );
  };

  const clearSelected =
    () => {
      setSelectedQuestions([]);
    };

  // ===================================================
  // REORDER
  // ===================================================

  const moveQuestion = (
    index,
    direction
  ) => {
    setSelectedQuestions(
      (previous) => {
        const nextIndex =
          index + direction;

        if (
          nextIndex < 0 ||
          nextIndex >=
            previous.length
        ) {
          return previous;
        }

        const copy = [
          ...previous
        ];

        [
          copy[index],
          copy[nextIndex]
        ] = [
          copy[nextIndex],
          copy[index]
        ];

        return copy;
      }
    );
  };

  // ===================================================
  // MARKS
  // ===================================================

  const updateMarks = (
    id,
    value
  ) => {
    setSelectedQuestions(
      (previous) =>
        previous.map(
          (question) =>
            question._id === id
              ? {
                  ...question,
                  paperMarks: value
                }
              : question
        )
    );
  };

  const updatePaperQuestion = (id, text) => {
    setSelectedQuestions(current => current.map(question => question._id === id
      ? { ...question, paperQuestion: text }
      : question));
  };

  const totalMarks =
    useMemo(
      () =>
        Number(selectedQuestions.reduce(
          (
            total,
            question
          ) =>
            total +
            (
              Number(
                question.paperMarks
              ) || 0
            ),
          0
        ).toFixed(2)),
      [selectedQuestions]
    );

  // ===================================================
  // PAPER DETAILS
  // ===================================================

  const updatePaperDetail =
    (
      key,
      value
    ) => {
      setPaperDetails(
        (previous) => ({
          ...previous,
          [key]: value
        })
      );
    };

  const useFiltersForPaper =
    () => {
      setPaperDetails(
        (previous) => ({
          ...previous,

          subject:
            filters.subject ||
            previous.subject,

          examName:
            filters.exam ||
            previous.examName,

          classLevel:
            filters.classLevel ||
            previous.classLevel
        })
      );
    };

  // ===================================================
  // GENERATE STUDENT PDF
  // ===================================================

  const generateStudentPDF =
    () => {
      if (
        selectedQuestions.length ===
        0
      ) {
        window.alert(
          'Select at least one question first.'
        );

        return;
      }

      const invalid = selectedQuestions.findIndex(question =>
        question.paperMarks === '' || !Number.isFinite(Number(question.paperMarks)) || Number(question.paperMarks) < 0 ||
        Number(question.paperMarks) !== Number(Number(question.paperMarks).toFixed(2)) ||
        (question.paperQuestion !== undefined && !question.paperQuestion.trim()));
      if (invalid !== -1) {
        window.alert(`Question ${invalid + 1} needs question text and valid marks with up to two decimal places.`);
        return;
      }
      const layout=paperLayout(paperDetails);
      if(filters.sourceMode==='pyq'&&selectedQuestions.some(q=>!q.sourceReference||q.sourceReference.type!=='pyq')){window.alert('This paper contains a non-PYQ question. Clear the selection and choose actual PYQs only.');return;}
      const printQuestions = selectedQuestions.flatMap(question => [question, question.orQuestion].filter(Boolean));
      const hasMath = printQuestions.some(question => [
        getQuestionDisplay(question).text,
        ...getQuestionDisplay(question).options,
        question.caseStudy?.passage,
        ...(question.caseParts||[]).flatMap(p=>[p.question,p.alternative?.question||'']),
        ...(question.matchColumns?.left||[]).map(p=>p.text),...(question.matchColumns?.right||[]).map(p=>p.text),
      ].some(value => preparePaperMath(value).split(paperMathSegments).length > 1));

      const printWindow =
        window.open(
          '',
          '_blank',
          'width=1000,height=850'
        );

      if (!printWindow) {
        window.alert(
          'Please allow popups for NAVTA.'
        );

        return;
      }

      const renderChoice = (question,label,marks,includePassage=true) => {
        const {text,images,imageOnly,options}=getQuestionDisplay(question);
        const passage=includePassage&&question.caseStudy?.passage?'<p class="case-passage"><strong>Case study</strong><br>'+renderPaperText(question.caseStudy.passage)+'</p>':'';
        const columns=question.matchColumns;const table=columns?.left?.length?'<table class="match-table"><thead><tr><th>'+escapeHtml(columns.leftTitle||'List I')+'</th><th>'+escapeHtml(columns.rightTitle||'List II')+'</th></tr></thead><tbody>'+Array.from({length:Math.max(columns.left.length,columns.right?.length||0)},(_,i)=>'<tr><td>'+escapeHtml(columns.left[i]?.label||'')+'. '+renderPaperText(columns.left[i]?.text||'')+'</td><td>'+escapeHtml(columns.right?.[i]?.label||'')+'. '+renderPaperText(columns.right?.[i]?.text||'')+'</td></tr>').join('')+'</tbody></table>':'';
        const parts=(question.caseParts||[]).map((part,i)=>'<div class="case-part"><p><strong>('+String.fromCharCode(97+i)+')</strong> '+renderPaperText(part.question)+' <span class="part-marks">['+escapeHtml(String(part.marks))+' marks]</span></p>'+(part.alternative?'<p class="paper-or">OR</p><p><strong>('+String.fromCharCode(97+i)+')</strong> '+renderPaperText(part.alternative.question)+' <span class="part-marks">['+escapeHtml(String(part.marks))+' marks]</span></p>':'')+'</div>').join('');
        const optionsHtml=question.answerMode==='numeric'?'<p>Numerical answer ____________________</p>':normalizeQuestionType(question.questionType)==='mcq'&&options.length?(question.answerMode==='multiple'?'<p class="answer-note">Select all correct choices.</p>':'')+'<div class="options'+(options.some(o=>o.length>75||/[\r\n]|\$\$|\\\[/.test(o))?' options-wide':'')+'">'+options.map((o,i)=>'<div class="option"><strong>'+String.fromCharCode(65+i)+'.</strong> '+renderPaperText(o)+'</div>').join('')+'</div>':'';
        return '<article class="question'+(parts?' structured-case':'')+'">'+passage+'<div class="question-row"><div class="question-text"><strong>'+label+'.</strong> '+renderPaperText(text)+'</div><div class="marks">['+escapeHtml(String(marks))+' Marks]</div></div>'+images.map((img,i)=>'<div class="question-image-wrap'+(imageOnly&&i===0?' question-crop':'')+'"><img class="question-image" src="'+escapeHtml(img.url)+'" alt="'+escapeHtml(img.altText||'Question diagram')+'" /></div>').join('')+table+parts+optionsHtml+'</article>';
      };
      let sectionIndex=0;
      const groupKey=q=>layout.preset==='board'?paperSection(q,layout).key:questionFormat(q);
      const questionHtml=selectedQuestions.map((question,index)=>{const newSection=showSections&&(!index||groupKey(selectedQuestions[index-1])!==groupKey(question)),sectionQuestions=selectedQuestions.filter(q=>groupKey(q)===groupKey(question)),sectionMarks=sectionQuestions.reduce((n,q)=>n+Number(q.paperMarks),0),label=layout.preset==='board'?paperSection(question,layout).label:formatLabel(questionFormat(question));const section=newSection?'<h2 class="paper-section">Section '+sectionLetter(sectionIndex++)+' — '+escapeHtml(label)+'<small>'+sectionQuestions.length+' questions · '+sectionMarks+' marks</small></h2>':'';const includePassage=!index||selectedQuestions[index-1]?.caseStudy?.id!==question.caseStudy?.id||newSection;return section+'<div class="question-unit">'+renderChoice(question,String(index+1)+(question.orQuestion?' (a)':''),question.paperMarks,includePassage)+(question.orQuestion?'<p class="paper-or">OR</p>'+renderChoice(question.orQuestion,String(index+1)+' (b)',question.paperMarks):'')+'</div>';}).join('');

      printWindow.document.write(`
        <!DOCTYPE html>

        <html>

        <head>

          <meta charset="UTF-8" />
          <style>.paper-section{font-size:12pt;text-align:center;margin:18px 0 12px;break-after:avoid}.paper-or{text-align:center;font-weight:bold;margin:4px 0 10px;break-after:avoid}</style>

          <title>
            ${escapeHtml(
              paperDetails.title
            )}
          </title>

          <script>
            window.MathJax = {
              tex: {
                inlineMath: [['$','$'], ['\\\\(','\\\\)']],
                displayMath: [['$$','$$'], ['\\\\[','\\\\]']],
                processEscapes: true,
                packages: {'[+]': ['ams', 'mhchem']}
              },
              options: { skipHtmlTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code'] },
              startup: { typeset: false }
            };
          </script>
          <script defer src="https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-mml-chtml.js"></script>

          <style>

            @page {
              size: A4;
              margin: ${layout.margin}mm;
              @bottom-right {content: "Page " counter(page) " of " counter(pages);font-size:8pt;}
            }

            * {
              box-sizing: border-box;
            }

            body {
              margin: 0 auto;
              max-width: 182mm;

              font-family:
                Arial,
                Helvetica,
                sans-serif;

              color: #111827;

              background: white;

              font-size: ${layout.fontSize}pt;
              line-height: ${layout.lineHeight};
            }

            .brand {
              text-align: center;

              font-size: 28px;

              font-weight: 800;
            }

            .school {
              text-align: center;

              font-size: 14px;

              margin-top: 3px;
            }

            .paper-title {
              text-align: center;

              font-size: 19px;

              font-weight: 700;

              margin-top: 10px;
            }

            .meta {
              margin-top: 18px;

              padding:
                10px 0;

              border-top:
                1px solid #111827;

              border-bottom:
                1px solid #111827;

              display: grid;

              grid-template-columns:
                1fr 1fr;

              gap:
                6px 20px;
            }

            .right {
              text-align: right;
            }

            .instructions {
              margin-top: 9px;
              padding-bottom: 6px;
              border-bottom: 1px solid #d1d5db;
            }

            .instructions p, .case-passage, .answer-note {
              margin: 4px 0;
              orphans: 2;
              widows: 2;
            }
            .questions {
              margin-top: 10px;
            }

            .question {
              margin: 0 0 10px;
              break-inside: avoid;
            }

            .question-row {
              display: grid;
              grid-template-columns: minmax(0, 1fr) auto;
              align-items: start;
              gap: 9px;
              break-after: avoid;
            }

            .marks {
              white-space:
                nowrap;

              font-weight: 700;
            }

            .options {
              display: grid;
              grid-template-columns: repeat(2, minmax(0, 1fr));
              gap: 3px 12px;
              margin: 4px 0 0 16px;
            }

            .options-wide { grid-template-columns: minmax(0, 1fr); }
            .option { break-inside: avoid; }
            .case-passage { break-after: avoid; }

            /* Standalone diagrams keep their natural aspect ratio. Full-question
               crops get more width to preserve the size of printed lettering. */
            .question-image-wrap {
              margin: 4px 0 5px 16px;
              break-inside: avoid;
            }

            .question-image {
              display: block;
              width: auto;
              height: auto;
              max-width: min(100%, 118mm);
              max-height: 72mm;
              object-fit: contain;
              object-position: left center;
              print-color-adjust: exact;
              -webkit-print-color-adjust: exact;
            }

            .question-crop .question-image {
              max-width: min(100%, 165mm);
              max-height: 185mm;
            }

            .question-text, .option, .case-passage {
              overflow-wrap: anywhere;
              white-space: pre-line;
              orphans: 2;
              widows: 2;
            }

            mjx-container {
              max-width: 100%;
              overflow-x: auto;
              overflow-y: hidden;
            }

            .print-error { color: #991b1b; font-weight: 700; }

            .footer {
              margin-top: 16px;

              text-align: center;

              color: #6b7280;

              font-size: 10px;
            }


            .questions{column-count:${layout.columns};column-gap:9mm;column-rule:${layout.columns===2?'0.2mm solid #d1d5db':'none'}}
            .question-unit{break-inside:avoid;margin-bottom:${layout.gap}mm}
            .question{margin-bottom:0}.structured-case{break-inside:auto}.case-part{break-inside:avoid;margin-top:3mm}.case-part p{margin:2mm 0}.part-marks{font-weight:bold;white-space:nowrap}
            .paper-section{break-after:avoid;column-span:all;border-block:0.3mm solid #333;padding:2mm 0}.paper-section small{display:block;font-size:9pt;font-weight:normal;margin-top:1mm}
            .match-table{border-collapse:collapse;width:100%;margin:3mm 0;break-inside:avoid}.match-table th,.match-table td{border:0.2mm solid #555;padding:2mm;text-align:left;vertical-align:top;width:50%}
            .layout-board .question-unit{border:0.2mm solid #555;padding:3mm}.layout-board .marks{border-left:0.2mm solid #aaa;padding-left:3mm}.question-image{max-width:100%;max-height:100mm;object-fit:contain}.question-image-wrap{margin-left:0}
            .student-identification{display:flex;justify-content:space-between;margin:4mm 0;font-size:10pt}.additional-meta{text-align:center;font-size:10pt;margin:2mm 0}.instructions{white-space:normal}.instructions p{white-space:pre-line}.layout-compact .brand{font-size:20px}
          </style>

        </head>

        <body class="layout-${layout.preset}">

          <div class="brand">
            NAVTA
          </div>

          <div class="school">
            ${escapeHtml(
              paperDetails.instituteName
            )}
          </div>

          <div class="paper-title">
            ${escapeHtml(
              paperDetails.title
            )}
          </div>

          <p class="additional-meta">${escapeHtml(paperDetails.academicSession||'')} ${paperDetails.subjectCode?' · Subject code: '+escapeHtml(paperDetails.subjectCode):''}</p><p class="student-identification"><span>Name: ____________________</span><span>Roll No.: ______________</span></p>
          <div class="meta">

            <div>

              <strong>
                Exam:
              </strong>

              ${
                escapeHtml(
                  paperDetails.examName
                ) ||
                '-'
              }

            </div>

            <div class="right">

              <strong>
                Time:
              </strong>

              ${
                escapeHtml(
                  paperDetails.duration
                ) ||
                '-'
              } Minutes

            </div>

            <div>

              <strong>
                Subject:
              </strong>

              ${
                escapeHtml(
                  paperDetails.subject
                ) ||
                '-'
              }

            </div>

            <div class="right">

              <strong>
                Maximum Marks:
              </strong>

              ${totalMarks}

            </div>

            <div>

              <strong>
                Class:
              </strong>

              ${
                escapeHtml(
                  paperDetails.classLevel
                ) ||
                '-'
              }

            </div>

            <div class="right">

              <strong>
                Date:
              </strong>

              ${
                escapeHtml(
                  paperDetails.date
                ) ||
                '-'
              }

            </div>

          </div>

          ${
            paperDetails.instructions
              ? `
                <div class="instructions">

                  <strong>
                    General Instructions
                  </strong>

                  <p>${escapeHtml(paperDetails.instructions)}</p>${selectedQuestions.some(question => question.orQuestion||question.caseParts?.some(part=>part.alternative)) ? '<p>Attempt either alternative wherever OR is shown. Each OR pair carries the displayed marks once.</p>' : ''}

                </div>
              `
              : ''
          }

          <div class="questions">

            ${questionHtml}

          </div>

          <p id="print-error" class="print-error" role="alert" hidden></p>
          <div class="footer">
            ${escapeHtml(paperDetails.footerText||'Generated using NAVTA Paper Builder')}
          </div>

          <script>
            (function () {
              window.addEventListener('load', async () => {
                const error = document.getElementById('print-error');
                const images = Array.from(document.querySelectorAll('.question-image'));
                if (images.some(image => !image.naturalWidth)) {
                  error.textContent = 'A question image could not be loaded. Check the question images and generate the paper again.';
                  error.hidden = false;
                  return;
                }
                try {
                  const sections = Array.from(document.querySelectorAll('.question-text, .option, .case-passage, .case-part, .match-table td'));
                  if (${hasMath}) {
                    if (!window.MathJax?.startup?.promise) throw Error('MathJax unavailable');
                    await window.MathJax.startup.promise;
                    await window.MathJax.typesetPromise(sections);
                    if (document.querySelector('mjx-merror')) throw Error('Invalid equation');
                    for (const equation of document.querySelectorAll('mjx-container')) {
                      const math = equation.firstElementChild;
                      const width = equation.parentElement.clientWidth;
                      if (math && width && math.scrollWidth > width) {
                        math.style.fontSize = Math.max(55, Math.floor(100 * width / math.scrollWidth)) + '%';
                        if (math.getBoundingClientRect().width > width + 1) throw Error('Equation wider than the page');
                      }
                    }
                  }
                  await document.fonts.ready;
                  window.print();
                } catch {
                  error.textContent = 'An equation could not be rendered. Review the equations or try generating the paper again.';
                  error.hidden = false;
                }
              }, { once: true });
            })();
          </script>

        </body>

        </html>
      `);

      printWindow.document.close();
    };

  // ===================================================
  // UI
  // ===================================================

  return (
    <div data-unsaved={paperDraftDirty}
      className="
        w-full
        max-w-[1500px]
        mx-auto
        pb-16
      "
    >
<PaperFormatting details={paperDetails} onChange={next=>{if(next.layout!==paperDetails.layout){if(next.layout==='compact')setShowSections(false);if(next.layout==='board')setShowSections(true);}setPaperDetails(next);}} onOrganise={organiseSections}/>
      <PaperDrafts snapshot={{selectedQuestions,paperDetails,showSections}} onDirtyChange={setPaperDraftDirty} onRestore={value=>{setSelectedQuestions(value.selectedQuestions||[]);setPaperDetails(previous=>({...previous,...value.paperDetails}));setShowSections(value.showSections!==false);}}/>
      {/* HEADER */}

      <div
        className="
          navta-premium-panel
          p-6
          mb-6
        "
      >
        <div
          className="
            flex
            flex-col
            xl:flex-row
            xl:items-center
            xl:justify-between
            gap-5
          "
        >
          <div>

            <div
              className="
                inline-flex
                items-center
                gap-2
                px-3
                py-1.5
                rounded-full
                bg-primary-500/10
                text-primary-500
                text-xs
                font-bold
              "
            >
              <FileText
                className="
                  w-4
                  h-4
                "
              />

              NAVTA PAPER BUILDER
            </div>

            <h1
              className="
                mt-4
                text-3xl
                sm:text-4xl
                font-extrabold
                text-slate-900
                dark:text-white
              "
            >
              Build your question paper
            </h1>

            <p
              className="
                mt-2
                max-w-3xl
                text-sm
                text-slate-500
                dark:text-slate-400
              "
            >
              Every question uploaded through
              Admin → Navta TEST automatically
              becomes available here.
            </p>

          </div>

          <div
            className="
              flex
              gap-3
              flex-wrap
            "
          >
            <HeaderStat
              label="Question Bank"
              value={
                bankTotal
              }
            />

            <HeaderStat
              label="Selected"
              value={
                selectedQuestions.length
              }
              blue
            />

            <HeaderStat
              label="Total Marks"
              value={
                totalMarks
              }
              green
            />
          </div>
        </div>
      </div>

      <div
        className="
          grid
          grid-cols-1
          xl:grid-cols-[minmax(0,1fr)_390px]
          gap-6
          items-start
        "
      >
        {/* LEFT */}

        <div
          className="
            space-y-6
            min-w-0
          "
        >
          {/* FILTERS */}

          <div
            className="
              navta-card-surface
              p-5
              sm:p-6
            "
          >
            <div
              className="
                flex
                items-center
                justify-between
                gap-4
                mb-5
              "
            >
              <div
                className="
                  flex
                  items-center
                  gap-3
                "
              >
                <div
                  className="
                    w-10
                    h-10
                    rounded-xl
                    bg-sky-500/10
                    text-sky-500
                    flex
                    items-center
                    justify-center
                  "
                >
                  <SlidersHorizontal
                    className="
                      w-5
                      h-5
                    "
                  />
                </div>

                <div>

                  <h2
                    className="
                      font-bold
                      text-slate-900
                      dark:text-white
                    "
                  >
                    Find Questions
                  </h2>

                  <p
                    className="
                      text-xs
                      text-slate-500
                    "
                  >
                    Chapters update automatically from Navta TEST.
                  </p>

                </div>
              </div>

              <div
                className="
                  flex
                  items-center
                  gap-3
                "
              >
                <button
                  type="button"
                  onClick={
                    loadQuestionBank
                  }
                  className="
                    text-slate-500
                    hover:text-primary-500
                  "
                >
                  <RefreshCw
                    className="
                      w-4
                      h-4
                    "
                  />
                </button>

                <button
                  type="button"
                  onClick={
                    resetFilters
                  }
                  className="
                    flex
                    items-center
                    gap-2
                    text-xs
                    font-bold
                    text-slate-500
                    hover:text-primary-500
                  "
                >
                  <RotateCcw
                    className="
                      w-4
                      h-4
                    "
                  />

                  Reset
                </button>
              </div>
            </div>

<div className="grid gap-3 sm:grid-cols-3 my-4"><label>Question source<select className="block w-full rounded border bg-transparent p-2" value={filters.sourceMode||'bank'} onChange={e=>{if(selectedQuestions.length&&!window.confirm('Switch question source and clear the selected paper?'))return;setSelectedQuestions([]);setQuestions([]);setLoading(true);bankRequest.current++;setFilters(f=>({...f,sourceMode:e.target.value,pyqExam:'',pyqYear:''}));}}><option value="bank">NAVTA / institution question bank</option><option value="pyq">Only actual PYQs</option></select></label>{filters.sourceMode==='pyq'&&<><label>PYQ examination<select className="block w-full rounded border bg-transparent p-2" value={filters.pyqExam} onChange={e=>setFilter('pyqExam',e.target.value)}><option value="">CBSE + NEET + JEE</option>{['CBSE','NEET','JEE Main','JEE Advanced'].map(x=><option key={x}>{x}</option>)}</select></label><label>PYQ year · blank for all<input className="block w-full rounded border bg-transparent p-2" type="number" min={1950} max={2099} value={filters.pyqYear} onChange={e=>setFilter('pyqYear',e.target.value)}/></label></>}<label>Question format<select className="block w-full rounded border bg-transparent p-2" value={filters.responseFormat||''} onChange={e=>setFilter('responseFormat',e.target.value)}><option value="">All formats</option>{QUESTION_FORMATS.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label></div>{filters.sourceMode==='pyq'&&<p className="text-sm my-2">PYQ-only uses source-tagged actual exam papers with scanned questions. Sample, practice and unclassified papers are excluded. Classify papers in the PYQ Library to include them.</p>}
            <div
              className="
                relative
                mb-4
              "
            >
              <Search
                className="
                  absolute
                  left-4
                  top-1/2
                  -translate-y-1/2
                  w-4
                  h-4
                  text-slate-400
                "
              />

              <input
                type="text"
                value={
                  filters.search
                }
                onChange={
                  (event) =>
                    setFilter(
                      'search',
                      event.target.value
                    )
                }
                placeholder="Search question..."
                className="
                  w-full
                  pl-11
                  pr-4
                  py-3
                  rounded-xl
                  bg-white/70
                  dark:bg-slate-900/60
                  border
                  border-slate-200
                  dark:border-slate-700
                  text-sm
                  text-slate-900
                  dark:text-white
                "
              />
            </div>

            <div
              className="
                grid
                grid-cols-1
                sm:grid-cols-2
                lg:grid-cols-3
                gap-3
              "
            >
              <FilterSelect
                label="Subject"
                value={
                  filters.subject
                }
                options={
                  SUBJECTS
                }
                onChange={
                  (value) =>
                    setPrimaryFilter(
                      'subject',
                      value
                    )
                }
              />

              <FilterSelect
                label="Exam"
                value={
                  filters.exam
                }
                options={
                  EXAMS
                }
                onChange={
                  (value) =>
                    setPrimaryFilter(
                      'exam',
                      value
                    )
                }
              />

              <FilterSelect
                label="Class"
                value={
                  filters.classLevel
                }
                options={
                  CLASSES
                }
                onChange={
                  (value) =>
                    setPrimaryFilter(
                      'classLevel',
                      value
                    )
                }
              />

              <FilterSelect
                label="Chapter"
                value={
                  filters.chapter
                }
                options={
                  chapters
                }
                onChange={
                  (value) =>
                    setFilter(
                      'chapter',
                      value
                    )
                }
              />

              <FilterSelect
                label="Difficulty"
                value={
                  filters.difficulty
                }
                options={
                  DIFFICULTIES
                }
                onChange={
                  (value) =>
                    setFilter(
                      'difficulty',
                      value
                    )
                }
              />

              <FilterSelect
                label="Question Type"
                value={
                  filters.questionType
                }
                options={
                  QUESTION_TYPES
                }
                objectOptions
                onChange={
                  (value) =>
                    setFilter(
                      'questionType',
                      value
                    )
                }
              />
            </div>
          </div>

          {/* QUESTION BANK */}

          <div
            className="
              navta-card-surface
              p-5
              sm:p-6
            "
          >
            <div
              className="
                flex
                items-center
                justify-between
                gap-4
                mb-5
              "
            >
              <div
                className="
                  flex
                  items-center
                  gap-3
                "
              >
                <div
                  className="
                    w-10
                    h-10
                    rounded-xl
                    bg-violet-500/10
                    text-violet-500
                    flex
                    items-center
                    justify-center
                  "
                >
                  <Database
                    className="
                      w-5
                      h-5
                    "
                  />
                </div>

                <div>

                  <h2
                    className="
                      font-bold
                      text-slate-900
                      dark:text-white
                    "
                  >
                    NAVTA Question Bank
                  </h2>

                  <p
                    className="
                      text-xs
                      text-slate-500
                    "
                  >
                    {bankTotal}
                    {' '}
                    matching questions
                  </p>

                </div>
              </div>

              {questions.length > 0 && (
                <button
                  type="button"
                  onClick={
                    selectAll
                  }
                  className="
                    px-4
                    py-2
                    rounded-xl
                    bg-primary-500/10
                    text-primary-500
                    text-xs
                    font-bold
                  "
                >
                  Select page
                </button>
              )}
            </div>

{bankPages>1&&<nav className="my-3 flex items-center gap-3" aria-label="Paper bank pages"><button disabled={loading||bankPage<=1} onClick={()=>setBankPage(p=>p-1)}>Previous</button><span>Page {bankPage} of {bankPages} · {bankTotal} matching questions</span><button disabled={loading||bankPage>=bankPages} onClick={()=>setBankPage(p=>p+1)}>Next</button></nav>}
            {loading && (
              <div
                className="
                  py-14
                  text-center
                "
              >
                <div
                  className="
                    w-8
                    h-8
                    mx-auto
                    rounded-full
                    border-4
                    border-primary-500
                    border-t-transparent
                    animate-spin
                  "
                />

                <p
                  className="
                    mt-4
                    text-sm
                    text-slate-500
                  "
                >
                  Loading questions...
                </p>
              </div>
            )}

            {!loading &&
              error && (
                <div
                  className="
                    rounded-xl
                    border
                    border-red-500/30
                    bg-red-500/5
                    p-4
                  "
                >
                  <p
                    className="
                      text-sm
                      font-semibold
                      text-red-500
                    "
                  >
                    {error}
                  </p>

                  <button
                    type="button"
                    onClick={
                      loadQuestionBank
                    }
                    className="
                      mt-3
                      text-sm
                      font-bold
                      text-primary-500
                    "
                  >
                    Try Again
                  </button>
                </div>
              )}

            {!loading &&
              !error &&
              questions.length ===
                0 && (
                <div
                  className="
                    py-14
                    text-center
                  "
                >
                  <BookOpen
                    className="
                      w-10
                      h-10
                      mx-auto
                      text-slate-300
                      dark:text-slate-600
                    "
                  />

                  <p
                    className="
                      mt-4
                      font-bold
                      text-slate-800
                      dark:text-white
                    "
                  >
                    No matching questions
                  </p>

                  <p
                    className="
                      mt-1
                      text-sm
                      text-slate-500
                    "
                  >
                    Remove filters or add a question through Admin → Navta TEST.
                  </p>
                </div>
              )}

            {!loading &&
              !error &&
              questions.length >
                0 && (
                <div
                  className="
                    space-y-3
                  "
                >
                  {questions.map(
                    (
                      question,
                      index
                    ) => {
                      const selected =
                        isSelected(
                          question._id
                        );
                      const { text, images, options } = getQuestionDisplay(question);

                      return (
                        <button
                          type="button"
                          key={
                            question._id
                          }
                          onClick={
                            () =>
                              toggleQuestion(
                                question
                              )
                          }
                          className={`
                            w-full
                            text-left
                            rounded-2xl
                            border
                            p-4
                            transition

                            ${
                              selected
                                ? `
                                  border-primary-400
                                  bg-primary-500/5
                                `
                                : `
                                  border-slate-200
                                  dark:border-slate-700
                                  bg-white/40
                                  dark:bg-slate-900/35
                                `
                            }
                          `}
                        >
                          <div
                            className="
                              flex
                              items-start
                              gap-3
                            "
                          >
                            {selected ? (
                              <CheckCircle2
                                className="
                                  w-5
                                  h-5
                                  mt-0.5
                                  text-primary-500
                                  shrink-0
                                "
                              />
                            ) : (
                              <Circle
                                className="
                                  w-5
                                  h-5
                                  mt-0.5
                                  text-slate-300
                                  dark:text-slate-600
                                  shrink-0
                                "
                              />
                            )}

                            <div
                              className="
                                min-w-0
                                flex-1
                              "
                            >
                              <div
                                className="
                                  flex
                                  flex-wrap
                                  gap-2
                                  mb-2
                                "
                              >
                                <Tag>
                                  {question.subject}
                                </Tag>

                                <Tag>
                                  {question.exam}
                                </Tag>

                                <Tag>
                                  {question.classLevel}
                                </Tag>

                                <Tag>
                                  {question.chapter}
                                </Tag>

                                <Tag>
                                  {question.difficulty}
                                </Tag>

                                <Tag>
                                  {question.answerMode === 'numeric'
                                    ? 'Numerical Answer'
                                    : question.answerMode === 'multiple'
                                      ? 'Multiple Correct Choices'
                                      : getQuestionTypeLabel(question.questionType)}
                                </Tag>
                              </div>

                              {question.caseStudy?.passage && (
                                <p className="mb-2 whitespace-pre-wrap text-sm">
                                  <strong>Case study</strong>
                                  <br />
                                  <PaperMathText value={question.caseStudy.passage} preserveLineBreaks />
                                </p>
                              )}

                              <p
                                className="
                                  text-sm
                                  sm:text-[15px]
                                  font-semibold
                                  leading-6
                                  text-slate-900
                                  dark:text-white
                                "
                              >
                                {index + 1}.{' '}
                                <PaperMathText value={text} />
                              </p>

                              {question.sourceReference?.type==='pyq'&&<p className="mt-2 text-xs font-bold text-primary-600">Actual PYQ · {question.sourceReference.examAuthority} · {question.sourceReference.year}</p>}
                              <CasePartsView parts={question.caseParts}/><MatchColumnsView columns={question.matchColumns}/>
                              {images.map(image => <QuestionImage key={image.url} src={image.url} alt={image.altText || 'Question diagram'} />)}

                              {normalizeQuestionType(
                                question.questionType
                              ) ===
                                'mcq' &&
                                options.length > 0 && (
                                  <div
                                    className="
                                      mt-3
                                      grid
                                      grid-cols-1
                                      sm:grid-cols-2
                                      gap-2
                                    "
                                  >
                                    {options.map(
                                      (
                                        option,
                                        optionIndex
                                      ) => (
                                        <div
                                          key={
                                            optionIndex
                                          }
                                          className="
                                            rounded-lg
                                            bg-slate-100/70
                                            dark:bg-slate-800/60
                                            px-3
                                            py-2
                                            text-xs
                                            text-slate-700
                                            dark:text-slate-300
                                          "
                                        >
                                          <strong>
                                            {String.fromCharCode(
                                              65 +
                                                optionIndex
                                            )}
                                            .
                                          </strong>{' '}

                                          <PaperMathText value={option} />
                                        </div>
                                      )
                                    )}
                                  </div>
                                )}
                            </div>
                          </div>
                        </button>
                      );
                    }
                  )}
                </div>
              )}
          </div>
        </div>

        {/* RIGHT */}

        <div
          className="
            space-y-5
            xl:sticky
            xl:top-20
          "
        >
          <div
            className="
              navta-card-surface
              p-5
            "
          >
            <div
              className="
                flex
                items-center
                gap-3
                mb-5
              "
            >
              <ClipboardList
                className="
                  w-5
                  h-5
                  text-emerald-500
                "
              />

              <div>

                <h2
                  className="
                    font-bold
                    text-slate-900
                    dark:text-white
                  "
                >
                  Paper Details
                </h2>

                <p
                  className="
                    text-xs
                    text-slate-500
                  "
                >
                  Information shown on PDF
                </p>

              </div>
            </div>

            <div
              className="
                space-y-3
              "
            >
              <PaperInput
                label="Institute / School"
                value={
                  paperDetails.instituteName
                }
                onChange={
                  (value) =>
                    updatePaperDetail(
                      'instituteName',
                      value
                    )
                }
              />

              <PaperInput
                label="Paper Title"
                value={
                  paperDetails.title
                }
                onChange={
                  (value) =>
                    updatePaperDetail(
                      'title',
                      value
                    )
                }
              />

              <PaperInput
                label="Exam"
                value={
                  paperDetails.examName
                }
                onChange={
                  (value) =>
                    updatePaperDetail(
                      'examName',
                      value
                    )
                }
              />

              <PaperInput
                label="Subject"
                value={
                  paperDetails.subject
                }
                onChange={
                  (value) =>
                    updatePaperDetail(
                      'subject',
                      value
                    )
                }
              />

              <PaperInput
                label="Class"
                value={
                  paperDetails.classLevel
                }
                onChange={
                  (value) =>
                    updatePaperDetail(
                      'classLevel',
                      value
                    )
                }
              />

              <PaperInput
                label="Duration (minutes)"
                type="number"
                value={
                  paperDetails.duration
                }
                onChange={
                  (value) =>
                    updatePaperDetail(
                      'duration',
                      value
                    )
                }
              />

              <PaperInput
                label="Date"
                type="date"
                value={
                  paperDetails.date
                }
                onChange={
                  (value) =>
                    updatePaperDetail(
                      'date',
                      value
                    )
                }
              />

              <textarea
                value={
                  paperDetails.instructions
                }
                onChange={
                  (event) =>
                    updatePaperDetail(
                      'instructions',
                      event.target.value
                    )
                }
                rows={4}
                className="
                  w-full
                  rounded-xl
                  border
                  border-slate-200
                  dark:border-slate-700
                  bg-white/70
                  dark:bg-slate-900/60
                  px-3
                  py-3
                  text-sm
                  text-slate-900
                  dark:text-white
                "
              />

              <button
                type="button"
                onClick={
                  useFiltersForPaper
                }
                className="
                  w-full
                  rounded-xl
                  bg-slate-100
                  dark:bg-slate-800
                  py-2.5
                  text-xs
                  font-bold
                  text-slate-700
                  dark:text-white
                "
              >
                Use Selected Filters
              </button>
            </div>
          </div>

          {/* SELECTED QUESTIONS */}

          <div
            className="
              navta-card-surface
              p-5
            "
          >
            <div
              className="
                flex
                justify-between
                gap-3
                mb-4
              "
            >
              <div>

                <h2
                  className="
                    font-bold
                    text-slate-900
                    dark:text-white
                  "
                >
                  Selected Paper
                </h2>

                <p
                  className="
                    text-xs
                    text-slate-500
                  "
                >
                  {selectedQuestions.length}
                  {' '}
                  questions •
                  {' '}
                  {totalMarks}
                  {' '}
                  marks
                </p>

              </div>

              {selectedQuestions.length >
                0 && (
                <button
                  type="button"
                  onClick={
                    clearSelected
                  }
                  className="
                    text-xs
                    font-bold
                    text-red-500
                  "
                >
                  Clear
                </button>
              )}
            </div>

            <div
              className="
                space-y-2
                max-h-[420px]
                overflow-y-auto
              "
            >
              <div className="mb-3 space-y-2 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" checked={showSections} onChange={event => setShowSections(event.target.checked)} />Show section headings by question format</label>
                <button type="button" className="rounded-lg border px-3 py-2" onClick={organiseSections}>Organise by question format</button>
                <p className="text-slate-500">Each OR pair counts once towards total marks. Alternatives use the same response format.</p>
              </div>
              {choosingFor && chooserSlot && <div role="dialog" aria-label="Choose a question" className="mb-4 space-y-3 rounded-xl border-2 border-primary-500 bg-white p-3 dark:bg-slate-900">
                <div className="flex justify-between gap-2"><h3 className="font-bold">{choosingFor.mode === 'or' ? 'Choose OR alternative' : 'Replace question'}</h3><button type="button" onClick={() => setChoosingFor(null)}>Close</button></div>
                <p className="text-sm">{formatLabel(questionFormat(chooserSlot))} · {chooserSlot.subject} · {chooserSlot.classLevel}. Bank filters control the available questions.</p>
                <input aria-label="Search replacement questions" className="w-full rounded border p-2 dark:bg-slate-800" value={replacementSearch} onChange={event => setReplacementSearch(event.target.value)} placeholder="Search question text" />
                <div className="max-h-80 space-y-2 overflow-auto">{candidates.slice(0,100).map(candidate => <div key={candidate._id} className="rounded border p-2"><SelectedQuestionPreview question={candidate} /><p className="mt-2 text-xs">{candidate.chapter} · {candidate.difficulty}</p><button type="button" className="mt-2 rounded bg-primary-500 px-3 py-2 text-white" onClick={() => chooseQuestion(candidate)}>Use this question</button></div>)}</div>
                {!candidates.length && <p>No matching unused questions. Adjust the question bank filters or create another question with this format.</p>}
                {candidates.length > 100 && <p>Showing 100 matches. Search to narrow the results.</p>}
              </div>}
              {selectedQuestions.map(
                (
                  question,
                  index
                ) => (
                  <div
                    key={
                      question._id
                    }
                    className="
                      rounded-xl
                      border
                      border-slate-200
                      dark:border-slate-700
                      p-3
                    "
                  >
                    <div
                      className="
                        flex
                        gap-2
                      "
                    >
                      <span
                        className="
                          w-6
                          h-6
                          rounded-lg
                          bg-primary-500
                          text-white
                          text-[11px]
                          font-bold
                          flex
                          items-center
                          justify-center
                          shrink-0
                        "
                      >
                        {index + 1}
                      </span>

                      <div className="min-w-0 flex-1"><p className="mb-2 text-xs font-bold text-primary-600">{formatLabel(questionFormat(question))}</p><SelectedQuestionPreview question={question} /></div>

                      <button
                        type="button"
                        onClick={
                          () =>
                            removeQuestion(
                              question._id
                            )
                        }
                      >
                        <X
                          className="
                            w-4
                            h-4
                            text-slate-400
                          "
                        />
                      </button>
                    </div>

                    <div
                      className="
                        mt-3
                        flex
                        items-center
                        justify-between
                      "
                    >
                      <div
                        className="
                          flex
                          gap-1
                        "
                      >
                        <button
                          type="button"
                          disabled={
                            index === 0
                          }
                          onClick={
                            () =>
                              moveQuestion(
                                index,
                                -1
                              )
                          }
                          className="
                            w-7
                            h-7
                            rounded-lg
                            bg-slate-100
                            dark:bg-slate-800
                            flex
                            items-center
                            justify-center
                            disabled:opacity-30
                          "
                        >
                          <ArrowUp
                            className="
                              w-3.5
                              h-3.5
                            "
                          />
                        </button>

                        <button
                          type="button"
                          disabled={
                            index ===
                            selectedQuestions.length -
                              1
                          }
                          onClick={
                            () =>
                              moveQuestion(
                                index,
                                1
                              )
                          }
                          className="
                            w-7
                            h-7
                            rounded-lg
                            bg-slate-100
                            dark:bg-slate-800
                            flex
                            items-center
                            justify-center
                            disabled:opacity-30
                          "
                        >
                          <ArrowDown
                            className="
                              w-3.5
                              h-3.5
                            "
                          />
                        </button>
                      </div>

                      <div
                        className="
                          flex
                          items-center
                          gap-2
                        "
                      >
                        <span
                          className="
                            text-xs
                            text-slate-500
                          "
                        >
                          Marks
                        </span>

                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          aria-label={`Marks for question ${index + 1}`}
                          disabled={!!question.caseParts?.length}
                          value={
                            question.paperMarks
                          }
                          onChange={
                            (event) =>
                              updateMarks(
                                question._id,
                                event.target.value
                              )
                          }
                          className="
                            w-14
                            rounded-lg
                            border
                            border-slate-200
                            dark:border-slate-700
                            bg-white
                            dark:bg-slate-900
                            px-2
                            py-1
                            text-center
                            text-xs
                            font-bold
                          "
                        />
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                      <label>Paper format <select aria-label={"Format for question " + (index+1)} className="rounded border p-1 dark:bg-slate-900" value={questionFormat(question)} onChange={event => updatePaperFormat(question._id,event.target.value)} disabled={Boolean(question.orQuestion) || Boolean(question.caseStudy?.id)}>{compatibleFormats(question).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                      <button type="button" className="rounded border px-2 py-1 disabled:opacity-40" disabled={Boolean(question.caseStudy?.id)} onClick={() => {setReplacementSearch('');setChoosingFor({id:question._id,mode:'replace'});}}>Replace</button>
                      <button type="button" className="rounded border px-2 py-1 disabled:opacity-40" disabled={Boolean(question.caseStudy?.id)||!!question.caseParts?.length} onClick={() => {setReplacementSearch('');setChoosingFor({id:question._id,mode:'or'});}}>{question.orQuestion ? 'Replace OR question' : 'Add OR question'}</button>
                    </div>
                    {question.caseStudy?.id && <p className="mt-2 text-xs text-slate-500">Grouped case study questions keep their shared passage. Choose individual questions for OR alternatives.</p>}
                    {question.orQuestion && <div className="mt-3 space-y-2 rounded-lg border border-primary-300 p-3"><p className="text-center font-bold">OR</p><SelectedQuestionPreview question={question.orQuestion} /><p className="text-sm">Same question number · {question.paperMarks} marks</p><button type="button" className="text-sm text-red-600" onClick={() => setSelectedQuestions(current => current.map(slot => slot._id === question._id ? {...slot,orQuestion:null} : slot))}>Remove OR question</button></div>}
                    {!getQuestionDisplay(question).imageOnly && (
                      <details className="mt-2 text-sm">
                        <summary className="cursor-pointer">Edit text for this paper</summary>
                        <textarea aria-label={`Question ${index + 1} text on this paper`} className="mt-2 w-full rounded-lg border border-slate-300 p-2 dark:border-slate-700 dark:bg-slate-900" rows={3} value={question.paperQuestion ?? stripVisualMarker(question.question)} onChange={event => updatePaperQuestion(question._id, event.target.value)} />
                      </details>
                    )}
                  </div>
                )
              )}
            </div>

            <div
              className="
                mt-5
                pt-4
                border-t
                border-slate-200
                dark:border-slate-700
              "
            >
              <button
                type="button"
                disabled={
                  selectedQuestions.length ===
                  0
                }
                onClick={
                  generateStudentPDF
                }
                className="
                  w-full
                  rounded-xl
                  bg-primary-500
                  hover:bg-primary-600
                  disabled:bg-slate-300
                  dark:disabled:bg-slate-700
                  text-white
                  py-3
                  text-sm
                  font-bold
                  flex
                  items-center
                  justify-center
                  gap-2
                "
              >
                <Printer
                  className="
                    w-4
                    h-4
                  "
                />

                Generate Student PDF
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// =====================================================
// FILTER SELECT
// =====================================================

function FilterSelect({
  label,
  value,
  options,
  onChange,
  objectOptions = false
}) {
  return (
    <div>

      <label
        className="
          block
          text-xs
          font-bold
          text-slate-500
          mb-1.5
        "
      >
        {label}
      </label>

      <div
        className="
          relative
        "
      >
        <select
          value={
            value
          }
          onChange={
            (event) =>
              onChange(
                event.target.value
              )
          }
          className="
            appearance-none
            w-full
            rounded-xl
            border
            border-slate-200
            dark:border-slate-700
            bg-white/70
            dark:bg-slate-900/60
            px-3
            pr-9
            py-3
            text-sm
            text-slate-800
            dark:text-white
          "
        >
          <option value="">
            All {label}
          </option>

          {options.map(
            (option) =>
              objectOptions ? (
                <option
                  key={
                    option.value
                  }
                  value={
                    option.value
                  }
                >
                  {option.label}
                </option>
              ) : (
                <option
                  key={
                    option
                  }
                  value={
                    option
                  }
                >
                  {option}
                </option>
              )
          )}
        </select>

        <ChevronDown
          className="
            pointer-events-none
            absolute
            right-3
            top-1/2
            -translate-y-1/2
            w-4
            h-4
            text-slate-400
          "
        />
      </div>

    </div>
  );
}

// =====================================================
// PAPER INPUT
// =====================================================

function PaperInput({
  label,
  value,
  onChange,
  type = 'text'
}) {
  return (
    <div>

      <label
        className="
          block
          text-xs
          font-bold
          text-slate-500
          mb-1.5
        "
      >
        {label}
      </label>

      <input
        type={
          type
        }
        value={
          value
        }
        onChange={
          (event) =>
            onChange(
              event.target.value
            )
        }
        className="
          w-full
          rounded-xl
          border
          border-slate-200
          dark:border-slate-700
          bg-white/70
          dark:bg-slate-900/60
          px-3
          py-2.5
          text-sm
          text-slate-900
          dark:text-white
        "
      />

    </div>
  );
}

// =====================================================
// TAG
// =====================================================

function Tag({
  children
}) {
  if (!children) {
    return null;
  }

  return (
    <span
      className="
        rounded-full
        bg-slate-100
        dark:bg-slate-800
        px-2
        py-1
        text-[10px]
        font-bold
        text-slate-500
        dark:text-slate-300
      "
    >
      {children}
    </span>
  );
}

// =====================================================
// HEADER STAT
// =====================================================

function HeaderStat({
  label,
  value,
  blue = false,
  green = false
}) {
  return (
    <div
      className="
        rounded-2xl
        border
        border-slate-200
        dark:border-slate-700
        bg-white/50
        dark:bg-slate-900/40
        px-4
        py-3
      "
    >
      <p
        className="
          text-[10px]
          font-bold
          uppercase
          text-slate-400
        "
      >
        {label}
      </p>

      <p
        className={`
          mt-1
          text-xl
          font-extrabold

          ${
            blue
              ? 'text-sky-500'
              : green
                ? 'text-emerald-500'
                : 'text-slate-900 dark:text-white'
          }
        `}
      >
        {value}
      </p>
    </div>
  );
}
