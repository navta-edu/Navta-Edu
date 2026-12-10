import React, {
  useEffect,
  useMemo,
  useState
} from 'react';

import { contentAPI } from '../utils/api';
import Card from '../components/Card';
import Button from '../components/Button';
import { useAuth } from '../context/AuthContext';
import PYQQuestions from '../components/PYQQuestions';

import {
  FileText,
  Download,
  Calendar,
  Tag,
  PlusCircle,
  GraduationCap,
  BookOpen,
  ChevronRight,
  ArrowLeft,
  Search,
  Clock
} from 'lucide-react';

import { Link } from 'react-router-dom';


// ======================================================
// SCHOOL SUBJECTS
// ======================================================

const SCHOOL_SUBJECTS = [
  'Physics',
  'Chemistry',
  'Maths',
  'Biology'
];


// ======================================================
// JEE YEARS
// JEE Main years supplied by you: 2013 - 2026
// ======================================================

const JEE_YEARS = [
  '2013',
  '2014',
  '2015',
  '2016',
  '2017',
  '2018',
  '2019',
  '2020',
  '2021',
  '2022',
  '2023',
  '2024',
  '2025',
  '2026'
];


// ======================================================
// JEE SESSIONS BY YEAR
// ======================================================

const JEE_SESSIONS_BY_YEAR = {

  '2013': [
    'April'
  ],

  '2014': [
    'April'
  ],

  '2015': [
    'April'
  ],

  '2016': [
    'April'
  ],

  '2017': [
    'April'
  ],

  '2018': [
    'April'
  ],

  '2019': [
    'January',
    'April'
  ],

  '2020': [
    'January',
    'September'
  ],

  '2021': [
    'February',
    'March',
    'July',
    'August'
  ],

  '2022': [
    'June',
    'July'
  ],

  '2023': [
    'January',
    'April'
  ],

  '2024': [
    'January',
    'April'
  ],

  '2025': [
    'January',
    'April'
  ],

  '2026': [
    'January',
    'April'
  ]

};


// ======================================================
// NEET YEARS
//
// NEET-UG:
// 2013
// 2016 onwards
//
// 2014 was not conducted as NEET-UG.
// 2015 used AIPMT.
// ======================================================

const NEET_YEARS = [
  '2013',

  ...Array.from(
    {
      length:
        new Date().getFullYear() - 2016 + 1
    },
    (_, index) =>
      String(2016 + index)
  )
];


// ======================================================
// MAIN EXAM OPTIONS
// ======================================================

const EXAM_OPTIONS = [

  {
    id: 'school',

    title: 'School Level',

    description:
      'Class 11 & 12 school examination papers',

    icon: GraduationCap
  },

  {
    id: 'jee',

    title: 'JEE',

    description:
      'JEE Main previous year question papers',

    icon: BookOpen
  },

  {
    id: 'neet',

    title: 'NEET',

    description:
      'NEET previous year question papers',

    icon: BookOpen
  }

];


// ======================================================
// HELPERS
// ======================================================

const normalize = (value) => {

  return String(value || '')
    .trim()
    .toLowerCase();

};


// ======================================================
// NORMALIZE EXAM
// ======================================================

// ======================================================
// GET SESSION
// ======================================================

const getPaperSession = (paper) => {

  return normalize(
    paper?.session ||
    paper?.attempt ||
    paper?.phase ||
    ''
  );

};


// ======================================================
// GET DATE
// ======================================================

const getPaperDate = (paper) => {

  return (
    paper?.examDate ||
    paper?.date ||
    paper?.paperDate ||
    ''
  );

};


// ======================================================
// GET SHIFT
// ======================================================

const getPaperShift = (paper) => {

  return (
    paper?.shift ||
    paper?.shiftName ||
    ''
  );

};


// ======================================================
// FORMAT DATE
// ======================================================

const formatDate = (dateValue) => {

  if (!dateValue) {

    return 'Date not available';

  }


  const date =
    new Date(dateValue);


  if (
    Number.isNaN(
      date.getTime()
    )
  ) {

    return String(
      dateValue
    );

  }


  return date.toLocaleDateString(
    'en-IN',
    {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    }
  );

};


// ======================================================
// SESSION MATCHER
//
// Allows database values such as:
// january / jan
// april / apr
// september / sep / sept
// ======================================================

const sessionMatches = (
  paperSession,
  selectedSession
) => {

  const paperValue =
    normalize(
      paperSession
    );

  const selectedValue =
    normalize(
      selectedSession
    );


  const aliases = {

    january: [
      'january',
      'jan'
    ],

    february: [
      'february',
      'feb'
    ],

    march: [
      'march',
      'mar'
    ],

    april: [
      'april',
      'apr'
    ],

    june: [
      'june',
      'jun'
    ],

    july: [
      'july',
      'jul'
    ],

    august: [
      'august',
      'aug'
    ],

    september: [
      'september',
      'sep',
      'sept'
    ]

  };


  const validValues =
    aliases[
      selectedValue
    ] || [
      selectedValue
    ];


  return validValues.includes(
    paperValue
  );

};


// ======================================================
// SESSION DISPLAY NAME
// ======================================================

const sessionDisplayName = (
  session
) => {

  const value =
    normalize(
      session
    );


  const names = {

    january:
      'January Session',

    february:
      'February Session',

    march:
      'March Session',

    april:
      'April Session',

    june:
      'June Session',

    july:
      'July Session',

    august:
      'August Session',

    september:
      'September Session'

  };


  return (
    names[value] ||
    session
  );

};


// ======================================================
// MAIN COMPONENT
// ======================================================

