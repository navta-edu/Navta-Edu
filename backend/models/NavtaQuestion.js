const mongoose = require("mongoose");

const navtaQuestionSchema = new mongoose.Schema(
  {
    // =====================================================
    // QUESTION CLASSIFICATION
    // =====================================================

    subject: {
      type: String,
      enum: require('../services/schoolSubjects').SUBJECTS,
      required: true,
    },

    exam: {
      type: String,
      enum: [
        "NEET",
        "JEE",
        "Boards",
      ],
      required: true,
    },

    classLevel: {
      type: String,
      enum: ["Class 6","Class 7","Class 8","Class 9","Class 10","Class 11","Class 12"],
      required: true,
    },

    chapter: {
      type: String,
      required: true,
      trim: true,
    },

    difficulty: {
      type: String,
      enum: [
        "Easy",
        "Medium",
        "Hard",
      ],
      required: true,
    },

    // =====================================================
    // QUESTION TYPE
    // =====================================================

    responseFormat: {
      type: String,
      enum: Object.keys(require('../services/navtaResponseFormats').formats),
      validate: { validator(value) {
        if (!value) return true;
        try { require('../services/navtaResponseFormats').validateResponseFormat(value, this.questionType); return true; }
        catch { return false; }
      }, message: 'Response format does not match the question type.' },
    },
    questionType: {
      type: String,
      enum: [
        "mcq",
        "short",
        "long",
      ],
      default: "mcq",
      required: true,
    },

    answerMode: {
      type: String,
      enum: ["single", "numeric", "multiple"],
      default: "single",
    },

    numericAnswer: {
      value: Number,
      tolerance: Number,
    },

    correctAnswers: {
      type: [Number],
      default: undefined,
    },

    caseParts: {type:[new mongoose.Schema({question:String,marks:Number,modelAnswer:String,keyPoints:[String],alternative:{type:new mongoose.Schema({question:String,modelAnswer:String,keyPoints:[String]},{_id:false}),default:undefined}},{_id:false})],default:undefined},
    caseStudy: {
      id: String,
      passage: String,
      order: Number,
      size: Number,
    },

    // =====================================================
    // QUESTION
    // =====================================================

    question: {
      type: String,
      required: true,
      trim: true,
    },

    // =====================================================
    // MATCH THE COLUMN / MATRIX MATCH
    // =====================================================
    //
    // The question still uses questionType = "mcq".
    // Readable List-I/List-II and Column-I/Column-II content is
    // stored as structured text/LaTeX instead of a screenshot.
    // =====================================================

    matchColumns: {
      leftTitle: {
        type: String,
        trim: true,
        default: "",
      },

      rightTitle: {
        type: String,
        trim: true,
        default: "",
      },

      left: {
        type: [
          {
            label: {
              type: String,
              trim: true,
              default: "",
            },
            text: {
              type: String,
              trim: true,
              default: "",
            },
          },
        ],
        default: [],
      },

      right: {
        type: [
          {
            label: {
              type: String,
              trim: true,
              default: "",
            },
            text: {
              type: String,
              trim: true,
              default: "",
            },
          },
        ],
        default: [],
      },
    },

    // =====================================================
    // QUESTION DIAGRAM / IMAGE
    // =====================================================
    //
    // Used for:
    // - Physics diagrams
    // - Circuit diagrams
    // - Graphs
    // - Maths geometry
    // - Chemistry structures
    // - Biology diagrams
    // - Any image attached to the original question
    //
    // The actual image should be stored outside MongoDB.
    // MongoDB stores only its URL/reference.
    // =====================================================

    questionImage: {
      url: {
        type: String,
        trim: true,
        default: "",
      },

      publicId: {
        type: String,
        trim: true,
        default: "",
      },

      altText: {
        type: String,
        trim: true,
        default: "",
      },

      sourcePage: {
        type: Number,
        min: 1,
        default: undefined,
      },

      width: {
        type: Number,
        min: 1,
        default: undefined,
      },

      height: {
        type: Number,
        min: 1,
        default: undefined,
      },
    },

    // =====================================================
    // ADMIN IMAGE CROP HISTORY / SOURCE
    // =====================================================
    //
    // originalAIQuestionImage stores the FIRST automatic AI crop.
    // It is preserved when an admin crops the current AI image,
    // allowing "Reset to AI Crop" later.
    //
    // imageCropSource tells NAVTA which image is currently active:
    // - "ai"             = original automatic AI crop
    // - "admin-ai-crop"  = admin cropped the existing AI image
    // - "admin-original-page" = reserved for future original-page crop
    // - "admin-pdf-crop"       = admin manually cropped a question from a PDF
    //
    // adminImageCrop stores the most recent normalized 0..1 crop box
    // used by the admin on the AI-cropped image.
    // =====================================================

    originalAIQuestionImage: {
      url: {
        type: String,
        trim: true,
        default: "",
      },

      publicId: {
        type: String,
        trim: true,
        default: "",
      },

      altText: {
        type: String,
        trim: true,
        default: "",
      },

      sourcePage: {
        type: Number,
        min: 1,
        default: undefined,
      },

      width: {
        type: Number,
        min: 1,
        default: undefined,
      },

      height: {
        type: Number,
        min: 1,
        default: undefined,
      },
    },

    imageCropSource: {
      type: String,
      enum: [
        "ai",
        "admin-ai-crop",
        "admin-original-page",
        "admin-pdf-crop",
      ],
      default: "ai",
    },

    adminImageCrop: {
      x: {
        type: Number,
        min: 0,
        max: 1,
        default: undefined,
      },

      y: {
        type: Number,
        min: 0,
        max: 1,
        default: undefined,
      },

      width: {
        type: Number,
        min: 0,
        max: 1,
        default: undefined,
      },

      height: {
        type: Number,
        min: 0,
        max: 1,
        default: undefined,
      },
    },

    // =====================================================
    // MULTIPLE QUESTION IMAGES
    // =====================================================
    //
    // Some questions can contain:
    // - More than one diagram
    // - A graph + table
    // - Multiple figures
    //
    // questionImage remains the main image.
    // questionImages allows extra images.
    // =====================================================

    questionImages: {
      type: [
        {
          url: {
            type: String,
            trim: true,
            required: true,
          },

          publicId: {
            type: String,
            trim: true,
            default: "",
          },

          altText: {
            type: String,
            trim: true,
            default: "",
          },

          sourcePage: {
            type: Number,
            min: 1,
            default: undefined,
          },

          width: {
            type: Number,
            min: 1,
            default: undefined,
          },

          height: {
            type: Number,
            min: 1,
            default: undefined,
          },
        },
      ],

      default: [],
    },

    // =====================================================
    // SOURCE DOCUMENT INFORMATION
    // =====================================================
    //
    // Helps NAVTA AI remember where the question came from.
    // Useful for debugging and re-processing imported papers.
    // =====================================================

    sourceDocument: {
      bookImport: mongoose.Schema.Types.ObjectId,
      paperImport: { type: mongoose.Schema.Types.ObjectId, ref: 'PYQ', immutable: true },
      paperQuestion: { type: mongoose.Schema.Types.ObjectId, immutable: true },
      paperKind: { type: String, enum: ['unclassified', 'pyq', 'sample', 'practice'] },
      paperTitle: String,
      examAuthority: String,
      year: Number,
      solutionUnit: Number,
      fileName: {
        type: String,
        trim: true,
        default: "",
      },

      fileType: {
        type: String,
        enum: [
          "",
          "pdf",
          "docx",
          "txt",
        ],
        default: "",
      },

      pageNumber: {
        type: Number,
        min: 1,
        default: undefined,
      },

      importedByAI: {
        type: Boolean,
        default: false,
      },
    },

    // =====================================================
    // MCQ ONLY
    // =====================================================

    options: {
      type: [String],

      default: [],

      validate: {
        validator: function (value) {
          if (this.questionType !== "mcq" || this.answerMode === "numeric") {
            return true;
          }

          return (
            Array.isArray(value) &&
            value.length === (this.responseFormat==='true-false-objective'?2:4) &&
            value.every(
              (option) =>
                typeof option === "string" &&
                option.trim().length > 0
            )
          );
        },

        message:
          "MCQ questions must have exactly 4 valid options.",
      },
    },

    correctAnswer: {
      type: Number,

      min: 0,
      max: 3,

      required: function () {
        return this.questionType === "mcq" && this.answerMode === "single" &&
          !(this.workflowStatus === "draft" && (this.sourceDocument?.bookImport || this.sourceDocument?.paperImport));
      },

      default: undefined,
    },

    // =====================================================
    // SHORT / LONG ANSWER
    // =====================================================

    modelAnswer: {
      type: String,

      trim: true,

      required: function () {
        return this.workflowStatus !== "draft" &&
          (this.questionType === "short" || this.questionType === "long");
      },

      default: "",
    },

    keyPoints: {
      type: [String],

      default: [],

      validate: {
        validator: function (value) {
          if (this.questionType === "mcq" || this.workflowStatus === "draft") {
            return true;
          }

          return (
            Array.isArray(value) &&
            value.length > 0
          );
        },

        message:
          "Short and Long Answer questions must contain at least one key point.",
      },
    },

    // Existing MCQs use the exam policy, even where older imports stored 1.
    customMarks: { type: Boolean, default: false },
    maxMarks: {
      type: Number,

      min: 1,

      required: function () {
        return (
          this.questionType === "short" ||
          this.questionType === "long"
        );
      },

      default: function () {
        if (this.questionType === "mcq") {
          return 1;
        }

        return undefined;
      },
    },

    evaluationInstructions: {
      type: String,
      trim: true,
      default: "",
    },

    // =====================================================
    // EXPLANATION / FEEDBACK
    // =====================================================

    explanation: {
      type: String,
      trim: true,
      default: "",
    },

    // =====================================================
    // STATUS
    // =====================================================

    isActive: {
      type: Boolean,
      default: true,
    },

    workflowStatus: {
      type: String,
      enum: ["draft", "review", "published", "archived"],
    },

    imageContentHash: {
      type: String,
      select: false,
    },
  },

  {
    timestamps: true,
  }
);

