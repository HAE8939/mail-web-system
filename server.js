const http = require("node:http");
const https = require("node:https");
const net = require("node:net");
const tls = require("node:tls");
const fs = require("node:fs/promises");
const path = require("node:path");

const HOST = process.env.MAIL_SERVICE_HOST || "127.0.0.1";
const PORT = Number(process.env.MAIL_SERVICE_PORT || process.env.PORT || 8787);
const SERVICE_PASSWORD = process.env.MAIL_SERVICE_PASSWORD || "";
const MAIL_PROXY = process.env.MAIL_PROXY || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || "";
const ALLOWED_ORIGINS = parseAllowedOrigins(process.env.MAIL_ALLOWED_ORIGINS || "");
const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 10;
const OUTLOOK_CLIENT_ID = "9e5f94bc-e8a4-4e73-b8be-63364c29d753";
const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const ACCOUNTS_FILE = process.env.ACCOUNTS_FILE || path.join(ROOT_DIR, "data", "accounts.json");
const GRAPH_BASE = "https://graph.microsoft.com/v1.0";
const TOKEN_TIMEOUT_MS = 20000;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8"
};

const SAFE_STATIC_FILES = new Set(["index.html", "app.js", "styles.css"]);

function createServer() {
  return http.createServer(async (request, response) => {
    try {
      setCorsHeaders(request, response);

      if (request.method === "OPTIONS") {
        response.writeHead(204);
        response.end();
        return;
      }

      const url = new URL(request.url, `http://${request.headers.host || `${HOST}:${PORT}`}`);

      if (request.method === "GET" && url.pathname === "/health") {
        sendJson(response, 200, {
          ok: true,
          service: "local-mail-reader",
          servicePasswordRequired: Boolean(SERVICE_PASSWORD),
          proxyEnabled: Boolean(MAIL_PROXY),
          accountsFile: ACCOUNTS_FILE,
          defaultLimit: DEFAULT_LIMIT,
          maxLimit: MAX_LIMIT
        });
        return;
      }

      if (request.method === "GET" && url.pathname === "/api/accounts") {
        await handleGetAccounts(response);
        return;
      }

      if (request.method === "PUT" && url.pathname === "/api/accounts") {
        await handlePutAccounts(request, response);
        return;
      }

      if (request.method === "POST" && url.pathname === "/api/check-account") {
        await handleCheckAccount(request, response);
        return;
      }

      if (request.method === "POST" && url.pathname === "/api/mail-all") {
        await handleMailAll(request, response);
        return;
      }

      if (request.method === "POST" && url.pathname === "/api/auth/device/start") {
        await handleDeviceStart(request, response);
        return;
      }

      if (request.method === "POST" && url.pathname === "/api/auth/device/poll") {
        await handleDevicePoll(request, response);
        return;
      }

      if (request.method === "GET") {
        await serveStatic(url.pathname, response);
        return;
      }

      sendJson(response, 405, errorPayload("method_not_allowed"));
    } catch (error) {
      console.error(`[local-mail-reader] ${error.message}`);
      sendJson(response, 500, errorPayload("server_error"));
    }
  });
}

async function handleGetAccounts(response) {
  const store = await readAccountsStore();
  sendJson(response, 200, {
    ok: true,
    accounts: store.accounts,
    savedAt: store.savedAt || null,
    count: store.accounts.length
  });
}

async function handlePutAccounts(request, response) {
  const payload = await readJson(request);
  const accounts = Array.isArray(payload.accounts) ? payload.accounts.map(normalizeStoredAccount) : [];
  const savedAt = new Date().toISOString();
  await writeAccountsStore({ version: 1, savedAt, accounts });
  sendJson(response, 200, {
    ok: true,
    savedAt,
    count: accounts.length
  });
}

async function handleCheckAccount(request, response) {
  const payload = await readJson(request);
  const passwordError = verifyServicePassword(payload);
  if (passwordError) {
    sendJson(response, statusToHttp(passwordError.status), passwordError);
    return;
  }

  const check = await checkAccount(payload);
  sendJson(response, statusToHttp(check.status), publicCheckResult(check));
}

