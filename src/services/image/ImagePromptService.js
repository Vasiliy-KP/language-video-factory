const MAX_PROMPT_LENGTH = 1800;
const MAX_DESCRIPTION_LENGTH = 600;

const CATEGORY_PROFILES = new Map([
  ["transport", "object"],
  ["food", "food"],
  ["human", "portrait"],
  ["body", "portrait"],
  ["head & face", "portrait"],
  ["eyes", "bodyDetail"],
  ["ears", "bodyDetail"],
  ["nose & mouth", "bodyDetail"],
  ["skin & hair", "macro"],
  ["arms & hands", "bodyDetail"],
  ["upper torso", "clothedBody"],
  ["neck & throat", "clothedBody"],
  ["legs & feet", "bodyDetail"],
  ["internal organs", "organ"],
  ["skeleton & bones", "anatomy"],
  ["muscles", "anatomy"],
  ["circulatory system", "microscopic"],
]);

// Specific semantic rules are used only when an exact category profile is absent.
// General terms such as "medical" deliberately do not imply internal organs.
const CATEGORY_RULES = [
  {
    pattern:
      /\b(food|foods|cuisine|meal|meals|drink|drinks|beverage|beverages)\b/i,
    type: "food",
  },
  {
    pattern:
      /\b(animal|animals|pet|pets|wildlife|bird|birds|fish|insect|insects)\b/i,
    type: "animal",
  },
  {
    pattern:
      /\b(plant|plants|flower|flowers|tree|trees|garden|nature|landscape|weather)\b/i,
    type: "nature",
  },
  {
    pattern: /\b(space|astronomy|planet|planets|universe|cosmos)\b/i,
    type: "space",
  },
  {
    pattern: /\b(blood|circulatory|microscopic|cells|cell)\b/i,
    type: "microscopic",
  },
  {
    pattern:
      /\b(internal organs?|organs?|viscera|digestive system|respiratory system|nervous system|urinary system)\b/i,
    type: "organ",
  },
  {
    pattern: /\b(anatomy|anatomical|bone|bones|skeleton|muscle|muscles)\b/i,
    type: "anatomy",
  },
  {
    pattern:
      /\b(profession|professions|job|jobs|occupation|occupations|people|person|human|emotions|emotion)\b/i,
    type: "portrait",
  },
  {
    pattern: /\b(sport|sports|exercise|fitness|workout|activity|activities)\b/i,
    type: "action",
  },
  {
    pattern:
      /\b(transport|transportation|vehicle|vehicles|technology|tool|tools|object|objects|household|furniture|electronics|equipment|device|devices|instrument|instruments|appliance|appliances|machine|machines|supplies)\b/i,
    type: "object",
  },
];

