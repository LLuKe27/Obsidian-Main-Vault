"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  ObsidianVaultAdapter: () => ObsidianVaultAdapter,
  default: () => ManualGitHubVaultSyncPlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian5 = require("obsidian");

// src/constants.ts
var PLUGIN_ID = "manual-github-vault-sync";
var PLUGIN_NAME = "Manual GitHub Vault Sync";
var GITHUB_API_BASE = "https://api.github.com";
var DEFAULT_BRANCH = "main";
var STATE_FILE_NAME = "sync-state.json";
var CORRUPT_STATE_FILE_NAME = "sync-state.corrupt.json";
var MAX_BLOB_CONCURRENCY = 4;

// src/http.ts
var import_obsidian = require("obsidian");
function assertAllowedUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch (e) {
    throw new Error(`Invalid request URL: ${url}`);
  }
  if (parsed.origin !== GITHUB_API_BASE) {
    throw new Error(`Blocked request to disallowed origin: ${parsed.origin} (expected ${GITHUB_API_BASE})`);
  }
  if (parsed.username || parsed.password) {
    throw new Error("Blocked request URL containing embedded credentials.");
  }
  return parsed;
}
async function httpRequest(params) {
  assertAllowedUrl(params.url);
  return (0, import_obsidian.requestUrl)(params);
}

// src/sync/hash.ts
var BASE64_CHUNK_SIZE = 8192;
var TEXT_PROBE_BYTES = 8192;
var utf8Encoder = new TextEncoder();
var utf8Decoder = new TextDecoder("utf-8");
var utf8FatalDecoder = new TextDecoder("utf-8", { fatal: true });
function toBufferSource(bytes) {
  if (bytes instanceof Uint8Array) {
    return new Uint8Array(bytes);
  }
  return new Uint8Array(bytes);
}
async function digestHex(algorithm, data) {
  const digest = await globalThis.crypto.subtle.digest(algorithm, data);
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}
function encodeUtf8(text) {
  return utf8Encoder.encode(text);
}
function decodeUtf8(bytes) {
  return utf8Decoder.decode(bytes);
}
async function sha256Hex(bytes) {
  return digestHex("SHA-256", toBufferSource(bytes));
}
async function gitBlobSha1(bytes) {
  const view = toBufferSource(bytes);
  const header = encodeUtf8(`blob ${view.byteLength}\0`);
  const payload = new Uint8Array(header.byteLength + view.byteLength);
  payload.set(header, 0);
  payload.set(view, header.byteLength);
  return digestHex("SHA-1", payload);
}
function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length === 0) {
    return "";
  }
  const chunks = [];
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK_SIZE) {
    const chunk = bytes.subarray(i, i + BASE64_CHUNK_SIZE);
    chunks.push(String.fromCharCode(...chunk));
  }
  return btoa(chunks.join(""));
}
function base64ToArrayBuffer(base64) {
  const normalized = base64.replace(/\s+/g, "");
  if (normalized.length === 0) {
    return new ArrayBuffer(0);
  }
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}
function isLikelyTextFile(_path, bytes) {
  const limit = Math.min(bytes.length, TEXT_PROBE_BYTES);
  for (let i = 0; i < limit; i++) {
    if (bytes[i] === 0) {
      return false;
    }
  }
  try {
    utf8FatalDecoder.decode(bytes);
    return true;
  } catch (e) {
    return false;
  }
}

// src/util/network.ts
function isTransientNetworkError(err) {
  const message = err instanceof Error ? err.message : String(err);
  const lower = message.toLowerCase();
  if (lower.includes("unknownhost") || lower.includes("unable to resolve host") || lower.includes("no address associated with hostname") || lower.includes("connectexception") || lower.includes("connection refused") || lower.includes("connection reset") || lower.includes("network is unreachable") || lower.includes("timeout") || lower.includes("timed out") || lower.includes("econnreset") || lower.includes("request failed")) {
    return true;
  }
  return false;
}
var DEFAULT_DELAYS_MS = [500, 1500, 3e3];
async function withTransientRetry(fn, opts = {}) {
  var _a, _b;
  const delays = (_a = opts.delaysMs) != null ? _a : DEFAULT_DELAYS_MS;
  let lastErr;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isTransientNetworkError(err) || attempt >= delays.length) {
        throw err;
      }
      (_b = opts.onRetry) == null ? void 0 : _b.call(opts, attempt + 1, err);
      await sleep(delays[attempt]);
    }
  }
  throw lastErr;
}
function sleep(ms) {
  return new Promise((resolve) => globalThis.setTimeout(resolve, ms));
}

// src/util/exclude.ts
function matchesGlob(path, pattern) {
  const escaped = pattern.replace(/[.+^${}()|[\]\\?]/g, "\\$&");
  const regex = new RegExp(`^${escaped.replace(/\*/g, ".*")}$`);
  return regex.test(path);
}
function isExcluded(path, patterns) {
  return patterns.some((pattern) => matchesGlob(path, pattern));
}
var OS_JUNK = [
  ".DS_Store",
  "*/.DS_Store",
  "._*",
  "*/._*",
  "Thumbs.db",
  "*/Thumbs.db",
  "desktop.ini",
  "*/desktop.ini",
  "*.tmp",
  ".trash/*",
  ".Trash/*"
];
function configExcludePatterns(configDir, includeConfig) {
  return includeConfig ? [`${configDir}/workspace`, `${configDir}/workspace.json`, `${configDir}/plugins/*/data.json`] : [configDir, `${configDir}/*`];
}
function defaultExcludePatterns(configDir, includeConfig) {
  return [...configExcludePatterns(configDir, includeConfig), ".git", ".git/*", ...OS_JUNK];
}

// src/util/security.ts
function normalizeConfigDir(configDir) {
  const trimmed = configDir.trim().replace(/^\/+|\/+$/g, "");
  return trimmed || ".obsidian";
}
function sanitizeErrorMessage(message, token) {
  if (!token || !token.trim()) {
    return message;
  }
  const encoded = encodeURIComponent(token);
  let result = encoded !== token ? message.split(encoded).join("[REDACTED]") : message;
  result = result.split(token).join("[REDACTED]");
  return result;
}
function sanitizeMessageWithToken(message, rawToken) {
  const trimmedToken = rawToken.trim();
  if (!trimmedToken) {
    return message;
  }
  let sanitized = sanitizeErrorMessage(message, rawToken);
  if (trimmedToken !== rawToken) {
    sanitized = sanitizeErrorMessage(sanitized, trimmedToken);
  }
  return sanitized;
}
function getHardcodedIgnoredPaths(configDir) {
  const dir = normalizeConfigDir(configDir);
  return [
    `${dir}/plugins/${PLUGIN_ID}/data.json`,
    `${dir}/plugins/${PLUGIN_ID}/${STATE_FILE_NAME}`,
    `${dir}/plugins/${PLUGIN_ID}/${CORRUPT_STATE_FILE_NAME}`,
    ".git",
    ".git/*"
  ];
}
function isHardcodedIgnoredPath(path, configDir) {
  const loweredHardcoded = getHardcodedIgnoredPaths(configDir).map(
    (pattern) => pattern.toLowerCase()
  );
  return isExcluded(path.toLowerCase(), loweredHardcoded);
}
function isPathExcluded(path, configDir, effectivePatterns) {
  return isExcluded(path, effectivePatterns) || isHardcodedIgnoredPath(path, configDir);
}
function buildEffectiveExcludePatterns(configDir, includeConfigDir, userPatterns) {
  const dir = normalizeConfigDir(configDir);
  const seen = /* @__PURE__ */ new Set();
  const combined = [];
  const append = (patterns) => {
    for (const pattern of patterns) {
      const trimmed = pattern.trim();
      if (!trimmed || seen.has(trimmed)) {
        continue;
      }
      seen.add(trimmed);
      combined.push(trimmed);
    }
  };
  append(getHardcodedIgnoredPaths(dir));
  append(defaultExcludePatterns(dir, includeConfigDir));
  append(userPatterns);
  return combined;
}
function parseExcludePatternsInput(raw) {
  const seen = /* @__PURE__ */ new Set();
  const patterns = [];
  for (const part of raw.split(/[,\n]/)) {
    const trimmed = part.trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    patterns.push(trimmed);
  }
  return patterns;
}
function formatExcludePatternsInput(patterns) {
  return patterns.map((pattern) => pattern.trim()).filter((pattern) => pattern.length > 0).join(", ");
}