async function handleMailAll(request, response) {
  const payload = await readJson(request);
  const passwordError = verifyServicePassword(payload);
  if (passwordError) {
    sendJson(response, statusToHttp(passwordError.status), passwordError);
    return;
  }

  const check = await checkAccount(payload, { includeToken: true, mailbox: payload.mailbox });
  if (!check.ok) {
    sendJson(response, statusToHttp(check.status), publicCheckResult(check));
    return;
  }

  try {
    const folder = normalizeMailbox(payload.mailbox);
    const limit = clampLimit(payload.limit);
    const params = new URLSearchParams({
      "$top": String(limit),
      "$orderby": "receivedDateTime desc",
      "$select": "id,subject,from,sender,receivedDateTime,sentDateTime,bodyPreview,body"
    });
    const graph = await fetchGraphJson(
      `/me/mailFolders/${encodeURIComponent(folder)}/messages?${params.toString()}`,
      check.accessToken,
      { Prefer: 'outlook.body-content-type="html"' }
    );
    const messages = Array.isArray(graph.value) ? graph.value.map(normalizeGraphMessage) : [];

    sendJson(response, 200, {
      ok: true,
      status: "ok",
      mailbox: folder,
      limit,
      count: messages.length,
      messages
    });
  } catch (error) {
    const status = classifyGraphError(error);
    sendJson(response, statusToHttp(status), errorPayload(status, error));
  }
}

async function handleDeviceStart(request, response) {
  const payload = await readJson(request);
  const passwordError = verifyServicePassword(payload);
  if (passwordError) {
    sendJson(response, statusToHttp(passwordError.status), passwordError);
    return;
  }

  if (!String(payload.clientId || "").trim()) {
    sendJson(response, 400, errorPayload("missing_fields", null, { missing: ["clientId"] }));
    return;
  }

  try {
    const data = await startDeviceCode(payload.clientId);
    sendJson(response, 200, {
      ok: true,
      status: "authorization_pending",
      clientId: payload.clientId,
      deviceCode: data.device_code,
      authority: data.authority,
      userCode: data.user_code,
      verificationUri: data.verification_uri,
      verificationUriComplete: data.verification_uri_complete || "",
      expiresIn: data.expires_in,
      interval: data.interval || 5,
      message: data.message || "请打开微软授权页面并输入设备码完成登录。"
    });
  } catch (error) {
    sendJson(response, statusToHttp(classifyTokenError(error)), errorPayload(classifyTokenError(error), error));
  }
}

async function handleDevicePoll(request, response) {
  const payload = await readJson(request);
  const passwordError = verifyServicePassword(payload);
  if (passwordError) {
    sendJson(response, statusToHttp(passwordError.status), passwordError);
    return;
  }

  if (!String(payload.clientId || "").trim() || !String(payload.deviceCode || "").trim()) {
    sendJson(response, 400, errorPayload("missing_fields", null, { missing: ["clientId", "deviceCode"] }));
    return;
  }

  try {
    const token = await pollDeviceToken(payload.clientId, payload.deviceCode, payload.authority);
    let graphEmail = "";
    try {
      const profile = await fetchGraphJson("/me?$select=id,displayName,mail,userPrincipalName", token.access_token);
      graphEmail = getProfileEmail(profile);
    } catch {
      graphEmail = "";
    }
    sendJson(response, 200, {
      ok: true,
      status: "ok",
      refreshToken: token.refresh_token || "",
      expiresIn: token.expires_in || 0,
      scope: token.scope || "",
      graphEmail,
      message: "重新授权成功，已拿到新的 refresh token。"
    });
  } catch (error) {
    const oauthText = `${error.oauthError || ""} ${error.message || ""}`;
    if (/authorization_pending/i.test(oauthText)) {
      sendJson(response, 202, {
        ok: false,
        status: "authorization_pending",
        code: "authorization_pending",
        message: "微软还没有确认登录完成，请完成页面上的授权后再检查。"
      });
      return;
    }
    if (/slow_down/i.test(oauthText)) {
      sendJson(response, 429, {
        ok: false,
        status: "slow_down",
        code: "slow_down",
        message: "轮询太频繁，请等几秒后再检查。"
      });
      return;
    }
    if (/expired_token/i.test(oauthText)) {
      sendJson(response, 410, {
        ok: false,
        status: "device_code_expired",
        code: "device_code_expired",
        message: "设备码已过期，请重新获取授权码。"
      });
      return;
    }
    sendJson(response, statusToHttp(classifyTokenError(error)), errorPayload(classifyTokenError(error), error));
  }
}

