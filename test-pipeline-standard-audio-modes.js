import assert from "node:assert/strict";
import path from "node:path";

import { Pipeline } from "./src/pipeline/pipeline.js";
import { OutputPathService } from "./src/services/OutputPathService.js";
import { FileSystem } from "./src/utils/FileSystem.js";
import { config } from "./src/config/config.js";
import { languages } from "./src/config/languages.js";

const originalContent = config.video.content;
const originalGetVideoPath = OutputPathService.getVideoPath;

const testOutputPath = path.resolve(
  "output",
  "temp",
  "test-pipeline-standard-audio-modes.mp4",
);

const testWord = {
  en: "PipelineAudioModeTest",
  uk: "Тест аудіорежимів",
  pl: "Test trybów audio",
  fr: "Test des modes audio",
  de: "Audiomodus-Test",
  es: "Prueba de modos de audio",
};

try {
  await FileSystem.remove(testOutputPath);

  OutputPathService.getVideoPath = () => testOutputPath;

  console.log("");
  console.log("================================");
  console.log("Standard audio modes test");
  console.log("================================");

  for (const mode of ["default", "simple"]) {
    config.video.content = mode;

    let imageTaskCalls = 0;
    let videoTaskCalls = 0;

    const audioTaskCalls = [];
    let videoTaskData;

    // Не запускаємо конструктори зовнішніх сервісів.
    const pipeline = Object.create(Pipeline.prototype);

    pipeline.concurrency = 4;
    pipeline.force = false;
    pipeline.publishingOutputDirectory = "output/test-publishing/audio-modes";

    pipeline.processImageTask = async () => {
      imageTaskCalls++;
      return "skipped";
    };

    pipeline.processTask = async (task) => {
      audioTaskCalls.push(task);
      return "generated";
    };

    pipeline.processVideoTask = async (task) => {
      videoTaskCalls++;
      videoTaskData = task;
      return "blocked";
    };

    console.log("");
    console.log(`▶ Testing mode: ${mode}`);

    await pipeline.run([testWord]);

    // Зображення має оброблятися.
    assert.equal(imageTaskCalls, 1, `${mode}: expected 1 image task`);

    // Звичайне аудіо має генеруватися для всіх мов.
    assert.equal(
      audioTaskCalls.length,
      languages.length,
      `${mode}: incorrect number of audio tasks`,
    );

    // Перевіряємо порядок і наявність мов.
    assert.deepEqual(
      audioTaskCalls.map((task) => task.language.code),
      languages.map((language) => language.code),
      `${mode}: incorrect audio languages`,
    );

    // Переконуємося, що результат аудіо передано відеоетапу.
    assert.ok(videoTaskData, `${mode}: video task was not called`);

    assert.equal(
      videoTaskData.audioResults.length,
      languages.length,
      `${mode}: incorrect audio results count`,
    );

    assert.ok(
      videoTaskData.audioResults.every((status) => status === "generated"),
      `${mode}: some audio tasks were not generated`,
    );

    assert.equal(videoTaskCalls, 1, `${mode}: expected 1 video task`);

    console.log(`✅ ${mode}: audio tasks = ${audioTaskCalls.length}`);
    console.log(`✅ ${mode}: video task = ${videoTaskCalls}`);
  }

  console.log("");
  console.log("================================");
  console.log("✅ Standard audio modes test passed");
  console.log("================================");
} finally {
  config.video.content = originalContent;
  OutputPathService.getVideoPath = originalGetVideoPath;

  await FileSystem.remove(testOutputPath);
}
