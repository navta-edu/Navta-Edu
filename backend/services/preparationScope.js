const SENIOR_CLASSES = Object.freeze(["Class 11", "Class 12"]);
const COMBINED_SENIOR_CLASS = "Class 11 + Class 12";
const STUDENT_CLASSES = Object.freeze(Array.from({ length: 7 }, (_, index) => `Class ${index + 6}`));

const isEntrancePreparation = (exam) => /^(neet|jee(?: mains?| advanced)?)$/i.test(String(exam || "").trim());

function preparationClassLevels(exam, classLevel, combineEntrance = false) {
  if (isEntrancePreparation(exam) && (combineEntrance || classLevel === COMBINED_SENIOR_CLASS)) {
    return [...SENIOR_CLASSES];
  }
  return classLevel ? [classLevel] : [];
}

function preparationClassFilter(exam, classLevel, combineEntrance = false) {
  const classes = preparationClassLevels(exam, classLevel, combineEntrance);
  return classes.length > 1 ? { $in: classes } : classes[0];
}

function validStudentPreparationClass(exam, classLevel) {
  return STUDENT_CLASSES.includes(classLevel) || (isEntrancePreparation(exam) && classLevel === COMBINED_SENIOR_CLASS);
}

module.exports = { SENIOR_CLASSES, COMBINED_SENIOR_CLASS, isEntrancePreparation, preparationClassLevels, preparationClassFilter, validStudentPreparationClass };
