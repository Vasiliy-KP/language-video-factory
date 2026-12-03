
import {
    randomBytes,
    timingSafeEqual,
} from "node:crypto";

import {
    readFile,
} from "node:fs/promises";

import {
    createServer,
} from "node:http";

import path from "node:path";

import {
    once,
} from "node:events";

import {
    PublicationTrackingService,
} from "./PublicationTrackingService.js";

import {
    PublishingQueueService,
} from "./PublishingQueueService.js";

import {
    PublishingDashboardService,
} from "./PublishingDashboardService.js";

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 0;

const MAX_BODY_SIZE = 16 * 1024;

const SUPPORTED_PLATFORMS = [
    "tiktok",
    "instagram",
    "youtubeShorts",
];

const SUPPORTED_STATUSES = [
    "pending",
    "published",
];

function sendJson(response, statusCode, data) {
    response.writeHead(statusCode, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
    });

    response.end(JSON.stringify(data));
}

function sendError(response, statusCode, code, message) {
    sendJson(response, statusCode, {
        ok: false,
        error: {
            code,
            message,
        },
    });
}

function isValidToken(received, expected) {
    if (
        typeof received !== "string" ||
        received.length !== expected.length
    ) {
        return false;
    }

    return timingSafeEqual(
        Buffer.from(received),
        Buffer.from(expected)
    );
}

function createRequestError(message, statusCode = 400) {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
}

async function readRequestBody(request) {
    const chunks = [];
    let size = 0;

    for await (const chunk of request) {
        size += chunk.length;

        if (size > MAX_BODY_SIZE) {
            const error = new Error(
                "Request body exceeds the allowed size."
            );

            error.statusCode = 413;
            throw error;
        }

        chunks.push(chunk);
    }

    const body = Buffer.concat(chunks).toString("utf8");

    if (!body) {
        return {};
    }

    try {
        return JSON.parse(body);
    } catch {
        const error = new Error(
            "Request body must contain valid JSON."
        );

        error.statusCode = 400;
        throw error;
    }
}

function validatePayload(payload) {
    if (
        !payload ||
        typeof payload !== "object" ||
        Array.isArray(payload)
    ) {
        throw createRequestError(
            "Request payload must be a JSON object."
        );
    }

    const allowedFields = [
        "word",
        "platform",
        "status",
        "url",
        "publishedAt",
    ];

    const unknownFields = Object.keys(payload).filter(
        (field) => !allowedFields.includes(field)
    );

    if (unknownFields.length > 0) {
        throw createRequestError(
            `Unsupported fields: ${unknownFields.join(", ")}`
        );
    }

    if (
        typeof payload.word !== "string" ||
        !payload.word.trim()
    ) {
        throw createRequestError("A valid word is required.");
    }

    if (!SUPPORTED_PLATFORMS.includes(payload.platform)) {
        throw createRequestError(
            `Unsupported publication platform: ${payload.platform}`
        );
    }

    if (!SUPPORTED_STATUSES.includes(payload.status)) {
        throw createRequestError(
            "Status must be pending or published."
        );
    }

    if (payload.status === "published") {
        if (
            typeof payload.url !== "string" ||
            !payload.url.trim()
        ) {
            throw createRequestError(
                "A URL is required when marking a video as published."
            );
        }

        if (
            typeof payload.publishedAt !== "string" ||
            Number.isNaN(Date.parse(payload.publishedAt))
        ) {
            throw createRequestError(
                "A valid publication date is required."
            );
        }

        let parsedUrl;

        try {
            parsedUrl = new URL(payload.url);
        } catch {
            throw createRequestError("Published video URL is invalid.");
        }

        if (
            parsedUrl.protocol !== "http:" &&
            parsedUrl.protocol !== "https:"
        ) {
            throw createRequestError(
                "Published video URL must use HTTP or HTTPS."
            );
        }
    }

    return payload;
}

