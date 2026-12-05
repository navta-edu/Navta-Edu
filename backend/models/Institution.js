const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  scheduleRevision:{type:Number,default:0},
  featurePolicy: {
    faculty: { type: [String], default: () => require('../services/institutionFeatures').defaults('faculty') },
    student: { type: [String], default: () => require('../services/institutionFeatures').defaults('student') },
  },
  code: { type: String, uppercase: true, trim: true, required: true, unique: true, maxlength: 32 },
  name: { type: String, required: true, trim: true, maxlength: 160 },
  city: { type: String, default: '', maxlength: 120 },
  address: { type: String, default: '', maxlength: 500 },
  contactEmail: { type: String, default: '', maxlength: 254 },
  phone: { type: String, default: '', maxlength: 40 },
  status: { type: String, enum: ['active', 'suspended'], default: 'active' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });
module.exports = mongoose.model('Institution', schema);