export default function PYQPage() {

  const { user } =
    useAuth();


  // ====================================================
  // BACKEND DATA
  // ====================================================

  const [
    subjects,
    setSubjects
  ] = useState([]);


  const [
    allPYQs,
    setAllPYQs
  ] = useState([]);


  // ====================================================
  // LOADING
  // ====================================================

  const [
    loading,
    setLoading
  ] = useState(true);


  const [
    papersLoading,
    setPapersLoading
  ] = useState(false);


  // ====================================================
  // MAIN SECTION
  // ====================================================

  const [
    section,
    setSection
  ] = useState('');


  // ====================================================
  // SCHOOL
  // ====================================================

  const [
    schoolClass,
    setSchoolClass
  ] = useState('');


  const [
    schoolSubject,
    setSchoolSubject
  ] = useState('');


  // ====================================================
  // COMPETITIVE EXAM
  // ====================================================

  const [
    competitiveExam,
    setCompetitiveExam
  ] = useState('');


  const [
    selectedYear,
    setSelectedYear
  ] = useState('all');

  const [competitivePaperType, setCompetitivePaperType] = useState('all');
  const [competitiveSubject, setCompetitiveSubject] = useState('');


  // ====================================================
  // JEE FILTERS
  // ====================================================

  const [
    jeeSession,
    setJeeSession
  ] = useState('all');


  const [
    jeeDate,
    setJeeDate
  ] = useState('all');


  const [
    jeeShift,
    setJeeShift
  ] = useState('all');


  // ====================================================
  // LOAD SUBJECTS
  // ====================================================

  useEffect(() => {

    contentAPI
      .getSubjects()

      .then((res) => {

        setSubjects(
          res.data || []
        );

        setLoading(
          false
        );

      })

      .catch((error) => {

        console.error(
          'Error loading subjects:',
          error
        );

        setLoading(
          false
        );

      });

  }, []);


  // ====================================================
  // FIND SUBJECT ID
  // ====================================================

  const findSubjectId = (
    subjectName
  ) => {

    if (!subjectName) {

      return '';

    }


    const found =
      subjects.find(
        (subject) =>
          normalize(
            subject.name
          ) ===
          normalize(
            subjectName
          )
      );


    return (
      found?._id ||
      ''
    );

  };


  // ====================================================
  // LOAD SUBJECT PYQS
  // ====================================================

  const loadSubjectPYQs =
    async (
      subjectName
    ) => {

      const subjectId =
        findSubjectId(
          subjectName
        );


      if (!subjectId) {

        setAllPYQs([]);

        return;

      }


      try {

        setPapersLoading(
          true
        );


        const res =
          await contentAPI
            .getPYQs(
              subjectId,
              { exam: 'Boards', classLevel: `Class ${schoolClass}` }
            );


        setAllPYQs(
          res.data || []
        );


      } catch (error) {

        console.error(
          'Error loading PYQs:',
          error
        );

        setAllPYQs([]);

      } finally {

        setPapersLoading(
          false
        );

      }

    };


  // ====================================================
  // LOAD COMPETITIVE PYQS
  // ====================================================

  const loadCompetitivePYQs = async (examName) => {
    try {
      setPapersLoading(true);
      setAllPYQs([]);
      const response = await contentAPI.getPYQs(null, { exam: examName });
      setAllPYQs(response.data || []);
    } catch (error) {
      console.error('Error loading competitive PYQs:', error);
      setAllPYQs([]);
    } finally {
      setPapersLoading(false);
    }
  };


  // ====================================================
  // SCHOOL SUBJECT CHANGE
  // ====================================================

  useEffect(() => {

    if (
      section === 'school' &&
      schoolSubject
    ) {

      loadSubjectPYQs(
        schoolSubject
      );

    }

  }, [
    schoolSubject,
    schoolClass,
    section,
    subjects
  ]);


  // ====================================================
  // JEE / NEET CHANGE
  // ====================================================

  useEffect(() => {

    setCompetitivePaperType('all');
    setCompetitiveSubject('');

    if (
      section === 'jee'
    ) {

      setCompetitiveExam(
        'JEE'
      );

      setSelectedYear(
        'all'
      );

      setJeeSession(
        'all'
      );

      setJeeDate(
        'all'
      );

      setJeeShift(
        'all'
      );

      loadCompetitivePYQs(
        'JEE'
      );

    }


    if (
      section === 'neet'
    ) {

      setCompetitiveExam(
        'NEET'
      );

      setSelectedYear(
        'all'
      );

      setJeeSession(
        'all'
      );

      setJeeDate(
        'all'
      );

      setJeeShift(
        'all'
      );

      loadCompetitivePYQs(
        'NEET'
      );

    }

  }, [
    section,
    subjects
  ]);


  // ====================================================
  // AVAILABLE YEARS
  // ====================================================

  const availableYears =
    useMemo(() => {

      if (
        section === 'jee'
      ) {

        return JEE_YEARS;

      }


      if (
        section === 'neet'
      ) {

        return NEET_YEARS;

      }


      return [];

    }, [
      section
    ]);


  // ====================================================
  // JEE PAPERS FOR SELECTED YEAR
  // ====================================================

  const jeeYearPapers =
    useMemo(() => {

      if (
        section !== 'jee'
      ) {

        return [];

      }


      if (
        selectedYear === 'all'
      ) {

        return allPYQs;

      }


      return allPYQs.filter(
        (paper) =>
          String(
            paper.year
          ) ===
          String(
            selectedYear
          )
      );

    }, [
      allPYQs,
      selectedYear,
      section
    ]);


  // ====================================================
  // JEE SESSIONS
  //
  // IMPORTANT:
  // Sessions now come from the fixed year list,
  // NOT from uploaded papers.
  // ====================================================

  const availableJeeSessions =
    useMemo(() => {

      // If a year is selected
      if (
        selectedYear !== 'all'
      ) {

        return (
          JEE_SESSIONS_BY_YEAR[
            String(
              selectedYear
            )
          ] || []
        );

      }


      // If All Years is selected,
      // show every session used across JEE history.

      const allSessions = [];

      Object.values(
        JEE_SESSIONS_BY_YEAR
      ).forEach(
        (sessions) => {

          sessions.forEach(
            (session) => {

              if (
                !allSessions.includes(
                  session
                )
              ) {

                allSessions.push(
                  session
                );

              }

            }
          );

        }
      );


      return allSessions;

    }, [
      selectedYear
    ]);


  // ====================================================
  // JEE DATES
  // ====================================================

  const availableJeeDates =
    useMemo(() => {

      let papers = [
        ...jeeYearPapers
      ];


      if (
        jeeSession !== 'all'
      ) {

        papers =
          papers.filter(
            (paper) =>
              sessionMatches(
                getPaperSession(
                  paper
                ),
                jeeSession
              )
          );

      }


      const dates =
        papers
          .map(
            (paper) =>
              getPaperDate(
                paper
              )
          )
          .filter(Boolean)
          .map(
            (date) =>
              String(date)
          );


      return [
        ...new Set(
          dates
        )
      ].sort(
        (a, b) => {

          const da =
            new Date(a);

          const db =
            new Date(b);

          return da - db;

        }
      );

    }, [
      jeeYearPapers,
      jeeSession
    ]);


  // ====================================================
  // JEE SHIFTS
  // ====================================================

  const availableJeeShifts =
    useMemo(() => {

      let papers = [
        ...jeeYearPapers
      ];


      if (
        jeeSession !== 'all'
      ) {

        papers =
          papers.filter(
            (paper) =>
              sessionMatches(
                getPaperSession(
                  paper
                ),
                jeeSession
              )
          );

      }


      if (
        jeeDate !== 'all'
      ) {

        papers =
          papers.filter(
            (paper) =>
              String(
                getPaperDate(
                  paper
                )
              ) ===
              String(
                jeeDate
              )
          );

      }


      const shifts =
        papers
          .map(
            (paper) =>
              getPaperShift(
                paper
              )
          )
          .filter(Boolean);


      return [
        ...new Set(
          shifts
        )
      ].sort();

    }, [
      jeeYearPapers,
      jeeSession,
      jeeDate
    ]);


  // ====================================================
  // DISPLAY PAPERS
  // ====================================================

  const displayedPYQs =
    useMemo(() => {

      let papers = [
        ...allPYQs
      ];

      if (section === 'jee' || section === 'neet') {
        if (competitivePaperType !== 'all') papers = papers.filter((paper) => (paper.paperScope || 'subject') === competitivePaperType);
        if (competitiveSubject) papers = papers.filter((paper) => String(paper.subject?._id || paper.subject || '') === competitiveSubject);
      }


      // -----------------------------------------------
      // SCHOOL CLASS
      // -----------------------------------------------

      if (
        section === 'school' &&
        schoolClass
      ) {

        papers =
          papers.filter(
            (paper) => {

              const classValue =
                paper.classLevel ||
                paper.class ||
                paper.className ||
                paper.chapter?.classLevel ||
                paper.grade ||
                '';


              const normalizedClass =
                normalize(
                  classValue
                ).replace(
                  /\s+/g,
                  ''
                );


              const selectedClass =
                normalize(
                  schoolClass
                ).replace(
                  /\s+/g,
                  ''
                );


              return (
                normalizedClass ===
                  selectedClass ||

                normalizedClass.includes(
                  selectedClass
                )
              );

            }
          );

      }


      // -----------------------------------------------
      // YEAR
      // -----------------------------------------------

      if (
        (
          section === 'jee' ||
          section === 'neet'
        ) &&
        selectedYear !== 'all'
      ) {

        papers =
          papers.filter(
            (paper) =>
              String(
                paper.year
              ) ===
              String(
                selectedYear
              )
          );

      }


      // -----------------------------------------------
      // JEE SESSION
      // -----------------------------------------------

      if (
        section === 'jee' &&
        jeeSession !== 'all'
      ) {

        papers =
          papers.filter(
            (paper) =>
              sessionMatches(
                getPaperSession(
                  paper
                ),
                jeeSession
              )
          );

      }


      // -----------------------------------------------
      // JEE DATE
      // -----------------------------------------------

      if (
        section === 'jee' &&
        jeeDate !== 'all'
      ) {

        papers =
          papers.filter(
            (paper) =>
              String(
                getPaperDate(
                  paper
                )
              ) ===
              String(
                jeeDate
              )
          );

      }


      // -----------------------------------------------
      // JEE SHIFT
      // -----------------------------------------------

      if (
        section === 'jee' &&
        jeeShift !== 'all'
      ) {

        papers =
          papers.filter(
            (paper) =>
              String(
                getPaperShift(
                  paper
                )
              ) ===
              String(
                jeeShift
              )
          );

      }


      // -----------------------------------------------
      // SORT
      // -----------------------------------------------

      papers.sort(
        (a, b) => {

          const yearDifference =
            Number(
              b.year || 0
            ) -
            Number(
              a.year || 0
            );


          if (
            yearDifference !== 0
          ) {

            return yearDifference;

          }


          const dateA =
            new Date(
              getPaperDate(
                a
              )
            ).getTime() || 0;


          const dateB =
            new Date(
              getPaperDate(
                b
              )
            ).getTime() || 0;


          return (
            dateA - dateB
          );

        }
      );


      return papers;

    }, [
      allPYQs,
      section,
      schoolClass,
      competitivePaperType,
      competitiveSubject,
      selectedYear,
      jeeSession,
      jeeDate,
      jeeShift
    ]);


  // ====================================================
  // RESET
  // ====================================================

  const resetAll = () => {

    setSection('');

    setSchoolClass('');

    setSchoolSubject('');

    setCompetitiveExam('');

    setSelectedYear(
      'all'
    );

    setJeeSession(
      'all'
    );

    setJeeDate(
      'all'
    );

    setJeeShift(
      'all'
    );

    setAllPYQs([]);

  };


  // ====================================================
  // BACK
  // ====================================================

  const goBack = () => {

    // SCHOOL
    if (
      section === 'school'
    ) {

      if (
        schoolSubject
      ) {

        setSchoolSubject('');

        setAllPYQs([]);

        return;

      }


      if (
        schoolClass
      ) {

        setSchoolClass('');

        return;

      }


      setSection('');

      return;

    }


    // JEE
    if (
      section === 'jee'
    ) {

      setSection('');

      setCompetitiveExam('');

      setSelectedYear(
        'all'
      );

      setJeeSession(
        'all'
      );

      setJeeDate(
        'all'
      );

      setJeeShift(
        'all'
      );

      setAllPYQs([]);

      return;

    }


    // NEET
    if (
      section === 'neet'
    ) {

      setSection('');

      setCompetitiveExam('');

      setSelectedYear(
        'all'
      );

      setAllPYQs([]);

    }

  };


  // ====================================================
  // LOADING
  // ====================================================

  if (loading) {

    return (

      <div
        className="
          flex
          h-[80vh]
          items-center
          justify-center
        "
      >

        <div
          className="
            h-8
            w-8
            animate-spin
            rounded-full
            border-4
            border-primary-500
            border-t-transparent
          "
        />

      </div>

    );

  }


  // ====================================================
  // MAIN PYQ MENU
  // ====================================================

  if (!section) {

    return (

      <div
        className="
          space-y-8
        "
      >

        {/* HEADER */}

        <div
          className="
            border-b
            border-slate-200
            dark:border-slate-800
            pb-5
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
                p-3
                rounded-xl
                bg-indigo-50
                dark:bg-indigo-950/30
                text-indigo-500
              "
            >

              <FileText
                className="w-7 h-7"
              />

            </div>


            <div>

              <h1
                className="
                  text-2xl
                  font-extrabold
                  text-slate-900
                  dark:text-white
                "
              >
                Past Year Papers (PYQs)
              </h1>


              <p
                className="
                  text-sm
                  text-slate-400
                  dark:text-slate-500
                  mt-1
                "
              >
                Choose your examination category.
              </p>

            </div>

          </div>

        </div>


        {/* THREE OPTIONS */}

        <div
          className="
            grid
            md:grid-cols-3
            gap-6
          "
        >

          {EXAM_OPTIONS.map(
            (option) => {

              const Icon =
                option.icon;


              return (

                <button
                  key={option.id}
                  onClick={() => {

                    setSection(
                      option.id
                    );

                    setAllPYQs([]);

                    setSchoolClass('');

                    setSchoolSubject('');

                    setSelectedYear(
                      'all'
                    );

                    setJeeSession(
                      'all'
                    );

                    setJeeDate(
                      'all'
                    );

                    setJeeShift(
                      'all'
                    );

                  }}

                  className="
                    text-left
                    p-6
                    rounded-2xl
                    border
                    border-slate-200
                    dark:border-slate-800
                    bg-white
                    dark:bg-slate-900
                    hover:border-primary-400
                    hover:-translate-y-1
                    transition-all
                    duration-200
                    group
                  "
                >

                  <div
                    className="
                      flex
                      items-center
                      justify-between
                    "
                  >

                    <div
                      className="
                        p-3
                        rounded-xl
                        bg-indigo-50
                        dark:bg-indigo-950/30
                        text-indigo-500
                      "
                    >

                      <Icon
                        className="
                          w-7
                          h-7
                        "
                      />

                    </div>


                    <ChevronRight
                      className="
                        w-5
                        h-5
                        text-slate-300
                        group-hover:text-primary-500
                      "
                    />

                  </div>


                  <h2
                    className="
                      text-lg
                      font-bold
                      text-slate-900
                      dark:text-white
                      mt-5
                    "
                  >
                    {option.title}
                  </h2>


                  <p
                    className="
                      text-xs
                      text-slate-400
                      mt-1
                    "
                  >
                    {option.description}
                  </p>

                </button>

              );

            }
          )}

        </div>

      </div>

    );

  }


  // ====================================================
  // SCHOOL CLASS SELECTION
  // ====================================================

  if (
    section === 'school' &&
    !schoolClass
  ) {

    return (

      <div
        className="
          space-y-6
        "
      >

        <div
          className="
            flex
            items-center
            gap-3
            border-b
            border-slate-200
            dark:border-slate-800
            pb-5
          "
        >

          <button
            onClick={
              goBack
            }
            className="
              p-2
              rounded-lg
              hover:bg-slate-100
              dark:hover:bg-slate-800
            "
          >

            <ArrowLeft
              className="
                w-5
                h-5
                text-slate-500
              "
            />

          </button>


          <div>

            <h1
              className="
                text-2xl
                font-extrabold
                text-slate-900
                dark:text-white
              "
            >
              School Level
            </h1>


            <p
              className="
                text-xs
                text-slate-400
                mt-1
              "
            >
              Select your class.
            </p>

          </div>

        </div>


        <div
          className="
            grid
            md:grid-cols-2
            gap-6
          "
        >

          {[
            '11th',
            '12th'
          ].map(
            (className) => (

              <button
                key={className}
                onClick={() =>
                  setSchoolClass(
                    className
                  )
                }

                className="
                  p-6
                  rounded-2xl
                  border
                  border-slate-200
                  dark:border-slate-800
                  bg-white
                  dark:bg-slate-900
                  text-left
                  hover:border-primary-400
                  hover:-translate-y-1
                  transition-all
                "
              >

                <GraduationCap
                  className="
                    w-8
                    h-8
                    text-primary-500
                    mb-4
                  "
                />


                <h2
                  className="
                    text-xl
                    font-bold
                    text-slate-900
                    dark:text-white
                  "
                >
                  Class {className}
                </h2>


                <p
                  className="
                    text-xs
                    text-slate-400
                    mt-1
                  "
                >
                  Physics, Chemistry, Maths
                  & Biology
                </p>

              </button>

            )
          )}

        </div>

      </div>

    );

  }


  // ====================================================
  // SCHOOL SUBJECT SELECTION
  // ====================================================

  if (
    section === 'school' &&
    schoolClass &&
    !schoolSubject
  ) {

    return (

      <div
        className="
          space-y-6
        "
      >

        <div
          className="
            flex
            items-center
            gap-3
            border-b
            border-slate-200
            dark:border-slate-800
            pb-5
          "
        >

          <button
            onClick={
              goBack
            }
            className="
              p-2
              rounded-lg
              hover:bg-slate-100
              dark:hover:bg-slate-800
            "
          >

            <ArrowLeft
              className="
                w-5
                h-5
                text-slate-500
              "
            />

          </button>


          <div>

            <h1
              className="
                text-2xl
                font-extrabold
                text-slate-900
                dark:text-white
              "
            >
              Class {schoolClass}
            </h1>


            <p
              className="
                text-xs
                text-slate-400
                mt-1
              "
            >
              Select a subject.
            </p>

          </div>

        </div>


        <div
          className="
            grid
            sm:grid-cols-2
            lg:grid-cols-4
            gap-5
          "
        >

          {SCHOOL_SUBJECTS.map(
            (subject) => (

              <button
                key={subject}
                onClick={() =>
                  setSchoolSubject(
                    subject
                  )
                }

                className="
                  p-5
                  rounded-2xl
                  border
                  border-slate-200
                  dark:border-slate-800
                  bg-white
                  dark:bg-slate-900
                  text-left
                  hover:border-primary-400
                  hover:-translate-y-1
                  transition-all
                "
              >

                <BookOpen
                  className="
                    w-7
                    h-7
                    text-primary-500
                    mb-4
                  "
                />


                <h2
                  className="
                    font-bold
                    text-slate-900
                    dark:text-white
                  "
                >
                  {subject}
                </h2>


                <p
                  className="
                    text-xs
                    text-slate-400
                    mt-1
                  "
                >
                  Class {schoolClass}
                </p>

              </button>

            )
          )}

        </div>

      </div>

    );

  }


  // ====================================================
  // JEE / NEET PAGE
  // ====================================================

  if (
    section === 'jee' ||
    section === 'neet'
  ) {

    return (

      <div
        className="
          space-y-6
        "
      >

        {/* HEADER */}

        <div
          className="
            flex
            flex-col
            gap-4
            border-b
            border-slate-200
            dark:border-slate-800
            pb-5
          "
        >

          <div
            className="
              flex
              items-center
              gap-3
            "
          >

            <button
              onClick={
                goBack
              }

              className="
                p-2
                rounded-lg
                hover:bg-slate-100
                dark:hover:bg-slate-800
              "
            >

              <ArrowLeft
                className="
                  w-5
                  h-5
                  text-slate-500
                "
              />

            </button>


            <div
              className="
                p-3
                rounded-xl
                bg-indigo-50
                dark:bg-indigo-950/30
                text-indigo-500
              "
            >

              <BookOpen
                className="
                  w-6
                  h-6
                "
              />

            </div>


            <div>

              <h1
                className="
                  text-2xl
                  font-extrabold
                  text-slate-900
                  dark:text-white
                "
              >
                {competitiveExam}
                {' '}
                Previous Year Papers
              </h1>


              <p
                className="
                  text-xs
                  text-slate-400
                  mt-1
                "
              >
                Select year
                {section === 'jee'
                  ? ', session, date and shift.'
                  : '.'}
              </p>

            </div>

          </div>


          {/* FILTERS */}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1.5 text-xs font-semibold text-slate-500">
              Paper type
              <select value={competitivePaperType} onChange={(event) => { setCompetitivePaperType(event.target.value); if (event.target.value === 'full') setCompetitiveSubject(''); }} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100">
                <option value="all">All papers</option><option value="full">Full paper — all subjects</option><option value="subject">Subject-wise papers</option>
              </select>
            </label>
            <label className="grid gap-1.5 text-xs font-semibold text-slate-500">
              Subject
              <select value={competitiveSubject} disabled={competitivePaperType === 'full'} onChange={(event) => { setCompetitiveSubject(event.target.value); if (event.target.value) setCompetitivePaperType('subject'); }} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100">
                <option value="">All subjects</option>
                {subjects.filter((subject) => (section === 'neet' ? /^(physics|chemistry|biology)$/i : /^(physics|chemistry|maths?|mathematics)$/i).test(subject.name)).map((subject) => <option key={subject._id} value={subject._id}>{subject.name}</option>)}
              </select>
            </label>
          </div>

          <div
            className="
              grid
              grid-cols-1
              sm:grid-cols-2
              lg:grid-cols-4
              gap-3
            "
          >

            {/* YEAR */}

            <div>

              <label
                className="
                  block
                  text-xs
                  font-semibold
                  text-slate-500
                  mb-1.5
                "
              >
                Year
              </label>


              <select
                value={
                  selectedYear
                }

                onChange={(e) => {

                  setSelectedYear(
                    e.target.value
                  );

                  setJeeSession(
                    'all'
                  );

                  setJeeDate(
                    'all'
                  );

                  setJeeShift(
                    'all'
                  );

                }}

                className="
                  w-full
                  px-3
                  py-2.5
                  rounded-xl
                  border
                  border-slate-200
                  dark:border-slate-800
                  dark:bg-slate-950
                  text-slate-800
                  dark:text-slate-100
                  text-sm
                  focus:outline-none
                  focus:border-primary-500
                "
              >

                <option value="all">
                  All Years
                </option>


                {availableYears.map(
                  (year) => (

                    <option
                      key={year}
                      value={year}
                    >
                      {year}
                    </option>

                  )
                )}

              </select>

            </div>


            {/* JEE SESSION */}

            {section === 'jee' && (

              <div>

                <label
                  className="
                    block
                    text-xs
                    font-semibold
                    text-slate-500
                    mb-1.5
                  "
                >
                  Session
                </label>


                <select
                  value={
                    jeeSession
                  }

                  onChange={(e) => {

                    setJeeSession(
                      e.target.value
                    );

                    setJeeDate(
                      'all'
                    );

                    setJeeShift(
                      'all'
                    );

                  }}

                  className="
                    w-full
                    px-3
                    py-2.5
                    rounded-xl
                    border
                    border-slate-200
                    dark:border-slate-800
                    dark:bg-slate-950
                    text-slate-800
                    dark:text-slate-100
                    text-sm
                    focus:outline-none
                    focus:border-primary-500
                  "
                >

                  <option value="all">
                    All Sessions
                  </option>


                  {availableJeeSessions.map(
                    (session) => (

                      <option
                        key={session}
                        value={session}
                      >
                        {sessionDisplayName(
                          session
                        )}
                      </option>

                    )
                  )}

                </select>

              </div>

            )}


            {/* JEE DATE */}

            {section === 'jee' && (

              <div>

                <label
                  className="
                    block
                    text-xs
                    font-semibold
                    text-slate-500
                    mb-1.5
                  "
                >
                  Exam Date
                </label>


                <select
                  value={
                    jeeDate
                  }

                  onChange={(e) => {

                    setJeeDate(
                      e.target.value
                    );

                    setJeeShift(
                      'all'
                    );

                  }}

                  className="
                    w-full
                    px-3
                    py-2.5
                    rounded-xl
                    border
                    border-slate-200
                    dark:border-slate-800
                    dark:bg-slate-950
                    text-slate-800
                    dark:text-slate-100
                    text-sm
                    focus:outline-none
                    focus:border-primary-500
                  "
                >

                  <option value="all">
                    All Dates
                  </option>


                  {availableJeeDates.map(
                    (date) => (

                      <option
                        key={date}
                        value={date}
                      >
                        {formatDate(
                          date
                        )}
                      </option>

                    )
                  )}

                </select>

              </div>

            )}


            {/* JEE SHIFT */}

            {section === 'jee' && (

              <div>

                <label
                  className="
                    block
                    text-xs
                    font-semibold
                    text-slate-500
                    mb-1.5
                  "
                >
                  Shift
                </label>


                <select
                  value={
                    jeeShift
                  }

                  onChange={(e) =>
                    setJeeShift(
                      e.target.value
                    )
                  }

                  className="
                    w-full
                    px-3
                    py-2.5
                    rounded-xl
                    border
                    border-slate-200
                    dark:border-slate-800
                    dark:bg-slate-950
                    text-slate-800
                    dark:text-slate-100
                    text-sm
                    focus:outline-none
                    focus:border-primary-500
                  "
                >

                  <option value="all">
                    All Shifts
                  </option>


                  {availableJeeShifts.map(
                    (shift) => (

                      <option
                        key={shift}
                        value={shift}
                      >
                        {shift}
                      </option>

                    )
                  )}

                </select>

              </div>

            )}

          </div>

        </div>


        {/* JEE INFORMATION */}

        {section === 'jee' && (

          <div
            className="
              rounded-xl
              border
              border-blue-200
              dark:border-blue-900
              bg-blue-50
              dark:bg-blue-950/20
              p-4
            "
          >

            <div
              className="
                flex
                gap-3
              "
            >

              <Calendar
                className="
                  w-5
                  h-5
                  text-blue-500
                  mt-0.5
                "
              />


              <div>

                <p
                  className="
                    text-sm
                    font-semibold
                    text-slate-800
                    dark:text-slate-200
                  "
                >
                  JEE Main Previous Year Papers
                </p>


                <p
                  className="
                    text-xs
                    text-slate-500
                    dark:text-slate-400
                    mt-1
                  "
                >
                  JEE Main sessions are configured
                  according to the year. Dates and
                  shifts appear when papers containing
                  those details are uploaded.
                </p>

              </div>

            </div>

          </div>

        )}


        {/* NEET INFORMATION */}

        {section === 'neet' && (

          <div
            className="
              rounded-xl
              border
              border-green-200
              dark:border-green-900
              bg-green-50
              dark:bg-green-950/20
              p-4
            "
          >

            <div
              className="
                flex
                gap-3
              "
            >

              <Calendar
                className="
                  w-5
                  h-5
                  text-green-500
                  mt-0.5
                "
              />


              <div>

                <p
                  className="
                    text-sm
                    font-semibold
                    text-slate-800
                    dark:text-slate-200
                  "
                >
                  NEET-UG Previous Year Papers
                </p>


                <p
                  className="
                    text-xs
                    text-slate-500
                    dark:text-slate-400
                    mt-1
                  "
                >
                  Select a year to find
                  NEET previous year papers.
                </p>

              </div>

            </div>

          </div>

        )}


        {/* LOADING */}

        {papersLoading && (

          <div
            className="
              flex
              justify-center
              py-12
            "
          >

            <div
              className="
                h-8
                w-8
                animate-spin
                rounded-full
                border-4
                border-primary-500
                border-t-transparent
              "
            />

          </div>

        )}


        {/* PAPERS */}

        {!papersLoading && (

          <div
            className="
              grid
              md:grid-cols-2
              lg:grid-cols-3
              gap-6
            "
          >

            {displayedPYQs.map(
              (paper) => (

                <Card
                  key={
                    paper._id
                  }

                  className="
                    hover:-translate-y-1
                    transition-all
                    duration-200
                  "
                >

                  <div
                    className="
                      p-3
                      rounded-2xl
                      bg-indigo-50
                      dark:bg-indigo-950/20
                      text-indigo-500
                      w-fit
                      mb-4
                    "
                  >

                    <FileText
                      className="
                        w-6
                        h-6
                      "
                    />

                  </div>


                  <h3
                    className="
                      text-base
                      font-bold
                      text-slate-900
                      dark:text-white
                      leading-snug
                      line-clamp-2
                    "
                  >
                    {paper.title}
                  </h3>


                  <div
                    className="
                      flex
                      flex-wrap
                      items-center
                      gap-3
                      mt-4
                      text-[10px]
                      text-slate-400
                    "
                  >

                    <div
                      className="
                        flex
                        items-center
                        gap-1
                      "
                    >

                      <Calendar
                        className="
                          w-3.5
                          h-3.5
                        "
                      />

                      <span>
                        Year{' '}
                        {paper.year ||
                          'N/A'}
                      </span>

                    </div>


                    <div
                      className="
                        flex
                        items-center
                        gap-1
                      "
                    >

                      <Tag
                        className="
                          w-3.5
                          h-3.5
                        "
                      />

                      <span>
                        {paper.examName ||
                          competitiveExam}
                      </span>

                    </div>

                  </div>

                  <p className="mt-3 text-xs font-semibold text-indigo-600 dark:text-indigo-300">
                    {paper.paperScope === 'full' ? 'Full paper · All subjects' : `${paper.subject?.name || subjects.find((subject) => subject._id === paper.subject)?.name || 'Subject-wise'} paper`}
                    {' · '}Class 11 &amp; 12
                  </p>


                  {/* JEE DETAILS */}

                  {section === 'jee' && (

                    <div
                      className="
                        mt-3
                        space-y-2
                      "
                    >

                      {getPaperSession(
                        paper
                      ) && (

                        <div
                          className="
                            flex
                            items-center
                            gap-2
                            text-xs
                            text-slate-500
                          "
                        >

                          <Calendar
                            className="
                              w-3.5
                              h-3.5
                            "
                          />

                          <span>
                            Session:{' '}
                            {
                              sessionDisplayName(
                                getPaperSession(
                                  paper
                                )
                              )
                            }
                          </span>

                        </div>

                      )}


                      {getPaperDate(
                        paper
                      ) && (

                        <div
                          className="
                            flex
                            items-center
                            gap-2
                            text-xs
                            text-slate-500
                          "
                        >

                          <Calendar
                            className="
                              w-3.5
                              h-3.5
                            "
                          />

                          <span>
                            Date:{' '}
                            {formatDate(
                              getPaperDate(
                                paper
                              )
                            )}
                          </span>

                        </div>

                      )}


                      {getPaperShift(
                        paper
                      ) && (

                        <div
                          className="
                            flex
                            items-center
                            gap-2
                            text-xs
                            text-slate-500
                          "
                        >

                          <Clock
                            className="
                              w-3.5
                              h-3.5
                            "
                          />

                          <span>
                            {
                              getPaperShift(
                                paper
                              )
                            }
                          </span>

                        </div>

                      )}

                    </div>

                  )}


                  {/* DOWNLOAD */}
                  <PYQQuestions paper={paper} />

                  <div
                    className="
                      mt-6
                      pt-4
                      border-t
                      border-slate-100
                      dark:border-slate-800/40
                    "
                  >

                    {paper.pdfUrl ? (

                      <a
                        href={
                          paper.pdfUrl
                        }

                        target="_blank"

                        rel="noreferrer"
                      >

                        <Button
                          variant="secondary"
                          icon={Download}
                          className="
                            w-full
                            text-xs
                            py-2
                          "
                        >
                          Download Questionnaire
                        </Button>

                      </a>

                    ) : (

                      <Button
                        variant="secondary"
                        disabled
                        className="
                          w-full
                          text-xs
                          py-2
                        "
                      >
                        {paper.questionCount ? 'Scanned questions available above' : 'No file attached'}
                      </Button>

                    )}

                  </div>

                </Card>

              )
            )}


            {/* NO PAPERS */}

            {displayedPYQs.length === 0 && (

              <div
                className="
                  col-span-full
                  text-center
                  py-16
                "
              >

                <Search
                  className="
                    w-10
                    h-10
                    text-slate-200
                    dark:text-slate-700
                    mx-auto
                    mb-3
                  "
                />


                <p
                  className="
                    text-sm
                    font-semibold
                    text-slate-500
                    dark:text-slate-400
                  "
                >
                  No {competitiveExam}
                  {' '}
                  papers found
                </p>


                <p
                  className="
                    text-xs
                    text-slate-400
                    mt-1
                  "
                >
                  Try another year,
                  session, date or shift.
                </p>

              </div>

            )}

          </div>

        )}

      </div>

    );

  }


  // ====================================================
  // SCHOOL PAPERS
  // ====================================================

  return (

    <div
      className="
        space-y-6
      "
    >

      {/* HEADER */}

      <div
        className="
          flex
          flex-col
          md:flex-row
          md:items-center
          justify-between
          gap-4
          border-b
          border-slate-200
          dark:border-slate-800
          pb-5
        "
      >

        <div
          className="
            flex
            items-center
            gap-3
          "
        >

          <button
            onClick={
              goBack
            }

            className="
              p-2
              rounded-lg
              hover:bg-slate-100
              dark:hover:bg-slate-800
            "
          >

            <ArrowLeft
              className="
                w-5
                h-5
                text-slate-500
              "
            />

          </button>


          <div>

            <h1
              className="
                text-2xl
                font-extrabold
                text-slate-900
                dark:text-white
              "
            >
              Class {schoolClass}
              {' '}
              {schoolSubject}
              {' '}
              PYQs
            </h1>


            <p
              className="
                text-xs
                text-slate-400
                mt-1
              "
            >
              Previous year school
              examination papers.
            </p>

          </div>

        </div>


        {/* UPLOAD */}

        {(user?.role === 'teacher' ||
          user?.role === 'admin') && (

          <Link
            to={
              user.role === 'teacher'
                ? '/teacher'
                : '/admin'
            }
          >

            <Button
              icon={PlusCircle}
              className="
                px-3.5
                py-2.5
                text-xs
                whitespace-nowrap
              "
            >
              Upload Paper
            </Button>

          </Link>

        )}

      </div>


      {/* PAPERS */}

      {papersLoading ? (

        <div
          className="
            flex
            justify-center
            py-12
          "
        >

          <div
            className="
              h-8
              w-8
              animate-spin
              rounded-full
              border-4
              border-primary-500
              border-t-transparent
            "
          />

        </div>

      ) : (

        <div
          className="
            grid
            md:grid-cols-2
            lg:grid-cols-3
            gap-6
          "
        >

          {displayedPYQs.map(
            (paper) => (

              <Card
                key={
                  paper._id
                }

                className="
                  hover:-translate-y-1
                  transition-all
                  duration-200
                "
              >

                <div
                  className="
                    p-3
                    rounded-2xl
                    bg-indigo-50
                    dark:bg-indigo-950/20
                    text-indigo-500
                    w-fit
                    mb-4
                  "
                >

                  <FileText
                    className="
                      w-6
                      h-6
                    "
                  />

                </div>


                <h3
                  className="
                    text-base
                    font-bold
                    text-slate-900
                    dark:text-white
                    leading-snug
                    line-clamp-2
                  "
                >
                  {paper.title}
                </h3>


                {paper.chapter?.title && (

                  <p
                    className="
                      text-[10px]
                      text-slate-400
                      mt-1
                      font-semibold
                    "
                  >
                    Chapter:{' '}
                    {paper.chapter.title}
                  </p>

                )}


                <div
                  className="
                    flex
                    flex-wrap
                    items-center
                    gap-3
                    mt-4
                    text-[10px]
                    text-slate-400
                  "
                >

                  <div
                    className="
                      flex
                      items-center
                      gap-1
                    "
                  >

                    <Calendar
                      className="
                        w-3.5
                        h-3.5
                      "
                    />

                    <span>
                      Year{' '}
                      {paper.year ||
                        'N/A'}
                    </span>

                  </div>


                  <div
                    className="
                      flex
                      items-center
                      gap-1
                    "
                  >

                    <Tag
                      className="
                        w-3.5
                        h-3.5
                      "
                    />

                    <span>
                      {paper.examName ||
                        'School'}
                    </span>

                  </div>

                </div>


                {/* DOWNLOAD */}
                <PYQQuestions paper={paper} />

                <div
                  className="
                    mt-6
                    pt-4
                    border-t
                    border-slate-100
                    dark:border-slate-800/40
                  "
                >

                  {paper.pdfUrl ? (

                    <a
                      href={
                        paper.pdfUrl
                      }

                      target="_blank"

                      rel="noreferrer"
                    >

                      <Button
                        variant="secondary"
                        icon={Download}
                        className="
                          w-full
                          text-xs
                          py-2
                        "
                      >
                        Download Questionnaire
                      </Button>

                    </a>

                  ) : (

                    <Button
                      variant="secondary"
                      disabled
                      className="
                        w-full
                        text-xs
                        py-2
                      "
                    >
                      {paper.questionCount ? 'Scanned questions available above' : 'No file attached'}
                    </Button>

                  )}

                </div>

              </Card>

            )
          )}


          {displayedPYQs.length === 0 && (

            <div
              className="
                col-span-full
                text-center
                py-16
              "
            >

              <Search
                className="
                  w-10
                  h-10
                  text-slate-200
                  dark:text-slate-700
                  mx-auto
                  mb-3
                "
              />


              <p
                className="
                  text-sm
                  font-semibold
                  text-slate-500
                  dark:text-slate-400
                "
              >
                No papers found
              </p>


              <p
                className="
                  text-xs
                  text-slate-400
                  mt-1
                "
              >
                Try another subject
                or check back later.
              </p>

            </div>

          )}

        </div>

      )}

    </div>

  );

}