export class PublishingDashboardServer {
    static async start({
        projectRoot = process.cwd(),
        dashboardPath = "output/publishing/dashboard.html",
        host = DEFAULT_HOST,
        port = DEFAULT_PORT,

        queueBuilder = (options) =>
            PublishingQueueService.build(options),

        trackingService = PublicationTrackingService,
        dashboardService = PublishingDashboardService,
    } = {}) {
        if (host !== DEFAULT_HOST) {
            throw new Error(
                `Dashboard server may only bind to ${DEFAULT_HOST}.`
            );
        }

        if (
            !Number.isInteger(port) ||
            port < 0 ||
            port > 65535
        ) {
            throw new Error("Invalid dashboard server port.");
        }

        if (
            typeof projectRoot !== "string" ||
            !projectRoot.trim() ||
            typeof dashboardPath !== "string" ||
            !dashboardPath.trim()
        ) {
            throw new Error(
                "Project root and dashboard path are required."
            );
        }

        const root = path.resolve(projectRoot);
        const outputPath = path.resolve(root, dashboardPath);
        const relativeOutputPath = path.relative(root, outputPath);

        if (
            relativeOutputPath === ".." ||
            relativeOutputPath.startsWith(`..${path.sep}`) ||
            path.isAbsolute(relativeOutputPath)
        ) {
            throw new Error(
                "Dashboard output must be inside the project root."
            );
        }

        const csrfToken = randomBytes(32).toString("hex");

        let baseUrl;
        let expectedHost;

        // Послідовне виконання змін не дозволяє
        // одночасним запитам перезаписувати один одного.
        let updateQueue = Promise.resolve();

        const server = createServer(async (request, response) => {
            try {
                const hostHeader = request.headers.host;

                if (
                    typeof hostHeader !== "string" ||
                    hostHeader !== expectedHost
                ) {
                    sendError(
                        response,
                        403,
                        "invalid_host",
                        "Invalid dashboard host."
                    );

                    return;
                }

                const requestUrl = new URL(
                    request.url,
                    baseUrl
                );

                // Віддаємо актуальний HTML.
                if (
                    request.method === "GET" &&
                    requestUrl.pathname === "/"
                ) {
                    const html = await readFile(
                        outputPath,
                        "utf8"
                    );

                    const configScript =
                        `<script>window.__PUBLISHING_DASHBOARD_CONFIG__=` +
                        JSON.stringify({
                            enabled: true,
                            csrfToken,
                        }) +
                        `;</script>`;

                    if (!html.includes("</head>")) {
                        throw new Error(
                            "Dashboard HTML does not contain a closing head tag."
                        );
                    }

                    const liveHtml = html.replace(
                        "</head>",
                        `${configScript}</head>`
                    );

                    response.writeHead(200, {
                        "Content-Type": "text/html; charset=utf-8",
                        "Cache-Control": "no-store",
                        "X-Content-Type-Options": "nosniff",
                        "Referrer-Policy": "no-referrer",
                        "Content-Security-Policy": [
                            "default-src 'self'",
                            "script-src 'unsafe-inline'",
                            "style-src 'unsafe-inline'",
                            "connect-src 'self'",
                            "object-src 'none'",
                            "base-uri 'none'",
                            "frame-ancestors 'none'",
                            "form-action 'self'",
                        ].join("; "),
                    });

                    response.end(liveHtml);
                    return;
                }

                if (
                    request.method !== "POST" ||
                    requestUrl.pathname !== "/api/publication-status"
                ) {
                    sendError(
                        response,
                        404,
                        "not_found",
                        "Endpoint not found."
                    );

                    return;
                }

                // Захист від cross-origin запитів.
                if (
                    request.headers.origin !== baseUrl ||
                    (
                        request.headers["sec-fetch-site"] &&
                        request.headers["sec-fetch-site"] !== "same-origin"
                    )
                ) {
                    sendError(
                        response,
                        403,
                        "invalid_origin",
                        "Cross-origin requests are not allowed."
                    );

                    return;
                }

                if (
                    !isValidToken(
                        request.headers["x-csrf-token"],
                        csrfToken
                    )
                ) {
                    sendError(
                        response,
                        403,
                        "invalid_csrf_token",
                        "Invalid or missing CSRF token."
                    );

                    return;
                }

                const contentType =
                    request.headers["content-type"] ?? "";

                if (
                    !contentType
                        .toLowerCase()
                        .startsWith("application/json")
                ) {
                    sendError(
                        response,
                        415,
                        "unsupported_media_type",
                        "Content-Type must be application/json."
                    );

                    return;
                }

                const payload = validatePayload(
                    await readRequestBody(request)
                );

                const operation = updateQueue.then(async () => {
                    // Перевіряємо актуальну чергу перед записом.
                    const queue = await queueBuilder({
                        projectRoot: root,
                    });

                    const queueItem = (queue.items ?? []).find(
                        (item) =>
                            item.word.toLowerCase() ===
                            payload.word.trim().toLowerCase()
                    );

                    if (!queueItem) {
                        const error = new Error(
                            `No eligible package found for "${payload.word}".`
                        );

                        error.statusCode = 404;
                        throw error;
                    }

                    if (
                        !queueItem.platforms.includes(payload.platform)
                    ) {
                        const error = new Error(
                            `Platform ${payload.platform} is not available for ${queueItem.word}.`
                        );

                        error.statusCode = 400;
                        throw error;
                    }

                    const updated =
                        await trackingService.update({
                            word: queueItem.word,
                            platform: payload.platform,
                            status: payload.status,

                            url: payload.status === "published"
                                ? payload.url
                                : undefined,

                            publishedAt: payload.status === "published"
                                ? payload.publishedAt
                                : undefined,

                            projectRoot: root,
                        });

                    // Після збереження перебудовуємо звіт і HTML.
                    const dashboard =
                        await dashboardService.generate({
                            projectRoot: root,
                            outputFile: relativeOutputPath,
                        });

                    return {
                        updated,
                        dashboard,
                    };
                });

                updateQueue = operation.catch(() => { });

                const result = await operation;
                const platformStatus =
                    result.updated.platforms[payload.platform];

                sendJson(response, 200, {
                    ok: true,
                    word: result.updated.word,
                    platform: payload.platform,
                    publication: platformStatus,
                    dashboardStatus: result.dashboard.report?.status ?? null,
                });
            } catch (error) {
                const statusCode =
                    Number.isInteger(error.statusCode)
                        ? error.statusCode
                        : 500;

                sendError(
                    response,
                    statusCode,
                    statusCode === 500
                        ? "internal_error"
                        : "request_failed",
                    error.message
                );
            }
        });

        server.listen(port, host);

        await once(server, "listening");

        const address = server.address();

        if (!address || typeof address === "string") {
            await new Promise((resolve) => server.close(resolve));

            throw new Error(
                "Could not determine dashboard server address."
            );
        }

        expectedHost = `${host}:${address.port}`;
        baseUrl = `http://${expectedHost}`;

        return {
            url: baseUrl,
            host,
            port: address.port,

            close: () => new Promise((resolve, reject) => {
                server.close((error) => {
                    if (error) {
                        reject(error);
                    } else {
                        resolve();
                    }
                });
            }),
        };
    }
}
