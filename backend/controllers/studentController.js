const Student = require('../models/Student');
const Test = require('../models/Test');
const Question = require('../models/Question');
const Result = require('../models/Result');
const Reward = require('../models/Reward');
const Achievement = require('../models/Achievement');
const User = require('../models/User');

const PERFORMANCE_TIME_ZONE = 'Asia/Kolkata';

/*
|--------------------------------------------------------------------------
| Helper: Get selected test duration
|--------------------------------------------------------------------------
|
| IMPORTANT:
| Coin reward depends on the SELECTED test duration,
| not on how quickly the student actually finishes.
|
*/
const getSelectedDurationMinutes = (
  test,
  requestedDuration
) => {
  const testDuration = Number(test?.duration);

  // Prefer duration stored on the Test itself.
  if (
    Number.isFinite(testDuration) &&
    testDuration > 0
  ) {
    return testDuration;
  }

  // Fallback for NAVTA generated tests where the selected
  // duration may be sent from the frontend.
  const bodyDuration = Number(requestedDuration);

  if (
    Number.isFinite(bodyDuration) &&
    bodyDuration > 0
  ) {
    return bodyDuration;
  }

  return null;
};

/*
|--------------------------------------------------------------------------
| Helper: Calculate NAVTA Test coin reward
|--------------------------------------------------------------------------
|
| Score > 80%
|
| Duration < 30 minutes:
| +1 coin
|
| Duration >= 30 minutes:
| +2 coins
|
| Score <= 80%:
| +0 coins
|
*/
const calculateTestCoins = (
  percentage,
  selectedDuration
) => {
  if (percentage <= 80) {
    return 0;
  }

  if (selectedDuration < 30) {
    return 1;
  }

  return 2;
};

/*
|--------------------------------------------------------------------------
| Helper: Date in India timezone
|--------------------------------------------------------------------------
|
| This is used so tests taken on the same Indian calendar day
| are grouped together in Performance Overview.
|
*/
const getDatePartsInTimeZone = (date) => {
  const parts = new Intl.DateTimeFormat(
    'en-GB',
    {
      timeZone: PERFORMANCE_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }
  ).formatToParts(new Date(date));

  const values = {};

  parts.forEach((part) => {
    if (part.type !== 'literal') {
      values[part.type] = part.value;
    }
  });

  return {
    year: values.year,
    month: values.month,
    day: values.day,

    key: `${values.year}-${values.month}-${values.day}`
  };
};

/*
|--------------------------------------------------------------------------
| Helper: Short graph date
|--------------------------------------------------------------------------
|
| Example:
| 28 Aug
|
*/
const formatGraphDate = (date) => {
  return new Intl.DateTimeFormat(
    'en-GB',
    {
      timeZone: PERFORMANCE_TIME_ZONE,
      day: '2-digit',
      month: 'short'
    }
  ).format(new Date(date));
};

/*
|--------------------------------------------------------------------------
| Helper: Full graph date
|--------------------------------------------------------------------------
|
| Example:
| 28 Aug 2026
|
*/
const formatFullGraphDate = (date) => {
  return new Intl.DateTimeFormat(
    'en-GB',
    {
      timeZone: PERFORMANCE_TIME_ZONE,
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    }
  ).format(new Date(date));
};


/*
|--------------------------------------------------------------------------
| NAVTA TEST STREAK HELPERS
|--------------------------------------------------------------------------
|
| A streak day is earned only from a completed NAVTA TEST.
|
| Rules:
| - More than one NAVTA TEST on the same India calendar day counts once.
| - Missing 1 day starts a 1-work-day recovery.
| - Missing 2 days starts a 2-work-day recovery.
| - Recovery work days keep the old streak alive but do not increase it.
| - After recovery is completed, the next consecutive qualifying day
|   increases the streak again.
| - Missing 3 consecutive full days ends the old streak.
|
*/

const indiaDateKeyToDayNumber = (dateKey) => {
  if (
    typeof dateKey !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)
  ) {
    return null;
  }

  const [year, month, day] =
    dateKey
      .split('-')
      .map(Number);

  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day)
  ) {
    return null;
  }

  return Math.floor(
    Date.UTC(
      year,
      month - 1,
      day
    ) /
      86400000
  );
};

