const mongoose = require("mongoose");

const writtenGradeSchema = new mongoose.Schema(
  {
    questionId: { type: String, required: true },
    answerDigest: { type: String, required: true },
    evaluation: { type: mongoose.Schema.Types.Mixed, required: true },
  },
  { _id: false }
);

const navtaTestAttemptSchema = new mongoose.Schema(
  {
    securityVersion:{type:Number,default:1},
    user: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    mode: { type: String, enum: ["standard", "boss", "revenge"], required: true },
    setup: { type: mongoose.Schema.Types.Mixed, required: true },
    scoringPolicy: { type: mongoose.Schema.Types.Mixed, required: true },
    questions: { type: [mongoose.Schema.Types.Mixed], required: true },
    objectiveAnswers:{type:[new mongoose.Schema({questionId:String,response:mongoose.Schema.Types.Mixed},{_id:false})],default:[]},
    writtenGrades: { type: [writtenGradeSchema], default: [] },
    expiresAt: { type: Date, required: true, expires: 0 },
  },
  { timestamps: true }
);

navtaTestAttemptSchema.plugin(require('../services/institutionAccess').tenantPlugin, { shared: false });

module.exports = mongoose.model("NavtaTestAttempt", navtaTestAttemptSchema);
