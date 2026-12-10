// Only hide PDF layers explicitly identified as watermarks. Other optional
// content can contain the actual question, diagram or answer choices.
const getQuestionImageLayers = async (pdf) => {
  if (typeof pdf?.getOptionalContentConfig !== "function") return null;

  let config;
  try {
    config = await pdf.getOptionalContentConfig({ intent: "display" });
  } catch {
    // A broken layer dictionary must not prevent importing the questions.
    return null;
  }
  if (!config || typeof config.setVisibility !== "function") return null;
  const groups = typeof config[Symbol.iterator] === "function"
    ? config
    : Object.entries(config.getGroups?.() ?? {});

  for (const [id, group] of groups) {
    if (typeof group?.name !== "string") continue;
    if (/\bwater\s*marks?\b/i.test(group.name.replace(/[_-]/g, " "))) {
      config.setVisibility(id, false, false);
    }
  }

  return config;
};

module.exports = { getQuestionImageLayers };