// src/github/api.ts
var GitHubApiError = class extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = "GitHubApiError";
    this.status = status;
    this.code = code;
    Object.setPrototypeOf(this, new.target.prototype);
  }
};
function encodeRepoPath(path) {
  return path.split("/").map(encodeURIComponent).join("/");
}
function isPlainRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function parseResponseJson(response) {
  try {
    if (response.json !== void 0 && response.json !== null) {
      return response.json;
    }
  } catch (e) {
  }
  if (typeof response.text === "string" && response.text.trim().length > 0) {
    try {
      return JSON.parse(response.text);
    } catch (e) {
      return null;
    }
  }
  return null;
}
function extractGitHubErrorMessage(response, token) {
  const parsed = parseResponseJson(response);
  let raw = "";
  if (isPlainRecord(parsed) && typeof parsed.message === "string" && parsed.message.trim().length > 0) {
    raw = parsed.message.trim();
  } else if (typeof response.text === "string" && response.text.trim().length > 0) {
    raw = response.text.trim();
  } else {
    raw = `HTTP ${response.status}`;
  }
  return sanitizeErrorMessage(raw, token);
}
function mapStatusToErrorCode(status, nonFastForwardOnConflict = false) {
  if (nonFastForwardOnConflict && (status === 422 || status === 409)) {
    return "non-fast-forward";
  }
  switch (status) {
    case 401:
      return "unauthorized";
    case 403:
      return "forbidden";
    case 404:
      return "not-found";
    case 409:
      return "empty-repo";
    default:
      return "api-error";
  }
}
function buildApiError(response, token, nonFastForwardOnConflict = false) {
  return new GitHubApiError(
    extractGitHubErrorMessage(response, token),
    response.status,
    mapStatusToErrorCode(response.status, nonFastForwardOnConflict)
  );
}
function sanitizeThrownError(err, token) {
  if (err instanceof GitHubApiError) {
    const sanitized2 = sanitizeErrorMessage(err.message, token);
    return sanitized2 === err.message ? err : new GitHubApiError(sanitized2, err.status, err.code);
  }
  const rawMessage = err instanceof Error ? err.message : String(err);
  const sanitized = sanitizeErrorMessage(rawMessage, token);
  if (err instanceof Error && sanitized === rawMessage) {
    return err;
  }
  return new Error(sanitized);
}
function buildRepoBaseUrl(config) {
  const owner = encodeURIComponent(config.repoOwner.trim());
  const repo = encodeURIComponent(config.repoName.trim());
  return `${GITHUB_API_BASE}/repos/${owner}/${repo}`;
}
function buildHeaders(token, hasBody) {
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28"
  };
  if (hasBody) {
    headers["Content-Type"] = "application/json";
  }
  return headers;
}
function requireJsonRecord(response, token, contextLabel) {
  const parsed = parseResponseJson(response);
  if (!isPlainRecord(parsed)) {
    throw new GitHubApiError(
      sanitizeErrorMessage(`Resposta JSON inv\xE1lida do GitHub em ${contextLabel}.`, token),
      response.status,
      "api-error"
    );
  }
  return parsed;
}
function failedConnectionResult(status, repoFullName, message, token) {
  return {
    ok: false,
    status,
    repoFullName,
    canPush: false,
    branchExists: false,
    isEmptyRepo: false,
    headCommitSha: null,
    message: sanitizeErrorMessage(message, token)
  };
}
function formatConnectionFailureMessage(status, repoFullName, detail) {
  switch (status) {
    case 401:
      return `Falha de autentica\xE7\xE3o (401): token inv\xE1lido ou expirado. (${detail})`;
    case 403:
      return `Acesso negado (403): verifique se o Fine-grained PAT possui permiss\xE3o para "${repoFullName}". (${detail})`;
    case 404:
      return `Reposit\xF3rio "${repoFullName}" n\xE3o encontrado (404) ou sem permiss\xE3o de visualiza\xE7\xE3o. (${detail})`;
    default:
      return `Erro na API do GitHub (${status}) para "${repoFullName}": ${detail}`;
  }
}
function formatConnectionSuccessMessage(repoFullName, branch, canPush, branchExists, isEmptyRepo) {
  if (!canPush) {
    if (isEmptyRepo) {
      return `Conex\xE3o apenas de leitura para "${repoFullName}" (reposit\xF3rio vazio e sem permiss\xE3o de escrita/push).`;
    }
    if (!branchExists) {
      return `Conex\xE3o apenas de leitura para "${repoFullName}" (branch "${branch}" ausente e sem permiss\xE3o de escrita/push).`;
    }
    return `Conex\xE3o apenas de leitura para "${repoFullName}" (sem permiss\xE3o de escrita/push; habilite Contents: Read and write).`;
  }
  if (isEmptyRepo) {
    return `Conex\xE3o verificada com sucesso para "${repoFullName}" (escrita ativa; reposit\xF3rio vazio pronto para o Push inicial).`;
  }
  if (!branchExists) {
    return `Conex\xE3o verificada com sucesso para "${repoFullName}" (escrita ativa; a branch "${branch}" ainda n\xE3o existe remotamente).`;
  }
  return `Conex\xE3o verificada com sucesso para "${repoFullName}" (escrita ativa; branch "${branch}" encontrada).`;
}
var GitHubClient = class {
  constructor(retryOpts = {}) {
    this.retryOpts = retryOpts;
  }
  async requestGet(url, config) {
    return withTransientRetry(async () => {
      let response;
      try {
        response = await httpRequest({
          url,
          method: "GET",
          headers: buildHeaders(config.githubToken, false),
          throw: false
        });
      } catch (err) {
        throw sanitizeThrownError(err, config.githubToken);
      }
      if (response.status >= 500) {
        const detail = extractGitHubErrorMessage(response, config.githubToken);
        throw new GitHubApiError(
          `GitHub API request failed (HTTP ${response.status}): ${detail}`,
          response.status,
          "api-error"
        );
      }
      return response;
    }, this.retryOpts);
  }
  async requestWrite(method, url, config, bodyPayload, nonFastForwardOnConflict = false) {
    let response;
    try {
      response = await httpRequest({
        url,
        method,
        headers: buildHeaders(config.githubToken, true),
        body: JSON.stringify(bodyPayload),
        throw: false
      });
    } catch (err) {
      throw sanitizeThrownError(err, config.githubToken);
    }
    if (response.status >= 400) {
      throw buildApiError(response, config.githubToken, nonFastForwardOnConflict);
    }
    return response;
  }
  async postGitDataForSha(pathSuffix, config, payload, contextLabel, invalidMessage) {
    const url = `${buildRepoBaseUrl(config)}${pathSuffix}`;
    const response = await this.requestWrite("POST", url, config, payload);
    const json = requireJsonRecord(response, config.githubToken, contextLabel);
    if (typeof json.sha !== "string" || !json.sha) {
      throw new GitHubApiError(invalidMessage, response.status, "api-error");
    }
    return json.sha;
  }
  async testConnection(config) {
    const rawOwner = config.repoOwner.trim();
    const rawRepo = config.repoName.trim();
    const rawBranch = config.branch.trim();
    const fallbackFullName = `${rawOwner}/${rawRepo}`;
    let resolvedFullName = fallbackFullName;
    const repoUrl = buildRepoBaseUrl(config);
    try {
      const repoResponse = await this.requestGet(repoUrl, config);
      if (repoResponse.status >= 400) {
        const detail = extractGitHubErrorMessage(repoResponse, config.githubToken);
        return failedConnectionResult(
          repoResponse.status,
          resolvedFullName,
          formatConnectionFailureMessage(repoResponse.status, resolvedFullName, detail),
          config.githubToken
        );
      }
      const repoJson = requireJsonRecord(repoResponse, config.githubToken, "GET /repos");
      const repoFullName = typeof repoJson.full_name === "string" && repoJson.full_name.length > 0 ? repoJson.full_name : fallbackFullName;
      resolvedFullName = repoFullName;
      const canPush = isPlainRecord(repoJson.permissions) && repoJson.permissions.push === true;
      const refUrl = `${repoUrl}/git/ref/heads/${encodeURIComponent(rawBranch)}`;
      const refResponse = await this.requestGet(refUrl, config);
      let branchExists = false;
      let isEmptyRepo = false;
      let headCommitSha = null;
      if (refResponse.status === 200) {
        const refJson = requireJsonRecord(refResponse, config.githubToken, "GET /git/ref");
        if (!isPlainRecord(refJson.object) || typeof refJson.object.sha !== "string" || !refJson.object.sha) {
          return failedConnectionResult(
            200,
            repoFullName,
            `Resposta inv\xE1lida do GitHub ao consultar a branch "${rawBranch}".`,
            config.githubToken
          );
        }
        branchExists = true;
        headCommitSha = refJson.object.sha;
      } else if (refResponse.status === 409) {
        isEmptyRepo = true;
      } else if (refResponse.status !== 404) {
        const detail = extractGitHubErrorMessage(refResponse, config.githubToken);
        return failedConnectionResult(
          refResponse.status,
          repoFullName,
          `Erro ao consultar a branch "${rawBranch}" (${refResponse.status}): ${detail}`,
          config.githubToken
        );
      }
      return {
        ok: canPush,
        status: 200,
        repoFullName,
        canPush,
        branchExists,
        isEmptyRepo,
        headCommitSha,
        message: sanitizeErrorMessage(
          formatConnectionSuccessMessage(
            repoFullName,
            rawBranch,
            canPush,
            branchExists,
            isEmptyRepo
          ),
          config.githubToken
        )
      };
    } catch (err) {
      if (err instanceof GitHubApiError) {
        return failedConnectionResult(
          err.status,
          resolvedFullName,
          err.message,
          config.githubToken
        );
      }
      const sanitized = sanitizeThrownError(err, config.githubToken).message;
      return failedConnectionResult(
        0,
        resolvedFullName,
        `Erro de rede ao conectar com "${resolvedFullName}": ${sanitized}`,
        config.githubToken
      );
    }
  }
  async getBranchHead(config, branch) {
    const url = `${buildRepoBaseUrl(config)}/git/ref/heads/${encodeURIComponent(branch.trim())}`;
    const response = await this.requestGet(url, config);
    if (response.status === 409 || response.status === 404) {
      return null;
    }
    if (response.status >= 400) {
      throw buildApiError(response, config.githubToken);
    }
    const json = requireJsonRecord(response, config.githubToken, "GET /git/ref");
    if (!isPlainRecord(json.object) || typeof json.object.sha !== "string" || !json.object.sha) {
      throw new GitHubApiError(
        "Resposta inv\xE1lida do GitHub ao obter HEAD da branch.",
        response.status,
        "api-error"
      );
    }
    return { commitSha: json.object.sha };
  }
  async getCommit(config, commitSha) {
    const url = `${buildRepoBaseUrl(config)}/git/commits/${encodeURIComponent(commitSha)}`;
    const response = await this.requestGet(url, config);
    if (response.status >= 400) {
      throw buildApiError(response, config.githubToken);
    }
    const json = requireJsonRecord(response, config.githubToken, "GET /git/commits");
    if (typeof json.sha !== "string" || !isPlainRecord(json.tree) || typeof json.tree.sha !== "string") {
      throw new GitHubApiError(
        "Resposta inv\xE1lida do GitHub ao obter commit.",
        response.status,
        "api-error"
      );
    }
    return { sha: json.sha, treeSha: json.tree.sha };
  }
  async getTreeRecursive(config, treeSha) {
    const url = `${buildRepoBaseUrl(config)}/git/trees/${encodeURIComponent(treeSha)}?recursive=1`;
    const response = await this.requestGet(url, config);
    if (response.status >= 400) {
      throw buildApiError(response, config.githubToken);
    }
    const json = requireJsonRecord(response, config.githubToken, "GET /git/trees");
    if (!Array.isArray(json.tree)) {
      throw new GitHubApiError(
        "Resposta inv\xE1lida do GitHub ao obter \xE1rvore recursiva.",
        response.status,
        "api-error"
      );
    }
    const files = /* @__PURE__ */ new Map();
    for (const node of json.tree) {
      if (isPlainRecord(node) && node.type === "blob" && typeof node.path === "string" && typeof node.sha === "string") {
        files.set(node.path, node.sha);
      }
    }
    return {
      files,
      truncated: Boolean(json.truncated)
    };
  }
  async getBlob(config, blobSha) {
    const url = `${buildRepoBaseUrl(config)}/git/blobs/${encodeURIComponent(blobSha)}`;
    const response = await this.requestGet(url, config);
    if (response.status >= 400) {
      throw buildApiError(response, config.githubToken);
    }
    const json = requireJsonRecord(response, config.githubToken, "GET /git/blobs");
    if (typeof json.content !== "string") {
      throw new GitHubApiError(
        "Resposta inv\xE1lida do GitHub ao obter blob.",
        response.status,
        "api-error"
      );
    }
    if (typeof json.encoding === "string" && json.encoding !== "base64") {
      throw new GitHubApiError(
        `Codifica\xE7\xE3o de blob n\xE3o suportada: ${json.encoding}`,
        response.status,
        "api-error"
      );
    }
    return base64ToArrayBuffer(json.content);
  }
  async createBlob(config, contentBase64) {
    return this.postGitDataForSha(
      "/git/blobs",
      config,
      { content: contentBase64, encoding: "base64" },
      "POST /git/blobs",
      "Resposta inv\xE1lida do GitHub ao criar blob."
    );
  }
  async createTree(config, entries, baseTreeSha) {
    const tree = entries.map((entry) => {
      var _a, _b;
      return {
        path: entry.path,
        mode: (_a = entry.mode) != null ? _a : "100644",
        type: (_b = entry.type) != null ? _b : "blob",
        sha: entry.sha
      };
    });
    const payload = { tree };
    if (baseTreeSha !== void 0) {
      payload.base_tree = baseTreeSha;
    }
    return this.postGitDataForSha(
      "/git/trees",
      config,
      payload,
      "POST /git/trees",
      "Resposta inv\xE1lida do GitHub ao criar \xE1rvore."
    );
  }
  async createCommit(config, message, treeSha, parents) {
    return this.postGitDataForSha(
      "/git/commits",
      config,
      { message, tree: treeSha, parents },
      "POST /git/commits",
      "Resposta inv\xE1lida do GitHub ao criar commit."
    );
  }
  async updateBranchRef(config, branch, commitSha) {
    const url = `${buildRepoBaseUrl(config)}/git/refs/heads/${encodeURIComponent(branch.trim())}`;
    await this.requestWrite(
      "PATCH",
      url,
      config,
      { sha: commitSha, force: false },
      true
    );
  }
  async createInitialFileViaContentsApi(config, path, contentBase64, message) {
    const url = `${buildRepoBaseUrl(config)}/contents/${encodeRepoPath(path)}`;
    const response = await this.requestWrite("PUT", url, config, {
      message,
      content: contentBase64,
      branch: config.branch.trim()
    });
    const json = requireJsonRecord(response, config.githubToken, "PUT /contents");
    if (!isPlainRecord(json.commit) || typeof json.commit.sha !== "string" || !isPlainRecord(json.content) || typeof json.content.sha !== "string") {
      throw new GitHubApiError(
        "Resposta inv\xE1lida do GitHub ao criar arquivo inicial.",
        response.status,
        "api-error"
      );
    }
    return {
      commitSha: json.commit.sha,
      blobSha: json.content.sha
    };
  }
};

