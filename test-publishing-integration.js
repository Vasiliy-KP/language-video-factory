import assert from "node:assert/strict";

import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";

import path from "node:path";

import { PublishingMetadataService } from "./src/services/PublishingMetadataService.js";

import { PublishingMetadataWriter } from "./src/services/PublishingMetadataWriter.js";

import { PublishingPackageWriter } from "./src/services/PublishingPackageWriter.js";

import { PublishingReadinessService } from "./src/services/PublishingReadinessService.js";

import { PublishingQueueService } from "./src/services/PublishingQueueService.js";

const wordData = {
  category: "Transport",
  level: "A1",
  uk: "велосипед",
  en: "Bicycle",
  pl: "Rower",
  fr: "Vélo",
  de: "Fahrrad",
  es: "Bicicleta",
};

const validVideo = {
  containerFormats: ["mp4"],
  durationSeconds: 20,
  fileSizeBytes: 500_000,
  videoCodec: "h264",
  width: 1080,
  height: 1920,
  frameRate: 30,
  hasAudio: true,
  audioCodec: "aac",
  audioSampleRate: 48000,
  integrity: {
    checked: true,
    valid: true,
  },
};

let tempRoot;

try {
  console.log("▶ Testing complete publishing integration...");

  // 1. Створюємо ізольовану тестову директорію.
  tempRoot = await mkdtemp(
    path.join(process.cwd(), ".publishing-integration-test-"),
  );

  const metadataDirectory = path.join(tempRoot, "output", "metadata");

  const videoDirectory = path.join(tempRoot, "output", "videos");

  const publishingDirectory = path.join(tempRoot, "output", "publishing");

  await Promise.all([
    mkdir(metadataDirectory, { recursive: true }),
    mkdir(videoDirectory, { recursive: true }),
    mkdir(publishingDirectory, { recursive: true }),
  ]);

  // 2. Створюємо метадані.
  const metadata = PublishingMetadataService.create(wordData);

  const metadataPath = await PublishingMetadataWriter.save(
    metadata,
    metadataDirectory,
  );

  console.log("✅ Publishing metadata created");

  // 3. Створюємо тестовий відеофайл.
  // Реальне відео тут не потрібне: якість перевіряє mock probe.
  const videoPath = path.join(videoDirectory, "bicycle.mp4");

  await writeFile(videoPath, "integration test video", "utf8");

  // 4. Формуємо повний publishing package.
  const packageResult = await PublishingPackageWriter.save(
    metadata,
    publishingDirectory,
    {
      videoPath,
      metadataPath,
    },
  );

  console.log("✅ Publishing package created");

  // 5. Використовуємо реальний ReadinessService.
  // Замінюємо тільки перевірку медіафайлу.
  let probeShouldFail = false;

  const readinessCheck = async (packagePath, options = {}) => {
    return PublishingReadinessService.check(packagePath, {
      ...options,
      probe: async () => {
        if (probeShouldFail) {
          throw new Error("FFmpeg could not decode the video.");
        }

        return structuredClone(validVideo);
      },
    });
  };

  const readinessReport = await readinessCheck(packageResult.directory, {
    projectRoot: process.cwd(),
  });

  assert.equal(readinessReport.status, "ready_for_review");

  assert.equal(readinessReport.checks.content.valid, true);

  assert.equal(readinessReport.errors.length, 0);

  console.log("✅ Publishing readiness passed");

  // 6. Створюємо реальну чергу через QueueService.
  const relativePublishingDirectory = path.relative(
    process.cwd(),
    publishingDirectory,
  );

  const relativeQueueFile = path.relative(
    process.cwd(),
    path.join(publishingDirectory, "queue.json"),
  );

  const buildQueue = () =>
    PublishingQueueService.build({
      projectRoot: process.cwd(),
      publishingDirectory: relativePublishingDirectory,
      queueFile: relativeQueueFile,
      readinessCheck,
    });

  const validQueue = await buildQueue();

  assert.deepEqual(
    validQueue.items.map((item) => item.word),
    ["Bicycle"],
  );

  assert.equal(validQueue.summary.eligible, 1);
  assert.equal(validQueue.summary.excluded, 0);

  console.log("✅ Valid package entered publishing queue");

  // 7. Імітуємо помилку перевірки цілісності відео.
  probeShouldFail = true;

  const failedVideoQueue = await buildQueue();

  assert.equal(failedVideoQueue.items.length, 0);
  assert.equal(failedVideoQueue.summary.eligible, 0);
  assert.equal(failedVideoQueue.summary.excluded, 1);

  const failedVideoPackage = failedVideoQueue.excluded.find(
    (item) => item.word === "Bicycle",
  );

  assert.ok(failedVideoPackage);

  assert.equal(failedVideoPackage.status, "needs_fixes");

  assert.ok(
    failedVideoPackage.errors.some(
      (error) => error.code === "video_quality_check_failed",
    ),
  );

  for (const platform of ["tiktok", "instagram", "youtubeShorts"]) {
    assert.ok(
      failedVideoPackage.platformErrors.some(
        (error) =>
          error.platform === platform &&
          error.code === "video_quality_check_failed",
      ),
      `${platform} should be blocked by video inspection failure`,
    );
  }

  console.log(
    "✅ Video inspection failure excludes package from publication queue",
  );

  // Повертаємо успішну перевірку перед наступними тестами.
  probeShouldFail = false;

  const recoveredVideoQueue = await buildQueue();

  assert.equal(recoveredVideoQueue.items.length, 1);
  assert.equal(recoveredVideoQueue.summary.eligible, 1);
  assert.equal(recoveredVideoQueue.summary.excluded, 0);

  console.log("✅ Package returned to queue after video check recovery");

  // 8. Пошкоджуємо TikTok-файл.
  const tiktokPath = packageResult.files["tiktok.txt"];

  const originalTiktokContent = await readFile(tiktokPath, "utf8");

  await writeFile(tiktokPath, "Tampered content #Wrong", "utf8");

  // 9. Повторно формуємо чергу.
  const invalidQueue = await buildQueue();

  assert.equal(invalidQueue.items.length, 0);
  assert.equal(invalidQueue.summary.excluded, 1);

  const excludedPackage = invalidQueue.excluded.find(
    (item) => item.word === "Bicycle",
  );

  assert.ok(excludedPackage);
  assert.equal(excludedPackage.status, "needs_fixes");

  assert.ok(
    excludedPackage.platformErrors.some(
      (error) =>
        error.platform === "tiktok" && error.code === "platform_file_mismatch",
    ),
  );

  console.log("✅ Invalid package was excluded from queue");

  // 10. Відновлюємо правильний TikTok-файл.
  await writeFile(tiktokPath, originalTiktokContent, "utf8");

  // 11. Повторно перевіряємо після виправлення.
  const repairedQueue = await buildQueue();

  assert.deepEqual(
    repairedQueue.items.map((item) => item.word),
    ["Bicycle"],
  );

  assert.equal(repairedQueue.summary.eligible, 1);
  assert.equal(repairedQueue.summary.excluded, 0);

  console.log("✅ Repaired package returned to queue");

  // 12. Перевіряємо записаний queue.json.
  const savedQueue = JSON.parse(
    await readFile(path.join(publishingDirectory, "queue.json"), "utf8"),
  );

  assert.deepEqual(savedQueue, repairedQueue);

  console.log("✅ Final queue.json was saved and verified");

  console.log("\n✅ Complete publishing integration tests passed.");
} catch (error) {
  console.error("\n❌ Publishing integration tests failed.");

  console.error(error);
  process.exitCode = 1;
} finally {
  if (tempRoot) {
    await rm(tempRoot, {
      recursive: true,
      force: true,
    });

    console.log("🧹 Temporary integration files removed");
  }
}
