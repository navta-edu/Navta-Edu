const express = require('express');

const {
  submitTest,
  getResults,
  getResultDetail,
  getAnalytics,
  redeemReward,
  getLeaderboard,
  getRewards
} = require('../controllers/studentController');

const {
  protect,
  authorizeRoles
} = require('../middleware/auth');

const router = express.Router();

// Apply protect middleware to all routes
router.use(protect);

router.post('/tests/:testId/start',require('../middleware/auth').authorizeLearner,require('../services/requestLimits').limit({scope:'quiz-start',max:60}),require('../services/quizAttempts').startHandler);

router.post(
  '/tests/:testId/submit',
  require('../middleware/auth').authorizeLearner,
  require('../services/quizAttempts').submitHandler
);

router.get(
  '/results',
  getResults
);

router.get(
  '/results/:resultId',
  getResultDetail
);

router.get(
  '/analytics',
  require('../middleware/auth').authorizeLearner,
  getAnalytics
);

router.get(
  '/rewards',
  require('../middleware/auth').authorizeLearner,
  getRewards
);

router.post(
  '/rewards/:rewardId/redeem',
  require('../middleware/auth').authorizeLearner,
  redeemReward
);

router.get(
  '/leaderboard',
  require('../middleware/auth').authorizeLearner,
  getLeaderboard
);

module.exports = router;