// src/util/path-safety.ts
var WINDOWS_INVALID_CHARS = /[<>:"\\|?*]/;
var RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
function windowsInvalidReason(path) {
  if (!path || path.startsWith("/") || path.endsWith("/") || path.includes("//")) {
    return "invalid path segment";
  }
  for (const segment of path.split("/")) {
    if (segment === "" || segment === "." || segment === "..") {
      return "invalid path segment";
    }
    if (WINDOWS_INVALID_CHARS.test(segment)) {
      return `illegal character in "${segment}"`;
    }
    if (/[. ]$/.test(segment)) {
      return `"${segment}" ends with a dot or space`;
    }
    const stem = segment.replace(/\.[^.]*$/, "");
    if (RESERVED_NAME.test(stem)) {
      return `"${segment}" is a reserved Windows name`;
    }
  }
  return null;
}
function findUnsafePaths(paths) {
  const out = [];
  const byLower = /* @__PURE__ */ new Map();
  for (const path of paths) {
    const key = path.toLowerCase();
    const group = byLower.get(key);
    if (group) group.push(path);
    else byLower.set(key, [path]);
  }
  for (const group of byLower.values()) {
    if (group.length > 1) {
      for (const path of group) {
        const others = group.filter((p) => p !== path).join(", ");
        out.push({ path, kind: "case-collision", detail: `collides with ${others}` });
      }
    }
  }
  for (const path of paths) {
    const reason = windowsInvalidReason(path);
    if (reason) out.push({ path, kind: "windows-invalid", detail: reason });
    if (path.normalize("NFC") !== path) {
      out.push({ path, kind: "non-nfc", detail: "filename is not NFC-normalised" });
    }
  }
  return out;
}

// src/sync/conflict-path.ts
function splitPathParts(originalPath) {
  const lastSlash = originalPath.lastIndexOf("/");
  const dirPrefix = lastSlash >= 0 ? originalPath.slice(0, lastSlash + 1) : "";
  const fileName = lastSlash >= 0 ? originalPath.slice(lastSlash + 1) : originalPath;
  const lastDot = fileName.lastIndexOf(".");
  if (lastDot > 0) {
    return {
      dirPrefix,
      base: fileName.slice(0, lastDot),
      ext: fileName.slice(lastDot)
    };
  }
  return {
    dirPrefix,
    base: fileName,
    ext: ""
  };
}
async function buildConflictRemotePath(originalPath, exists) {
  const { dirPrefix, base, ext } = splitPathParts(originalPath);
  const initialCandidate = `${dirPrefix}${base}.conflict-remote${ext}`;
  if (!await exists(initialCandidate)) {
    return initialCandidate;
  }
  let suffix = 2;
  while (true) {
    const candidate = `${dirPrefix}${base}.conflict-remote-${suffix}${ext}`;
    if (!await exists(candidate)) {
      return candidate;
    }
    suffix++;
  }
}

// src/sync/diff.ts
function compareLex(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}
function getStateEntry(state, path) {
  return Object.prototype.hasOwnProperty.call(state.files, path) ? state.files[path] : void 0;
}
function computeLocalStatus(localFiles, state, skippedUnsafe = []) {
  const created = [];
  const modified = [];
  const deleted = [];
  let unchangedCount = 0;
  for (const [path, local] of localFiles.entries()) {
    const stateEntry = getStateEntry(state, path);
    if (!stateEntry) {
      created.push(path);
    } else if (local.sha256 !== stateEntry.sha256) {
      modified.push(path);
    } else {
      unchangedCount++;
    }
  }
  for (const path of Object.keys(state.files)) {
    if (!localFiles.has(path)) {
      deleted.push(path);
    }
  }
  created.sort(compareLex);
  modified.sort(compareLex);
  deleted.sort(compareLex);
  return {
    created,
    modified,
    deleted,
    unchangedCount,
    skippedUnsafe: [...skippedUnsafe]
  };
}
async function classifyDiffKind(path, local, stateEntry, remoteBlobSha, readLocalBytes) {
  if (!stateEntry) {
    if (local && remoteBlobSha === void 0) {
      return "local-created";
    }
    if (!local && remoteBlobSha !== void 0) {
      return "remote-created";
    }
    if (local && remoteBlobSha !== void 0 && readLocalBytes) {
      const localBlobSha = await gitBlobSha1(await readLocalBytes(path));
      return localBlobSha === remoteBlobSha ? "unchanged" : "conflict";
    }
    return "conflict";
  }
  const localChanged = !local || local.sha256 !== stateEntry.sha256;
  const remoteChanged = remoteBlobSha === void 0 || remoteBlobSha !== stateEntry.gitBlobSha;
  if (!localChanged && !remoteChanged) {
    return "unchanged";
  }
  if (localChanged && !remoteChanged) {
    return local ? "local-modified" : "local-deleted";
  }
  if (!localChanged && remoteChanged) {
    return remoteBlobSha !== void 0 ? "remote-modified" : "remote-deleted";
  }
  if (!local && remoteBlobSha === void 0) {
    return "unchanged";
  }
  if (local && remoteBlobSha !== void 0 && readLocalBytes) {
    const localBlobSha = await gitBlobSha1(await readLocalBytes(path));
    if (localBlobSha === remoteBlobSha) {
      return "unchanged";
    }
  }
  return "conflict";
}
async function computeThreeWayDiff(localFiles, state, remoteFiles, readLocalBytes) {
  const allPaths = /* @__PURE__ */ new Set([
    ...localFiles.keys(),
    ...Object.keys(state.files),
    ...remoteFiles.keys()
  ]);
  const sortedPaths = Array.from(allPaths).sort(compareLex);
  const entries = [];
  for (const path of sortedPaths) {
    const local = localFiles.get(path);
    const stateEntry = getStateEntry(state, path);
    const remoteBlobSha = remoteFiles.get(path);
    const kind = await classifyDiffKind(path, local, stateEntry, remoteBlobSha, readLocalBytes);
    const entry = { path, kind };
    if (local !== void 0) {
      entry.local = local;
    }
    if (stateEntry !== void 0) {
      entry.state = stateEntry;
    }
    if (remoteBlobSha !== void 0) {
      entry.remoteBlobSha = remoteBlobSha;
    }
    entries.push(entry);
  }
  return entries;
}

// src/sync/state-store.ts
function normalizeConfigDir2(configDir) {
  const trimmed = configDir.trim().replace(/^\/+|\/+$/g, "");
  return trimmed || ".obsidian";
}
function isPlainRecord2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isValidFileEntry(value) {
  if (!isPlainRecord2(value)) {
    return false;
  }
  return typeof value.sha256 === "string" && typeof value.gitBlobSha === "string" && typeof value.mtime === "number" && Number.isFinite(value.mtime) && typeof value.size === "number" && Number.isFinite(value.size);
}
function parseValidatedSyncState(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return null;
  }
  if (!isPlainRecord2(parsed)) {
    return null;
  }
  const { lastSyncedCommitSha, lastSyncTimestamp, files } = parsed;
  if (lastSyncedCommitSha !== null && typeof lastSyncedCommitSha !== "string") {
    return null;
  }
  if (lastSyncTimestamp !== null && typeof lastSyncTimestamp !== "string") {
    return null;
  }
  if (!isPlainRecord2(files)) {
    return null;
  }
  const normalizedFiles = {};
  for (const [path, entry] of Object.entries(files)) {
    if (!isValidFileEntry(entry)) {
      return null;
    }
    Object.defineProperty(normalizedFiles, path, {
      value: {
        sha256: entry.sha256,
        gitBlobSha: entry.gitBlobSha,
        mtime: entry.mtime,
        size: entry.size
      },
      enumerable: true,
      writable: true,
      configurable: true
    });
  }
  return {
    lastSyncedCommitSha,
    lastSyncTimestamp,
    files: normalizedFiles
  };
}
var StateStore = class {
  constructor(vault) {
    this.vault = vault;
  }
  getStatePath() {
    return `${normalizeConfigDir2(this.vault.getConfigDir())}/plugins/${PLUGIN_ID}/${STATE_FILE_NAME}`;
  }
  getCorruptBackupPath() {
    return `${normalizeConfigDir2(this.vault.getConfigDir())}/plugins/${PLUGIN_ID}/${CORRUPT_STATE_FILE_NAME}`;
  }
  createEmptyState() {
    return {
      lastSyncedCommitSha: null,
      lastSyncTimestamp: null,
      files: {}
    };
  }
  async load() {
    const statePath = this.getStatePath();
    if (!await this.vault.exists(statePath)) {
      return { state: this.createEmptyState(), recoveredFromCorrupt: false };
    }
    const raw = await this.vault.readText(statePath);
    const validated = parseValidatedSyncState(raw);
    if (!validated) {
      await this.vault.writeText(this.getCorruptBackupPath(), raw);
      return { state: this.createEmptyState(), recoveredFromCorrupt: true };
    }
    return { state: validated, recoveredFromCorrupt: false };
  }
  async save(state) {
    await this.vault.writeText(this.getStatePath(), JSON.stringify(state, null, 2));
  }
};