async function checkAccount(payload, options = {}) {
  const missing = getMissingAccountFields(payload);
  if (missing.length) {
    return errorPayload("missing_fields", null, { missing });
  }

  let token;
  try {
    token = await exchangeRefreshToken(payload.clientId, payload.refreshToken);
  } catch (error) {
    return errorPayload(classifyTokenError(error), error);
  }

  const accessToken = token.access_token;
  let profile = null;
  try {
    profile = await fetchGraphJson("/me?$select=id,displayName,mail,userPrincipalName", accessToken);
  } catch (error) {
    const status = classifyGraphError(error);
    if (status === "refresh_expired" || status === "network_error") {
      return errorPayload(status, error);
    }
  }

  const profileEmail = getProfileEmail(profile);
  if (profileEmail && !emailMatches(payload.email, profileEmail)) {
    return errorPayload("account_mismatch", null, {
      email: payload.email,
      graphEmail: profileEmail
    });
  }

  try {
    const folder = normalizeMailbox(options.mailbox || "inbox");
    await fetchGraphJson(
      `/me/mailFolders/${encodeURIComponent(folder)}/messages?$top=1&$select=id`,
      accessToken
    );
  } catch (error) {
    return errorPayload(classifyGraphError(error), error);
  }

  return {
    ok: true,
    status: "ok",
    message: "账号体检通过，refresh token 可用，Graph 邮件权限正常。",
    email: payload.email,
    graphEmail: profileEmail || "",
    passwordLoginSupported: false,
    note: "个人微软账号不支持后台邮箱密码直登；这里通过 refresh token 和 Graph 权限确认可读邮件。",
    accessToken: options.includeToken ? accessToken : undefined
  };
}

async function exchangeRefreshToken(clientId, refreshToken) {
  const endpoints = [
    {
      name: "common-v2",
      url: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
      body: {
        client_id: clientId,
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        scope: "offline_access Mail.Read User.Read"
      }
    },
    {
      name: "consumers-v2",
      url: "https://login.microsoftonline.com/consumers/oauth2/v2.0/token",
      body: {
        client_id: clientId,
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        scope: "offline_access Mail.Read User.Read"
      }
    },
    {
      name: "common-v1",
      url: "https://login.microsoftonline.com/common/oauth2/token",
      body: {
        client_id: clientId,
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        resource: "https://graph.microsoft.com"
      }
    }
  ];

  const failures = [];
  for (const endpoint of endpoints) {
    try {
      const data = await postForm(endpoint.url, endpoint.body);
      if (data && data.access_token) return data;
      failures.push(`${endpoint.name}: no access token`);
    } catch (error) {
      failures.push(`${endpoint.name}: ${error.oauthError || error.message}`);
    }
  }

  const error = new Error(failures.join(" | "));
  error.oauthError = failures.join(" | ");
  throw error;
}

async function startDeviceCode(clientId) {
  const authorities = ["consumers", "common"];
  const failures = [];
  for (const authority of authorities) {
    try {
      const data = await postForm(`https://login.microsoftonline.com/${authority}/oauth2/v2.0/devicecode`, {
        client_id: clientId,
        scope: "offline_access Mail.Read User.Read"
      });
      return { ...data, authority };
    } catch (error) {
      failures.push(`${authority}: ${error.oauthError || error.message}`);
    }
  }

  const error = new Error(failures.join(" | "));
  error.oauthError = failures.join(" | ");
  throw error;
}

async function pollDeviceToken(clientId, deviceCode, authority = "consumers") {
  const safeAuthority = ["consumers", "common"].includes(authority) ? authority : "consumers";
  return postForm(`https://login.microsoftonline.com/${safeAuthority}/oauth2/v2.0/token`, {
    grant_type: "urn:ietf:params:oauth:grant-type:device_code",
    client_id: clientId,
    device_code: deviceCode
  });
}

async function postForm(url, fields) {
  const response = await fetchWithTimeout(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields)
  });
  const data = await readJsonResponse(response);
  if (!response.ok) {
    const error = new Error(data.error_description || data.error || `HTTP ${response.status}`);
    error.status = response.status;
    error.oauthError = [data.error, data.error_description].filter(Boolean).join(" ");
    throw error;
  }
  return data;
}

