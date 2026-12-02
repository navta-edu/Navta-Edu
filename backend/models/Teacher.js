const mongoose = require('mongoose');

const TeacherSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.ObjectId,
    ref: 'User',
    required: true
  },
  portalTestOwner: {
    type: mongoose.Schema.ObjectId,
    ref: 'User',
    default: null,
    select: false
  },
  qualification: {
    type: String,
    required: [true, 'Please add qualifications']
  },
  subjects: [
    {
      type: String
    }
  ],
  bio: {
    type: String,
    maxlength: [500, 'Bio cannot be more than 500 characters']
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

TeacherSchema.plugin(require('../services/institutionAccess').tenantPlugin, { shared: false });

module.exports = mongoose.model('Teacher', TeacherSchema);