const PROFILE_PROMPTS = {
  object: ({ subject, description }) =>
    `Create premium studio product photography for an educational vocabulary image. Main subject: ${subject}. ${description} Show the complete object in a natural three-quarter view where practical, with realistic materials, accurate proportions and crisp detail.`,

  food: ({ subject, description }) =>
    `Create premium editorial food photography for an educational vocabulary image. Main subject: ${subject}. ${description} Make the food immediately recognizable and true to its natural color and texture. Respect the exact form described; do not cut, slice, bite or open the item unless the description explicitly asks for it.`,

  animal: ({ subject, description }) =>
    `Create a high-quality realistic nature photograph for an educational vocabulary image. Main subject: ${subject}. ${description} Show natural anatomy, believable proportions and recognizable features. Retain only a simple, quiet natural setting when it helps identify the subject.`,

  nature: ({ subject, description }) =>
    `Create a high-quality realistic nature photograph for an educational vocabulary image. Main subject: ${subject}. ${description} Preserve natural shapes, accurate colors and fine environmental detail. Keep the defining subject clearly recognizable.`,

  portrait: ({ subject, description }) =>
    `Create a premium realistic educational portrait photograph. Main subject: ${subject}. ${description} Use natural human proportions, a calm neutral presentation and simple everyday clothing where relevant.`,

  bodyDetail: ({ subject, description }) =>
    `Create a respectful, realistic educational close-up photograph. Main subject: ${subject}. ${description} Keep the feature in its natural position and include enough nearby context to make it immediately recognizable.`,

  clothedBody: ({ subject, description }) =>
    `Create a respectful educational photograph of an adult person wearing simple opaque everyday clothing. Main subject: ${subject}. ${description} Frame the relevant area clearly while preserving natural body proportions and useful surrounding context.`,

  macro: ({ subject, description }) =>
    `Create a premium macro photograph for an educational vocabulary image. Main subject: ${subject}. ${description} Reveal fine natural surface detail and realistic texture with crisp focus on the defining feature.`,

  organ: ({ subject, description }) =>
    `Create a clean, non-graphic educational 3D anatomical visualization. Main subject: ${subject}. ${description} Show one clearly recognizable structure in a three-quarter view with accurate overall form, natural scientific colors and fine surface detail.`,

  anatomy: ({ subject, description }) =>
    `Create a premium educational 3D anatomical model. Main subject: ${subject}. ${description} Show the complete structure with accurate proportions and clearly defined shape and texture.`,

  microscopic: ({ subject, description }) =>
    `Create a scientific educational microscopic visualization. Main subject: ${subject}. ${description} Show recognizable microscopic forms with realistic scientific colors, clear detail and a sense of depth.`,

  space: ({ subject, description }) =>
    `Create a scientifically informed, realistic space visualization for an educational vocabulary image. Main subject: ${subject}. ${description} Use accurate recognizable forms, deep natural space colors and a clear focal point.`,

  action: ({ subject, description }) =>
    `Create a realistic educational lifestyle photograph. Main subject: ${subject}. ${description} Show the activity naturally and clearly, with believable human proportions and only the context needed to understand the action.`,

  general: ({ subject, description }) =>
    `Create a premium realistic educational image. Main subject: ${subject}. ${description} Choose the clearest, most natural visual representation for this subject, with realistic shapes, materials and a clear focal point.`,
};

// Shared visual identity. Context-specific environments are retained only when
// they are essential (for example, a habitat, landscape, sport or outer space).
const SHARED_STYLE_PROMPT =
  " Use a consistent Language Video Factory visual style: Square 1:1 composition; one main subject centered and visually dominant, filling about 80–88% of the frame where practical while keeping all defining features visible; a clean pale warm-gray or warm off-white background and a simple matching surface where appropriate; soft diffused directional studio lighting, balanced exposure, realistic fine detail, accurate natural colors and a subtle grounding shadow where appropriate. If the subject needs a recognizable environment, keep it simple, quiet and secondary to the main subject. No text, labels, arrows, numbers, logos, watermarks, borders or collage.";

const MINIMAL_PROFILE_HINTS = {
  object: "Show one complete recognizable object.",
  food: "Show one recognizable food item in its natural, clearly identifiable form.",
  animal: "Show one recognizable animal with natural proportions.",
  nature: "Show one recognizable natural subject.",
  portrait: "Show one adult person in a neutral pose.",
  bodyDetail:
    "Show one recognizable body feature in its natural, non-graphic context.",
  clothedBody: "Show one adult person wearing plain opaque everyday clothing.",
  macro: "Show one natural surface texture in a close-up.",
  organ: "Show one non-graphic educational model of an internal structure.",
  anatomy:
    "Show one complete anatomical structure as a neutral educational model.",
  microscopic: "Show a few recognizable microscopic forms.",
  space: "Show one recognizable astronomical subject in space.",
  action: "Show one clearly recognizable everyday activity.",
  general: "Show one clear and recognizable subject.",
};

const MINIMAL_WORD_HINTS = new Map([
  [
    "apple",
    "Show one whole, intact apple with its skin and stem visible; do not cut, slice, bite or open it.",
  ],
  [
    "toe",
    "Use a natural top-down photograph of a human foot with all five toes clearly visible and fully in frame. Keep the toes naturally aligned and distinct, with one toe slightly more prominent through focus and perspective.",
  ],
]);

