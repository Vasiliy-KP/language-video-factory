import "dotenv/config";

import assert from "node:assert/strict";
import { access, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { Pipeline } from "./src/pipeline/pipeline.js";
import { OutputPathService } from "./src/services/OutputPathService.js";
import { PublishingMetadataService } from "./src/services/PublishingMetadataService.js";
import { PublishingMetadataWriter } from "./src/services/PublishingMetadataWriter.js";
import { PublishingPackageWriter } from "./src/services/PublishingPackageWriter.js";
import { PublishingReadinessService } from "./src/services/PublishingReadinessService.js";
import { languages } from "./src/config/languages.js";
import { config } from "./src/config/config.js";

const testRoot = path.resolve("output", "test-pipeline-asset-guards");
const imageRoot = path.join(testRoot, "images");
const audioRoot = path.join(testRoot, "audio");
const videoRoot = path.join(testRoot, "videos");

const originalConfig = {
  content: config.video.content,
  design: config.video.design,
};

const originalMethods = {
  getImagePath: OutputPathService.getImagePath,
  getAudioPath: OutputPathService.getAudioPath,
  getVideoPath: OutputPathService.getVideoPath,
  createMetadata: PublishingMetadataService.create,
  saveMetadata: PublishingMetadataWriter.save,
  savePackage: PublishingPackageWriter.save,
  checkReadiness: PublishingReadinessService.check,
};

const publishedWords = [];
const metadataWords = [];
const videoAttempts = [];

const slug = (value) =>
  String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");

const createWord = (name) => {
  const word = {
    en: name,
    category: "Pipeline test",
    imagePrompt: `Test image for ${name}`,
    level: "A1",
  };

  for (const language of languages) {
    if (language.field !== "en") {
      word[language.field] = `${name}-${language.code}`;
    }
  }

  return word;
};

const imageFailureWord = createWord("ImageFailure");
const audioFailureWord = createWord("AudioFailure");
const videoFailureWord = createWord("VideoFailure");
const healthyWord = createWord("Healthy");
const words = [
  imageFailureWord,
  audioFailureWord,
  videoFailureWord,
  healthyWord,
];

try {
  await rm(testRoot, { recursive: true, force: true });
  await mkdir(imageRoot, { recursive: true });
  await mkdir(audioRoot, { recursive: true });
  await mkdir(videoRoot, { recursive: true });

  config.video.content = "default";
  config.video.design = "default";

  OutputPathService.getImagePath = (wordSlug) =>
    path.join(imageRoot, `${slug(wordSlug)}.png`);

  OutputPathService.getAudioPath = (text, suffix) =>
    path.join(audioRoot, `${slug(suffix)}-${slug(text)}.mp3`);

  OutputPathService.getVideoPath = (word, content, design) =>
    path.join(videoRoot, `${slug(word)}-${content}-${design}.mp4`);

  PublishingMetadataService.create = (word) => {
    metadataWords.push(word.en);
    return { word: word.en };
  };

  PublishingMetadataWriter.save = async (metadata) =>
    path.join(testRoot, "metadata", `${slug(metadata.word)}.json`);

  PublishingPackageWriter.save = async (metadata, directory) => {
    publishedWords.push(metadata.word);
    return {
      directory: path.join(directory, slug(metadata.word)),
    };
  };

  PublishingReadinessService.check = async () => ({
    status: "ready_for_review",
    platforms: {},
    errors: [],
    warnings: [],
  });

  const pipeline = new Pipeline({
    publishingOutputDirectory: path.join(testRoot, "publishing"),
  });

  pipeline.maxRetries = 3;
  pipeline.waitBeforeRetry = async () => {};

  pipeline.image.generate = async (_prompt, outputPath) => {
    if (outputPath.includes(slug(imageFailureWord.en))) {
      throw new Error("Intentional image generation failure");
    }

    await mkdir(path.dirname(outputPath), { recursive: true });
    await writeFile(outputPath, "test-image");
  };

  const failingAudioText = audioFailureWord[languages[0].field];

  pipeline.tts.generate = async (text, _languageCode, outputPath) => {
    if (text === failingAudioText) {
      throw new Error("Intentional audio generation failure");
    }

    await mkdir(path.dirname(outputPath), { recursive: true });
    await writeFile(outputPath, "test-audio");
  };

  pipeline.audio.merge = async () => {};
  pipeline.timeline.createForWord = async () => [];
  pipeline.timeline.getDuration = () => 5;

  pipeline.video.create = async (
    word,
    _imagePath,
    _audioPath,
    _timeline,
    outputPath,
  ) => {
    videoAttempts.push(word.en);

    if (word.en === videoFailureWord.en) {
      throw new Error("Intentional video rendering failure");
    }

    await mkdir(path.dirname(outputPath), { recursive: true });
    await writeFile(outputPath, "test-video");
  };

  await pipeline.run(words);

  const expectedVideoPath = OutputPathService.getVideoPath(
    healthyWord.en,
    config.video.content,
    config.video.design,
  );

  const blockedVideoPaths = [
    imageFailureWord,
    audioFailureWord,
    videoFailureWord,
  ].map((word) =>
    OutputPathService.getVideoPath(
      word.en,
      config.video.content,
      config.video.design,
    ),
  );

  const fileExists = async (filePath) => {
    try {
      await access(filePath);
      return true;
    } catch {
      return false;
    }
  };

  assert.equal(
    await fileExists(expectedVideoPath),
    true,
    "The word with all required assets should produce a video",
  );

  for (const videoPath of blockedVideoPaths) {
    assert.equal(
      await fileExists(videoPath),
      false,
      `Unexpected video output: ${videoPath}`,
    );
  }

  assert.deepEqual(
    [...metadataWords].sort(),
    [healthyWord.en],
    "Metadata should only be created for a word with a valid video",
  );

  assert.deepEqual(
    [...publishedWords].sort(),
    [healthyWord.en],
    "Publishing packages should only be created for a word with a valid video",
  );

  assert.equal(
    videoAttempts.filter((name) => name === videoFailureWord.en).length,
    pipeline.maxRetries,
    "Video rendering failures should use the configured retry count",
  );

  assert.equal(
    videoAttempts.includes(imageFailureWord.en),
    false,
    "Video rendering must not start when image generation fails",
  );

  assert.equal(
    videoAttempts.includes(audioFailureWord.en),
    false,
    "Video rendering must not start when a required audio file fails",
  );

  console.log("✅ Pipeline asset guard tests passed");
} finally {
  OutputPathService.getImagePath = originalMethods.getImagePath;
  OutputPathService.getAudioPath = originalMethods.getAudioPath;
  OutputPathService.getVideoPath = originalMethods.getVideoPath;

  PublishingMetadataService.create = originalMethods.createMetadata;
  PublishingMetadataWriter.save = originalMethods.saveMetadata;
  PublishingPackageWriter.save = originalMethods.savePackage;
  PublishingReadinessService.check = originalMethods.checkReadiness;

  config.video.content = originalConfig.content;
  config.video.design = originalConfig.design;

  await rm(testRoot, { recursive: true, force: true });
}
