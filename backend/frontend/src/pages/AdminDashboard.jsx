import { can, canUseAdminTool,selectInstitution } from '../utils/institutionAccess';
import { Link } from 'react-router-dom';
import { ADMIN_TOOLS, ADMIN_GROUPS, activeAdminTool } from '../utils/adminNavigation';
import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { adminAPI, contentAPI, curriculumAPI } from '../utils/api';
import Card from '../components/Card';
import Button from '../components/Button';
import AdminActivityPanel from '../components/AdminActivityPanel';
import AdminCatalog from '../components/AdminCatalog';
import AdminPagination from '../components/AdminPagination';
import usePdfScanCheck from '../hooks/usePdfScanCheck';
import usePreparedPdf from '../hooks/usePreparedPdf';
import PdfScanCheck from '../components/PdfScanCheck';
import { PortalTestSwitches } from '../components/PortalTestControls';

import {
  Users,
  Settings,
  PlusSquare,
  Award,
  ShieldCheck,
  TrendingUp,
  Trash2,
  Check,
  X,
  BookOpen,
  PlusCircle,
  FileText,
  FilePlus2,
  HelpCircle,
  Upload,
  GraduationCap,
  Target,
  Calculator,
  Atom,
  FlaskConical,
  Dna,
  ChevronDown,
  Crop,
  History,
  Layers3
} from 'lucide-react';


/*
|--------------------------------------------------------------------------
| Study Notes Configuration
|--------------------------------------------------------------------------
*/

const SUBJECT_RULES = {
  Physics: ['JEE Mains', 'NEET', 'Boards'],
  Chemistry: ['JEE Mains', 'NEET', 'Boards'],
  Mathematics: ['JEE Mains', 'Boards'],
  Maths: ['JEE Mains', 'Boards'],
  Biology: ['NEET', 'Boards'],
  Science: ['Boards'],
  'Social Science': ['Boards']
};

const CLASS_OPTIONS = ["Class 6","Class 7","Class 8","Class 9","Class 10","Class 11","Class 12"];


/*
|--------------------------------------------------------------------------
| Common input styles
|--------------------------------------------------------------------------
*/

const inputClass =
  'w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 dark:bg-slate-950 text-slate-800 dark:text-slate-100 text-sm focus:outline-none focus:border-primary-500';

const labelClass =
  'block text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-2';


