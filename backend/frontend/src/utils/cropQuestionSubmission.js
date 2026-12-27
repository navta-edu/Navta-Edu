import { validMatchColumns } from "./matchingColumns.js";

export const cropDefaultMarks = { mcq: "1", matching: "1", short: "3", long: "5" };
const letters = ["A", "B", "C", "D"];

export function appendCropAnswer(form, type, details, correctAnswer) {
  const maxMarks = Number(details.maxMarks || cropDefaultMarks[type]);
  if (!Number.isFinite(maxMarks) || maxMarks < 1) throw new Error("Maximum marks must be at least 1.");
  const written = type === "short" || type === "long";
  form.append("questionType", written ? type : "mcq");
  form.append("maxMarks", String(maxMarks));
  form.append("explanation", details.explanation.trim());
  if (written) {
    const points = details.keyPoints.split("\n").map(point => point.trim()).filter(Boolean);
    if (!details.question.trim()) throw new Error("Enter the question text for written grading.");
    if (!details.modelAnswer.trim()) throw new Error("Enter the model answer.");
    if (!points.length) throw new Error("Enter at least one key point.");
    form.append("question", details.question.trim());
    form.append("modelAnswer", details.modelAnswer.trim());
    form.append("evaluationInstructions", details.evaluationInstructions.trim());
    for (const point of points) form.append("keyPoints", point);
    return;
  }
  if (!/^[0-3]$/.test(correctAnswer)) throw new Error("Select the correct answer A, B, C or D.");
  form.append("correctAnswer", correctAnswer);
  form.append("customMarks", details.maxMarks === "" ? "false" : "true");
  let options = letters;
  if (type === "matching") {
    if (!validMatchColumns(details.matchColumns)) {
      throw new Error("Complete both columns with 2 to 10 entries and unique labels.");
    }
    const entered = details.options.map(option => option.trim());
    if (entered.some(Boolean)) {
      if (entered.some(option => !option) || new Set(entered).size !== 4) {
        throw new Error("Enter four different answer choices or leave all four blank to use the printed choices.");
      }
      options = entered;
    }
    form.append("responseFormat", "matching");
    form.append("question", details.question.trim() || "Match the following.");
    form.append("matchColumns", JSON.stringify(details.matchColumns));
  }
  letters.forEach((letter, index) => form.append("option" + letter, options[index]));
}