const getNavtaStreakSnapshot = (student) => {
  if (!student) {
    return {
      currentStreak: 0,
      longestStreak: 0,
      lastNavtaTestDate: null,
      recoveryActive: false,
      recoveryRequired: 0,
      recoveryCompleted: 0,
      recoveryRemaining: 0
    };
  }

  const required =
    Number(
      student.streakRecoveryRequired
    ) || 0;

  const completed =
    Number(
      student.streakRecoveryCompleted
    ) || 0;

  return {
    currentStreak:
      Number(
        student.currentStreak
      ) || 0,

    longestStreak:
      Number(
        student.longestStreak
      ) || 0,

    lastNavtaTestDate:
      student.lastNavtaTestDate ||
      null,

    recoveryActive:
      Boolean(
        student.streakRecoveryActive
      ),

    recoveryRequired:
      required,

    recoveryCompleted:
      completed,

    recoveryRemaining:
      Math.max(
        0,
        required - completed
      )
  };
};

/*
|--------------------------------------------------------------------------
| Apply one qualifying NAVTA TEST completion to a student's streak
|--------------------------------------------------------------------------
|
| This helper MUTATES the supplied Student document.
| The caller must save the Student document after calling it.
|
| It is exported below so navtaTestController.js can use the exact same
| streak logic when /api/navta-test/complete saves a Standard, Boss, or
| Revenge result.
|
*/
const applyNavtaStreakActivity = (
  student,
  activityDate = new Date()
) => {
  if (!student) {
    throw new Error(
      'Student profile is required to update NAVTA streak.'
    );
  }

  const todayKey =
    getDatePartsInTimeZone(
      activityDate
    ).key;

  const previousKey =
    student.lastNavtaTestDate ||
    null;

  const before =
    getNavtaStreakSnapshot(
      student
    );

  // Multiple NAVTA TESTS on the same India date count only once.
  if (
    previousKey === todayKey
  ) {
    return {
      changed: false,
      status: 'already-counted-today',
      ...getNavtaStreakSnapshot(
        student
      )
    };
  }

  const todayDayNumber =
    indiaDateKeyToDayNumber(
      todayKey
    );

  const previousDayNumber =
    indiaDateKeyToDayNumber(
      previousKey
    );

  const hasValidPreviousDay =
    Number.isFinite(
      previousDayNumber
    );

  const hasActiveStreak =
    Number(
      student.currentStreak
    ) > 0;

  // First ever qualifying NAVTA TEST, or a student with no active streak.
  if (
    !hasValidPreviousDay ||
    !hasActiveStreak
  ) {
    student.currentStreak = 1;

    student.longestStreak =
      Math.max(
        Number(
          student.longestStreak
        ) || 0,
        1
      );

    student.lastNavtaTestDate =
      todayKey;

    student.streakRecoveryActive =
      false;

    student.streakRecoveryRequired =
      0;

    student.streakRecoveryCompleted =
      0;

    student.streakLastUpdatedAt =
      new Date(activityDate);

    return {
      changed: true,
      status: 'started',
      previous:
        before,
      ...getNavtaStreakSnapshot(
        student
      )
    };
  }

  const calendarDayDifference =
    todayDayNumber -
    previousDayNumber;

  // A stale/out-of-order completion should never modify the current streak.
  if (
    !Number.isFinite(
      calendarDayDifference
    ) ||
    calendarDayDifference <= 0
  ) {
    return {
      changed: false,
      status:
        'ignored-old-activity',
      ...getNavtaStreakSnapshot(
        student
      )
    };
  }

  const missedDays =
    calendarDayDifference - 1;

  /*
  |--------------------------------------------------------------------------
  | Missed 3 or more consecutive full days
  |--------------------------------------------------------------------------
  |
  | The old streak ends immediately.
  | The returning NAVTA TEST starts a new streak at 1.
  |
  */
  if (missedDays >= 3) {
    student.currentStreak = 1;

    student.longestStreak =
      Math.max(
        Number(
          student.longestStreak
        ) || 0,
        1
      );

    student.lastNavtaTestDate =
      todayKey;

    student.streakRecoveryActive =
      false;

    student.streakRecoveryRequired =
      0;

    student.streakRecoveryCompleted =
      0;

    student.streakLastUpdatedAt =
      new Date(activityDate);

    return {
      changed: true,
      status: 'reset-after-3-missed-days',
      missedDays,
      previous:
        before,
      ...getNavtaStreakSnapshot(
        student
      )
    };
  }

  /*
  |--------------------------------------------------------------------------
  | Student was already in recovery
  |--------------------------------------------------------------------------
  */
  if (
    student.streakRecoveryActive
  ) {
    // Consecutive work day while recovering.
    if (missedDays === 0) {
      const required =
        Math.max(
          1,
          Math.min(
            2,
            Number(
              student.streakRecoveryRequired
            ) || 1
          )
        );

      const completed =
        Math.min(
          required,
          (
            Number(
              student.streakRecoveryCompleted
            ) || 0
          ) + 1
        );

      student.streakRecoveryRequired =
        required;

      student.streakRecoveryCompleted =
        completed;

      student.lastNavtaTestDate =
        todayKey;

      student.streakLastUpdatedAt =
        new Date(activityDate);

      if (
        completed >= required
      ) {
        // Recovery is finished, but this recovery day does not
        // increase currentStreak. The next consecutive NAVTA TEST does.
        student.streakRecoveryActive =
          false;

        return {
          changed: true,
          status:
            'recovery-completed',
          missedDays: 0,
          previous:
            before,
          ...getNavtaStreakSnapshot(
            student
          )
        };
      }

      return {
        changed: true,
        status:
          'recovery-progress',
        missedDays: 0,
        previous:
          before,
        ...getNavtaStreakSnapshot(
          student
        )
      };
    }

    /*
    | The student missed another 1-2 days while recovery was active.
    | Keep the old streak protected, but restart the recovery work
    | requirement using the larger of:
    |   - work days still owed
    |   - newly missed days
    |
    | Today's qualifying test becomes recovery work day 1.
    */
    const previousRequired =
      Number(
        student.streakRecoveryRequired
      ) || 0;

    const previousCompleted =
      Number(
        student.streakRecoveryCompleted
      ) || 0;

    const previousRemaining =
      Math.max(
        0,
        previousRequired -
          previousCompleted
      );

    const newRequired =
      Math.max(
        1,
        Math.min(
          2,
          Math.max(
            previousRemaining,
            missedDays
          )
        )
      );

    student.streakRecoveryRequired =
      newRequired;

    student.streakRecoveryCompleted =
      1;

    student.lastNavtaTestDate =
      todayKey;

    student.streakLastUpdatedAt =
      new Date(activityDate);

    if (newRequired === 1) {
      student.streakRecoveryActive =
        false;

      return {
        changed: true,
        status:
          'recovery-completed',
        missedDays,
        previous:
          before,
        ...getNavtaStreakSnapshot(
          student
        )
      };
    }

    student.streakRecoveryActive =
      true;

    return {
      changed: true,
      status:
        'recovery-restarted',
      missedDays,
      previous:
        before,
      ...getNavtaStreakSnapshot(
        student
      )
    };
  }

  /*
  |--------------------------------------------------------------------------
  | Return after missing 1 or 2 days
  |--------------------------------------------------------------------------
  |
  | Today's NAVTA TEST counts as recovery work day 1.
  | The current streak number does not increase yet.
  |
  */
  if (
    missedDays === 1 ||
    missedDays === 2
  ) {
    student.streakRecoveryRequired =
      missedDays;

    student.streakRecoveryCompleted =
      1;

    student.lastNavtaTestDate =
      todayKey;

    student.streakLastUpdatedAt =
      new Date(activityDate);

    if (missedDays === 1) {
      // 1 missed day = 1 recovery work day.
      // Recovery is completed today, but the streak number
      // stays unchanged until the next consecutive qualifying day.
      student.streakRecoveryActive =
        false;

      return {
        changed: true,
        status:
          'recovery-completed',
        missedDays,
        previous:
          before,
        ...getNavtaStreakSnapshot(
          student
        )
      };
    }

    // 2 missed days = 2 recovery work days.
    student.streakRecoveryActive =
      true;

    return {
      changed: true,
      status:
        'recovery-started',
      missedDays,
      previous:
        before,
      ...getNavtaStreakSnapshot(
        student
      )
    };
  }

  /*
  |--------------------------------------------------------------------------
  | Normal consecutive qualifying day
  |--------------------------------------------------------------------------
  */
  student.currentStreak =
    (
      Number(
        student.currentStreak
      ) || 0
    ) + 1;

  student.longestStreak =
    Math.max(
      Number(
        student.longestStreak
      ) || 0,
      student.currentStreak
    );

  student.lastNavtaTestDate =
    todayKey;

  student.streakRecoveryActive =
    false;

  student.streakRecoveryRequired =
    0;

  student.streakRecoveryCompleted =
    0;

  student.streakLastUpdatedAt =
    new Date(activityDate);

  return {
    changed: true,
    status: 'continued',
    missedDays: 0,
    previous:
      before,
    ...getNavtaStreakSnapshot(
      student
    )
  };
};

