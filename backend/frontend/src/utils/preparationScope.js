export const SENIOR_CLASSES = Object.freeze(["Class 11", "Class 12"]);
export const COMBINED_SENIOR_CLASS = "Class 11 + Class 12";

export const isEntrancePreparation = (exam) => /^(neet|jee(?: mains?| advanced)?)$/i.test(String(exam || "").trim());

export function studentPreparationClass(exam, savedClass = "") {
  return isEntrancePreparation(exam) ? COMBINED_SENIOR_CLASS : savedClass;
}

export function preparationChapterNames(chapters, subject, classLevel) {
  const classes = classLevel === COMBINED_SENIOR_CLASS ? SENIOR_CLASSES : [classLevel];
  return [...new Set(classes.flatMap((name) => chapters[subject]?.[name] || []))];
}