function NavtaAdminSelect({
  value,
  onChange,
  options = [],
  placeholder = 'Select option',
  disabled = false
}) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef(null);

  useEffect(() => {
    const closeOnOutsidePress = (event) => {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', closeOnOutsidePress);
    document.addEventListener('touchstart', closeOnOutsidePress, {
      passive: true
    });

    return () => {
      document.removeEventListener('mousedown', closeOnOutsidePress);
      document.removeEventListener('touchstart', closeOnOutsidePress);
    };
  }, []);

  useEffect(() => {
    if (disabled) {
      setOpen(false);
    }
  }, [disabled]);

  const selectedOption =
    options.find(
      (option) =>
        String(option.value) === String(value)
    ) || null;

  return (
    <div
      ref={wrapperRef}
      className="relative w-full"
    >
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (!disabled) {
            setOpen((previous) => !previous);
          }
        }}
        className={`w-full min-h-[48px] px-3 py-2.5 rounded-xl border text-sm text-left flex items-center justify-between gap-3 transition-colors focus:outline-none focus:border-primary-500 ${
          disabled
            ? 'cursor-not-allowed opacity-55 bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-400'
            : 'cursor-pointer bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100'
        }`}
      >
        <span className="min-w-0 flex-1 truncate">
          {selectedOption?.label || placeholder}
        </span>

        <ChevronDown
          className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && !disabled && (
        <div
          role="listbox"
          className="absolute z-[100] left-0 right-0 top-[calc(100%+8px)] max-h-64 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 shadow-2xl p-1.5"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          {options.length === 0 ? (
            <div className="px-3 py-3 text-sm text-slate-400">
              No options available
            </div>
          ) : (
            options.map((option) => {
              const active =
                String(option.value) === String(value);

              return (
                <button
                  key={String(option.value)}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                  className={`w-full px-3 py-3 rounded-lg text-sm text-left flex items-center justify-between gap-3 transition-colors ${
                    active
                      ? 'bg-primary-500 text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    {option.label}
                  </span>

                  {active && (
                    <Check className="w-4 h-4 shrink-0" />
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}


/*
|--------------------------------------------------------------------------
| Component
|--------------------------------------------------------------------------
*/

export default function AdminDashboard() {

  const { user } = useAuth();
  const location = useLocation();
  const currentAdminTool = activeAdminTool(location.pathname, location.hash);
  const CurrentToolIcon = currentAdminTool.icon;


  /*
  |--------------------------------------------------------------------------
  | Main Dashboard State
  |--------------------------------------------------------------------------
  */

  const [stats, setStats] = useState(null);
  const [userRegistry, setUserRegistry] = useState({ data: [], pagination: null, roleCounts: {} });
  const [registryLoading, setRegistryLoading] = useState(true);
  const [registryError, setRegistryError] = useState('');
  const [registryPage, setRegistryPage] = useState(1);
  const [registryRevision, setRegistryRevision] = useState(0);
  const [userSearchInput, setUserSearchInput] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [databaseStatus, setDatabaseStatus] = useState('checking');
  const [readinessRevision, setReadinessRevision] = useState(0);
  const [subjects, setSubjects] = useState([]);
  const [questions, setQuestions] = useState([]);
  const [curriculumClasses, setCurriculumClasses] = useState([]);
  const [preparationMethods, setPreparationMethods] = useState([]);
  const [curriculumSubjects, setCurriculumSubjects] = useState([]);
  const [curriculumLoading, setCurriculumLoading] = useState(false);
  const [newClassName, setNewClassName] = useState('');
  const [newMethodName, setNewMethodName] = useState('');
  const [newMethodClasses, setNewMethodClasses] = useState([]);
  const [mappingSubjectId, setMappingSubjectId] = useState('');
  const [mappingClasses, setMappingClasses] = useState([]);
  const [mappingMethods, setMappingMethods] = useState([]);


  const [loading, setLoading] = useState(true);

  const [activeSection, setActiveSection] = useState('stats');


  /*
  |--------------------------------------------------------------------------
  | Student Edit
  |--------------------------------------------------------------------------
  */

  const [editingStudent, setEditingStudent] = useState(null);
  const [editCoins, setEditCoins] = useState('');
  const [editXp, setEditXp] = useState('');
  const [editLevel, setEditLevel] = useState('');


  /*
  |--------------------------------------------------------------------------
  | User Form
  |--------------------------------------------------------------------------
  */

  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [userCreateOpen, setUserCreateOpen] = useState(false);
  const [uRole, setURole] = useState('student');
  const [userRoleFilter, setUserRoleFilter] = useState('all');


  /*
  |--------------------------------------------------------------------------
  | Subject Form
  |--------------------------------------------------------------------------
  */

  const [subName, setSubName] = useState('');
  const [subCode, setSubCode] = useState('');
  const [subDesc, setSubDesc] = useState('');
  const [subCat, setSubCat] = useState('Science');
  const [newSubjectClasses, setNewSubjectClasses] = useState([]);
  const [newSubjectMethods, setNewSubjectMethods] = useState([]);


  /*
  |--------------------------------------------------------------------------
  | Reward Form
  |--------------------------------------------------------------------------
  */

  /*
  |--------------------------------------------------------------------------
  | Question Form
  |--------------------------------------------------------------------------
  */

  const [qType, setQType] = useState('mcq');
  const [qText, setQText] = useState('');
  const [qSubj, setQSubj] = useState('');
  const [qChap, setQChap] = useState('');
  const [qOptions, setQOptions] = useState(['', '', '', '']);
  const [qCorrectIndex, setQCorrectIndex] = useState(0);
  const [qCorrectAnswer, setQCorrectAnswer] = useState('');
  const [qExplanation, setQExplanation] = useState('');
  const [qDifficulty, setQDifficulty] = useState('medium');


  /*
  |--------------------------------------------------------------------------
  | Study Material / Chapter State
  |--------------------------------------------------------------------------
  */

  const [chapters, setChapters] = useState([]);

  const [selectedSubject, setSelectedSubject] = useState('');
  const [selectedExam, setSelectedExam] = useState('');
  const [selectedClass, setSelectedClass] = useState('');
  const [selectedChapter, setSelectedChapter] = useState('');


  /*
  |--------------------------------------------------------------------------
  | Note Upload State
  |--------------------------------------------------------------------------
  */

  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');

  // Local PDF file
  const [notePdfFile, setNotePdfFile] = useState(null);

  // Kept for compatibility with the old system.
  // If a URL is provided, it can still be saved.
  const [notePdfUrl, setNotePdfUrl] = useState('');

  const [noteUploading, setNoteUploading] = useState(false);

  // Existing Study Notes for the selected Subject → Exam → Class → Chapter.
  // Used by the admin to review and delete unwanted uploaded PDFs/notes.
  const [managedNotes, setManagedNotes] = useState([]);
  const [managedNotesLoading, setManagedNotesLoading] = useState(false);
  const [deletingNoteId, setDeletingNoteId] = useState('');


  /*
  |--------------------------------------------------------------------------
  | Chapter Form
  |--------------------------------------------------------------------------
  */

  const [chapterTitle, setChapterTitle] = useState('');
  const [chapterNum, setChapterNum] = useState('');
  const [chapterDesc, setChapterDesc] = useState('');


  /*
  |--------------------------------------------------------------------------
  | PYQ
  |--------------------------------------------------------------------------
  */

  /*
  |--------------------------------------------------------------------------
  | Quiz
  |--------------------------------------------------------------------------
  */

  const [quizTitle, setQuizTitle] = useState('');
  const [quizDesc, setQuizDesc] = useState('');
  const [quizDuration, setQuizDuration] = useState('');
  const [quizPass, setQuizPass] = useState('');

  const [quizQuestions, setQuizQuestions] = useState([
    {
      questionType: 'mcq',
      text: '',
      options: ['', '', '', ''],
      correctOption: 0,
      correctAnswer: '',
      explanation: ''
    }
  ]);


  /*
  |--------------------------------------------------------------------------
  | Load Dashboard Data
  |--------------------------------------------------------------------------
  */

const fetchData = async () => {
    setLoading(true);

    // ===================================================
    // NAVTA ADMIN SAFE API LOADER
    // ===================================================
    //
    // A single slow or broken API request must NEVER keep
    // the complete admin dashboard stuck on the spinner.
    //
    // Each request gets a 10 second timeout and the resources
    // are handled independently.
    // ===================================================

    const withTimeout = (promise, name, timeoutMs = 10000) =>
      Promise.race([
        promise,
        new Promise((_, reject) => {
          const timer = setTimeout(() => {
            clearTimeout(timer);
            reject(
              new Error(
                `${name} request timed out after ${timeoutMs / 1000} seconds`
              )
            );
          }, timeoutMs);
        })
      ]);

    try {
      const [
        statsResult,
        subjectsResult,
        questionsResult
      ] = await Promise.allSettled([
        withTimeout(
          (can(user,'reports.view') ? adminAPI.getDashboardStats() : Promise.resolve({data:null})),
          'Dashboard stats'
        ),
        withTimeout(
          contentAPI.getNavtaSubjects(),
          'NAVTA Test subjects'
        ),
        withTimeout(
          (can(user,'questions.manage') ? adminAPI.getQuestions() : Promise.resolve({data:[]})),
          'Questions'
        )
      ]);

      // =================================================
      // DASHBOARD STATS
      // =================================================

      if (statsResult.status === 'fulfilled') {
        const response = statsResult.value;

        console.log(
          'NAVTA STATS RESPONSE:',
          response
        );

        setStats(
          response?.stats ||
          response?.data?.stats ||
          response?.data ||
          null
        );
      } else {
        console.error(
          'NAVTA STATS FAILED:',
          statsResult.reason
        );

        setStats(null);
      }

      // =================================================
      // SUBJECTS
      // =================================================

      if (subjectsResult.status === 'fulfilled') {
        const response = subjectsResult.value;

        console.log(
          'NAVTA SUBJECT API RESPONSE:',
          response
        );

        let subjectData = [];

        if (Array.isArray(response)) {
          subjectData = response;
        } else if (Array.isArray(response?.data)) {
          subjectData = response.data;
        } else if (Array.isArray(response?.subjects)) {
          subjectData = response.subjects;
        } else if (
          Array.isArray(response?.data?.subjects)
        ) {
          subjectData = response.data.subjects;
        }

        console.log(
          `NAVTA loaded ${subjectData.length} subject(s):`,
          subjectData
        );

        setSubjects(subjectData);

        if (subjectData.length > 0) {
          setSelectedSubject((currentSubject) => {
            const currentStillExists =
              subjectData.some(
                (subject) =>
                  String(
                    subject._id ||
                    subject.id
                  ) ===
                  String(currentSubject)
              );

            if (
              currentSubject &&
              currentStillExists
            ) {
              return currentSubject;
            }

            return (
              subjectData[0]._id ||
              subjectData[0].id ||
              ''
            );
          });
        } else {
          setSelectedSubject('');

          console.error(
            'NAVTA SUBJECT ERROR: API completed but returned zero subjects.'
          );
        }
      } else {
        console.error(
          'NAVTA SUBJECTS FAILED:',
          subjectsResult.reason
        );

        setSubjects([]);
        setSelectedSubject('');
      }

      // =================================================
      // QUESTIONS
      // =================================================

      if (
        questionsResult.status ===
        'fulfilled'
      ) {
        const response =
          questionsResult.value;

        console.log(
          'NAVTA QUESTIONS RESPONSE:',
          response
        );

        const questionData =
          Array.isArray(response)
            ? response
            : Array.isArray(response?.data)
              ? response.data
              : Array.isArray(response?.questions)
                ? response.questions
                : Array.isArray(response?.data?.questions)
                  ? response.data.questions
                  : [];

        setQuestions(
          questionData
        );
      } else {
        console.error(
          'NAVTA QUESTIONS FAILED:',
          questionsResult.reason
        );

        setQuestions([]);
      }
    } catch (error) {
      console.error(
        'NAVTA ADMIN DASHBOARD LOAD ERROR:',
        error
      );
    } finally {
      // ===============================================
      // CRITICAL:
      // Spinner ALWAYS stops even when an API fails.
      // ===============================================
      setLoading(false);
    }
  };


  useEffect(() => {
    fetchData();
  }, []);

  useEffect(() => {
    if (activeSection !== 'users') return;

    const controller = new AbortController();
    setRegistryLoading(true);
    setRegistryError('');
    adminAPI.getUsers({ role: userRoleFilter, search: userSearch, page: registryPage, limit: 25 }, controller.signal)
      .then((response) => {
        if (!controller.signal.aborted) setUserRegistry(response);
      })
      .catch(() => {
        if (!controller.signal.aborted) setRegistryError('Unable to load the user registry.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setRegistryLoading(false);
      });
    return () => controller.abort();
  }, [activeSection, userRoleFilter, userSearch, registryPage, registryRevision]);

  useEffect(() => {
    if (activeSection !== 'stats') return;

    const controller = new AbortController();
    const checkReadiness = async () => {
      try {
        const response = await adminAPI.getReadiness(controller.signal);
        if (!controller.signal.aborted) setDatabaseStatus(response.database === 'ready' ? 'ready' : 'unavailable');
      } catch {
        if (!controller.signal.aborted) setDatabaseStatus('unknown');
      }
    };
    checkReadiness();
    const interval = setInterval(checkReadiness, 30000);
    return () => {
      controller.abort();
      clearInterval(interval);
    };
  }, [activeSection, readinessRevision]);

  /*
  |--------------------------------------------------------------------------
  | URL Hash Navigation
  |--------------------------------------------------------------------------
  */

  useEffect(() => {

    const hash =
      location.hash.replace('#', '');

    const validSections = [
      'stats',
      'users',
      'activity',
      'studyMaterial',
      'curriculum',
      'chapter',
      'note',
      'pyq',
      'quiz',
      'reward',
      'questions'
    ];

    if (validSections.includes(hash)) {

      setActiveSection(hash);

    } else if (!hash) {

      setActiveSection('stats');

    }

  }, [location.hash]);


  /*
  |--------------------------------------------------------------------------
  | Fetch NAVTA Test Chapters for Study Notes
  |--------------------------------------------------------------------------
  |
  | IMPORTANT:
  | Study Notes no longer loads a separate chapter list.
  | It uses the same NAVTA master chapter source as NAVTA Test:
  |
  | Subject + Class -> /api/content/navta-chapters
  |
  */

  useEffect(() => {

    const fetchChapters = async () => {

      // A class must be selected before we know which
      // NAVTA Test chapter list should be shown.
      if (
        !selectedSubject ||
        !selectedClass
      ) {

        setChapters([]);
        setSelectedChapter('');

        return;
      }

      try {

        const subjectObject =
          subjects.find(
            (subject) =>
              String(
                subject._id ||
                subject.id ||
                subject.name
              ) ===
              String(selectedSubject)
          );

        const subjectName =
          subjectObject?.name ||
          selectedSubject;

        const res =
          await contentAPI.getNavtaChapters(
            subjectName,
            selectedClass,
            selectedExam
          );

        const chapterData =
          Array.isArray(res)
            ? res
            : Array.isArray(res?.data)
              ? res.data
              : Array.isArray(res?.chapters)
                ? res.chapters
                : Array.isArray(
                    res?.data?.chapters
                  )
                  ? res.data.chapters
                  : [];

        const normalizedChapters =
          chapterData
            .map(
              (chapter, index) => {

                const title =
                  String(
                    chapter?.title ||
                    chapter?.name ||
                    chapter?.chapter ||
                    ''
                  ).trim();

                return {
                  ...chapter,

                  _id:
                    chapter?._id ||
                    chapter?.id ||
                    `navta-${subjectName}-${selectedClass}-${index + 1}`,

                  id:
                    chapter?.id ||
                    chapter?._id ||
                    `navta-${subjectName}-${selectedClass}-${index + 1}`,

                  title,

                  name:
                    title,

                  chapterNumber:
                    Number(
                      chapter?.chapterNumber
                    ) ||
                    index + 1,

                  subject:
                    chapter?.subject ||
                    subjectName,

                  classLevel:
                    chapter?.classLevel ||
                    chapter?.className ||
                    selectedClass,

                  source:
                    'navta-test'
                };
              }
            )
            .filter(
              (chapter) =>
                Boolean(
                  chapter.title
                )
            );

        console.log(
          `NAVTA Study Notes chapters loaded for ${subjectName} / ${selectedClass}:`,
          normalizedChapters
        );

        setChapters(
          normalizedChapters
        );

        // Do not leave a chapter selected from the
        // previous subject/class.
        setSelectedChapter('');

      } catch (err) {

        console.error(
          'Failed to load NAVTA Test chapters for Study Notes:',
          err
        );

        setChapters([]);
        setSelectedChapter('');

      }
    };

    fetchChapters();

  }, [
    selectedSubject,
    selectedExam,
    selectedClass,
    subjects
  ]);


  /*
  |--------------------------------------------------------------------------
  | Subject Helper
  |--------------------------------------------------------------------------
  */

  const getSelectedSubjectObject = () => {

    return subjects.find(
      (subject) =>
        String(
          subject._id ||
          subject.id ||
          subject.name
        ) ===
        String(selectedSubject)
    );

  };


  const selectedSubjectObject =
    getSelectedSubjectObject();
  const notePdfCheck = usePdfScanCheck(notePdfFile, { target: 'study-notes', subject: selectedSubjectObject?.name || '' });
  const notePreparedMessage = usePreparedPdf('study-notes', (file, metadata) => {
    if (noteUploading || notePdfFile) throw new Error('Save or remove the current Study Notes PDF before loading another.');
    setNotePdfFile(file);
    if (typeof metadata.subjectId === 'string') setSelectedSubject(metadata.subjectId);
    if (typeof metadata.exam === 'string') setSelectedExam(metadata.exam);
    if (typeof metadata.classLevel === 'string') setSelectedClass(metadata.classLevel);
    if (typeof metadata.chapterId === 'string') setSelectedChapter(metadata.chapterId);
    if (typeof metadata.title === 'string') setNoteTitle(metadata.title);
    if (typeof metadata.content === 'string') setNoteContent(metadata.content);
  }, { enabled: location.hash === '#note' });


  // Prefer administrator-configured curriculum links; retain the legacy
  // subject rules as a fallback for existing subjects that have not been mapped.
  const linkedSubjectObject = curriculumSubjects.find((item) =>
    String(item?._id || item?.id || '') === String(selectedSubject) ||
    String(item?.name || '').trim().toLowerCase() ===
      String(selectedSubjectObject?.name || '').trim().toLowerCase()
  );

  const linkedPreparationMethods = Array.isArray(linkedSubjectObject?.preparationMethods)
    ? linkedSubjectObject.preparationMethods
    : [];

  const availableExams = linkedPreparationMethods.length
    ? linkedPreparationMethods
        .map((item) => typeof item === 'string' ? item : item?.name)
        .filter(Boolean)
    : (SUBJECT_RULES[selectedSubjectObject?.name] || preparationMethods.map((item) => item.name).filter(Boolean));

  const selectedPreparationMethod = preparationMethods.find((item) =>
    String(item?.name || '').trim().toLowerCase() === String(selectedExam || '').trim().toLowerCase()
  );

  const methodClassNames = Array.isArray(selectedPreparationMethod?.classes)
    ? selectedPreparationMethod.classes
        .map((item) => typeof item === 'string' ? item : item?.name)
        .filter(Boolean)
    : [];

  const linkedClassNames = Array.isArray(linkedSubjectObject?.classes)
    ? linkedSubjectObject.classes
        .map((item) => typeof item === 'string' ? item : item?.name)
        .filter(Boolean)
    : [];

  const availableClasses = (() => {
    let names = curriculumClasses.map((item) => item?.name).filter(Boolean);
    if (!names.length) names = CLASS_OPTIONS;
    if (methodClassNames.length) names = names.filter((name) => methodClassNames.includes(name));
    if (linkedClassNames.length) names = names.filter((name) => linkedClassNames.includes(name));
    return names.length ? names : (methodClassNames.length ? methodClassNames : CLASS_OPTIONS);
  })();


  // Dedicated options for the chapter-creation flow. This flow starts with
  // Class, then filters preparation methods, then subjects. The legacy
  // subject-first selectors elsewhere in the dashboard remain unchanged.
  const chapterAvailableMethods = (() => {
    const className = String(selectedClass || '').trim().toLowerCase();
    const dynamicMethods = preparationMethods.filter((method) => {
      const linkedClasses = Array.isArray(method?.classes) ? method.classes : [];
      const names = linkedClasses.map((item) => String(
        typeof item === 'string' ? item : item?.name || item?.className || ''
      ).trim().toLowerCase()).filter(Boolean);
      return !className || !names.length || names.includes(className);
    });

    // Always merge the legacy preparation methods with admin-created methods.
    // This prevents adding a new method from hiding JEE Mains, NEET, or Boards.
    const legacyNames = [...new Set(Object.values(SUBJECT_RULES).flat())];
    const merged = new Map();
    [...legacyNames.map((name) => ({ name, legacy: true })), ...dynamicMethods].forEach((method) => {
      const name = String(method?.name || '').trim();
      if (name && !merged.has(name.toLowerCase())) merged.set(name.toLowerCase(), method);
    });
    return [...merged.values()];
  })();

  const chapterAvailableSubjects = (() => {
    const methodName = String(selectedExam || '').trim().toLowerCase();
    const className = String(selectedClass || '').trim().toLowerCase();
    const linkedRows = curriculumSubjects.filter((item) => {
      const classes = Array.isArray(item?.classes) ? item.classes : [];
      const methods = Array.isArray(item?.preparationMethods) ? item.preparationMethods : [];
      const classNames = classes.map((value) => String(
        typeof value === 'string' ? value : value?.name || value?.className || ''
      ).trim().toLowerCase()).filter(Boolean);
      const methodNames = methods.map((value) => String(
        typeof value === 'string' ? value : value?.name || ''
      ).trim().toLowerCase()).filter(Boolean);
      const hasAnyMapping = classNames.length > 0 || methodNames.length > 0;
      const classMatches = !className || !classNames.length || classNames.includes(className);
      const methodMatches = !methodName || !methodNames.length || methodNames.includes(methodName);
      return hasAnyMapping && classMatches && methodMatches;
    });

    // If any mapped subjects match this class/method combination, show only
    // those subjects; otherwise keep the legacy subject rules for older data.
    if (className && methodName && linkedRows.length) {
      const linkedNames = new Set(linkedRows.map((item) => String(item?.name || '').trim().toLowerCase()));
      return subjects.filter((item) => linkedNames.has(String(item?.name || '').trim().toLowerCase()));
    }

    const matchingLegacy = subjects.filter((item) => {
      const rules = SUBJECT_RULES[item?.name] || SUBJECT_RULES[String(item?.name || '').replace(/s$/, '')];
      return !methodName || !rules || rules.some((name) => name.toLowerCase() === methodName);
    });
    return matchingLegacy.length ? matchingLegacy : subjects;
  })();


  /*
  |--------------------------------------------------------------------------
  | Existing Study Notes / PDF Management
  |--------------------------------------------------------------------------
  */

  const loadManagedNotes = async () => {

    if (
      !selectedSubject ||
      !selectedExam ||
      !selectedClass ||
      !selectedChapter
    ) {
      setManagedNotes([]);
      return;
    }

    const selectedChapterObject =
      chapters.find(
        (chapter) =>
          String(
            chapter._id ||
            chapter.id
          ) ===
          String(selectedChapter)
      );

    try {

      setManagedNotesLoading(true);

      const response =
        await contentAPI.getNotes(
          selectedChapter,
          {
            chapterName:
              selectedChapterObject?.title ||
              selectedChapterObject?.name ||
              '',

            subjectName:
              selectedSubjectObject?.name ||
              '',

            className:
              selectedClass,

            classLevel:
              selectedClass,

            exam:
              selectedExam
          }
        );

      const noteData =
        Array.isArray(response)
          ? response
          : Array.isArray(response?.data)
            ? response.data
            : Array.isArray(response?.notes)
              ? response.notes
              : Array.isArray(response?.data?.notes)
                ? response.data.notes
                : [];

      setManagedNotes(noteData);

    } catch (error) {

      console.error(
        'Failed to load admin Study Notes:',
        error
      );

      setManagedNotes([]);

    } finally {

      setManagedNotesLoading(false);

    }

  };


  useEffect(() => {

    if (activeSection !== 'note') {
      return;
    }

    loadManagedNotes();

  }, [
    activeSection,
    selectedSubject,
    selectedExam,
    selectedClass,
    selectedChapter,
    chapters
  ]);


  /*
  |--------------------------------------------------------------------------
  | Chapter Curriculum Selection
  |--------------------------------------------------------------------------
  */

  const handleChapterClassChange = (value) => {
    setSelectedClass(value);
    setSelectedExam('');
    setSelectedSubject('');
    setSelectedChapter('');
    setNotePdfFile(null);
  };

  const handleChapterMethodChange = (value) => {
    setSelectedExam(value);
    setSelectedSubject('');
    setSelectedChapter('');
  };

  const handleSubjectChange = (value) => {

    setSelectedSubject(value);

    setSelectedExam('');
    setSelectedClass('');
    setSelectedChapter('');

    setNotePdfFile(null);

  };


  /*
  |--------------------------------------------------------------------------
  | Exam Change
  |--------------------------------------------------------------------------
  */

  const handleExamChange = (value) => {

    setSelectedExam(value);
    setSelectedClass('');
    setSelectedChapter('');

  };


  /*
  |--------------------------------------------------------------------------
  | File Selection
  |--------------------------------------------------------------------------
  */

  const handleNoteFileChange = (e) => {

    const file = e.target.files?.[0];

    if (!file) {

      setNotePdfFile(null);
      return;

    }

    if (
      file.type !== 'application/pdf' &&
      !file.name.toLowerCase().endsWith('.pdf')
    ) {

      alert('Please select a PDF file only.');

      e.target.value = '';
      setNotePdfFile(null);

      return;
    }

    const maxSize =
      25 * 1024 * 1024;

    if (file.size > maxSize) {

      alert(
        'PDF size must be less than 25 MB.'
      );

      e.target.value = '';
      setNotePdfFile(null);

      return;
    }

    setNotePdfFile(file);

  };


  /*
  |--------------------------------------------------------------------------
  | User Functions
  |--------------------------------------------------------------------------
  */

  const handleToggleVerify = async (u) => {

    try {

      await adminAPI.updateUser(
        u._id || u.id,
        {
          isVerified: !u.isVerified
        }
      );

      alert(
        'Account approval updated!'
      );

      setRegistryRevision((current) => current + 1);

    } catch (err) {

      alert(err.message);

    }
  };


  const handleDeleteUser = async (userId) => {

    if (
      !window.confirm(
        'Are you sure you want to permanently delete this user account?'
      )
    ) {
      return;
    }

    try {

      await adminAPI.deleteUser(userId);

      alert(
        'User account deleted successfully.'
      );

      setRegistryRevision((current) => current + 1);
      fetchData();

    } catch (err) {

      alert(err.message);

    }
  };


  const handleAddUser = async (e) => {

    e.preventDefault();

    try {

      await adminAPI.createUser({
        name: uName,
        email: uEmail,
        password: uPassword,
        role: uRole
      });

      alert(
        'User created successfully!'
      );

      setUName('');
      setUEmail('');
      setUPassword('');
      setUserRoleFilter(uRole);
      setUserSearch('');
      setUserSearchInput('');
      setRegistryPage(1);
      setRegistryRevision((current) => current + 1);

      fetchData();

    } catch (err) {

      alert(err.message);

    }
  };



  const normalizeUserRole = (role) =>
    String(role || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '_')
      .replace(/-/g, '_');

  const filteredUsers = registryError ? [] : userRegistry.data;
  const userRoleCounts = {...userRegistry.roleCounts,all:Object.values(userRegistry.roleCounts||{}).reduce((sum,n)=>sum+n,0)};

  const userRoleTabs = [
    {id:'all',label:'All Members',icon:Users},
    { id: 'admin', label: 'Admin', icon: ShieldCheck },
    { id: 'student', label: 'Student', icon: GraduationCap },
    { id: 'teacher', label: 'Faculty', icon: Users },
    { id: 'external_teacher', label: 'External Faculty', icon: BookOpen }
  ];

  const handleUpdateStudent = async (e) => {

    e.preventDefault();

    if (!editingStudent) return;

    try {

      const payload = {};

      if (editCoins !== '')
        payload.coins =
          Number(editCoins);

      if (editXp !== '')
        payload.xp =
          Number(editXp);

      if (editLevel !== '')
        payload.level =
          Number(editLevel);

      await adminAPI.updateStudentProfile(
        editingStudent._id ||
        editingStudent.id,
        payload
      );

      alert(
        'Student account updated successfully!'
      );

      setEditingStudent(null);
      setEditCoins('');
      setEditXp('');
      setEditLevel('');

      setRegistryRevision((current) => current + 1);

    } catch (err) {

      alert(err.message);

    }
  };


  /*
  |--------------------------------------------------------------------------
  | Dynamic Curriculum Management
  |--------------------------------------------------------------------------
  */

  const refreshCurriculum = async () => {
    setCurriculumLoading(true);
    try {
      const [classResult, methodResult, subjectResult] = await Promise.all([
        curriculumAPI.getClasses(),
        curriculumAPI.getPreparationMethods(),
        curriculumAPI.getSubjects()
      ]);
      setCurriculumClasses(Array.isArray(classResult?.data) ? classResult.data : []);
      setPreparationMethods(Array.isArray(methodResult?.data) ? methodResult.data : []);
      const rows = Array.isArray(subjectResult?.data) ? subjectResult.data : [];
      setCurriculumSubjects(rows);
      if (!mappingSubjectId && rows.length) setMappingSubjectId(String(rows[0]._id));
    } catch (error) {
      console.error('Could not load curriculum settings:', error);
      alert(error?.response?.data?.message || error.message || 'Could not load curriculum settings.');
    } finally {
      setCurriculumLoading(false);
    }
  };

  useEffect(() => {
    // Load curriculum links on dashboard entry so chapter/note forms can
    // use the same mappings even before the Curriculum Setup tab is opened.
    refreshCurriculum();
  }, []);

  useEffect(() => {
    if (activeSection === 'curriculum') refreshCurriculum();
  }, [activeSection]);

  useEffect(() => {
    const current = curriculumSubjects.find((item) => String(item._id) === String(mappingSubjectId));
    setMappingClasses((current?.classes || []).map((item) => String(item._id || item)));
    setMappingMethods((current?.preparationMethods || []).map((item) => String(item._id || item)));
  }, [mappingSubjectId, curriculumSubjects]);

  const handleCreateCurriculumClass = async (event) => {
    event.preventDefault();
    try {
      await curriculumAPI.createClass({ name: newClassName.trim() });
      setNewClassName('');
      await refreshCurriculum();
      alert('Class created successfully.');
    } catch (error) {
      alert(error?.response?.data?.message || error.message || 'Could not create class.');
    }
  };

  const handleCreatePreparationMethod = async (event) => {
    event.preventDefault();
    try {
      await curriculumAPI.createPreparationMethod({ name: newMethodName.trim(), classes: newMethodClasses });
      setNewMethodName('');
      setNewMethodClasses([]);
      await refreshCurriculum();
      alert('Preparation method created successfully.');
    } catch (error) {
      alert(error?.response?.data?.message || error.message || 'Could not create preparation method.');
    }
  };

  const handleSaveSubjectMapping = async (event) => {
    event.preventDefault();
    if (!mappingSubjectId) return alert('Select a database subject first.');
    try {
      await curriculumAPI.updateSubjectLinks(mappingSubjectId, {
        classes: mappingClasses,
        preparationMethods: mappingMethods
      });
      await refreshCurriculum();
      alert('Subject curriculum links saved.');
    } catch (error) {
      alert(error?.response?.data?.message || error.message || 'Could not save subject links.');
    }
  };

  /*
  |--------------------------------------------------------------------------
  | Subject Functions
  |--------------------------------------------------------------------------
  */

  const handleAddSubject = async (e) => {

    e.preventDefault();

    try {

      await adminAPI.createSubject({
        name: subName,
        code: subCode,
        description: subDesc,
        category: subCat,
        classes: newSubjectClasses,
        preparationMethods: newSubjectMethods
      });

      alert(
        'Subject added successfully!'
      );

      setSubName('');
      setSubCode('');
      setSubDesc('');
      setNewSubjectClasses([]);
      setNewSubjectMethods([]);

      await refreshCurriculum();
      fetchData();

    } catch (err) {

      alert(err.message);

    }
  };


  const handleDeleteSubject = async (subId) => {

    if (
      !window.confirm(
        'Are you sure you want to delete this subject?'
      )
    ) {
      return;
    }

    try {

      await adminAPI.deleteSubject(subId);

      alert(
        'Subject deleted successfully.'
      );

      fetchData();

    } catch (err) {

      alert(err.message);

    }
  };


  /*
  |--------------------------------------------------------------------------
  | Reward
  |--------------------------------------------------------------------------
  */

  /*
  |--------------------------------------------------------------------------
  | Question Bank
  |--------------------------------------------------------------------------
  */

  const handleAddQuestion = async (e) => {

    e.preventDefault();

    try {

      await adminAPI.createQuestion({

        questionType: qType,

        text: qText,

        subject:
          qSubj ||
          undefined,

        chapter:
          qChap ||
          undefined,

        options:
          qType === 'mcq'
            ? qOptions
            : undefined,

        correctOption:
          qType === 'mcq'
            ? Number(qCorrectIndex)
            : undefined,

        correctAnswer:
          qType !== 'mcq'
            ? qCorrectAnswer
            : undefined,

        explanation:
          qExplanation,

        difficulty:
          qDifficulty

      });

      alert(
        'Question added successfully!'
      );

      setQText('');
      setQExplanation('');
      setQCorrectAnswer('');
      setQOptions([
        '',
        '',
        '',
        ''
      ]);
      setQCorrectIndex(0);

      fetchData();

    } catch (err) {

      alert(err.message);

    }
  };


  const handleDeleteQuestion =
    async (id) => {

      if (
        !window.confirm(
          'Delete this question?'
        )
      ) {
        return;
      }

      try {

        await adminAPI.deleteQuestion(id);

        alert(
          'Question deleted.'
        );

        fetchData();

      } catch (err) {

        alert(err.message);

      }
    };


  /*
  |--------------------------------------------------------------------------
  | Chapter Creation
  |--------------------------------------------------------------------------
  */

  const handleAddChapter = async (e) => {

    e.preventDefault();

    if (!selectedSubject) {

      alert(
        'Please select a class, preparation method, and subject first.'
      );

      return;
    }

    if (!selectedExam) {

      alert(
        'Please select a preparation method.'
      );

      return;
    }

    if (!selectedClass) {

      alert(
        'Please select a class.'
      );

      return;
    }

    try {

      /*
       * The backend should accept these additional
       * fields after we update the Chapter model.
       */

      await adminAPI.createChapter({

        subjectId:
          selectedSubject,

        exam:
          selectedExam,

        className:
          selectedClass,

        title:
          chapterTitle,

        chapterNumber:
          Number(chapterNum),

        description:
          chapterDesc

      });

      alert(
        'Chapter created successfully!'
      );

      setChapterTitle('');
      setChapterNum('');
      setChapterDesc('');

      fetchData();

    } catch (err) {

      alert(err.message);

    }
  };


  /*
  |--------------------------------------------------------------------------
  | REAL STUDY NOTE SUBMISSION
  |--------------------------------------------------------------------------
  */

  const handleAddNote = async (e) => {

    e.preventDefault();
    if (notePdfFile && !notePdfCheck.approved) { alert(notePdfCheck.message || 'Complete the PDF check before uploading.'); return; }


    if (!selectedSubject) {

      alert(
        'Please select a subject.'
      );

      return;
    }


    if (!selectedExam) {

      alert(
        'Please select an examination.'
      );

      return;
    }


    if (!selectedClass) {

      alert(
        'Please select a class.'
      );

      return;
    }


    if (!selectedChapter) {

      alert(
        'Please select a chapter.'
      );

      return;
    }


    if (!noteTitle.trim()) {

      alert(
        'Please enter a note title.'
      );

      return;
    }


    if (!noteContent.trim()) {

      alert(
        'Please enter the note content.'
      );

      return;
    }


    if (
      !notePdfFile &&
      !notePdfUrl.trim()
    ) {

      alert(
        'Please select a PDF file or provide a PDF URL.'
      );

      return;
    }


    try {

      setNoteUploading(true);


      /*
       * IMPORTANT:
       *
       * adminAPI.createNote must be updated
       * to accept FormData.
       *
       * We send both the metadata and PDF file.
       */

      const formData =
        new FormData();


      formData.append(
        'chapterId',
        selectedChapter
      );

      formData.append(
        'subjectId',
        selectedSubject
      );

      formData.append(
        'exam',
        selectedExam
      );

      formData.append(
        'className',
        selectedClass
      );

      // NAVTA master chapter metadata.
      // Keep chapterId for compatibility with the current
      // backend, while also sending the readable names.
      const selectedChapterObject =
        chapters.find(
          (chapter) =>
            String(
              chapter._id ||
              chapter.id
            ) ===
            String(selectedChapter)
        );

      formData.append(
        'subjectName',
        selectedSubjectObject?.name ||
        ''
      );

      formData.append(
        'chapterName',
        selectedChapterObject?.title ||
        selectedChapterObject?.name ||
        ''
      );

      formData.append(
        'title',
        noteTitle
      );

      formData.append(
        'content',
        noteContent
      );


      if (notePdfFile) {

        formData.append(
          'pdf',
          notePdfFile
        );

      } else if (notePdfUrl) {

        formData.append(
          'pdfUrl',
          notePdfUrl
        );

      }


      await adminAPI.createNote(
        formData
      );


      alert(
        'Study note uploaded successfully!'
      );

      // Refresh the admin list immediately so the newly uploaded
      // note/PDF appears under "Manage Uploaded Study Notes".
      await loadManagedNotes();


      setNoteTitle('');
      setNoteContent('');
      setNotePdfFile(null);
      setNotePdfUrl('');


      const fileInput =
        document.getElementById(
          'study-note-pdf'
        );

      if (fileInput) {

        fileInput.value = '';

      }


    } catch (err) {

      console.error(
        'Study note upload failed:',
        err
      );

      alert(
        err.message ||
        'Failed to upload study note.'
      );

    } finally {

      setNoteUploading(false);

    }

  };


  /*
  |--------------------------------------------------------------------------
  | Delete Existing Study Note / PDF Entry
  |--------------------------------------------------------------------------
  */

  const handleDeleteNote = async (note) => {

    const noteId =
      note?._id ||
      note?.id;

    if (!noteId) {

      alert(
        'This note does not have a valid ID and cannot be deleted.'
      );

      return;
    }

    const noteName =
      note?.title ||
      'this study note';

    const confirmed =
      window.confirm(
        `Delete "${noteName}"?\n\nThis will remove the note and its PDF from the NAVTA Study Notes library. This action cannot be undone.`
      );

    if (!confirmed) {
      return;
    }

    try {

      setDeletingNoteId(
        String(noteId)
      );

      await adminAPI.deleteNote(
        noteId
      );

      // Remove immediately from the admin list for a fast UI response.
      setManagedNotes(
        (currentNotes) =>
          currentNotes.filter(
            (item) =>
              String(
                item?._id ||
                item?.id
              ) !==
              String(noteId)
          )
      );

      alert(
        'Study note deleted successfully.'
      );

    } catch (error) {

      console.error(
        'Failed to delete Study Note:',
        error
      );

      alert(
        error?.response?.data?.message ||
        error?.message ||
        'Failed to delete the study note.'
      );

      // Re-sync the list in case the server state changed.
      await loadManagedNotes();

    } finally {

      setDeletingNoteId('');

    }

  };


  /*
  |--------------------------------------------------------------------------
  | PYQ
  |--------------------------------------------------------------------------
  */

  /*
  |--------------------------------------------------------------------------
  | Quiz
  |--------------------------------------------------------------------------
  */

  const handleQuizQuestionChange =
    (
      index,
      field,
      value,
      optIdx = null
    ) => {

      const updated =
        [...quizQuestions];

      if (optIdx !== null) {

        updated[index]
          .options[optIdx] =
          value;

      } else {

        updated[index][field] =
          value;

      }

      setQuizQuestions(updated);

    };


  const addQuestionField = () => {

    setQuizQuestions([

      ...quizQuestions,

      {
        questionType: 'mcq',
        text: '',
        options: [
          '',
          '',
          '',
          ''
        ],
        correctOption: 0,
        correctAnswer: '',
        explanation: ''
      }

    ]);

  };


  const handleCreateQuiz =
    async (e) => {

      e.preventDefault();

      try {

        await adminAPI.createTest({

          title:
            quizTitle,

          description:
            quizDesc,

          subjectId:
            selectedSubject,

          chapterId:
            selectedChapter ||
            undefined,

          duration:
            quizDuration,

          type:
            'Quiz',

          questions:
            quizQuestions,

          passingScore:
            quizPass

        });

        alert(
          'Interactive Quiz created successfully!'
        );

        setQuizTitle('');
        setQuizDesc('');

        setQuizQuestions([
          {
            questionType: 'mcq',
            text: '',
            options: [
              '',
              '',
              '',
              ''
            ],
            correctOption: 0,
            correctAnswer: '',
            explanation: ''
          }
        ]);

      } catch (err) {

        alert(err.message);

      }

    };


  /*
  |--------------------------------------------------------------------------
  | Loading Screen
  |--------------------------------------------------------------------------
  */

  if (loading) {

    return (

      <div className="flex h-[80vh] items-center justify-center">

        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary-500 border-t-transparent" />

      </div>

    );

  }


  /*
  |--------------------------------------------------------------------------
  | Dashboard
  |--------------------------------------------------------------------------
  */

  return (

    <div className="space-y-6">


      {/* ================================================================
          HEADER
      ================================================================= */}

      <header className="admin-page-heading">
        <div><p className="admin-eyebrow">NAVTA WORKSPACE</p><h1><CurrentToolIcon size={24} aria-hidden="true" />{currentAdminTool.label}</h1><p className="admin-page-description">{currentAdminTool.description}</p></div>
        {activeSection === 'stats' && <details className="admin-portal-previews"><summary>Portal previews</summary><PortalTestSwitches /></details>}
      </header>

      {activeSection === 'stats' && <section aria-label="Live activity and team communication" className="grid gap-3 sm:grid-cols-2">
        <Link to="/admin/active-users" className="rounded-2xl border border-primary-200 bg-primary-50 p-4 dark:border-primary-800 dark:bg-primary-950/20"><strong className="block text-lg">Active Users</strong><span className="text-sm">See who is online and which study or work screen is open →</span></Link>
        <Link to="/admin/team-chat" className="rounded-2xl border border-primary-200 bg-primary-50 p-4 dark:border-primary-800 dark:bg-primary-950/20"><strong className="block text-lg">Team Chat</strong><span className="text-sm">Discuss issues, send direct messages or create a team group →</span></Link>
      </section>}

      {/* ================================================================
          KPI
      ================================================================= */}

      {activeSection === 'stats' && <div className="admin-overview-metrics grid grid-cols-2 lg:grid-cols-5 gap-3">

        {[
          {
            label: 'Students',
            value:
              stats?.studentsCount || 0,
            icon: Users,
            color:
              'text-blue-500 bg-blue-50 dark:bg-blue-950/20'
          },

          {
            label: 'Teachers',
            value:
              stats?.teachersCount || 0,
            icon: ShieldCheck,
            color:
              'text-indigo-500 bg-indigo-50 dark:bg-indigo-950/20'
          },

          {
            label: 'Subjects',
            value:
              stats?.subjectsCount || 0,
            icon: PlusSquare,
            color:
              'text-emerald-500 bg-emerald-50 dark:bg-emerald-950/20'
          },

          {
            label: 'Quizzes Taken',
            value:
              stats?.resultsCount || 0,
            icon: TrendingUp,
            color:
              'text-amber-500 bg-amber-50 dark:bg-amber-950/20'
          },

          {
            label: 'Class Avg',
            value:
              `${stats?.averageScore || 0}%`,
            icon: Award,
            color:
              'text-yellow-500 bg-yellow-50 dark:bg-yellow-950/20'
          }

        ].map(
          (item, idx) => {

            const Icon =
              item.icon;

            return (

              <Card
                key={idx}
                className="p-4 flex items-center gap-3"
              >

                <div
                  className={`p-2.5 rounded-xl ${item.color}`}
                >

                  <Icon className="w-5 h-5" />

                </div>

                <div>

                  <p className="text-lg font-black text-slate-900 dark:text-white">

                    {item.value}

                  </p>

                  <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">

                    {item.label}

                  </p>

                </div>

              </Card>

            );

          }
        )}

      </div>}


      {/* ================================================================
          TABS
      ================================================================= */}

      {activeSection === 'stats' && <section className="admin-start-section" aria-labelledby="admin-quick-title">
        <div className="admin-section-heading"><div><h2 id="admin-quick-title">Start a task</h2><p>Choose what you want to work on.</p></div></div>
        <div className="admin-quick-grid">{['institutions','studio','paper','note'].filter(id=>canUseAdminTool(user,ADMIN_TOOLS.find(tool=>tool.id===id))).map(id => {
          const tool=ADMIN_TOOLS.find(item => item.id===id), Icon=tool.icon;
          return <Link key={id} to={tool.to} className="admin-quick-card" data-tone={ADMIN_GROUPS.find(group => group.id===tool.group)?.tone}><span className="admin-tool-icon"><Icon size={21} aria-hidden="true" /></span><span><strong>{tool.label}</strong><small>{tool.description}</small></span></Link>;
        })}</div>
      </section>}

      {/* ================================================================
          OVERVIEW
      ================================================================= */}

      {activeSection === 'stats' && (

        <div className="grid items-start md:grid-cols-2 gap-4">

          <Card
            title="System Health"
            action={
              <Button
                variant="secondary"
                disabled={databaseStatus === 'checking'}
                onClick={() => {
                  setDatabaseStatus('checking');
                  setReadinessRevision((current) => current + 1);
                }}
              >
                Check now
              </Button>
            }
          >

            <div className="space-y-4 mt-4 text-sm">

              <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800/40">

                <span className="text-slate-500">
                  Database Connection
                </span>

                <span role="status" className={`font-bold ${databaseStatus === 'ready' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-400'}`}>
                  {{
                    checking: 'Checking…',
                    ready: 'Ready',
                    unavailable: 'Unavailable',
                    unknown: 'Unable to verify'
                  }[databaseStatus]}
                </span>

              </div>


              <div className="flex justify-between py-2">

                <span className="text-slate-500">
                  Admin
                </span>

                <span className="font-bold text-slate-700 dark:text-slate-300">
                  {user?.name || 'Administrator'}
                </span>

              </div>

            </div>

          </Card>


          <Card title="Workspace guide" subtitle="A place for every task">
            <div className="admin-workspace-guide">{ADMIN_GROUPS.map(group=><div key={group.id}><strong>{group.label}</strong><span>{group.description}</span></div>)}</div>
          </Card>

        </div>

      )}


      {/* ================================================================
          USERS
      ================================================================= */}

      {activeSection === 'users' && (

        <div className="space-y-6">

          <details className="admin-form-disclosure" data-unsaved={!!uName||!!uEmail||!!uPassword} onToggle={event=>setUserCreateOpen(event.currentTarget.open)}><summary>Create a user</summary>
          {userCreateOpen&&<Card
            title="Add New User"
            subtitle="Create a student or teacher account"
          >

            <form
              autoComplete="off" onSubmit={handleAddUser}
              className="space-y-4 mt-4 max-w-xl"
            >

              <div className="grid grid-cols-2 gap-4">

                <div>

                  <label htmlFor="create-user-name" className={labelClass}>
                    Name
                  </label>

                  <input
                    id="create-user-name"
                    name="new-user-name"
                    autoComplete="name"
                    type="text"
                    required
                    value={uName}
                    onChange={(e) =>
                      setUName(e.target.value)
                    }
                    className={inputClass}
                  />

                </div>


                <div>

                  <label htmlFor="create-user-email" className={labelClass}>
                    Email
                  </label>

                  <input
                    id="create-user-email"
                    name="new-user-email"
                    autoComplete="off"
                    type="email"
                    required
                    value={uEmail}
                    onChange={(e) =>
                      setUEmail(e.target.value)
                    }
                    className={inputClass}
                  />

                </div>

              </div>


              <div className="grid grid-cols-2 gap-4">

                <div>

                  <label htmlFor="create-user-password" className={labelClass}>
                    Password
                  </label>

                  <input
                    id="create-user-password"
                    name="new-user-password"
                    autoComplete="new-password"
                    type="password"
                    required
                    value={uPassword}
                    onChange={(e) =>
                      setUPassword(e.target.value)
                    }
                    className={inputClass}
                  />

                </div>


                <div>

                  <label className={labelClass}>
                    Role
                  </label>

                  <select
                    value={uRole}
                    onChange={(e) =>
                      setURole(e.target.value)
                    }
                    className={inputClass}
                  >

                    <option value="student">
                      Student
                    </option>

                    <option value="teacher">
                      Teacher
                    </option>

                    <option value="external_teacher">
                      External Teacher
                    </option>

                  </select>

                </div>

              </div>


              <Button
                type="submit"
                icon={PlusSquare}
              >
                Create User
              </Button>

            </form>

          </Card>}
          </details>


          <Card
            title="User Registry"
          >
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                setRegistryPage(1);
                setUserSearch(userSearchInput.trim());
              }}
            >
              <label className="min-w-48 flex-1">
                <span className={labelClass}>Search by name or email</span>
                <input
                  className={inputClass}
                  type="search"
                  maxLength={120}
                  value={userSearchInput}
                  onChange={(event) => setUserSearchInput(event.target.value)}
                />
              </label>
              <Button type="submit">Search</Button>
              {userSearch && (
                <Button variant="secondary" onClick={() => {
                  setUserSearch('');
                  setUserSearchInput('');
                  setRegistryPage(1);
                }}>Clear</Button>
              )}
            </form>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-5 mb-6">

              {userRoleTabs.filter(tab=>user.isMainAdmin||tab.id!=='admin').map((roleTab) => {

                const Icon = roleTab.icon;
                const active = userRoleFilter === roleTab.id;

                return (

                  <button
                    key={roleTab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setUserRoleFilter(roleTab.id);
                      setRegistryPage(1);
                    }}
                    className={`relative rounded-2xl border p-4 text-left transition-all duration-200 ${
                      active
                        ? 'border-primary-500 bg-primary-500/10 shadow-md shadow-primary-500/10'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 hover:border-primary-400 dark:hover:border-primary-600'
                    }`}
                  >

                    <div className="flex items-center justify-between gap-3">

                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                          active
                            ? 'bg-primary-500 text-white'
                            : 'bg-slate-100 dark:bg-slate-900 text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>

                      <div
                        className={`min-w-[30px] h-[30px] px-2 rounded-full flex items-center justify-center text-xs font-black ${
                          active
                            ? 'bg-primary-500 text-white'
                            : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {registryLoading || registryError ? '—' : userRoleCounts[roleTab.id] || 0}
                      </div>

                    </div>

                    <div className="mt-3">

                      <p
                        className={`text-sm font-extrabold ${
                          active
                            ? 'text-primary-600 dark:text-primary-400'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {roleTab.label}
                      </p>

                    </div>

                  </button>

                );

              })}

            </div>


            <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">

              <div>

                <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {
                    userRoleTabs.find(
                      (roleTab) => roleTab.id === userRoleFilter
                    )?.label
                  } Accounts
                </p>

                <p className="text-xs text-slate-400 mt-1">
                  {registryLoading || registryError
                    ? ''
                    : `${userRegistry.pagination?.total ?? filteredUsers.length} matching accounts`}
                </p>

              </div>


            </div>


            <div className="overflow-x-auto mt-4">

              <table className="w-full text-left text-sm">

                <thead>

                  <tr className="border-b border-slate-100 dark:border-slate-800 text-xs font-bold text-slate-400 uppercase">

                    <th className="pb-3 pr-4">Name</th>
                    <th className="pb-3 pr-4">Email</th>
                    <th className="pb-3 pr-4">Role</th>
                    <th className="pb-3 pr-4">Account approval</th>
                    <th className="pb-3 text-right">Actions</th>

                  </tr>

                </thead>

                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/40">

                  {registryLoading || registryError ? (
                    <tr>
                      <td colSpan={5} className="py-5">
                        {registryLoading ? (
                          <p role="status" className="text-slate-500">Loading accounts…</p>
                        ) : (
                          <div className="flex flex-wrap items-center gap-3">
                            <p role="alert" className="text-red-600 dark:text-red-400">{registryError}</p>
                            <Button variant="secondary" onClick={() => setRegistryRevision((current) => current + 1)}>Retry</Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ) : filteredUsers.length > 0 ? (

                    filteredUsers.map((u) => (

                      <tr
                        key={u._id || u.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40 transition-colors"
                      >

                        <td className="py-4 pr-4 font-semibold text-slate-900 dark:text-white">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 shrink-0 rounded-xl bg-primary-500/10 text-primary-600 dark:text-primary-400 flex items-center justify-center font-black text-xs uppercase">
                              {u.name
                                ? u.name
                                    .split(' ')
                                    .filter(Boolean)
                                    .map((part) => part[0])
                                    .join('')
                                    .slice(0, 2)
                                : 'U'}
                            </div>
                            <span>{u.name || 'Unnamed User'}</span>
                          </div>
                        </td>

                        <td className="py-4 pr-4 text-slate-600 dark:text-slate-300">
                          {u.email}
                        </td>

                        <td className="py-4 pr-4">
                          <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-900 text-xs font-bold text-slate-600 dark:text-slate-300 capitalize">
                            {u.role==='admin'?(u.adminTier==='main'?'Main Admin':'Sub-admin'):u.role==='teacher'||u.role==='external_teacher'?'Faculty':'Student'}
                            <small className="block">{u.institution?.name||(u.role==='admin'&&u.adminTier!=='main'?'NAVTA team · '+(u.permissions?.length||0)+' modules':'NAVTA platform')} {u.classLevel} {u.section}</small>
                            <small className="block">{u.isActive===false?'Suspended':u.mustChangePassword?'Initial password':'Active'}</small>
                          </span>
                        </td>

                        <td className="py-4 pr-4">
                          <button
                            type="button"
                            onClick={() => handleToggleVerify(u)}
                            className={`inline-flex items-center gap-1.5 text-xs font-bold ${
                              u.isVerified
                                ? 'text-emerald-500'
                                : 'text-amber-500'
                            }`}
                          >
                            <span
                              className={`w-2 h-2 rounded-full ${
                                u.isVerified
                                  ? 'bg-emerald-500'
                                  : 'bg-amber-500'
                              }`}
                            />
                            {u.isVerified ? 'Approved' : 'Pending'}
                          </button>
                        </td>

                        <td className="py-4 text-right">
                          {u.institution?._id&&<button className="mr-2 text-xs underline" onClick={()=>selectInstitution(u.institution._id,true,'?memberSearch='+encodeURIComponent(u.email))}>Manage member</button>}{u.role==='admin'&&u.adminTier!=='main'&&<Link className="mr-2 text-xs underline" to="/admin/team">Manage access</Link>}{u.adminTier==='main'?<span className="text-xs">Protected Main Admin</span>:<><button type="button" title="Delete user" aria-label={'Delete '+u.name} onClick={()=>handleDeleteUser(u._id||u.id)} className="p-2 text-red-600"><Trash2 className="w-4 h-4"/></button></>}
                        </td>

                      </tr>

                    ))

                  ) : (

                    <tr>
                      <td colSpan="5" className="py-12 text-center">
                        <div className="flex flex-col items-center justify-center">
                          <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-900 flex items-center justify-center mb-3">
                            <Users className="w-5 h-5 text-slate-400" />
                          </div>
                          <p className="font-bold text-slate-700 dark:text-slate-300">
                            No matching accounts
                          </p>
                        </div>
                      </td>
                    </tr>

                  )}

                </tbody>

              </table>

            </div>

            <AdminPagination
              pagination={userRegistry.pagination}
              loading={registryLoading || Boolean(registryError)}
              onPageChange={setRegistryPage}
            />
          </Card>

        </div>

      )}


      {/* ================================================================
          DYNAMIC CURRICULUM
      ================================================================= */}

      {activeSection === 'curriculum' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">Curriculum Setup</h2>
              <p className="text-sm text-slate-500 mt-1">Create class levels and preparation methods, then link database subjects to them.</p>
            </div>
            <Button onClick={refreshCurriculum} disabled={curriculumLoading}>
              {curriculumLoading ? 'Refreshing…' : 'Refresh curriculum'}
            </Button>
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <Card title="Create Class" subtitle="Examples: Class 9, Class 10, Class 11, Class 12">
              <form onSubmit={handleCreateCurriculumClass} className="mt-4 flex gap-2">
                <input required value={newClassName} onChange={(e) => setNewClassName(e.target.value)} placeholder="e.g. Class 10" className={inputClass} />
                <Button type="submit">Add class</Button>
              </form>
              <div className="mt-4 flex flex-wrap gap-2">
                {curriculumClasses.map((item, index) => <span key={item._id || `${item.name}-${index}`} className="rounded-full bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold">{item.name}{item.legacy ? ' · existing' : ''}</span>)}
                {!curriculumClasses.length && <p className="text-sm text-slate-500">No classes found yet.</p>}
              </div>
            </Card>

            <Card title="Create Preparation Method" subtitle="Examples: NEET, JEE, Boards, Olympiad">
              <form onSubmit={handleCreatePreparationMethod} className="space-y-3 mt-4">
                <input required value={newMethodName} onChange={(e) => setNewMethodName(e.target.value)} placeholder="e.g. Olympiad" className={inputClass} />
                <label className={labelClass}>Applicable classes (optional)</label>
                <select multiple value={newMethodClasses} onChange={(e) => setNewMethodClasses(Array.from(e.target.selectedOptions, (option) => option.value))} className={`${inputClass} min-h-24`}>
                  {curriculumClasses.filter((item) => item._id).map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}
                </select>
                <p className="text-xs text-slate-500">On desktop, use Cmd-click (Mac) or Ctrl-click (Windows) to select multiple classes.</p>
                <Button type="submit">Add preparation method</Button>
              </form>
              <div className="mt-4 flex flex-wrap gap-2">
                {preparationMethods.map((item, index) => <span key={item._id || `${item.name}-${index}`} className="rounded-full bg-indigo-50 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 px-3 py-1.5 text-xs font-semibold">{item.name}{item.legacy ? ' · existing' : ''}</span>)}
              </div>
            </Card>
          </div>

          <Card title="Link Subjects to Curriculum" subtitle="These mappings are stored on database subjects and can be used by content forms.">
            <form onSubmit={handleSaveSubjectMapping} className="space-y-4 mt-4">
              <div>
                <label className={labelClass}>Database subject</label>
                <select value={mappingSubjectId} onChange={(e) => setMappingSubjectId(e.target.value)} className={inputClass} required>
                  <option value="">Select subject</option>
                  {curriculumSubjects.map((item) => <option key={item._id} value={item._id}>{item.name} ({item.code})</option>)}
                </select>
                {!curriculumSubjects.length && <p className="text-xs text-amber-600 mt-2">No database subjects found. Add subjects first in the Study Material tab.</p>}
              </div>
              <div className="grid md:grid-cols-2 gap-5">
                <div>
                  <label className={labelClass}>Classes</label>
                  <div className="mt-2 space-y-2 max-h-52 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                    {curriculumClasses.filter((item) => item._id).map((item) => <label key={item._id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={mappingClasses.includes(String(item._id))} onChange={(e) => setMappingClasses((old) => e.target.checked ? [...old, String(item._id)] : old.filter((id) => id !== String(item._id)))} />{item.name}</label>)}
                    {!curriculumClasses.some((item) => item._id) && <p className="text-xs text-slate-500">Create a class first to add mappings.</p>}
                  </div>
                </div>
                <div>
                  <label className={labelClass}>Preparation methods</label>
                  <div className="mt-2 space-y-2 max-h-52 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                    {preparationMethods.filter((item) => item._id).map((item) => <label key={item._id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={mappingMethods.includes(String(item._id))} onChange={(e) => setMappingMethods((old) => e.target.checked ? [...old, String(item._id)] : old.filter((id) => id !== String(item._id)))} />{item.name}</label>)}
                    {!preparationMethods.some((item) => item._id) && <p className="text-xs text-slate-500">Create a preparation method first to add mappings.</p>}
                  </div>
                </div>
              </div>
              <Button type="submit" disabled={!mappingSubjectId}>Save subject links</Button>
            </form>
            <div className="overflow-x-auto mt-6">
              <table className="w-full text-left text-sm">
                <thead><tr className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500"><th className="py-2 pr-3">Subject</th><th className="py-2 pr-3">Classes</th><th className="py-2">Preparation methods</th></tr></thead>
                <tbody>{curriculumSubjects.map((item) => <tr key={item._id} className="border-b border-slate-100 dark:border-slate-800/50"><td className="py-3 pr-3 font-semibold">{item.name}</td><td className="py-3 pr-3">{(item.classes || []).map((value) => value.name || value).join(', ') || '—'}</td><td className="py-3">{(item.preparationMethods || []).map((value) => value.name || value).join(', ') || '—'}</td></tr>)}</tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* ================================================================
          SUBJECTS
      ================================================================= */}

      {activeSection === 'studyMaterial' && (

        <div className="space-y-6">

          <Card
            title="Manage Subjects"
            subtitle="Physics, Chemistry, Mathematics and Biology"
          >

            <div className="overflow-x-auto mt-4">

              <table className="w-full text-left text-sm">

                <thead>

                  <tr className="border-b border-slate-100 dark:border-slate-800 text-xs font-bold text-slate-400 uppercase">

                    <th className="pb-3">
                      Code
                    </th>

                    <th className="pb-3">
                      Subject
                    </th>

                    <th className="pb-3">
                      Category
                    </th>

                    <th className="pb-3 text-right">
                      Delete
                    </th>

                  </tr>

                </thead>


                <tbody>

                  {subjects.map((s) => (

                    <tr
                      key={s._id || s.id}
                      className="border-b border-slate-100 dark:border-slate-800/40"
                    >

                      <td className="py-3 text-primary-500 font-bold">
                        {s.code}
                      </td>

                      <td className="py-3 font-semibold">
                        {s.name}
                      </td>

                      <td className="py-3">
                        {s.category}
                      </td>

                      <td className="py-3 text-right">

                        <button
                          onClick={() =>
                            handleDeleteSubject(
                              s._id || s.id
                            )
                          }
                          className="text-red-500"
                        >

                          <Trash2 className="w-4 h-4" />

                        </button>

                      </td>

                    </tr>

                  ))}

                </tbody>

              </table>

            </div>

          </Card>


          <details className="admin-form-disclosure"><summary>Create a subject</summary>
          <Card
            title="Add Subject"
            subtitle="Create a new subject module"
          >

            <form
              onSubmit={handleAddSubject}
              className="space-y-4 max-w-xl"
            >

              <div className="grid grid-cols-2 gap-4">

                <div>

                  <label className={labelClass}>
                    Subject Name
                  </label>

                  <input
                    required
                    value={subName}
                    onChange={(e) =>
                      setSubName(e.target.value)
                    }
                    placeholder="Physics"
                    className={inputClass}
                  />

                </div>


                <div>

                  <label className={labelClass}>
                    Code
                  </label>

                  <input
                    required
                    value={subCode}
                    onChange={(e) =>
                      setSubCode(e.target.value)
                    }
                    placeholder="PHY101"
                    className={inputClass}
                  />

                </div>

              </div>


              <div>

                <label className={labelClass}>
                  Category
                </label>

                <select
                  value={subCat}
                  onChange={(e) =>
                    setSubCat(e.target.value)
                  }
                  className={inputClass}
                >

                  <option value="Science">
                    Science
                  </option>

                  <option value="Commerce">
                    Commerce
                  </option>

                  <option value="Arts">
                    Arts
                  </option>

                  <option value="General">
                    General
                  </option>

                </select>

              </div>


              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <label className={labelClass}>Available in classes</label>
                  <div className="mt-2 space-y-2 max-h-40 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                    {curriculumClasses.filter((item) => item._id).map((item) => <label key={item._id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={newSubjectClasses.includes(String(item._id))} onChange={(e) => setNewSubjectClasses((old) => e.target.checked ? [...old, String(item._id)] : old.filter((id) => id !== String(item._id)))} />{item.name}</label>)}
                    {!curriculumClasses.some((item) => item._id) && <p className="text-xs text-slate-500">Create classes in Curriculum Setup first.</p>}
                  </div>
                </div>
                <div>
                  <label className={labelClass}>Preparation methods</label>
                  <div className="mt-2 space-y-2 max-h-40 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                    {preparationMethods.filter((item) => item._id).map((item) => <label key={item._id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={newSubjectMethods.includes(String(item._id))} onChange={(e) => setNewSubjectMethods((old) => e.target.checked ? [...old, String(item._id)] : old.filter((id) => id !== String(item._id)))} />{item.name}</label>)}
                    {!preparationMethods.some((item) => item._id) && <p className="text-xs text-slate-500">Create preparation methods in Curriculum Setup first.</p>}
                  </div>
                </div>
              </div>

              <div>

                <label className={labelClass}>
                  Description
                </label>

                <textarea
                  required
                  rows="3"
                  value={subDesc}
                  onChange={(e) =>
                    setSubDesc(e.target.value)
                  }
                  className={inputClass}
                />

              </div>


              <Button
                type="submit"
                icon={PlusSquare}
              >
                Create Subject
              </Button>

            </form>

          </Card>
          </details>

        </div>

      )}


      {/* ================================================================
          CREATE CHAPTER
      ================================================================= */}

      {activeSection === 'chapter' && (

        <Card
          title="Create Chapter"
          subtitle="Create a chapter under Class → Preparation Method → Subject"
        >

          <form
            onSubmit={handleAddChapter}
            className="space-y-5 mt-4 max-w-2xl"
          >

            <div className="grid md:grid-cols-3 gap-4">

              <div>
                <label className={labelClass}>Class</label>
                <select
                  value={selectedClass}
                  onChange={(e) => handleChapterClassChange(e.target.value)}
                  className={inputClass}
                  required
                >
                  <option value="">Select Class</option>
                  {[...new Set([
                    ...CLASS_OPTIONS,
                    ...curriculumClasses.map((item) => item?.name).filter(Boolean),
                  ])].map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelClass}>Preparation Method</label>
                <select
                  value={selectedExam}
                  onChange={(e) => handleChapterMethodChange(e.target.value)}
                  disabled={!selectedClass}
                  className={inputClass}
                  required
                >
                  <option value="">Select Preparation Method</option>
                  {chapterAvailableMethods.map((method) => (
                    <option key={method._id || method.name} value={method.name}>{method.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelClass}>Subject</label>
                <select
                  value={selectedSubject}
                  onChange={(e) => {
                    setSelectedSubject(e.target.value);
                    setSelectedChapter('');
                  }}
                  disabled={!selectedExam}
                  className={inputClass}
                  required
                >
                  <option value="">Select Subject</option>
                  {chapterAvailableSubjects.map((subject) => (
                    <option key={subject._id || subject.id} value={subject._id || subject.id}>{subject.name}</option>
                  ))}
                </select>
              </div>

            </div>


            <div className="grid grid-cols-3 gap-4">

              <div className="col-span-2">

                <label className={labelClass}>
                  Chapter Title
                </label>

                <input
                  required
                  value={chapterTitle}
                  onChange={(e) =>
                    setChapterTitle(
                      e.target.value
                    )
                  }
                  placeholder="Laws of Motion"
                  className={inputClass}
                />

              </div>


              <div>

                <label className={labelClass}>
                  Chapter Number
                </label>

                <input
                  type="number"
                  min="1"
                  required
                  value={chapterNum}
                  onChange={(e) =>
                    setChapterNum(
                      e.target.value
                    )
                  }
                  placeholder="1"
                  className={inputClass}
                />

              </div>

            </div>


            <div>

              <label className={labelClass}>
                Chapter Description
              </label>

              <textarea
                required
                rows="3"
                value={chapterDesc}
                onChange={(e) =>
                  setChapterDesc(
                    e.target.value
                  )
                }
                placeholder="Brief chapter description..."
                className={inputClass}
              />

            </div>


            <div className="p-4 rounded-2xl bg-primary-500/5 border border-primary-500/20">

              <p className="text-xs font-semibold text-primary-500">

                {selectedSubjectObject?.name ||
                  'Subject'}

                {' → '}

                {selectedExam ||
                  'Exam'}

                {' → '}

                {selectedClass ||
                  'Class'}

              </p>

            </div>


            <Button
              type="submit"
              icon={PlusCircle}
            >
              Create Chapter
            </Button>

          </form>

        </Card>

      )}


      {/* ================================================================
          UPLOAD STUDY NOTE
      ================================================================= */}

      {activeSection === 'note' && (

        <div className="space-y-6">

        <Card
          title="Upload Study Note"
          subtitle="Upload a PDF and attach it to Subject → Exam → Class → Chapter"
        >

          <form
            onSubmit={handleAddNote}
            className="space-y-6 mt-4"
          >


            {/* Hierarchy */}

            <div className="grid md:grid-cols-3 gap-4">

              <div>

                <label className={labelClass}>
                  1. Subject
                </label>

                <NavtaAdminSelect
                  value={selectedSubject}
                  onChange={handleSubjectChange}
                  placeholder="Select Subject"
                  options={subjects.map((s) => ({
                    value: s._id || s.id || s.name,
                    label: s.displayName || s.name
                  }))}
                />

              </div>


              <div>

                <label className={labelClass}>
                  2. Examination
                </label>

                <NavtaAdminSelect
                  value={selectedExam}
                  onChange={handleExamChange}
                  placeholder="Select Examination"
                  disabled={!selectedSubject}
                  options={availableExams.map((exam) => ({
                    value: exam,
                    label: exam
                  }))}
                />

              </div>


              <div>

                <label className={labelClass}>
                  3. Class
                </label>

                <NavtaAdminSelect
                  value={selectedClass}
                  onChange={(value) => {
                    setSelectedClass(value);
                    setSelectedChapter('');
                  }}
                  placeholder="Select Class"
                  disabled={!selectedExam}
                  options={availableClasses.map((item) => ({
                    value: item,
                    label: item
                  }))}
                />

              </div>

            </div>


            {/* Chapter */}

            <div>

              <label className={labelClass}>
                4. Chapter
              </label>

              <NavtaAdminSelect
                value={selectedChapter}
                onChange={setSelectedChapter}
                placeholder={
                  chapters.length === 0
                    ? 'No chapters available'
                    : 'Select Chapter'
                }
                disabled={
                  !selectedClass ||
                  chapters.length === 0
                }
                options={chapters.map((chapter) => ({
                  value: chapter._id || chapter.id,
                  label: `Ch ${chapter.chapterNumber || ''} — ${chapter.title || chapter.name}`
                }))}
              />

            </div>


            {/* Selected Path */}

            <div className="p-4 rounded-2xl bg-primary-500/5 border border-primary-500/20">

              <div className="flex flex-wrap items-center gap-2 text-xs">

                <BookOpen className="w-4 h-4 text-primary-500" />

                <span className="font-semibold text-primary-500">

                  {selectedSubjectObject?.name ||
                    'Subject'}

                </span>

                <span className="text-slate-400">
                  →
                </span>

                <span>
                  {selectedExam ||
                    'Exam'}
                </span>

                <span className="text-slate-400">
                  →
                </span>

                <span>
                  {selectedClass ||
                    'Class'}
                </span>

              </div>

            </div>


            {/* Note title */}

            <div>

              <label className={labelClass}>
                5. Note Title
              </label>

              <input
                type="text"
                required
                value={noteTitle}
                onChange={(e) =>
                  setNoteTitle(
                    e.target.value
                  )
                }
                placeholder="Newton's Laws Complete Notes"
                className={inputClass}
              />

            </div>


            {/* Content */}

            <div>

              <label className={labelClass}>
                6. Note Content
              </label>

              <textarea
                required
                rows="8"
                value={noteContent}
                onChange={(e) =>
                  setNoteContent(
                    e.target.value
                  )
                }
                placeholder={`Write the study note here...

You can use:

## Newton's First Law

An object remains at rest...

### Important Formula

F = ma

- Point 1
- Point 2
- Point 3`}
                className={inputClass}
              />

              <p className="text-[11px] text-slate-500 mt-2">
                Markdown-style headings and bullet points
                are supported by the Study Notes reader.
              </p>

            </div>


            {/* PDF Upload */}

            <div>

              <label className={labelClass}>
                7. Upload PDF
              </label>


              <div className="border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-2xl p-6 hover:border-primary-500 transition-colors">

                <div className="flex flex-col items-center justify-center text-center">

                  <div className="w-12 h-12 rounded-xl bg-primary-500/10 flex items-center justify-center mb-3">

                    <Upload className="w-6 h-6 text-primary-500" />

                  </div>


                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">

                    {notePdfFile
                      ? notePdfFile.name
                      : 'Choose your PDF file'}

                  </p>


                  <p className="text-xs text-slate-400 mt-1">
                    PDF only • Maximum 25 MB
                  </p>


                  <label className="mt-4 cursor-pointer">

                    <span className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-primary-500 text-white text-xs font-bold hover:bg-primary-600 transition-colors">

                      <Upload className="w-4 h-4" />

                      {notePdfFile
                        ? 'Change PDF'
                        : 'Choose PDF'}

                    </span>


                    <input
                      id="study-note-pdf"
                      type="file"
                      accept="application/pdf,.pdf"
                      onChange={
                        handleNoteFileChange
                      }
                      className="hidden"
                    />

                  </label>


                  {notePdfFile && (

                    <button
                      type="button"
                      onClick={() =>
                        setNotePdfFile(null)
                      }
                      className="mt-3 text-xs text-red-500 hover:text-red-600"
                    >
                      Remove selected PDF
                    </button>

                  )}

                </div>

              </div>

            </div>


            <PdfScanCheck file={notePdfFile} target="study-notes" subject={selectedSubjectObject?.name || ''} check={notePdfCheck}
              metadata={{ subjectId: selectedSubject, exam: selectedExam, classLevel: selectedClass, chapterId: selectedChapter, title: noteTitle, content: noteContent }}
              disabled={noteUploading} preparedMessage={notePreparedMessage} />
            {/* Optional URL */}

            <details className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4">

              <summary className="cursor-pointer text-xs font-bold text-slate-500">
                Or use an existing PDF URL
              </summary>


              <div className="mt-4">

                <input
                  type="url"
                  value={notePdfUrl}
                  onChange={(e) =>
                    setNotePdfUrl(
                      e.target.value
                    )
                  }
                  placeholder="https://example.com/notes.pdf"
                  className={inputClass}
                />

                <p className="text-[11px] text-slate-500 mt-2">
                  You normally don't need this. Use
                  "Choose PDF" when uploading a file from
                  your computer.
                </p>

              </div>

            </details>


            {/* Submit */}

            <div className="flex items-center gap-3 pt-2">

              <Button
                type="submit"
                icon={Upload}
                disabled={noteUploading}
              >

                {noteUploading
                  ? 'Uploading...'
                  : 'Upload Study Note'}

              </Button>


              <button
                type="button"
                onClick={() => {
                  setNoteTitle('');
                  setNoteContent('');
                  setNotePdfFile(null);
                  setNotePdfUrl('');
                }}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Clear
              </button>

            </div>

          </form>

        </Card>


        <Card
          title="Manage Uploaded Study Notes"
          subtitle="Review and delete unwanted PDFs for the selected Subject → Exam → Class → Chapter"
        >

          <div className="mt-4 space-y-4">

            {/* Selected hierarchy summary */}

            <div className="rounded-2xl border border-primary-500/20 bg-primary-500/5 p-4">

              <div className="flex flex-wrap items-center gap-2 text-xs">

                <BookOpen className="h-4 w-4 text-primary-500" />

                <span className="font-bold text-primary-500">
                  {selectedSubjectObject?.name || 'Subject'}
                </span>

                <span className="text-slate-400">
                  →
                </span>

                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  {selectedExam || 'Exam'}
                </span>

                <span className="text-slate-400">
                  →
                </span>

                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  {selectedClass || 'Class'}
                </span>

                <span className="text-slate-400">
                  →
                </span>

                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  {
                    chapters.find(
                      (chapter) =>
                        String(
                          chapter._id ||
                          chapter.id
                        ) ===
                        String(selectedChapter)
                    )?.title ||
                    chapters.find(
                      (chapter) =>
                        String(
                          chapter._id ||
                          chapter.id
                        ) ===
                        String(selectedChapter)
                    )?.name ||
                    'Chapter'
                  }
                </span>

              </div>

            </div>


            {!selectedChapter ? (

              <div className="rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-800 px-5 py-10 text-center">

                <FileText className="mx-auto mb-3 h-9 w-9 text-slate-300 dark:text-slate-600" />

                <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
                  Select a chapter first
                </p>

                <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                  Choose Subject → Examination → Class → Chapter above to see its uploaded notes.
                </p>

              </div>

            ) : managedNotesLoading ? (

              <div className="flex min-h-[180px] flex-col items-center justify-center rounded-2xl border border-slate-200 dark:border-slate-800">

                <div className="h-7 w-7 animate-spin rounded-full border-4 border-primary-500 border-t-transparent" />

                <p className="mt-3 text-xs font-semibold text-slate-500">
                  Loading uploaded notes...
                </p>

              </div>

            ) : managedNotes.length === 0 ? (

              <div className="rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-800 px-5 py-10 text-center">

                <FileText className="mx-auto mb-3 h-9 w-9 text-slate-300 dark:text-slate-600" />

                <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
                  No uploaded notes found
                </p>

                <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                  Upload a Study Note above and it will appear here.
                </p>

              </div>

            ) : (

              <div className="space-y-3">

                <div className="flex flex-wrap items-center justify-between gap-3">

                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    {managedNotes.length} uploaded {managedNotes.length === 1 ? 'note' : 'notes'}
                  </p>

                  <button
                    type="button"
                    onClick={loadManagedNotes}
                    disabled={managedNotesLoading}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Refresh
                  </button>

                </div>


                {managedNotes.map((note) => {

                  const noteId =
                    note?._id ||
                    note?.id;

                  const deleting =
                    String(deletingNoteId) ===
                    String(noteId);

                  return (

                    <div
                      key={noteId}
                      className="rounded-2xl border border-slate-200 bg-white/70 p-4 dark:border-slate-800 dark:bg-slate-900/40"
                    >

                      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">

                        <div className="min-w-0">

                          <div className="flex items-start gap-3">

                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-500/10">

                              <FileText className="h-5 w-5 text-primary-500" />

                            </div>

                            <div className="min-w-0">

                              <p className="break-words text-sm font-extrabold text-slate-900 dark:text-white">
                                {note?.title || 'Untitled Study Note'}
                              </p>

                              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                {note?.createdAt
                                  ? `Uploaded ${new Date(note.createdAt).toLocaleString()}`
                                  : 'Uploaded Study Note'}
                              </p>

                              {note?.uploadedBy?.name && (

                                <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                                  Uploaded by {note.uploadedBy.name}
                                </p>

                              )}

                            </div>

                          </div>

                        </div>


                        <div className="flex shrink-0 flex-wrap items-center gap-2">

                          {note?.pdfUrl && (

                            <a
                              href={note.pdfUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              <FileText className="h-4 w-4" />
                              View PDF
                            </a>

                          )}


                          <button
                            type="button"
                            disabled={deleting}
                            onClick={() =>
                              handleDeleteNote(note)
                            }
                            className="inline-flex items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-extrabold text-red-600 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-400 dark:hover:bg-red-500/20"
                          >

                            {deleting ? (

                              <>
                                <div className="h-4 w-4 animate-spin rounded-full border-2 border-red-500 border-t-transparent" />
                                Deleting...
                              </>

                            ) : (

                              <>
                                <Trash2 className="h-4 w-4" />
                                Delete PDF
                              </>

                            )}

                          </button>

                        </div>

                      </div>

                    </div>

                  );

                })}

              </div>

            )}

          </div>

        </Card>

        </div>

      )}


      {/* ================================================================
          PYQ
      ================================================================= */}

      {activeSection === 'activity' && <AdminActivityPanel />}

      {activeSection === 'pyq' && <AdminCatalog key="pyq" kind="pyq" subjects={subjects} />}


      {/* ================================================================
          QUIZ
      ================================================================= */}

      {activeSection === 'quiz' && (

        <Card
          title="Build Interactive Quiz"
          subtitle="Create MCQ and answer-based assessments"
        >

          <form
            onSubmit={handleCreateQuiz}
            className="space-y-6 mt-4"
          >

            <div className="grid md:grid-cols-2 gap-4">

              <div>

                <label className={labelClass}>
                  Subject
                </label>

                <select
                  value={selectedSubject}
                  onChange={(e) =>
                    handleSubjectChange(
                      e.target.value
                    )
                  }
                  className={inputClass}
                >

                  {subjects.map((s) => (

                    <option
                      key={
                        s._id || s.id
                      }
                      value={
                        s._id || s.id
                      }
                    >
                      {s.name}
                    </option>

                  ))}

                </select>

              </div>


              <div>

                <label className={labelClass}>
                  Chapter
                </label>

                <select
                  value={selectedChapter}
                  onChange={(e) =>
                    setSelectedChapter(
                      e.target.value
                    )
                  }
                  className={inputClass}
                >

                  <option value="">
                    Subject-wide Quiz
                  </option>

                  {chapters.map((c) => (

                    <option
                      key={
                        c._id || c.id
                      }
                      value={
                        c._id || c.id
                      }
                    >
                      Ch {c.chapterNumber}: {c.title}
                    </option>

                  ))}

                </select>

              </div>

            </div>


            <div className="grid md:grid-cols-3 gap-4">

              <div>

                <label className={labelClass}>
                  Quiz Title
                </label>

                <input
                  required
                  value={quizTitle}
                  onChange={(e) =>
                    setQuizTitle(
                      e.target.value
                    )
                  }
                  className={inputClass}
                />

              </div>


              <div>

                <label className={labelClass}>
                  Duration (Minutes)
                </label>

                <input
                  type="number"
                  required
                  value={quizDuration}
                  onChange={(e) =>
                    setQuizDuration(
                      e.target.value
                    )
                  }
                  className={inputClass}
                />

              </div>


              <div>

                <label className={labelClass}>
                  Passing Score %
                </label>

                <input
                  type="number"
                  required
                  value={quizPass}
                  onChange={(e) =>
                    setQuizPass(
                      e.target.value
                    )
                  }
                  className={inputClass}
                />

              </div>

            </div>


            <div>

              <label className={labelClass}>
                Description
              </label>

              <textarea
                rows="3"
                value={quizDesc}
                onChange={(e) =>
                  setQuizDesc(
                    e.target.value
                  )
                }
                className={inputClass}
              />

            </div>


            <div className="space-y-5 border-t border-slate-200 dark:border-slate-800 pt-5">

              <div className="flex items-center justify-between">

                <h3 className="font-bold text-slate-900 dark:text-white">
                  Questions
                </h3>

                <Button
                  type="button"
                  variant="secondary"
                  icon={PlusCircle}
                  onClick={addQuestionField}
                >
                  Add Question
                </Button>

              </div>


              {quizQuestions.map(
                (q, index) => (

                  <div
                    key={index}
                    className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4"
                  >

                    <p className="text-sm font-bold text-primary-500">
                      Question #{index + 1}
                    </p>


                    <textarea
                      required
                      rows="2"
                      value={q.text}
                      onChange={(e) =>
                        handleQuizQuestionChange(
                          index,
                          'text',
                          e.target.value
                        )
                      }
                      placeholder="Question text..."
                      className={inputClass}
                    />


                    <select
                      value={
                        q.questionType
                      }
                      onChange={(e) =>
                        handleQuizQuestionChange(
                          index,
                          'questionType',
                          e.target.value
                        )
                      }
                      className={inputClass}
                    >

                      <option value="mcq">
                        Multiple Choice
                      </option>

                      <option value="short">
                        Short Answer
                      </option>

                      <option value="long">
                        Long Answer
                      </option>

                    </select>


                    {q.questionType ===
                    'mcq' ? (

                      <div className="grid md:grid-cols-2 gap-3">

                        {q.options.map(
                          (option, optIndex) => (

                            <div
                              key={optIndex}
                              className="flex items-center gap-2"
                            >

                              <input
                                type="radio"
                                checked={
                                  q.correctOption ===
                                  optIndex
                                }
                                onChange={() =>
                                  handleQuizQuestionChange(
                                    index,
                                    'correctOption',
                                    optIndex
                                  )
                                }
                              />

                              <input
                                required
                                value={option}
                                onChange={(e) =>
                                  handleQuizQuestionChange(
                                    index,
                                    'options',
                                    e.target.value,
                                    optIndex
                                  )
                                }
                                placeholder={`Option ${optIndex + 1}`}
                                className={inputClass}
                              />

                            </div>

                          )
                        )}

                      </div>

                    ) : (

                      <textarea
                        required
                        rows="2"
                        value={
                          q.correctAnswer
                        }
                        onChange={(e) =>
                          handleQuizQuestionChange(
                            index,
                            'correctAnswer',
                            e.target.value
                          )
                        }
                        placeholder="Correct answer"
                        className={inputClass}
                      />

                    )}


                    <input
                      value={
                        q.explanation
                      }
                      onChange={(e) =>
                        handleQuizQuestionChange(
                          index,
                          'explanation',
                          e.target.value
                        )
                      }
                      placeholder="Explanation"
                      className={inputClass}
                    />


                    {quizQuestions.length >
                      1 && (

                      <button
                        type="button"
                        onClick={() => {

                          const updated =
                            [...quizQuestions];

                          updated.splice(
                            index,
                            1
                          );

                          setQuizQuestions(
                            updated
                          );

                        }}
                        className="text-xs font-bold text-red-500"
                      >
                        Remove Question
                      </button>

                    )}

                  </div>

                )
              )}

            </div>


            <Button
              type="submit"
              icon={PlusCircle}
            >
              Compile and Save Quiz
            </Button>

          </form>

        </Card>

      )}


      {/* ================================================================
          REWARD
      ================================================================= */}

      {activeSection === 'reward' && <AdminCatalog key="reward" kind="reward" subjects={subjects} />}


      {/* ================================================================
          QUESTIONS
      ================================================================= */}

      {activeSection === 'questions' && (

        <div className="space-y-6">

          <Card
            title="Add Question"
            subtitle="Add questions to the question bank"
          >

            <form
              onSubmit={handleAddQuestion}
              className="space-y-4 mt-4 max-w-2xl"
            >

              <div className="grid md:grid-cols-2 gap-4">

                <select
                  value={qType}
                  onChange={(e) =>
                    setQType(
                      e.target.value
                    )
                  }
                  className={inputClass}
                >

                  <option value="mcq">
                    Multiple Choice
                  </option>

                  <option value="short">
                    Short Answer
                  </option>

                  <option value="long">
                    Long Answer
                  </option>

                </select>


                <select
                  value={qSubj}
                  onChange={(e) =>
                    setQSubj(
                      e.target.value
                    )
                  }
                  className={inputClass}
                >

                  <option value="">
                    General
                  </option>

                  {subjects.map((s) => (

                    <option
                      key={
                        s._id || s.id
                      }
                      value={
                        s._id || s.id
                      }
                    >
                      {s.name}
                    </option>

                  ))}

                </select>

              </div>


              <textarea
                required
                rows="3"
                value={qText}
                onChange={(e) =>
                  setQText(
                    e.target.value
                  )
                }
                placeholder="Question text..."
                className={inputClass}
              />


              {qType === 'mcq' ? (

                <div className="space-y-3">

                  {qOptions.map(
                    (option, index) => (

                      <div
                        key={index}
                        className="flex gap-2 items-center"
                      >

                        <input
                          type="radio"
                          checked={
                            qCorrectIndex ===
                            index
                          }
                          onChange={() =>
                            setQCorrectIndex(
                              index
                            )
                          }
                        />

                        <input
                          required
                          value={option}
                          onChange={(e) => {

                            const updated =
                              [...qOptions];

                            updated[index] =
                              e.target.value;

                            setQOptions(
                              updated
                            );

                          }}
                          placeholder={`Option ${index + 1}`}
                          className={inputClass}
                        />

                      </div>

                    )
                  )}

                </div>

              ) : (

                <textarea
                  required
                  rows="3"
                  value={qCorrectAnswer}
                  onChange={(e) =>
                    setQCorrectAnswer(
                      e.target.value
                    )
                  }
                  placeholder="Correct answer"
                  className={inputClass}
                />

              )}


              <select
                value={qDifficulty}
                onChange={(e) =>
                  setQDifficulty(
                    e.target.value
                  )
                }
                className={inputClass}
              >

                <option value="easy">
                  Easy
                </option>

                <option value="medium">
                  Medium
                </option>

                <option value="hard">
                  Hard
                </option>

              </select>


              <textarea
                rows="2"
                value={qExplanation}
                onChange={(e) =>
                  setQExplanation(
                    e.target.value
                  )
                }
                placeholder="Explanation"
                className={inputClass}
              />


              <Button
                type="submit"
                icon={PlusSquare}
              >
                Add Question
              </Button>

            </form>

          </Card>


          <Card
            title="Question Bank"
            subtitle="Existing questions"
          >

            <div className="overflow-x-auto">

              <table className="w-full text-left text-sm">

                <thead>

                  <tr className="border-b border-slate-200 dark:border-slate-800">

                    <th className="py-3">
                      Type
                    </th>

                    <th className="py-3">
                      Question
                    </th>

                    <th className="py-3">
                      Subject
                    </th>

                    <th className="py-3 text-right">
                      Delete
                    </th>

                  </tr>

                </thead>


                <tbody>

                  {questions.map(
                    (q) => (

                      <tr
                        key={
                          q._id ||
                          q.id
                        }
                        className="border-b border-slate-100 dark:border-slate-800/40"
                      >

                        <td className="py-3 uppercase text-xs">
                          {q.questionType}
                        </td>

                        <td className="py-3 max-w-md truncate">
                          {q.text}
                        </td>

                        <td className="py-3">
                          {q.subject?.name ||
                            'General'}
                        </td>

                        <td className="py-3 text-right">

                          <button
                            onClick={() =>
                              handleDeleteQuestion(
                                q._id ||
                                q.id
                              )
                            }
                            className="text-red-500"
                          >

                            <Trash2 className="w-4 h-4" />

                          </button>

                        </td>

                      </tr>

                    )
                  )}

                </tbody>

              </table>

            </div>

          </Card>

        </div>

      )}


      {/* ================================================================
          STUDENT EDIT MODAL
      ================================================================= */}

      {editingStudent && (

        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">

          <Card
            className="w-full max-w-md relative"
            title={`Manage Student: ${editingStudent.name}`}
          >

            <button
              onClick={() =>
                setEditingStudent(null)
              }
              className="absolute top-4 right-4 text-slate-400"
            >

              <X className="w-5 h-5" />

            </button>


            <form
              onSubmit={
                handleUpdateStudent
              }
              className="space-y-4 mt-4"
            >

              <input
                type="number"
                value={editCoins}
                onChange={(e) =>
                  setEditCoins(
                    e.target.value
                  )
                }
                placeholder="Coins"
                className={inputClass}
              />


              <input
                type="number"
                value={editXp}
                onChange={(e) =>
                  setEditXp(
                    e.target.value
                  )
                }
                placeholder="XP"
                className={inputClass}
              />


              <input
                type="number"
                value={editLevel}
                onChange={(e) =>
                  setEditLevel(
                    e.target.value
                  )
                }
                placeholder="Level"
                className={inputClass}
              />


              <div className="flex justify-end gap-2">

                <Button
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    setEditingStudent(
                      null
                    )
                  }
                >
                  Cancel
                </Button>

                <Button type="submit">
                  Save Changes
                </Button>

              </div>

            </form>

          </Card>

        </div>

      )}

    </div>

  );

}