async function fetchGraphJson(pathname, accessToken, extraHeaders = {}) {
  const response = await fetchWithTimeout(`${GRAPH_BASE}${pathname}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
      ...extraHeaders
    }
  });
  const data = await readJsonResponse(response);
  if (!response.ok) {
    const graphError = data.error || {};
    const error = new Error(graphError.message || `Graph HTTP ${response.status}`);
    error.status = response.status;
    error.graphCode = graphError.code || "";
    throw error;
  }
  return data;
}

async function fetchWithTimeout(url, options = {}) {
  if (MAIL_PROXY && new URL(url).protocol === "https:") {
    return fetchWithProxy(url, options);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TOKEN_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (error) {
    const wrapped = new Error(error.name === "AbortError" ? "request_timeout" : "network_error");
    wrapped.cause = error;
    throw wrapped;
  } finally {
    clearTimeout(timer);
  }
}

function fetchWithProxy(url, options = {}) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const proxy = new URL(MAIL_PROXY);
    const headers = { ...(options.headers || {}) };
    const body = options.body == null ? null : Buffer.from(String(options.body));
    if (body && !headers["Content-Length"] && !headers["content-length"]) {
      headers["Content-Length"] = String(body.length);
    }

    const request = https.request({
      method: options.method || "GET",
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || 443,
      path: `${target.pathname}${target.search}`,
      headers,
      agent: createHttpsProxyAgent(proxy)
    }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve({
          ok: response.statusCode >= 200 && response.statusCode < 300,
          status: response.statusCode,
          text: async () => text
        });
      });
    });

    request.setTimeout(TOKEN_TIMEOUT_MS, () => {
      request.destroy(new Error("request_timeout"));
    });
    request.on("error", (error) => {
      const wrapped = new Error(error.message === "request_timeout" ? "request_timeout" : "network_error");
      wrapped.cause = error;
      reject(wrapped);
    });
    if (body) request.write(body);
    request.end();
  });
}

function createHttpsProxyAgent(proxy) {
  const agent = new https.Agent();
  agent.createConnection = (options, callback) => {
      const targetHost = options.hostname || options.host;
      const targetPort = options.port || 443;
      const proxySocket = net.connect(Number(proxy.port || 8080), proxy.hostname);
      proxySocket.setTimeout(TOKEN_TIMEOUT_MS);
      proxySocket.once("connect", () => {
        const auth = proxy.username
          ? `Proxy-Authorization: Basic ${Buffer.from(`${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString("base64")}\r\n`
          : "";
        proxySocket.write(
          `CONNECT ${targetHost}:${targetPort} HTTP/1.1\r\n` +
          `Host: ${targetHost}:${targetPort}\r\n` +
          auth +
          "Connection: close\r\n\r\n"
        );
      });
      proxySocket.once("timeout", () => proxySocket.destroy(new Error("request_timeout")));
      proxySocket.once("error", callback);

      let buffered = Buffer.alloc(0);
      proxySocket.on("data", function onData(chunk) {
        buffered = Buffer.concat([buffered, chunk]);
        const headerEnd = buffered.indexOf("\r\n\r\n");
        if (headerEnd === -1) return;

        proxySocket.off("data", onData);
        const header = buffered.slice(0, headerEnd).toString("utf8");
        if (!/^HTTP\/1\.[01] 2\d\d/i.test(header)) {
          callback(new Error("proxy_connect_failed"));
          proxySocket.destroy();
          return;
        }

        const rest = buffered.slice(headerEnd + 4);
        if (rest.length) proxySocket.unshift(rest);
        const secureSocket = tls.connect({
          socket: proxySocket,
          servername: options.servername || targetHost
        });
        secureSocket.once("secureConnect", () => callback(null, secureSocket));
        secureSocket.once("error", callback);
      });
  };
  return agent;
}

