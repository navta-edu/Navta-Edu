const mongoose = require('mongoose');

const PYQSchema = new mongoose.Schema({
  paperKind:{type:String,enum:['unclassified','pyq','sample','practice'],default:'unclassified'},
  examAuthority:{type:String,enum:['','CBSE','NEET','JEE Main','JEE Advanced'],default:''},
  classLevel:{type:String,enum:['',require('../services/preparationScope').COMBINED_SENIOR_CLASS,...require('../config/classLevels.json')],default:''},
  paperScope:{type:String,enum:['subject','full'],default:'subject'},
  section: {type:String,default:''},
  privateFile: {name:String,size:Number,data:{type:Buffer,select:false}},
  subject: {
    type: mongoose.Schema.ObjectId,
    ref: 'Subject',
    required: function () { return this.paperScope !== 'full'; }
  },
  chapter: {
    type: mongoose.Schema.ObjectId,
    ref: 'Chapter'
  },
  year: {
    type: Number,
    required: [true, 'Please add the examination year']
  },
  examName: {
    type: String,
    required: [true, 'Please add the exam board or name (e.g. CBSE, JEE)']
  },
  title: {
    type: String,
    required: true
  },
  pdfUrl: {
    type: String
  },
  scanJob: {
    type: mongoose.Schema.ObjectId,
    ref: 'NavtaAIImportJob',
    index: { unique: true, sparse: true }
  },
  questionCount: { type: Number, min: 0, default: 0 },
  importJobs: {
    type: [mongoose.Schema.ObjectId],
    default: undefined,
    index: { unique: true, sparse: true }
  },
  questions: {
    type: [{
      subject: { type: String, default: '' },
      classLevel: { type: String, default: '' },
      chapter: { type: String, default: '' },
      difficulty: { type: String, enum: ['Easy', 'Medium', 'Hard'], default: 'Medium' },
      responseFormat:String,caseParts:{type:[mongoose.Schema.Types.Mixed],default:undefined},matchColumns:mongoose.Schema.Types.Mixed,answerMode:{type:String,default:'single'},
      question: { type: String, required: true, trim: true },
      questionType: { type: String, enum: ['mcq', 'short', 'long'], required: true },
      options: { type: [String], default: [] },
      correctAnswer: { type: Number, min: 0, max: 3 },
      modelAnswer: { type: String, default: '' },
      explanation: { type: String, default: '' },
      keyPoints: { type: [String], default: [] },
      evaluationInstructions: { type: String, default: '' },
      maxMarks: { type: Number, min: 0.01, required: true },
      customMarks: { type: Boolean, default: false },
      sourcePage: Number,
      questionImages: { type: [{
        url: String, altText: String, width: Number, height: Number
      }], default: [] }
    }],
    default: undefined,
    select: false
  },
  uploadedBy: {
    type: mongoose.Schema.ObjectId,
    ref: 'User',
    required: true
  },
  archivedAt: {
    type: Date,
    default: null
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

PYQSchema.plugin(require('../services/institutionAccess').tenantPlugin, { shared: true });

// Read catalogue pages in index order. A blocking sort can buffer the entire
// stored PDF per row even when the response only includes file metadata.
PYQSchema.index({ createdAt: -1, _id: -1 });
PYQSchema.index({ year: -1, createdAt: -1 });

module.exports = mongoose.model('PYQ', PYQSchema);
