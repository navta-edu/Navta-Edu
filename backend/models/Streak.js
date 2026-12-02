const mongoose = require('mongoose');

const StreakSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.ObjectId,
    ref: 'User',
    required: true,
    unique: true
  },
  currentStreak: {
    type: Number,
    default: 0
  },
  longestStreak: {
    type: Number,
    default: 0
  },
  lastActiveDate: {
    type: Date,
    default: Date.now
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

StreakSchema.plugin(require('../services/institutionAccess').tenantPlugin, { shared: false });

module.exports = mongoose.model('Streak', StreakSchema);