// Export helper for navtaTestController.js.
exports.applyNavtaStreakActivity =
  applyNavtaStreakActivity;

exports.getNavtaStreakSnapshot =
  getNavtaStreakSnapshot;


// ============================================================================
// SUBMIT TEST
// ============================================================================

// @desc    Submit test answers and get score
// @route   POST /api/student/tests/:testId/submit
// @access  Private
exports.submitTest = require('../services/quizAttempts').submitHandler;

exports.getResults = async (
  req,
  res
) => {
  try {
    const results =
      await Result.find({
        user: req.user.id
      })
        .populate({
          path: 'test',

          select:
            'title type duration subject',

          populate: {
            path: 'subject',
            select: 'name'
          }
        })
        .sort('-createdAt');

    res.status(200).json({
      success: true,
      count: results.length,
      data: results
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message
    });
  }
};


// ============================================================================
// RESULT DETAIL
// ============================================================================

// @desc    Get student detailed scorecard
// @route   GET /api/student/results/:resultId
// @access  Private
exports.getResultDetail = require('../services/resultReview').handler;

exports.getAnalytics = async (req, res) => {
  try {
    const userId = req.user.id;
    const streak=getNavtaStreakSnapshot(await Student.findOne({user:userId}).lean());
    streak.status=streak.lastNavtaTestDate===getDatePartsInTimeZone(new Date()).key?'same-day':'ready';

    const results = await Result.find({
      user: userId,
      testType: {
        $in: ['standard', 'boss', 'revenge']
      }
    })
      .sort({ createdAt: 1 })
      .lean();

    // ============================================
    // EMPTY STATE
    // ============================================

    if (!results.length) {
      return res.status(200).json({
        success: true,
        data: {
          streak,
          summary: {
            testsCompleted: 0,
            averageScore: 0,
            accuracy: 0,
            bestScore: 0,
            totalQuestions: 0,
            correct: 0,
            wrong: 0,
            skipped: 0
          },
          performanceTrend: [],
          subjectPerformance: [],
          chapterPerformance: [],
          recentTests: []
        }
      });
    }

    // ============================================
    // OVERALL SUMMARY
    // ============================================

    const testsCompleted =
      results.length;

    let totalPercentage = 0;
    let bestScore = 0;

    let totalQuestions = 0;
    let totalCorrect = 0;
    let totalWrong = 0;
    let totalSkipped = 0;

    results.forEach((result) => {
      const percentage =
        Number(result.percentage) || 0;

      const questionCount =
        Number(result.totalQuestions) || 0;

      const correctCount =
        Number(result.correctAnswers) || 0;

      const answeredCount =
        Array.isArray(result.answers)
          ? result.answers.filter(require('../services/analyticsBreakdown').answerIsPresent).length
          : questionCount;

      const skippedCount =
        Math.max(
          0,
          questionCount - answeredCount
        );

      const wrongCount =
        Math.max(
          0,
          answeredCount - correctCount
        );

      totalPercentage += percentage;

      bestScore =
        Math.max(
          bestScore,
          percentage
        );

      totalQuestions += questionCount;
      totalCorrect += correctCount;
      totalWrong += wrongCount;
      totalSkipped += skippedCount;
    });

    const averageScore =
      testsCompleted > 0
        ? Math.round(
            totalPercentage /
            testsCompleted
          )
        : 0;

    const accuracy =
      totalQuestions > 0
        ? Math.round(
            (
              totalCorrect /
              totalQuestions
            ) * 100
          )
        : 0;

    // ============================================
    // PERFORMANCE TREND
    // ============================================

    const performanceTrend =
      results.map((result, index) => ({
        testNumber:
          index + 1,

        date:
          result.createdAt,

        score:
          Number(
            result.percentage
          ) || 0,

        testType:
          result.testType ||
          'standard',

        subject:
          result.subject ||
          'Unknown'
      }));

    // ============================================
    // SUBJECT PERFORMANCE
    // ============================================

    const {subjectPerformance,difficultyAnalysis,examPerformance}=require('../services/analyticsBreakdown').breakdown(results);

    const chapterMap = {};

    results.forEach((result) => {
      if (
        result.testType !==
        'standard'
      ) {
        return;
      }

      const subject =
        String(
          result.subject ||
          ''
        ).trim();

      const classLevel =
        String(
          result.classLevel ||
          ''
        ).trim();

      const chapter =
        String(
          result.chapter ||
          ''
        ).trim();

      if (
        !subject ||
        !chapter
      ) {
        return;
      }

      const key =
        `${subject}|${classLevel}|${chapter}`;

      if (!chapterMap[key]) {
        chapterMap[key] = {
          subject,
          classLevel,
          chapter,
          attempts: 0,
          totalPercentage: 0,
          totalQuestions: 0,
          correctAnswers: 0
        };
      }

      chapterMap[key].attempts += 1;

      chapterMap[key]
        .totalPercentage +=
        Number(
          result.percentage
        ) || 0;

      chapterMap[key]
        .totalQuestions +=
        Number(
          result.totalQuestions
        ) || 0;

      chapterMap[key]
        .correctAnswers +=
        Number(
          result.correctAnswers
        ) || 0;
    });

    const chapterPerformance =
      Object.values(
        chapterMap
      ).map((item) => ({
        subject:
          item.subject,

        classLevel:
          item.classLevel,

        chapter:
          item.chapter,

        attempts:
          item.attempts,

        averageScore:
          item.attempts > 0
            ? Math.round(
                item.totalPercentage /
                item.attempts
              )
            : 0,

        accuracy:
          item.totalQuestions > 0
            ? Math.round(
                (
                  item.correctAnswers /
                  item.totalQuestions
                ) * 100
              )
            : 0
      }));

    // ============================================
    // RECENT TESTS
    // ============================================

    const recentTests =
      [...results]
        .reverse()
        .slice(0, 10)
        .map((result) => ({
          id:
            result._id,

          subject:
            result.subject ||
            'Unknown',

          exam:
            result.exam ||
            '',

          classLevel:
            result.classLevel ||
            '',

          chapter:
            result.chapter ||
            '',

          chapters:
            Array.isArray(
              result.chapters
            )
              ? result.chapters
              : [],

          testType:
            result.testType ||
            'standard',

          percentage:
            Number(
              result.percentage
            ) || 0,

          correctAnswers:
            Number(
              result.correctAnswers
            ) || 0,

          totalQuestions:
            Number(
              result.totalQuestions
            ) || 0,

          timeTaken:
            Number(
              result.timeTaken
            ) || 0,

          isPassed:result.isPassed,
          createdAt:
            result.createdAt
        }));

    // ============================================
    // RESPONSE
    // ============================================

    return res.status(200).json({
      success: true,

      data: {
        streak,
        summary: {
          testsCompleted,
          averageScore,
          accuracy,
          bestScore,
          totalQuestions,
          correct:
            totalCorrect,
          wrong:
            totalWrong,
          skipped:
            totalSkipped
        },

        performanceTrend,

        subjectPerformance,difficultyAnalysis,examPerformance,

        chapterPerformance,

        recentTests
      }
    });
  } catch (error) {
    console.error(
      'GET ANALYTICS ERROR:',
      error
    );

    return res.status(500).json({
      success: false,
      message:
        'Unable to load NAVTA TEST analytics.'
    });
  }
};