// src/sync/vault-scanner.ts
function comparePaths(a, b) {
  if (a.path < b.path) return -1;
  if (a.path > b.path) return 1;
  return 0;
}
async function scanVaultFiles(vault, opts) {
  var _a;
  const byPath = /* @__PURE__ */ new Map();
  for (const meta of vault.listVaultFiles()) {
    if (!byPath.has(meta.path)) {
      byPath.set(meta.path, meta);
    }
  }
  if (opts.includeConfigDir) {
    const configMetas = await vault.listConfigFiles();
    for (const meta of configMetas) {
      if (!byPath.has(meta.path)) {
        byPath.set(meta.path, meta);
      }
    }
  }
  const configDir = vault.getConfigDir();
  const effectivePatterns = buildEffectiveExcludePatterns(
    configDir,
    opts.includeConfigDir,
    opts.excludePatterns
  );
  const eligibleMetas = [];
  for (const meta of byPath.values()) {
    if (!isPathExcluded(meta.path, configDir, effectivePatterns)) {
      eligibleMetas.push(meta);
    }
  }
  const skippedUnsafe = findUnsafePaths(eligibleMetas.map((meta) => meta.path));
  const unsafePathSet = new Set(skippedUnsafe.map((entry) => entry.path));
  const safeMetas = eligibleMetas.filter((meta) => !unsafePathSet.has(meta.path)).sort(comparePaths);
  const previousFiles = (_a = opts.previousState) == null ? void 0 : _a.files;
  const files = /* @__PURE__ */ new Map();
  for (const meta of safeMetas) {
    const previous = previousFiles && Object.prototype.hasOwnProperty.call(previousFiles, meta.path) ? previousFiles[meta.path] : void 0;
    let sha256;
    if (previous && previous.mtime === meta.mtime && previous.size === meta.size) {
      sha256 = previous.sha256;
    } else {
      const bytes = await vault.readBinary(meta.path);
      sha256 = await sha256Hex(bytes);
    }
    files.set(meta.path, {
      path: meta.path,
      sha256,
      mtime: meta.mtime,
      size: meta.size
    });
  }
  return { files, skippedUnsafe };
}