async function readJsonResponse(response) {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

function verifyServicePassword(payload) {
  if (!SERVICE_PASSWORD) return errorPayload("service_password_unconfigured");
  if (String(payload.servicePassword || "") === SERVICE_PASSWORD) return null;
  return errorPayload("service_password_invalid");
}

function getMissingAccountFields(payload) {
  const fields = ["email", "password", "clientId", "refreshToken"];
  return fields.filter((field) => !String(payload[field] || "").trim());
}

function classifyTokenError(error) {
  const text = `${error.oauthError || ""} ${error.message || ""}`;
  if (/invalid_client|AADSTS700016|not found in the directory|not be found in the directory|application with identifier/i.test(text)) {
    return "wrong_client";
  }
  if (/invalid_grant|AADSTS50173|AADSTS70000|AADSTS70008|AADSTS700082|AADSTS700084/i.test(text)) {
    return "refresh_expired";
  }
  if (/AADSTS65001|consent_required|insufficient|Mail\.Read|offline_access|invalid_scope/i.test(text)) {
    return "permission_missing";
  }
  if (/network_error|request_timeout|fetch failed/i.test(text)) return "network_error";
  return "refresh_expired";
}

function classifyGraphError(error) {
  const text = `${error.graphCode || ""} ${error.message || ""}`;
  if (error.status === 401) return "refresh_expired";
  if (error.status === 403 || /Forbidden|Authorization_RequestDenied|insufficient/i.test(text)) {
    return "permission_missing";
  }
  if (/network_error|request_timeout|fetch failed/i.test(text)) return "network_error";
  return "network_error";
}

function publicCheckResult(result) {
  const { accessToken, ...publicResult } = result;
  return publicResult;
}

function errorPayload(status, error = null, extras = {}) {
  const messages = {
    missing_fields: "账号信息不完整，邮箱、密码、clientId、refreshToken 都必须存在。",
    service_password_unconfigured: "本机服务尚未设置 MAIL_SERVICE_PASSWORD，已拒绝处理邮件请求。",
    service_password_invalid: "服务密码不正确。",
    refresh_expired: "refresh token 已失效、被撤销，或不属于当前授权应用。",
    wrong_client: "clientId 与 refresh token 不匹配，或授权应用类型不正确。",
    permission_missing: "微软授权缺少 Mail.Read / offline_access 权限，无法读取邮件。",
    account_mismatch: "refresh token 对应的微软账号与当前邮箱不一致。",
    network_error: "本机服务连接微软接口失败，请检查网络或稍后重试。",
    method_not_allowed: "请求方法不支持。",
    server_error: "本机服务处理失败。"
  };
  const solutions = {
    service_password_unconfigured: "请先在启动服务前设置 MAIL_SERVICE_PASSWORD，再重新运行 node server.js。",
    refresh_expired: "请用同一个 clientId 重新走微软授权流程，获取新的 refresh token 后导入。邮箱密码不能静默修复个人微软账号的 refresh token。",
    wrong_client: "请确认导入的 clientId 与当初生成 refresh token 的应用一致；不一致时需要重新授权生成一组匹配数据。",
    permission_missing: "请重新授权并确认包含 Mail.Read 与 offline_access 权限。",
    account_mismatch: "请确认这条记录的邮箱和 refresh token 来自同一个微软账号，必要时重新授权当前邮箱。",
    network_error: "请确认本机可以访问 login.microsoftonline.com 和 graph.microsoft.com。"
  };

  return {
    ok: false,
    status,
    code: status,
    message: messages[status] || messages.server_error,
    solution: solutions[status] || "",
    passwordLoginSupported: false,
    passwordLoginNote: "个人 Outlook/Hotmail 账号不支持后台邮箱密码直登；密码只用于确认记录完整，失效令牌需要交互式重新授权。",
    ...extras
  };
}

function statusToHttp(status) {
  const map = {
    ok: 200,
    missing_fields: 400,
    service_password_unconfigured: 503,
    service_password_invalid: 401,
    refresh_expired: 401,
    wrong_client: 400,
    permission_missing: 403,
    account_mismatch: 409,
    network_error: 502
  };
  return map[status] || 500;
}

function normalizeMailbox(mailbox) {
  const value = String(mailbox || "inbox").trim().toLowerCase();
  if (["junk", "junkemail", "junk email", "spam", "垃圾箱", "垃圾邮件"].includes(value)) return "junkemail";
  return "inbox";
}

function clampLimit(value) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_LIMIT;
  return Math.min(Math.max(parsed, 1), MAX_LIMIT);
}

