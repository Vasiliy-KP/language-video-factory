import { Pipeline } from "./src/pipeline/pipeline.js";
import { config } from "./src/config/config.js";

const originalContent = config.video.content;

// Створюємо тестовий об'єкт без ініціалізації зовнішніх сервісів.
const pipeline = Object.create(Pipeline.prototype);

pipeline.concurrency = 4;
pipeline.force = false;
pipeline.publishingOutputDirectory = "output/test-publishing/quiz-audio-skip";

const testWord = {
  en: "QuizAudioSkipTest",
  uk: "Тест пропуску аудіо",
  pl: "Test pomijania audio",
  fr: "Test de saut audio",
  de: "Audiotest überspringen",
  es: "Prueba de omisión de audio",
};

let imageTaskCalls = 0;
let standardAudioTaskCalls = 0;
let videoTaskCalls = 0;

try {
  config.video.content = "quiz";

  // Імітуємо успішне завершення етапу зображень.
  pipeline.processImageTask = async () => {
    imageTaskCalls++;
    return "skipped";
  };

  // Рахуємо виклики звичайної генерації аудіо.
  pipeline.processTask = async () => {
    standardAudioTaskCalls++;
    return "generated";
  };

  // Не запускаємо реальний рендеринг відео.
  pipeline.processVideoTask = async () => {
    videoTaskCalls++;
    return "blocked";
  };

  console.log("");
  console.log("================================");
  console.log("Quiz audio skip test");
  console.log("================================");

  await pipeline.run([testWord]);

  if (imageTaskCalls !== 1) {
    throw new Error(`Expected 1 image task, received ${imageTaskCalls}`);
  }

  if (standardAudioTaskCalls !== 0) {
    throw new Error(
      `Expected 0 standard audio tasks, received ${standardAudioTaskCalls}`,
    );
  }

  if (videoTaskCalls !== 1) {
    throw new Error(`Expected 1 video task, received ${videoTaskCalls}`);
  }

  console.log("");
  console.log("================================");
  console.log("✅ Quiz audio skip test passed");
  console.log("================================");

  console.log(`Image tasks: ${imageTaskCalls}`);
  console.log(`Standard audio tasks: ${standardAudioTaskCalls}`);
  console.log(`Video tasks: ${videoTaskCalls}`);
} finally {
  config.video.content = originalContent;
}