// src/sync/engine.ts
var FAST_FORWARD_BLOCKED_MESSAGE = "Push bloqueado: existem altera\xE7\xF5es mais recentes no GitHub que ainda n\xE3o foram baixadas. Execute o comando PULL antes de enviar.";
function validateConfig(config) {
  const repoOwner = config.repoOwner.trim();
  const repoName = config.repoName.trim();
  const branch = config.branch.trim();
  const githubToken = config.githubToken.trim();
  const missing = [];
  if (!repoOwner) missing.push("GitHub Owner");
  if (!repoName) missing.push("Repository Name");
  if (!branch) missing.push("Branch");
  if (!githubToken) missing.push("Fine-grained PAT");
  if (missing.length > 0) {
    throw new Error(
      `Configura\xE7\xE3o incompleta: preencha ${missing.join(", ")} antes de sincronizar.`
    );
  }
  return { repoOwner, repoName, branch, githubToken };
}
function validateConfigOrEmitError(config, onStatusChange) {
  try {
    return validateConfig(config);
  } catch (err) {
    const sanitized = sanitizeSyncError(err, config.githubToken);
    onStatusChange == null ? void 0 : onStatusChange("error", sanitized.message);
    throw sanitized;
  }
}
function sanitizeSyncError(err, rawToken) {
  if (err instanceof GitHubApiError) {
    const sanitized2 = sanitizeMessageWithToken(err.message, rawToken);
    return sanitized2 === err.message ? err : new GitHubApiError(sanitized2, err.status, err.code);
  }
  const rawMessage = err instanceof Error ? err.message : String(err);
  const sanitized = sanitizeMessageWithToken(rawMessage, rawToken);
  if (err instanceof Error && sanitized === rawMessage) {
    return err;
  }
  return new Error(sanitized);
}
function setFileEntry(target, path, entry) {
  Object.defineProperty(target, path, {
    value: entry,
    enumerable: true,
    writable: true,
    configurable: true
  });
}
function cloneFilesRecord(source) {
  const copy = {};
  for (const [path, entry] of Object.entries(source)) {
    setFileEntry(copy, path, { ...entry });
  }
  return copy;
}
function pad2(value) {
  return String(value).padStart(2, "0");
}
function formatCommitMessage(platform, now) {
  const target = platform.isMobile ? "mobile" : "desktop";
  const year = now.getUTCFullYear();
  const month = pad2(now.getUTCMonth() + 1);
  const day = pad2(now.getUTCDate());
  const hours = pad2(now.getUTCHours());
  const minutes = pad2(now.getUTCMinutes());
  return `vault sync [${target}]: ${year}-${month}-${day} ${hours}:${minutes}`;
}
async function runWithConcurrency(items, concurrency, worker) {
  if (items.length === 0) {
    return [];
  }
  const limit = Math.max(1, Math.min(concurrency, items.length));
  const results = new Array(items.length);
  let nextIndex = 0;
  let aborted = false;
  async function runWorker() {
    while (!aborted) {
      const current = nextIndex;
      if (current >= items.length) {
        return;
      }
      nextIndex++;
      try {
        results[current] = await worker(items[current]);
      } catch (err) {
        aborted = true;
        throw err;
      }
    }
  }
  const workers = [];
  for (let i = 0; i < limit; i++) {
    workers.push(runWorker());
  }
  await Promise.all(workers);
  return results;
}
function filterRemoteTree(remoteFiles, configDir, effectivePatterns) {
  const eligiblePaths = [];
  for (const path of remoteFiles.keys()) {
    if (!isPathExcluded(path, configDir, effectivePatterns)) {
      eligiblePaths.push(path);
    }
  }
  const remoteUnsafe = findUnsafePaths(eligiblePaths);
  const unsafeSet = new Set(remoteUnsafe.map((item) => item.path));
  const filteredRemoteFiles = /* @__PURE__ */ new Map();
  for (const path of eligiblePaths) {
    if (!unsafeSet.has(path)) {
      const blobSha = remoteFiles.get(path);
      if (blobSha !== void 0) {
        filteredRemoteFiles.set(path, blobSha);
      }
    }
  }
  return { filteredRemoteFiles, remoteUnsafe };
}
function detectCrossSideCaseCollisions(diffEntries, localFiles, unsafePathSet) {
  const remoteDeletedPaths = /* @__PURE__ */ new Set();
  for (const entry of diffEntries) {
    if (entry.kind === "remote-deleted" && !unsafePathSet.has(entry.path)) {
      remoteDeletedPaths.add(entry.path);
    }
  }
  const survivingLocalByLower = /* @__PURE__ */ new Map();
  for (const localPath of localFiles.keys()) {
    if (remoteDeletedPaths.has(localPath)) {
      continue;
    }
    const lower = localPath.toLowerCase();
    let group = survivingLocalByLower.get(lower);
    if (!group) {
      group = /* @__PURE__ */ new Set();
      survivingLocalByLower.set(lower, group);
    }
    group.add(localPath);
  }
  const crossSideUnsafe = [];
  for (const entry of diffEntries) {
    if (entry.kind !== "remote-created" && entry.kind !== "remote-modified" && !(entry.kind === "conflict" && entry.remoteBlobSha !== void 0)) {
      continue;
    }
    const localMatches = survivingLocalByLower.get(entry.path.toLowerCase());
    if (!localMatches) {
      continue;
    }
    const colliding = Array.from(localMatches).filter((p) => p !== entry.path);
    if (colliding.length > 0) {
      unsafePathSet.add(entry.path);
      crossSideUnsafe.push({
        path: entry.path,
        kind: "case-collision",
        detail: `collides with ${colliding.join(", ")}`
      });
    }
  }
  return crossSideUnsafe;
}
function mergeUnsafePaths(primary, secondary) {
  const seen = /* @__PURE__ */ new Set();
  const merged = [];
  for (const item of [...primary, ...secondary]) {
    const key = `${item.kind}\0${item.path}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  }
  return merged;
}
async function readVaultMetaMap(vault, includeConfigDir) {
  const metas = /* @__PURE__ */ new Map();
  for (const meta of vault.listVaultFiles()) {
    metas.set(meta.path, meta);
  }
  if (includeConfigDir) {
    for (const meta of await vault.listConfigFiles()) {
      if (!metas.has(meta.path)) {
        metas.set(meta.path, meta);
      }
    }
  }
  return metas;
}
var SyncEngine = class {
  constructor(deps) {
    this.vault = deps.vault;
    this.github = deps.github;
    this.conflicts = deps.conflicts;
    this.platform = deps.platform;
    this.stateStore = new StateStore(deps.vault);
  }
  async getLocalStatus(opts) {
    const { state } = await this.stateStore.load();
    const { status } = await this.scanLocalWithStatus(state, opts);
    return status;
  }
  async scanLocalWithStatus(state, opts) {
    const configDir = this.vault.getConfigDir();
    const effectivePatterns = buildEffectiveExcludePatterns(
      configDir,
      opts.includeConfigDir,
      opts.excludePatterns
    );
    const { files: localFiles, skippedUnsafe } = await scanVaultFiles(this.vault, {
      includeConfigDir: opts.includeConfigDir,
      excludePatterns: opts.excludePatterns,
      previousState: state
    });
    const status = computeLocalStatus(localFiles, state, skippedUnsafe);
    const unsafePathSet = new Set(skippedUnsafe.map((item) => item.path));
    status.deleted = status.deleted.filter(
      (path) => !isPathExcluded(path, configDir, effectivePatterns) && !unsafePathSet.has(path)
    );
    return { configDir, effectivePatterns, localFiles, status, unsafePathSet };
  }
  async pull(config, opts) {
    var _a, _b, _c, _d, _e, _f, _g, _h;
    const validConfig = validateConfigOrEmitError(config, opts.onStatusChange);
    (_a = opts.onStatusChange) == null ? void 0 : _a.call(opts, "pulling");
    try {
      const { state, recoveredFromCorrupt } = await this.stateStore.load();
      const warnings = [];
      if (recoveredFromCorrupt) {
        warnings.push(
          "O arquivo sync-state.json estava corrompido; um backup foi salvo em sync-state.corrupt.json e o estado foi reinicializado."
        );
      }
      const head = await this.github.getBranchHead(validConfig, validConfig.branch);
      if (!head) {
        (_b = opts.onStatusChange) == null ? void 0 : _b.call(opts, "idle");
        return {
          status: "empty-repo",
          commitSha: null,
          downloaded: 0,
          deleted: 0,
          conflictsResolved: 0,
          conflictCopiesCreated: 0,
          skippedUnsafe: [],
          warnings
        };
      }
      if (head.commitSha === state.lastSyncedCommitSha) {
        (_c = opts.onStatusChange) == null ? void 0 : _c.call(opts, "idle");
        return {
          status: "up-to-date",
          commitSha: head.commitSha,
          downloaded: 0,
          deleted: 0,
          conflictsResolved: 0,
          conflictCopiesCreated: 0,
          skippedUnsafe: [],
          warnings
        };
      }
      const commit = await this.github.getCommit(validConfig, head.commitSha);
      const tree = await this.github.getTreeRecursive(validConfig, commit.treeSha);
      if (tree.truncated) {
        throw new Error(
          "A \xE1rvore remota retornada pelo GitHub est\xE1 truncada (reposit\xF3rio muito grande); Pull abortado para evitar remo\xE7\xF5es incorretas."
        );
      }
      const configDir = this.vault.getConfigDir();
      const effectivePatterns = buildEffectiveExcludePatterns(
        configDir,
        opts.includeConfigDir,
        opts.excludePatterns
      );
      const { filteredRemoteFiles, remoteUnsafe } = filterRemoteTree(
        tree.files,
        configDir,
        effectivePatterns
      );
      const localScan = await scanVaultFiles(this.vault, {
        includeConfigDir: opts.includeConfigDir,
        excludePatterns: opts.excludePatterns,
        previousState: state
      });
      const skippedUnsafe = mergeUnsafePaths(remoteUnsafe, localScan.skippedUnsafe);
      const unsafePathSet = new Set(skippedUnsafe.map((item) => item.path));
      const diffEntries = await computeThreeWayDiff(
        localScan.files,
        state,
        filteredRemoteFiles,
        (path) => this.vault.readBinary(path)
      );
      const crossSideUnsafe = detectCrossSideCaseCollisions(
        diffEntries,
        localScan.files,
        unsafePathSet
      );
      const finalSkippedUnsafe = mergeUnsafePaths(skippedUnsafe, crossSideUnsafe);
      const downloadedBlobs = await this.downloadRequiredBlobs(
        validConfig,
        diffEntries,
        unsafePathSet
      );
      const conflictResolution = await this.prepareConflictDecisions(
        diffEntries,
        downloadedBlobs,
        unsafePathSet,
        opts.onStatusChange
      );
      const applied = await this.applyPullChanges(
        diffEntries,
        downloadedBlobs,
        conflictResolution,
        state.files,
        unsafePathSet,
        opts.includeConfigDir,
        warnings
      );
      const now = (_f = (_e = (_d = this.platform).now) == null ? void 0 : _e.call(_d)) != null ? _f : /* @__PURE__ */ new Date();
      await this.stateStore.save({
        lastSyncedCommitSha: head.commitSha,
        lastSyncTimestamp: now.toISOString(),
        files: applied.nextFiles
      });
      (_g = opts.onStatusChange) == null ? void 0 : _g.call(opts, "idle");
      return {
        status: "pulled",
        commitSha: head.commitSha,
        downloaded: applied.downloaded,
        deleted: applied.deleted,
        conflictsResolved: applied.conflictsResolved,
        conflictCopiesCreated: applied.conflictCopiesCreated,
        skippedUnsafe: finalSkippedUnsafe,
        warnings
      };
    } catch (err) {
      const sanitized = sanitizeSyncError(err, validConfig.githubToken);
      (_h = opts.onStatusChange) == null ? void 0 : _h.call(opts, "error", sanitized.message);
      throw sanitized;
    }
  }
  async push(config, opts) {
    var _a, _b, _c, _d, _e, _f, _g, _h;
    const validConfig = validateConfigOrEmitError(config, opts.onStatusChange);
    (_a = opts.onStatusChange) == null ? void 0 : _a.call(opts, "pushing");
    try {
      const { state } = await this.stateStore.load();
      const head = await this.github.getBranchHead(validConfig, validConfig.branch);
      if (head !== null && head.commitSha !== state.lastSyncedCommitSha) {
        throw new Error(FAST_FORWARD_BLOCKED_MESSAGE);
      }
      if (head === null && state.lastSyncedCommitSha !== null) {
        throw new Error(
          `Branch remota "${validConfig.branch}" n\xE3o encontrada no GitHub, mas o estado local j\xE1 aponta para o commit ${state.lastSyncedCommitSha.slice(0, 7)}.`
        );
      }
      const { configDir, effectivePatterns, localFiles, status, unsafePathSet } = await this.scanLocalWithStatus(state, opts);
      const { skippedUnsafe, deleted } = status;
      if (status.created.length === 0 && status.modified.length === 0 && deleted.length === 0) {
        (_b = opts.onStatusChange) == null ? void 0 : _b.call(opts, "idle");
        return {
          status: "no-changes",
          commitSha: (_c = head == null ? void 0 : head.commitSha) != null ? _c : null,
          uploaded: 0,
          deleted: 0,
          bootstrappedEmptyRepo: false,
          skippedUnsafe
        };
      }
      const now = (_f = (_e = (_d = this.platform).now) == null ? void 0 : _e.call(_d)) != null ? _f : /* @__PURE__ */ new Date();
      const commitMessage = formatCommitMessage(this.platform, now);
      const toUpload = [...status.created, ...status.modified];
      let finalCommitSha;
      let uploadedRecords;
      let bootstrappedEmptyRepo = false;
      if (head === null) {
        bootstrappedEmptyRepo = true;
        const bootstrapResult = await this.pushEmptyRepoBootstrap(
          validConfig,
          toUpload,
          localFiles,
          commitMessage
        );
        finalCommitSha = bootstrapResult.commitSha;
        uploadedRecords = bootstrapResult.uploadedRecords;
      } else {
        const standardResult = await this.pushStandardAtomic(
          validConfig,
          head.commitSha,
          toUpload,
          deleted,
          localFiles,
          commitMessage
        );
        finalCommitSha = standardResult.commitSha;
        uploadedRecords = standardResult.uploadedRecords;
      }
      const nextFiles = cloneFilesRecord(state.files);
      for (const existingPath of Object.keys(nextFiles)) {
        if (isPathExcluded(existingPath, configDir, effectivePatterns) && !unsafePathSet.has(existingPath)) {
          delete nextFiles[existingPath];
        }
      }
      for (const deletedPath of deleted) {
        delete nextFiles[deletedPath];
      }
      for (const record of uploadedRecords) {
        setFileEntry(nextFiles, record.path, {
          sha256: record.sha256,
          gitBlobSha: record.blobSha,
          mtime: record.mtime,
          size: record.size
        });
      }
      await this.stateStore.save({
        lastSyncedCommitSha: finalCommitSha,
        lastSyncTimestamp: now.toISOString(),
        files: nextFiles
      });
      (_g = opts.onStatusChange) == null ? void 0 : _g.call(opts, "idle");
      return {
        status: "pushed",
        commitSha: finalCommitSha,
        uploaded: uploadedRecords.length,
        deleted: deleted.length,
        bootstrappedEmptyRepo,
        skippedUnsafe
      };
    } catch (err) {
      const sanitized = sanitizeSyncError(err, validConfig.githubToken);
      (_h = opts.onStatusChange) == null ? void 0 : _h.call(opts, "error", sanitized.message);
      throw sanitized;
    }
  }
  async downloadRequiredBlobs(config, diffEntries, unsafePathSet) {
    const targets = [];
    for (const entry of diffEntries) {
      if (unsafePathSet.has(entry.path)) {
        continue;
      }
      if (entry.remoteBlobSha !== void 0 && (entry.kind === "remote-created" || entry.kind === "remote-modified" || entry.kind === "conflict")) {
        targets.push({ path: entry.path, blobSha: entry.remoteBlobSha });
      }
    }
    const fetched = await runWithConcurrency(targets, MAX_BLOB_CONCURRENCY, async (target) => {
      const bytes = await this.github.getBlob(config, target.blobSha);
      return { path: target.path, bytes };
    });
    const blobMap = /* @__PURE__ */ new Map();
    for (const item of fetched) {
      blobMap.set(item.path, item.bytes);
    }
    return blobMap;
  }
  async prepareConflictDecisions(diffEntries, downloadedBlobs, unsafePathSet, onStatusChange) {
    const binaryConflicts = /* @__PURE__ */ new Set();
    const textChoices = /* @__PURE__ */ new Map();
    for (const entry of diffEntries) {
      if (entry.kind !== "conflict" || entry.remoteBlobSha === void 0 || unsafePathSet.has(entry.path)) {
        continue;
      }
      const remoteBytes = downloadedBlobs.get(entry.path);
      if (!remoteBytes) {
        throw new Error(`Conte\xFAdo remoto ausente para conflito em "${entry.path}".`);
      }
      const remoteU8 = new Uint8Array(remoteBytes);
      const localBytes = entry.local ? await this.vault.readBinary(entry.path) : null;
      const localU8 = localBytes ? new Uint8Array(localBytes) : null;
      if (!isLikelyTextFile(entry.path, remoteU8) || localU8 && !isLikelyTextFile(entry.path, localU8)) {
        binaryConflicts.add(entry.path);
        continue;
      }
      onStatusChange == null ? void 0 : onStatusChange("conflict", entry.path);
      const choice = await this.conflicts.resolveTextConflict({
        path: entry.path,
        localContent: localU8 ? decodeUtf8(localU8) : "",
        remoteContent: decodeUtf8(remoteU8)
      });
      textChoices.set(entry.path, choice);
    }
    return { binaryConflicts, textChoices };
  }
  async applyPullChanges(diffEntries, downloadedBlobs, conflictResolution, previousFiles, unsafePathSet, includeConfigDir, warnings) {
    var _a, _b, _c;
    const nextFiles = cloneFilesRecord(previousFiles);
    const writtenRemoteRecords = [];
    const warnedUnsafePaths = /* @__PURE__ */ new Set();
    const pushUnsafeWarning = (path) => {
      if (!warnedUnsafePaths.has(path)) {
        warnedUnsafePaths.add(path);
        warnings.push(`Arquivo "${path}" ignorado por seguran\xE7a de caminho e mantido localmente.`);
      }
    };
    let downloaded = 0;
    let deleted = 0;
    let conflictsResolved = 0;
    let conflictCopiesCreated = 0;
    for (const entry of diffEntries) {
      if (entry.kind !== "remote-deleted") {
        continue;
      }
      if (unsafePathSet.has(entry.path)) {
        pushUnsafeWarning(entry.path);
        continue;
      }
      const expectedSha = (_a = entry.state) == null ? void 0 : _a.sha256;
      if (expectedSha && await this.vault.exists(entry.path)) {
        const currentBytes = await this.vault.readBinary(entry.path);
        const currentSha = await sha256Hex(currentBytes);
        if (currentSha !== expectedSha) {
          delete nextFiles[entry.path];
          warnings.push(
            `Arquivo "${entry.path}" foi modificado localmente antes da exclus\xE3o remota; vers\xE3o local mantida.`
          );
          continue;
        }
        await this.vault.deleteFile(entry.path);
        deleted++;
      }
      delete nextFiles[entry.path];
    }
    for (const entry of diffEntries) {
      switch (entry.kind) {
        case "remote-deleted":
        case "local-created":
        case "local-modified":
        case "local-deleted":
          break;
        case "unchanged": {
          if (entry.local && entry.remoteBlobSha) {
            setFileEntry(nextFiles, entry.path, {
              sha256: entry.local.sha256,
              gitBlobSha: entry.remoteBlobSha,
              mtime: entry.local.mtime,
              size: entry.local.size
            });
          } else if (!entry.local && !entry.remoteBlobSha && !unsafePathSet.has(entry.path)) {
            delete nextFiles[entry.path];
          }
          break;
        }
        case "remote-created":
        case "remote-modified": {
          if (unsafePathSet.has(entry.path)) {
            pushUnsafeWarning(entry.path);
            break;
          }
          const bytes = downloadedBlobs.get(entry.path);
          if (!bytes || entry.remoteBlobSha === void 0) {
            throw new Error(`Dados remotos ausentes para "${entry.path}".`);
          }
          await this.vault.writeBinary(entry.path, bytes);
          writtenRemoteRecords.push({
            path: entry.path,
            remoteBlobSha: entry.remoteBlobSha,
            bytes
          });
          downloaded++;
          break;
        }
        case "conflict": {
          if (unsafePathSet.has(entry.path)) {
            pushUnsafeWarning(entry.path);
            break;
          }
          if (entry.remoteBlobSha === void 0) {
            delete nextFiles[entry.path];
            warnings.push(
              `Conflito em "${entry.path}": modificado localmente e removido no GitHub. Vers\xE3o local mantida.`
            );
            break;
          }
          const remoteBytes = downloadedBlobs.get(entry.path);
          if (!remoteBytes) {
            throw new Error(`Conte\xFAdo remoto ausente para conflito em "${entry.path}".`);
          }
          if (conflictResolution.binaryConflicts.has(entry.path)) {
            await this.writeConflictRemoteCopy(entry.path, remoteBytes);
            conflictCopiesCreated++;
            conflictsResolved++;
            setFileEntry(nextFiles, entry.path, {
              sha256: await sha256Hex(remoteBytes),
              gitBlobSha: entry.remoteBlobSha,
              mtime: -1,
              size: -1
            });
            break;
          }
          const choice = conflictResolution.textChoices.get(entry.path);
          if (choice === "use-remote") {
            await this.vault.writeBinary(entry.path, remoteBytes);
            writtenRemoteRecords.push({
              path: entry.path,
              remoteBlobSha: entry.remoteBlobSha,
              bytes: remoteBytes
            });
          } else {
            if (choice === "save-both") {
              await this.writeConflictRemoteCopy(entry.path, remoteBytes);
              conflictCopiesCreated++;
            }
            setFileEntry(nextFiles, entry.path, {
              sha256: await sha256Hex(remoteBytes),
              gitBlobSha: entry.remoteBlobSha,
              mtime: -1,
              size: -1
            });
          }
          conflictsResolved++;
          break;
        }
      }
    }
    if (writtenRemoteRecords.length > 0) {
      const updatedMetas = await readVaultMetaMap(this.vault, includeConfigDir);
      for (const record of writtenRemoteRecords) {
        const meta = updatedMetas.get(record.path);
        setFileEntry(nextFiles, record.path, {
          sha256: await sha256Hex(record.bytes),
          gitBlobSha: record.remoteBlobSha,
          mtime: (_b = meta == null ? void 0 : meta.mtime) != null ? _b : Date.now(),
          size: (_c = meta == null ? void 0 : meta.size) != null ? _c : record.bytes.byteLength
        });
      }
    }
    return {
      nextFiles,
      downloaded,
      deleted,
      conflictsResolved,
      conflictCopiesCreated
    };
  }
  async writeConflictRemoteCopy(path, remoteBytes) {
    const conflictPath = await buildConflictRemotePath(path, (p) => this.vault.exists(p));
    await this.vault.writeBinary(conflictPath, remoteBytes);
  }
  async uploadLocalBlobs(config, paths, localFiles) {
    return runWithConcurrency(paths, MAX_BLOB_CONCURRENCY, async (path) => {
      const snapshot = localFiles.get(path);
      if (!snapshot) {
        throw new Error(`Snapshot local ausente para "${path}".`);
      }
      const bytes = await this.vault.readBinary(path);
      const sha256 = await sha256Hex(bytes);
      const blobSha = await this.github.createBlob(config, arrayBufferToBase64(bytes));
      return {
        path,
        sha256,
        blobSha,
        mtime: snapshot.mtime,
        size: snapshot.size
      };
    });
  }
  async updateBranchRefGuarded(config, commitSha) {
    try {
      await this.github.updateBranchRef(config, config.branch, commitSha);
    } catch (err) {
      if (err instanceof GitHubApiError && err.code === "non-fast-forward") {
        throw new Error(FAST_FORWARD_BLOCKED_MESSAGE);
      }
      throw err;
    }
  }
  async commitAndPushTree(config, parentCommitSha, entries, commitMessage) {
    const baseCommit = await this.github.getCommit(config, parentCommitSha);
    const newTreeSha = await this.github.createTree(config, entries, baseCommit.treeSha);
    const newCommitSha = await this.github.createCommit(
      config,
      commitMessage,
      newTreeSha,
      [parentCommitSha]
    );
    await this.updateBranchRefGuarded(config, newCommitSha);
    return newCommitSha;
  }
  async pushEmptyRepoBootstrap(config, toUpload, localFiles, commitMessage) {
    if (toUpload.length === 0) {
      throw new Error("N\xE3o h\xE1 arquivos eleg\xEDveis para inicializar o reposit\xF3rio vazio.");
    }
    const firstPath = toUpload[0];
    const firstSnapshot = localFiles.get(firstPath);
    if (!firstSnapshot) {
      throw new Error(`Snapshot local ausente para "${firstPath}".`);
    }
    const firstBytes = await this.vault.readBinary(firstPath);
    const firstSha256 = await sha256Hex(firstBytes);
    const initial = await this.github.createInitialFileViaContentsApi(
      config,
      firstPath,
      arrayBufferToBase64(firstBytes),
      commitMessage
    );
    const firstRecord = {
      path: firstPath,
      sha256: firstSha256,
      blobSha: initial.blobSha,
      mtime: firstSnapshot.mtime,
      size: firstSnapshot.size
    };
    const remainingPaths = toUpload.slice(1);
    if (remainingPaths.length === 0) {
      return {
        commitSha: initial.commitSha,
        uploadedRecords: [firstRecord]
      };
    }
    const remainingRecords = await this.uploadLocalBlobs(config, remainingPaths, localFiles);
    const entries = remainingRecords.map((record) => ({
      path: record.path,
      sha: record.blobSha,
      mode: "100644",
      type: "blob"
    }));
    const finalCommitSha = await this.commitAndPushTree(
      config,
      initial.commitSha,
      entries,
      commitMessage
    );
    return {
      commitSha: finalCommitSha,
      uploadedRecords: [firstRecord, ...remainingRecords]
    };
  }
  async pushStandardAtomic(config, headCommitSha, toUpload, deletedPaths, localFiles, commitMessage) {
    const uploadedRecords = await this.uploadLocalBlobs(config, toUpload, localFiles);
    const entries = [
      ...uploadedRecords.map((record) => ({
        path: record.path,
        sha: record.blobSha,
        mode: "100644",
        type: "blob"
      })),
      ...deletedPaths.map((path) => ({
        path,
        sha: null,
        mode: "100644",
        type: "blob"
      }))
    ];
    const newCommitSha = await this.commitAndPushTree(
      config,
      headCommitSha,
      entries,
      commitMessage
    );
    return {
      commitSha: newCommitSha,
      uploadedRecords
    };
  }
};

// src/types.ts
var DEFAULT_SETTINGS = {
  repoOwner: "",
  repoName: "",
  branch: DEFAULT_BRANCH,
  githubToken: "",
  includeConfigDir: false,
  excludePatterns: [".obsidian/workspace.json", ".trash/*"]
};

// src/ui/conflict-modal.ts
var import_obsidian2 = require("obsidian");

// src/util/conflict-diff.ts
function splitLines(text) {
  if (text === "") return [];
  return text.replace(/\n$/, "").split("\n");
}
function diffLines(ours, theirs) {
  const a = splitLines(ours);
  const b = splitLines(theirs);
  const lcs = Array.from(
    { length: a.length + 1 },
    () => new Array(b.length + 1).fill(0)
  );
  for (let i2 = a.length - 1; i2 >= 0; i2--) {
    for (let j2 = b.length - 1; j2 >= 0; j2--) {
      lcs[i2][j2] = a[i2] === b[j2] ? lcs[i2 + 1][j2 + 1] + 1 : Math.max(lcs[i2 + 1][j2], lcs[i2][j2 + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ kind: "same", text: a[i] });
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      out.push({ kind: "removed", text: a[i] });
      i++;
    } else {
      out.push({ kind: "added", text: b[j] });
      j++;
    }
  }
  while (i < a.length) out.push({ kind: "removed", text: a[i++] });
  while (j < b.length) out.push({ kind: "added", text: b[j++] });
  return out;
}

// src/ui/conflict-modal.ts
var ConflictResolutionModal = class _ConflictResolutionModal extends import_obsidian2.Modal {
  constructor(options) {
    super(options.app);
    this.options = options;
    this.resolved = false;
  }
  /**
   * Opens the modal and resolves once the user chooses an action or closes the dialog.
   */
  static prompt(app, input) {
    return new Promise((resolve) => {
      const modal = new _ConflictResolutionModal({
        app,
        path: input.path,
        localContent: input.localContent,
        remoteContent: input.remoteContent,
        onResolve: resolve
      });
      modal.open();
    });
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("manual-github-vault-sync-conflict-modal");
    contentEl.createEl("h2", { text: "Conflito de Sincroniza\xE7\xE3o" });
    contentEl.createEl("p", {
      cls: "manual-github-vault-sync-conflict-path",
      text: `Arquivo: ${this.options.path}`
    });
    const diffEl = contentEl.createDiv({ cls: "manual-github-vault-sync-diff" });
    const lines = diffLines(this.options.localContent, this.options.remoteContent);
    for (const line of lines) {
      if (line.kind === "removed") {
        diffEl.createDiv({
          cls: "manual-github-vault-sync-removed",
          text: `- ${line.text}`
        });
      } else if (line.kind === "added") {
        diffEl.createDiv({
          cls: "manual-github-vault-sync-added",
          text: `+ ${line.text}`
        });
      } else {
        diffEl.createDiv({ text: `  ${line.text}` });
      }
    }
    const columnsEl = contentEl.createDiv({ cls: "manual-github-vault-sync-conflict-columns" });
    const localCol = columnsEl.createDiv({ cls: "manual-github-vault-sync-conflict-column" });
    localCol.createDiv({
      cls: "manual-github-vault-sync-conflict-label",
      text: "Local (este dispositivo)"
    });
    localCol.createEl("pre", { text: this.options.localContent });
    const remoteCol = columnsEl.createDiv({ cls: "manual-github-vault-sync-conflict-column" });
    remoteCol.createDiv({
      cls: "manual-github-vault-sync-conflict-label",
      text: "Remoto (GitHub)"
    });
    remoteCol.createEl("pre", { text: this.options.remoteContent });
    const buttonsEl = contentEl.createDiv({ cls: "manual-github-vault-sync-conflict-buttons" });
    this.createActionButton(buttonsEl, "Manter Local", "keep-local");
    this.createActionButton(buttonsEl, "Sobrescrever com Remoto", "use-remote");
    this.createActionButton(buttonsEl, "Salvar Ambos", "save-both", "mod-cta");
  }
  onClose() {
    this.contentEl.empty();
    this.finish("save-both", false);
  }
  createActionButton(container, label, choice, extraClass) {
    const button = container.createEl("button", {
      text: label,
      cls: extraClass,
      attr: { type: "button" }
    });
    button.onClickEvent(() => {
      this.finish(choice, true);
    });
  }
  finish(choice, shouldClose) {
    if (this.resolved) {
      return;
    }
    this.resolved = true;
    this.options.onResolve(choice);
    if (shouldClose) {
      this.close();
    }
  }
};

// src/ui/settings-tab.ts
var import_obsidian3 = require("obsidian");
var ManualGitHubSyncSettingTab = class extends import_obsidian3.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    new import_obsidian3.Setting(containerEl).setName("Manual GitHub Vault Sync").setHeading();
    new import_obsidian3.Setting(containerEl).setName("GitHub Owner").setDesc("Usu\xE1rio ou organiza\xE7\xE3o propriet\xE1ria do reposit\xF3rio privado no GitHub.").addText(
      (text) => text.setPlaceholder("ex: meu-usuario").setValue(this.plugin.settings.repoOwner).onChange(async (value) => {
        this.plugin.settings.repoOwner = value.trim();
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian3.Setting(containerEl).setName("Repository Name").setDesc("Nome do reposit\xF3rio privado no GitHub.").addText(
      (text) => text.setPlaceholder("ex: meu-cofre-obsidian").setValue(this.plugin.settings.repoName).onChange(async (value) => {
        this.plugin.settings.repoName = value.trim();
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian3.Setting(containerEl).setName("Branch").setDesc("Branch alvo para Pull e Push (padr\xE3o: main).").addText(
      (text) => text.setPlaceholder(DEFAULT_BRANCH).setValue(this.plugin.settings.branch).onChange(async (value) => {
        this.plugin.settings.branch = value.trim() || DEFAULT_BRANCH;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian3.Setting(containerEl).setName("Fine-grained PAT").setDesc(
      "Token pessoal com permiss\xE3o Contents: Read and write. Armazenado apenas localmente em data.json e nunca sincronizado."
    ).addText((text) => {
      text.inputEl.type = "password";
      text.inputEl.autocomplete = "off";
      text.setPlaceholder("github_pat_...").setValue(this.plugin.settings.githubToken).onChange(async (value) => {
        this.plugin.settings.githubToken = value.trim();
        await this.plugin.saveSettings();
      });
    });
    new import_obsidian3.Setting(containerEl).setName("Sincronizar pasta .obsidian/").setDesc(
      "Inclui configura\xE7\xF5es, temas e snippets da pasta de configura\xE7\xE3o. Por seguran\xE7a, data.json e sync-state.json deste plugin s\xE3o sempre bloqueados."
    ).addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.includeConfigDir).onChange(async (value) => {
        this.plugin.settings.includeConfigDir = value;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian3.Setting(containerEl).setName("Pastas/Padr\xF5es Exclu\xEDdos").setDesc(
      "Padr\xF5es separados por v\xEDrgula (ex.: .obsidian/workspace.json, .trash/*, privado/*). Regras de seguran\xE7a (.git, data.json, sync-state.json) permanecem sempre ativas."
    ).addTextArea(
      (textArea) => textArea.setPlaceholder(".obsidian/workspace.json, .trash/*").setValue(formatExcludePatternsInput(this.plugin.settings.excludePatterns)).onChange(async (value) => {
        this.plugin.settings.excludePatterns = parseExcludePatternsInput(value);
        await this.plugin.saveSettings();
      })
    );
    const diagnosticSetting = new import_obsidian3.Setting(containerEl).setName("Diagn\xF3stico de Conex\xE3o").setDesc("Verifica autentica\xE7\xE3o, permiss\xE3o de escrita e exist\xEAncia da branch no GitHub.");
    const resultBox = containerEl.createDiv({
      cls: "manual-github-vault-sync-connection-result"
    });
    diagnosticSetting.addButton((button) => {
      button.setButtonText("Testar Conex\xE3o & Permiss\xF5es").setCta();
      button.onClick(async () => {
        button.setDisabled(true);
        button.setButtonText("Testando\u2026");
        try {
          const result = await this.plugin.testConnection();
          this.renderDiagnosticResult(resultBox, result);
        } catch (err) {
          const rawMessage = err instanceof Error ? err.message : String(err);
          const safeMessage = this.sanitizeWithToken(rawMessage);
          this.renderDiagnosticError(resultBox, safeMessage);
        } finally {
          button.setDisabled(false);
          button.setButtonText("Testar Conex\xE3o & Permiss\xF5es");
        }
      });
    });
  }
  sanitizeWithToken(message) {
    return sanitizeMessageWithToken(message, this.plugin.settings.githubToken);
  }
  renderDiagnosticResult(resultBox, result) {
    resultBox.empty();
    resultBox.toggleClass("is-ok", result.ok);
    resultBox.toggleClass("is-error", !result.ok);
    const safeMessage = this.sanitizeWithToken(result.message);
    resultBox.createEl("div", { text: safeMessage });
    if (result.status <= 0) {
      return;
    }
    const details = resultBox.createEl("ul");
    details.createEl("li", {
      text: `Reposit\xF3rio: ${this.sanitizeWithToken(result.repoFullName)} (HTTP ${result.status})`
    });
    if (result.status === 200) {
      details.createEl("li", {
        text: `Permiss\xE3o de escrita (Push): ${result.canPush ? "Sim (Contents: Read and write)" : "N\xE3o (somente leitura ou sem acesso)"}`
      });
      details.createEl("li", {
        text: result.isEmptyRepo ? "Branch: Reposit\xF3rio vazio (pronto para Push inicial)" : result.branchExists ? "Branch: Encontrada" : "Branch: Ainda n\xE3o existe remotamente"
      });
      if (result.headCommitSha) {
        details.createEl("li", {
          text: `Commit HEAD: ${result.headCommitSha.slice(0, 7)}`
        });
      }
    }
  }
  renderDiagnosticError(resultBox, safeMessage) {
    resultBox.empty();
    resultBox.toggleClass("is-ok", false);
    resultBox.toggleClass("is-error", true);
    resultBox.createEl("div", { text: safeMessage });
  }
};

// src/ui/status-bar.ts
var STATUS_LABELS = {
  idle: "\u2713 Atualizado",
  pulling: "Baixando do GitHub\u2026",
  pushing: "Enviando ao GitHub\u2026",
  conflict: "\u26A0 Conflito",
  error: "\u2717 Erro de sync",
  testing: "Testando GitHub\u2026"
};
var StatusBarItem = class {
  constructor(plugin) {
    this.clickHandler = null;
    this.el = plugin.addStatusBarItem();
    this.el.addClass("manual-github-vault-sync-status");
    this.el.onClickEvent(() => {
      var _a;
      (_a = this.clickHandler) == null ? void 0 : _a.call(this);
    });
    this.set("idle");
  }
  /**
   * Updates the status bar label, CSS state classes, and accessible aria-label.
   */
  set(status, detail) {
    const label = STATUS_LABELS[status];
    this.el.setText(label);
    this.el.toggleClass(
      "is-syncing",
      status === "pulling" || status === "pushing" || status === "testing"
    );
    this.el.toggleClass("is-error", status === "error");
    this.el.toggleClass("is-conflict", status === "conflict");
    this.el.setAttribute("aria-label", detail ? `${label}: ${detail}` : label);
  }
  /**
   * Registers the callback invoked when the user clicks the status bar item.
   */
  onClick(cb) {
    this.clickHandler = cb;
  }
};

// src/ui/status-modal.ts
var import_obsidian4 = require("obsidian");
var LocalStatusModal = class extends import_obsidian4.Modal {
  constructor(app, summary) {
    super(app);
    this.summary = summary;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("manual-github-vault-sync-status-modal");
    contentEl.createEl("h2", { text: "Status Local do Cofre" });
    const { created, modified, deleted, unchangedCount, skippedUnsafe } = this.summary;
    const hasChanges = created.length > 0 || modified.length > 0 || deleted.length > 0;
    const overviewEl = contentEl.createDiv({ cls: "manual-github-vault-sync-status-section" });
    overviewEl.createEl("p", {
      text: `Criados: ${created.length} | Modificados: ${modified.length} | Removidos: ${deleted.length} | Sem altera\xE7\xF5es: ${unchangedCount}`
    });
    if (!hasChanges) {
      overviewEl.createEl("p", {
        cls: "manual-github-vault-sync-status-empty",
        text: "Nenhuma altera\xE7\xE3o pendente no cofre."
      });
    }
    this.renderPathListSection(contentEl, "Criados", created);
    this.renderPathListSection(contentEl, "Modificados", modified);
    this.renderPathListSection(contentEl, "Removidos", deleted);
    if (skippedUnsafe.length > 0) {
      const unsafeSection = contentEl.createDiv({
        cls: "manual-github-vault-sync-status-section"
      });
      unsafeSection.createEl("h3", {
        text: `Ignorados por seguran\xE7a (${skippedUnsafe.length})`
      });
      const listEl = unsafeSection.createEl("ul", {
        cls: "manual-github-vault-sync-blocked-paths"
      });
      for (const item of skippedUnsafe) {
        listEl.createEl("li", {
          text: `${item.path} \u2014 ${item.kind}: ${item.detail}`
        });
      }
    }
    const actionsEl = contentEl.createDiv({ cls: "manual-github-vault-sync-status-actions" });
    const closeBtn = actionsEl.createEl("button", {
      text: "Fechar",
      attr: { type: "button" }
    });
    closeBtn.onClickEvent(() => {
      this.close();
    });
  }
  onClose() {
    this.contentEl.empty();
  }
  renderPathListSection(container, title, paths) {
    if (paths.length === 0) {
      return;
    }
    const section = container.createDiv({ cls: "manual-github-vault-sync-status-section" });
    section.createEl("h3", { text: `${title} (${paths.length})` });
    const listEl = section.createEl("ul");
    for (const filePath of paths) {
      listEl.createEl("li", { text: filePath });
    }
  }
};

// src/main.ts
var ObsidianVaultAdapter = class {
  constructor(app) {
    this.app = app;
  }
  getConfigDir() {
    return this.app.vault.configDir;
  }
  listVaultFiles() {
    return this.app.vault.getFiles().map((file) => ({
      path: file.path,
      mtime: file.stat.mtime,
      size: file.stat.size
    }));
  }
  async listConfigFiles() {
    const adapter = this.app.vault.adapter;
    const rootDir = (0, import_obsidian5.normalizePath)(this.getConfigDir());
    if (!rootDir || !await adapter.exists(rootDir)) {
      return [];
    }
    const results = [];
    const queue = [rootDir];
    const visited = /* @__PURE__ */ new Set();
    while (queue.length > 0) {
      const currentDir = queue.shift();
      if (visited.has(currentDir)) {
        continue;
      }
      visited.add(currentDir);
      const listed = await adapter.list(currentDir);
      for (const rawFilePath of listed.files) {
        const filePath = (0, import_obsidian5.normalizePath)(rawFilePath);
        const stat = await adapter.stat(filePath);
        if (stat && stat.type === "file") {
          results.push({
            path: filePath,
            mtime: stat.mtime,
            size: stat.size
          });
        }
      }
      for (const rawFolderPath of listed.folders) {
        const folderPath = (0, import_obsidian5.normalizePath)(rawFolderPath);
        if (folderPath && !visited.has(folderPath)) {
          queue.push(folderPath);
        }
      }
    }
    return results;
  }
  async ensureParentDirs(path) {
    const adapter = this.app.vault.adapter;
    const normalized = (0, import_obsidian5.normalizePath)(path);
    const segments = normalized.split("/").filter((segment) => segment.length > 0);
    if (segments.length <= 1) {
      return;
    }
    for (let i = 1; i < segments.length; i++) {
      const dir = segments.slice(0, i).join("/");
      if (!await adapter.exists(dir)) {
        try {
          await adapter.mkdir(dir);
        } catch (err) {
          if (!await adapter.exists(dir)) {
            throw err;
          }
        }
      }
    }
  }
  async readBinary(path) {
    return this.app.vault.adapter.readBinary((0, import_obsidian5.normalizePath)(path));
  }
  async writeBinary(path, data) {
    const normalized = (0, import_obsidian5.normalizePath)(path);
    await this.ensureParentDirs(normalized);
    await this.app.vault.adapter.writeBinary(normalized, data);
  }
  async deleteFile(path) {
    await this.app.vault.adapter.remove((0, import_obsidian5.normalizePath)(path));
  }
  async exists(path) {
    return this.app.vault.adapter.exists((0, import_obsidian5.normalizePath)(path));
  }
  async readText(path) {
    return this.app.vault.adapter.read((0, import_obsidian5.normalizePath)(path));
  }
  async writeText(path, content) {
    const normalized = (0, import_obsidian5.normalizePath)(path);
    await this.ensureParentDirs(normalized);
    await this.app.vault.adapter.write(normalized, content);
  }
};
var ManualGitHubVaultSyncPlugin = class extends import_obsidian5.Plugin {
  constructor() {
    super(...arguments);
    this.settings = {
      ...DEFAULT_SETTINGS,
      excludePatterns: [...DEFAULT_SETTINGS.excludePatterns]
    };
    this.isSyncing = false;
    this.pullRibbonEl = null;
    this.pushRibbonEl = null;
  }
  async onload() {
    await this.loadSettings();
    this.github = new GitHubClient();
    const vaultAdapter = new ObsidianVaultAdapter(this.app);
    this.engine = new SyncEngine({
      vault: vaultAdapter,
      github: this.github,
      conflicts: {
        resolveTextConflict: (input) => ConflictResolutionModal.prompt(this.app, input)
      },
      platform: {
        isMobile: import_obsidian5.Platform.isMobile
      }
    });
    this.statusBar = new StatusBarItem(this);
    this.statusBar.onClick(() => {
      void this.showLocalStatus();
    });
    this.addSettingTab(new ManualGitHubSyncSettingTab(this.app, this));
    this.addCommand({
      id: "pull",
      name: "Manual GitHub Sync: Pull (Baixar altera\xE7\xF5es do GitHub)",
      callback: () => {
        void this.runPull();
      }
    });
    this.addCommand({
      id: "push",
      name: "Manual GitHub Sync: Push (Enviar altera\xE7\xF5es para o GitHub)",
      callback: () => {
        void this.runPush();
      }
    });
    this.addCommand({
      id: "status",
      name: "Manual GitHub Sync: Verificar Status / Diff Local",
      callback: () => {
        void this.showLocalStatus();
      }
    });
    this.pullRibbonEl = this.addRibbonIcon("download-cloud", "Manual GitHub Sync: Pull", () => {
      void this.runPull();
    });
    this.pullRibbonEl.addClass("manual-github-vault-sync-ribbon");
    this.pushRibbonEl = this.addRibbonIcon("upload-cloud", "Manual GitHub Sync: Push", () => {
      void this.runPush();
    });
    this.pushRibbonEl.addClass("manual-github-vault-sync-ribbon");
  }
  async loadSettings() {
    const saved = await this.loadData();
    this.settings = {
      repoOwner: typeof (saved == null ? void 0 : saved.repoOwner) === "string" ? saved.repoOwner : DEFAULT_SETTINGS.repoOwner,
      repoName: typeof (saved == null ? void 0 : saved.repoName) === "string" ? saved.repoName : DEFAULT_SETTINGS.repoName,
      branch: typeof (saved == null ? void 0 : saved.branch) === "string" ? saved.branch : DEFAULT_SETTINGS.branch,
      githubToken: typeof (saved == null ? void 0 : saved.githubToken) === "string" ? saved.githubToken : DEFAULT_SETTINGS.githubToken,
      includeConfigDir: typeof (saved == null ? void 0 : saved.includeConfigDir) === "boolean" ? saved.includeConfigDir : DEFAULT_SETTINGS.includeConfigDir,
      excludePatterns: Array.isArray(saved == null ? void 0 : saved.excludePatterns) ? saved.excludePatterns.filter((item) => typeof item === "string") : [...DEFAULT_SETTINGS.excludePatterns]
    };
  }
  async saveSettings() {
    await this.saveData(this.settings);
  }
  async runPull() {
    if (!this.acquireSyncLock()) {
      return null;
    }
    try {
      const result = await this.engine.pull(this.getGitHubConfig(), {
        includeConfigDir: this.settings.includeConfigDir,
        excludePatterns: this.settings.excludePatterns,
        onStatusChange: (status, detail) => this.updateStatus(status, detail)
      });
      this.notifyPullResult(result);
      return result;
    } catch (err) {
      this.handleSyncError(err);
      return null;
    } finally {
      this.isSyncing = false;
    }
  }
  async runPush() {
    if (!this.acquireSyncLock()) {
      return null;
    }
    try {
      const result = await this.engine.push(this.getGitHubConfig(), {
        includeConfigDir: this.settings.includeConfigDir,
        excludePatterns: this.settings.excludePatterns,
        onStatusChange: (status, detail) => this.updateStatus(status, detail)
      });
      this.notifyPushResult(result);
      return result;
    } catch (err) {
      this.handleSyncError(err);
      return null;
    } finally {
      this.isSyncing = false;
    }
  }
  async showLocalStatus() {
    if (!this.acquireSyncLock()) {
      return;
    }
    let summary = null;
    try {
      summary = await this.engine.getLocalStatus({
        includeConfigDir: this.settings.includeConfigDir,
        excludePatterns: this.settings.excludePatterns
      });
    } catch (err) {
      this.handleSyncError(err);
    } finally {
      this.isSyncing = false;
    }
    if (summary) {
      new LocalStatusModal(this.app, summary).open();
    }
  }
  async testConnection() {
    const config = this.getGitHubConfig();
    if (!config.repoOwner.trim() || !config.repoName.trim() || !config.branch.trim() || !config.githubToken.trim()) {
      return {
        ok: false,
        status: 0,
        repoFullName: `${config.repoOwner.trim()}/${config.repoName.trim()}`,
        canPush: false,
        branchExists: false,
        isEmptyRepo: false,
        headCommitSha: null,
        message: "Preencha GitHub Owner, Repository Name, Branch e Fine-grained PAT antes de testar a conex\xE3o."
      };
    }
    if (!this.isSyncing) {
      this.updateStatus("testing");
    }
    try {
      const result = await this.github.testConnection({
        repoOwner: config.repoOwner.trim(),
        repoName: config.repoName.trim(),
        branch: config.branch.trim(),
        githubToken: config.githubToken.trim()
      });
      if (!this.isSyncing) {
        this.updateStatus(result.ok ? "idle" : "error", result.ok ? void 0 : result.message);
      }
      return result;
    } catch (err) {
      const safeMessage = this.sanitizeWithCurrentToken(
        err instanceof Error ? err.message : String(err)
      );
      if (!this.isSyncing) {
        this.updateStatus("error", safeMessage);
      }
      return {
        ok: false,
        status: 0,
        repoFullName: `${config.repoOwner.trim()}/${config.repoName.trim()}`,
        canPush: false,
        branchExists: false,
        isEmptyRepo: false,
        headCommitSha: null,
        message: safeMessage
      };
    }
  }
  acquireSyncLock() {
    if (this.isSyncing) {
      new import_obsidian5.Notice("Sincroniza\xE7\xE3o j\xE1 em andamento. Aguarde a conclus\xE3o.");
      return false;
    }
    this.isSyncing = true;
    return true;
  }
  getGitHubConfig() {
    return {
      repoOwner: this.settings.repoOwner,
      repoName: this.settings.repoName,
      branch: this.settings.branch,
      githubToken: this.settings.githubToken
    };
  }
  updateStatus(status, detail) {
    var _a, _b, _c, _d, _e, _f;
    const safeDetail = detail ? this.sanitizeWithCurrentToken(detail) : void 0;
    this.statusBar.set(status, safeDetail);
    (_a = this.pullRibbonEl) == null ? void 0 : _a.toggleClass("is-syncing", status === "pulling");
    (_b = this.pushRibbonEl) == null ? void 0 : _b.toggleClass("is-syncing", status === "pushing");
    (_c = this.pullRibbonEl) == null ? void 0 : _c.toggleClass("is-error", status === "error");
    (_d = this.pushRibbonEl) == null ? void 0 : _d.toggleClass("is-error", status === "error");
    (_e = this.pullRibbonEl) == null ? void 0 : _e.toggleClass("is-conflict", status === "conflict");
    (_f = this.pushRibbonEl) == null ? void 0 : _f.toggleClass("is-conflict", status === "conflict");
  }
  sanitizeWithCurrentToken(message) {
    return sanitizeMessageWithToken(message, this.settings.githubToken);
  }
  handleSyncError(err) {
    const rawMessage = err instanceof Error ? err.message : String(err);
    const safeMessage = this.sanitizeWithCurrentToken(rawMessage);
    this.updateStatus("error", safeMessage);
    new import_obsidian5.Notice(`${PLUGIN_NAME}: ${safeMessage}`);
  }
  notifyPullResult(result) {
    if (result.status === "empty-repo") {
      new import_obsidian5.Notice("Reposit\xF3rio remoto est\xE1 vazio. Nenhuma altera\xE7\xE3o baixada.");
    } else if (result.status === "up-to-date") {
      new import_obsidian5.Notice("Cofre j\xE1 est\xE1 atualizado com o GitHub.");
    } else {
      new import_obsidian5.Notice(
        `Pull conclu\xEDdo: ${result.downloaded} baixado(s), ${result.deleted} removido(s), ${result.conflictsResolved} conflito(s) resolvido(s).`
      );
    }
    for (const warning of result.warnings) {
      new import_obsidian5.Notice(this.sanitizeWithCurrentToken(warning));
    }
    const unwarnedPaths = /* @__PURE__ */ new Set();
    for (const item of result.skippedUnsafe) {
      const alreadyWarned = result.warnings.some(
        (warning) => warning.includes(`"${item.path}"`) || warning.split(/\s+/).includes(item.path)
      );
      if (!alreadyWarned) {
        unwarnedPaths.add(item.path);
      }
    }
    if (unwarnedPaths.size > 0) {
      new import_obsidian5.Notice(`${unwarnedPaths.size} arquivo(s) ignorado(s) por seguran\xE7a de caminho.`);
    }
  }
  notifyPushResult(result) {
    if (result.status === "no-changes") {
      new import_obsidian5.Notice("Nenhuma altera\xE7\xE3o local para enviar ao GitHub.");
    } else {
      new import_obsidian5.Notice(`Push conclu\xEDdo: ${result.uploaded} enviado(s), ${result.deleted} removido(s).`);
    }
    const uniqueUnsafeCount = new Set(result.skippedUnsafe.map((item) => item.path)).size;
    if (uniqueUnsafeCount > 0) {
      new import_obsidian5.Notice(`${uniqueUnsafeCount} arquivo(s) ignorado(s) por seguran\xE7a de caminho.`);
    }
  }
};