// ============================================================================
// REDEEM REWARD
// ============================================================================

// @desc    Redeem a store reward
// @route   POST /api/student/rewards/:rewardId/redeem
// @access  Private
exports.redeemReward = async(req,res)=>{
 try{
  if(!require('mongoose').isValidObjectId(req.params.rewardId))return res.status(400).json({message:'Choose a valid reward.'});
  const reward=await Reward.findOne({_id:req.params.rewardId,archivedAt:null}).lean();
  if(!reward)return res.status(404).json({message:'Reward item not found.'});
  if(!Number.isFinite(reward.costCoins)||reward.costCoins<0)return res.status(400).json({message:'This reward is unavailable. Contact your administrator.'});
  const push={rewardsRedeemed:{reward:reward._id,redeemedAt:new Date()}};
  if(reward.type==='badge')push.badges={name:reward.title,icon:reward.badgeImage,earnedAt:new Date()};
  const filter={user:req.user.id,coins:{$gte:reward.costCoins}};
  if(reward.costCoins===0||reward.type==='badge')filter['rewardsRedeemed.reward']={$ne:reward._id};
  const saved=await Student.findOneAndUpdate(filter,{$inc:{coins:-reward.costCoins},$push:push},{new:true,runValidators:true});
  if(!saved)return res.status(400).json({message:'Insufficient coins, or student profile unavailable.'});
  res.json({success:true,message:"Successfully redeemed '"+reward.title+"'!",coinsRemaining:saved.coins,badges:saved.badges});
 }catch(error){console.error('Reward redemption failed:',error.name);res.status(500).json({message:'The reward could not be redeemed. Please retry.'});}
};