// =====================================================
// VALIDATION BEFORE SAVE
// =====================================================

navtaQuestionSchema.pre(
  "validate",
  function (next) {
    const school = require('../services/schoolSubjects');
    this.subject = school.normalizeSubject(this.subject) || this.subject;
    this.classLevel = school.normalizeClass(this.classLevel) || this.classLevel;
    if (!school.isPreparationSubject(this.subject, this.classLevel, this.exam)) return next(new Error('This subject and preparation are unavailable for the selected class.'));
      if (this.responseFormat === 'matching') {
        try { require('../services/navtaMatching').matchingFields(this, this.questionType); }
        catch (error) { return next(error); }
      }
      if (this.customMarks && (!Number.isFinite(this.maxMarks) || this.maxMarks < 1)) {
        return next(new Error('Enter maximum marks of at least 1.'));
      }
    try{if(this.responseFormat==='true-false-objective'&&this.answerMode!=='single')throw Error('True / False objective questions use one correct choice.');if(this.caseParts?.length)Object.assign(this,require('../services/questionStructure').caseFields(this));if(this.responseFormat==='true-false-objective'&&this.questionType==='mcq'&&this.answerMode==='single'&&(!Number.isInteger(this.correctAnswer)||this.correctAnswer<0||this.correctAnswer>1))throw Error('True / False answer must be True or False.');}catch(e){return next(e);}
    // ---------------------------------------------
    // NEET AND JEE
    // Only MCQ questions are currently supported.
    // ---------------------------------------------

    if (
      (this.exam === "NEET" ||
        this.exam === "JEE") &&
      this.questionType !== "mcq"
    ) {
      return next(
        new Error(
          `${this.exam} questions must use MCQ question type.`
        )
      );
    }

    // ---------------------------------------------
    // CLEAN MAIN QUESTION IMAGE
    // ---------------------------------------------

    if (
      this.questionImage &&
      !this.questionImage.url
    ) {
      this.questionImage = {
        url: "",
        publicId: "",
        altText: "",
      };
    }

    // ---------------------------------------------
    // CLEAN ORIGINAL AI QUESTION IMAGE
    // ---------------------------------------------

    if (
      this.originalAIQuestionImage &&
      !this.originalAIQuestionImage.url
    ) {
      this.originalAIQuestionImage = {
        url: "",
        publicId: "",
        altText: "",
      };
    }

    // ---------------------------------------------
    // VALIDATE ADMIN CROP BOX
    // ---------------------------------------------

    if (
      this.adminImageCrop &&
      (
        this.adminImageCrop.x !== undefined ||
        this.adminImageCrop.y !== undefined ||
        this.adminImageCrop.width !== undefined ||
        this.adminImageCrop.height !== undefined
      )
    ) {
      const x =
        Number(this.adminImageCrop.x);

      const y =
        Number(this.adminImageCrop.y);

      const width =
        Number(this.adminImageCrop.width);

      const height =
        Number(this.adminImageCrop.height);

      const validCrop =
        Number.isFinite(x) &&
        Number.isFinite(y) &&
        Number.isFinite(width) &&
        Number.isFinite(height) &&
        x >= 0 &&
        y >= 0 &&
        width > 0 &&
        height > 0 &&
        x <= 1 &&
        y <= 1 &&
        x + width <= 1.0001 &&
        y + height <= 1.0001;

      if (!validCrop) {
        return next(
          new Error(
            "Admin image crop must be a valid normalized 0..1 crop area."
          )
        );
      }
    }

    // ---------------------------------------------
    // CLEAN EXTRA QUESTION IMAGES
    // ---------------------------------------------

    if (
      Array.isArray(this.questionImages)
    ) {
      this.questionImages =
        this.questionImages.filter(
          (image) =>
            image &&
            typeof image.url === "string" &&
            image.url.trim()
        );
    }

    // ---------------------------------------------
    // MCQ
    // ---------------------------------------------

    if (this.questionType === "mcq") {
      this.modelAnswer = "";
      this.keyPoints = [];
      this.evaluationInstructions = "";

      if (this.answerMode === "numeric") {
        const { value, tolerance } = this.numericAnswer ?? {};
        if (!Number.isFinite(value) || !Number.isFinite(tolerance) || tolerance < 0) {
          return next(new Error("Enter a finite numerical answer and a nonnegative tolerance."));
        }
        this.options = [];
      }

      if (this.answerMode === "multiple") {
        const answers = this.correctAnswers ?? [];
        if (answers.length < 2 || answers.length > 4 ||
            new Set(answers).size !== answers.length ||
            answers.some((answer) => !Number.isInteger(answer) || answer < 0 || answer > 3)) {
          return next(new Error("Select at least two distinct correct choices."));
        }
      }

      if (this.answerMode === "single" && !Number.isInteger(this.correctAnswer) &&
          !(this.workflowStatus === "draft" && (this.sourceDocument?.bookImport || this.sourceDocument?.paperImport))) {
        return next(new Error("MCQ questions require a correct answer."));
      }
    }

    // ---------------------------------------------
    // SHORT / LONG
    // ---------------------------------------------

    if (
      this.questionType === "short" ||
      this.questionType === "long"
    ) {
      if (this.exam !== "Boards") {
        return next(
          new Error(
            "Short Answer and Long Answer questions are only available for Boards."
          )
        );
      }

      this.options = [];
      this.correctAnswer = undefined;
      this.answerMode = "single";

      if (this.workflowStatus !== "draft" && !this.modelAnswer?.trim()) {
        return next(
          new Error(
            "A model answer is required for written questions."
          )
        );
      }

      if (this.workflowStatus !== "draft" && !this.keyPoints?.length) {
        return next(
          new Error(
            "At least one key point is required for written questions."
          )
        );
      }
    }

    if (this.answerMode !== "single") this.correctAnswer = undefined;
    if (this.answerMode !== "numeric") this.numericAnswer = undefined;
    if (this.answerMode !== "multiple") this.correctAnswers = undefined;

    const { id, passage, order, size } = this.caseStudy ?? {};
    if (id && (!passage?.trim() || !Number.isInteger(size) || size < 2 ||
               !Number.isInteger(order) || order < 0 || order >= size)) {
      return next(new Error("Invalid case study question position."));
    }

    next();
  }
);