function normalizeGraphMessage(message) {
  const body = message.body || {};
  const bodyType = String(body.contentType || "").toLowerCase();
  return {
    id: message.id || "",
    subject: message.subject || "",
    from: message.from || null,
    sender: message.sender || message.from || null,
    receivedDateTime: message.receivedDateTime || "",
    sentDateTime: message.sentDateTime || "",
    date: message.receivedDateTime || message.sentDateTime || "",
    bodyPreview: message.bodyPreview || "",
    body,
    html: bodyType === "html" ? body.content || "" : "",
    text: bodyType === "html" ? message.bodyPreview || "" : body.content || message.bodyPreview || ""
  };
}

function getProfileEmail(profile) {
  if (!profile) return "";
  return String(profile.mail || profile.userPrincipalName || "").trim().toLowerCase();
}

function emailMatches(expected, actual) {
  return String(expected || "").trim().toLowerCase() === String(actual || "").trim().toLowerCase();
}

async function readAccountsStore() {
  try {
    const raw = await fs.readFile(ACCOUNTS_FILE, "utf8");
    const payload = JSON.parse(raw);
    const accounts = Array.isArray(payload.accounts) ? payload.accounts.map(normalizeStoredAccount) : [];
    return {
      version: payload.version || 1,
      savedAt: payload.savedAt || null,
      accounts
    };
  } catch (error) {
    if (error.code === "ENOENT") {
      return { version: 1, savedAt: null, accounts: [] };
    }
    throw error;
  }
}

async function writeAccountsStore(payload) {
  await fs.mkdir(path.dirname(ACCOUNTS_FILE), { recursive: true });
  const tmpFile = `${ACCOUNTS_FILE}.tmp`;
  await fs.writeFile(tmpFile, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  await fs.rename(tmpFile, ACCOUNTS_FILE);
}

function normalizeStoredAccount(account) {
  const now = new Date().toISOString();
  return {
    id: String(account.id || createId()),
    email: String(account.email || "").trim(),
    password: String(account.password || "").trim(),
    clientId: OUTLOOK_CLIENT_ID,
    refreshToken: String(account.refreshToken || "").trim(),
    tags: uniqueStrings(account.tags || []),
    notes: String(account.notes || ""),
    status: String(account.status || "active"),
    createdAt: account.createdAt || now,
    updatedAt: account.updatedAt || now
  };
}

function parseAllowedOrigins(value) {
  return new Set(String(value || "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean));
}

function isAllowedOrigin(origin) {
  if (!origin) return true;
  let url;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  const hostname = url.hostname.toLowerCase();
  const isLoopback = hostname === "127.0.0.1" || hostname === "localhost" || hostname === "::1";
  return isLoopback || ALLOWED_ORIGINS.has(origin.replace(/\/+$/, ""));
}

function uniqueStrings(values) {
  return Array.from(new Set((Array.isArray(values) ? values : [])
    .map((value) => String(value || "").trim())
    .filter(Boolean)));
}

function createId() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new Error("request_body_too_large");
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text.trim()) return {};
  return JSON.parse(text);
}

async function serveStatic(pathname, response) {
  const requested = pathname === "/" ? "index.html" : decodeURIComponent(pathname.replace(/^\/+/, ""));
  const filename = requested.replace(/\\/g, "/");
  if (!SAFE_STATIC_FILES.has(filename)) {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
    return;
  }

  const filePath = path.join(PUBLIC_DIR, filename);
  const content = await fs.readFile(filePath);
  response.writeHead(200, {
    "Content-Type": MIME_TYPES[path.extname(filename)] || "application/octet-stream",
    "Cache-Control": "no-store"
  });
  response.end(content);
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload, null, 2));
}

function setCorsHeaders(request, response) {
  const origin = request.headers.origin || "";
  if (isAllowedOrigin(origin)) {
    response.setHeader("Access-Control-Allow-Origin", origin || "*");
  }
  response.setHeader("Vary", "Origin");
  response.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "Content-Type");
  response.setHeader("Access-Control-Allow-Private-Network", "true");
}

if (require.main === module) {
  createServer().listen(PORT, HOST, () => {
    const passwordState = SERVICE_PASSWORD ? "已启用服务密码" : "未设置服务密码";
    console.log(`[local-mail-reader] http://${HOST}:${PORT} (${passwordState})`);
  });
}

module.exports = {
  DEFAULT_LIMIT,
  MAX_LIMIT,
  checkAccount,
  clampLimit,
  createServer,
  normalizeMailbox
};