function normalizeText(value, fieldName, maxLength) {
  if (typeof value !== "string" || !value.trim()) {
    throw new TypeError(
      `Word field "${fieldName}" must be a non-empty string.`,
    );
  }

  const normalized = value
    .normalize("NFKC")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (normalized.length > maxLength) {
    throw new RangeError(
      `Word field "${fieldName}" exceeds ${maxLength} characters.`,
    );
  }

  return normalized;
}

function normalizeCategory(category) {
  return typeof category === "string"
    ? category.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase()
    : "";
}

export class ImagePromptService {
  constructor({ maxPromptLength = MAX_PROMPT_LENGTH } = {}) {
    if (
      !Number.isInteger(maxPromptLength) ||
      maxPromptLength < 200 ||
      maxPromptLength > 2048
    ) {
      throw new RangeError(
        "maxPromptLength must be an integer between 200 and 2048.",
      );
    }

    this.maxPromptLength = maxPromptLength;
  }

  resolveVisualType(word) {
    const category = normalizeCategory(word?.category);

    if (CATEGORY_PROFILES.has(category)) {
      return CATEGORY_PROFILES.get(category);
    }

    for (const rule of CATEGORY_RULES) {
      if (rule.pattern.test(category)) {
        return rule.type;
      }
    }

    return "general";
  }

  build(word, { variant = "primary" } = {}) {
    const subject = normalizeText(word?.en, "en", 120);
    const description =
      variant === "minimal"
        ? ""
        : normalizeText(
            word?.imagePrompt,
            "imagePrompt",
            MAX_DESCRIPTION_LENGTH,
          );

    const visualType = this.resolveVisualType(word);

    let prompt;

    if (variant === "primary") {
      const createProfilePrompt =
        PROFILE_PROMPTS[visualType] ?? PROFILE_PROMPTS.general;
      prompt =
        createProfilePrompt({ subject, description }) + SHARED_STYLE_PROMPT;
    } else if (variant === "fallback") {
      prompt =
        `Create a clear, realistic educational image of ${subject}. ` +
        `${description} Use the most natural and easily recognizable presentation for the subject, one central focal point and realistic detail.` +
        SHARED_STYLE_PROMPT;
    } else if (variant === "minimal") {
      const visualHint =
        MINIMAL_PROFILE_HINTS[visualType] ?? MINIMAL_PROFILE_HINTS.general;
      const wordHint = MINIMAL_WORD_HINTS.get(subject.toLowerCase());

      prompt =
        `Create a realistic educational reference image of ${subject}. ` +
        `${wordHint ?? visualHint}` +
        SHARED_STYLE_PROMPT;
    } else {
      throw new TypeError(`Unsupported image prompt variant "${variant}".`);
    }

    if (prompt.length > this.maxPromptLength) {
      throw new RangeError(
        `Generated image prompt is ${prompt.length} characters; ` +
          `the configured maximum is ${this.maxPromptLength}.`,
      );
    }

    return prompt;
  }

  buildVariants(word) {
    return [
      this.build(word, { variant: "primary" }),
      this.build(word, { variant: "fallback" }),
      this.build(word, { variant: "minimal" }),
    ];
  }

  isModerationError(error) {
    const message = [
      error?.message,
      error?.code,
      error?.cause?.message,
      error?.cause?.code,
    ]
      .filter((value) => value !== undefined && value !== null)
      .join(" ")
      .toLowerCase();

    return (
      message.includes("8007") ||
      message.includes("nsfw") ||
      message.includes("prompt contains")
    );
  }
}

export const IMAGE_PROMPT_LIMITS = Object.freeze({
  maxPromptLength: MAX_PROMPT_LENGTH,
  maxDescriptionLength: MAX_DESCRIPTION_LENGTH,
});