// =====================================================
// INDEXES
// =====================================================

navtaQuestionSchema.index({
  subject: 1,
  exam: 1,
  classLevel: 1,
  chapter: 1,
  difficulty: 1,
  questionType: 1,
  isActive: 1,
});

navtaQuestionSchema.index({
  "sourceDocument.importedByAI": 1,
  createdAt: -1,
});

navtaQuestionSchema.index({ workflowStatus: 1, createdAt: -1 });
navtaQuestionSchema.index({ "sourceDocument.bookImport": 1 }, { sparse: true });
navtaQuestionSchema.index({ institution: 1, 'sourceDocument.paperImport': 1, 'sourceDocument.paperQuestion': 1 }, {
  unique: true, partialFilterExpression: { 'sourceDocument.paperImport': { $type: 'objectId' }, 'sourceDocument.paperQuestion': { $type: 'objectId' } },
});
navtaQuestionSchema.index({ imageContentHash: 1 }, { sparse: true });
navtaQuestionSchema.add({
  deduplicationHash: { type: String, select: false },
  duplicateOf: { type: mongoose.Schema.Types.ObjectId, ref: 'NavtaQuestion', default: null },
  duplicateCleanup: { type: mongoose.Schema.Types.ObjectId, default: null },
  duplicateSources: { type: [mongoose.Schema.Types.Mixed], default: undefined, select: false },
});
// Legacy questions have no hash and therefore cannot make this index fail.
navtaQuestionSchema.index({ institution: 1, deduplicationHash: 1 }, {
  unique: true, partialFilterExpression: { deduplicationHash: { $type: 'string' } },
});
navtaQuestionSchema.pre('validate', function () {
  const { duplicateHash } = require('../services/questionDuplicateKey');
  if (!this.isNew && (this.isModified('questionImage') || this.isModified('questionImages')) && !this.isModified('imageContentHash')) {
    this.imageContentHash = undefined;
    this.markModified('imageContentHash');
  }
  this.deduplicationHash = this.workflowStatus === 'archived' || this.duplicateOf ? undefined : duplicateHash(this) || undefined;
});
navtaQuestionSchema.pre(['findOneAndUpdate', 'updateOne', 'updateMany'], function () {
  const update = this.getUpdate();
  if (!update || Array.isArray(update)) return;
  const contentFields = ['subject', 'exam', 'classLevel', 'chapter', 'questionType', 'responseFormat', 'answerMode', 'question', 'customMarks',
    'options', 'correctAnswer', 'correctAnswers', 'numericAnswer', 'maxMarks', 'modelAnswer', 'keyPoints', 'evaluationInstructions',
    'explanation', 'matchColumns', 'questionImage', 'questionImages', 'imageContentHash', 'hasVisual', 'visualType', 'caseParts', 'caseStudy'];
  const paths = [...Object.keys(update.$set || {}), ...Object.keys(update.$unset || {})];
  if (paths.some(key => ['questionImage', 'questionImages'].some(field => key === field || key.startsWith(field + '.'))) && !Object.hasOwn(update.$set || {}, 'imageContentHash')) {
    update.$unset = { ...update.$unset, imageContentHash: 1 };
  }
  if (Object.hasOwn(this, '_navtaValidatedDuplicateHash')) {
    if (this._navtaValidatedDuplicateHash) {
      update.$set = { ...update.$set, deduplicationHash: this._navtaValidatedDuplicateHash };
      if (update.$unset) delete update.$unset.deduplicationHash;
    } else {
      if (update.$set) delete update.$set.deduplicationHash;
      update.$unset = { ...update.$unset, deduplicationHash: 1 };
    }
    this.setUpdate(update);
    return;
  }
  if (update.$set?.workflowStatus === 'archived' || paths.some(key => contentFields.some(field => key === field || key.startsWith(field + '.')))) {
    // Query/bulk image edits cannot safely retain a hash for the previous content.
    // The next create still checks the full legacy record before adding a copy.
    if (update.$set) delete update.$set.deduplicationHash;
    update.$unset = { ...update.$unset, deduplicationHash: 1 };
    this.setUpdate(update);
  }
});

// =====================================================
// EXPORT
// =====================================================

navtaQuestionSchema.plugin(require('../services/institutionAccess').tenantPlugin, { shared: true });

module.exports =
  mongoose.models.NavtaQuestion ||
  mongoose.model(
    "NavtaQuestion",
    navtaQuestionSchema
  );