// ============================================================================
// LEADERBOARD
// ============================================================================

// @desc    Get gamification leaderboard
// @route   GET /api/student/leaderboard
// @access  Private
exports.getLeaderboard = async (req, res) => {
  try {
    const studentFilter = req.portalTest
      ? { user: req.user._id, portalTestOwner: req.portalTest.ownerId }
      : { portalTestOwner: null };
    const students = await Student.find(studentFilter)
      .populate(
        'user',
        'name'
      )
      .sort({
        coins: -1,
        xp: -1
      })
      .limit(10);

    const parsedLeaderboard =
      students.map(
        (student, index) => ({
          rank: index + 1,

          userId:
            student.user?._id ||
            student.user ||
            null,

          name:
            student.user?.name ||
            'Unknown Student',

          coins:
            Number(student.coins) ||
            0,

          xp:
            Number(student.xp) ||
            0,

          level:
            Number(student.level) ||
            1,

          badgesCount:
            Array.isArray(
              student.badges
            )
              ? student.badges.length
              : 0
        })
      );

    return res.status(200).json({
      success: true,
      count:
        parsedLeaderboard.length,
      data:
        parsedLeaderboard
    });
  } catch (error) {
    console.error(
      'GET LEADERBOARD ERROR:',
      error
    );

    return res.status(500).json({
      success: false,
      message:
        'Unable to load leaderboard.'
    });
  }
};


// ============================================================================
// GET REWARDS
// ============================================================================

// @desc    Get all available store rewards
// @route   GET /api/student/rewards
// @access  Private
exports.getRewards = async (
  req,
  res
) => {
  try {
    const rewards =
      await Reward.find({ archivedAt: null });

    return res.status(200).json({
      success: true,

      count:
        rewards.length,

      data:
        rewards
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err.message
    });
  }
};
