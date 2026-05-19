const LEGACY_STORAGE_KEY = "outlook-mail-manager:vault:v1";
const DEFAULT_LOCAL_SERVICE_ORIGIN = "http://127.0.0.1:8787";
const ACCOUNTS_API_URL = `${DEFAULT_LOCAL_SERVICE_ORIGIN}/api/accounts`;
const DEFAULT_MAIL_API_URL = "http://127.0.0.1:8787/api/mail-all";
const DEFAULT_MAIL_LIMIT = 5;
const MAX_MAIL_LIMIT = 10;
const OUTLOOK_CLIENT_ID = "9e5f94bc-e8a4-4e73-b8be-63364c29d753";

const state = {
  accounts: [],
  selected: new Set(),
  filters: {
    query: "",
    status: "all",
    domain: "all",
    tag: "all"
  },
  page: 1,
  pageSize: 20,
  currentSection: "dashboard",
  revealUntil: 0,
  revealTimer: null,
  activeDetailId: null,
  mails: [],
  activeMailIndex: null,
  authSession: null,
  store: {
    loading: true,
    saving: false,
    dirty: false,
    error: "",
    savedAt: null,
    count: 0
  }
};

const statusLabels = {
  active: "正常",
  review: "待检查",
  stale: "停用",
  problem: "异常"
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

document.addEventListener("DOMContentLoaded", () => {
  init();
});

async function init() {
  bindNavigation();
  bindControls();
  renderAll();
  await loadAccountsFromFile();
}

async function loadAccountsFromFile() {
  state.store.loading = true;
  state.store.error = "";
  renderVaultState();
  try {
    const response = await fetch(ACCOUNTS_API_URL);
    const data = await readResponseJson(response);
    if (!response.ok || data.ok === false) throw createApiError(data, `账号文件读取失败：${response.status}`);
    state.accounts = (data.accounts || []).map(normalizeAccount);
    state.selected.clear();
    state.activeDetailId = null;
    state.store.loading = false;
    state.store.dirty = false;
    state.store.savedAt = data.savedAt || null;
    state.store.count = state.accounts.length;
    state.store.error = "";
    renderAll();
    if (state.accounts.length) toast(`已从本地文件读取 ${state.accounts.length} 条邮箱`);
  } catch (error) {
    console.error(error);
    state.store.loading = false;
    state.store.error = error.message || "账号文件读取失败";
    renderAll();
    toast(`账号文件读取失败，请确认 ${DEFAULT_LOCAL_SERVICE_ORIGIN} 已启动`);
  }
}

async function saveAccountsToFile(message = "账号文件已保存") {
  state.store.saving = true;
  state.store.error = "";
  renderVaultState();
  try {
    const response = await fetch(ACCOUNTS_API_URL, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accounts: state.accounts.map(serializeAccount) })
    });
    const data = await readResponseJson(response);
    if (!response.ok || data.ok === false) throw createApiError(data, `账号文件保存失败：${response.status}`);
    state.store.saving = false;
    state.store.dirty = false;
    state.store.savedAt = data.savedAt || new Date().toISOString();
    state.store.count = state.accounts.length;
    state.store.error = "";
    renderVaultState();
    if (message) toast(message);
    return true;
  } catch (error) {
    console.error(error);
    state.store.saving = false;
    state.store.dirty = true;
    state.store.error = error.message || "账号文件保存失败";
    renderVaultState();
    toast(`自动保存失败：${state.store.error}`);
    return false;
  }
}

function markStoreDirty() {
  state.store.dirty = true;
  renderVaultState();
}

function bindNavigation() {
  $$(".nav-item").forEach((button) => {
    button.addEventListener("click", () => showSection(button.dataset.section));
  });
  $$("[data-jump]").forEach((button) => {
    button.addEventListener("click", () => showSection(button.dataset.jump));
  });
}

function bindControls() {
  $("#search-input").addEventListener("input", (event) => {
    state.filters.query = event.target.value.trim().toLowerCase();
    state.page = 1;
    renderTable();
    renderPagination();
  });

  $("#status-filter").addEventListener("change", (event) => {
    state.filters.status = event.target.value;
    state.page = 1;
    renderTable();
    renderPagination();
  });

  $("#domain-filter").addEventListener("change", (event) => {
    state.filters.domain = event.target.value;
    state.page = 1;
    renderTable();
    renderPagination();
  });

  $("#tag-filter").addEventListener("change", (event) => {
    state.filters.tag = event.target.value;
    state.page = 1;
    renderTable();
    renderPagination();
  });

  $("#page-size").addEventListener("change", (event) => {
    state.pageSize = Number(event.target.value);
    state.page = 1;
    renderTable();
    renderPagination();
  });

  $("#select-page").addEventListener("change", (event) => {
    getCurrentPageAccounts().forEach((account) => {
      if (event.target.checked) {
        state.selected.add(account.id);
      } else {
        state.selected.delete(account.id);
      }
    });
    renderTable();
    renderBulkState();
    renderMetrics();
  });

  $("#account-table-body").addEventListener("change", (event) => {
    if (!event.target.matches("input[type='checkbox'][data-id]")) return;
    const id = event.target.dataset.id;
    if (event.target.checked) {
      state.selected.add(id);
    } else {
      state.selected.delete(id);
    }
    renderBulkState();
    renderMetrics();
  });

  $("#account-table-body").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const account = state.accounts.find((item) => item.id === button.dataset.id);
    if (!account) return;
    const action = button.dataset.action;
    if (action === "detail") openDetail(account.id);
    if (action === "copy-email") await copySecret(account.email, "邮箱已复制");
    if (action === "copy-password") await copySecret(account.password, "密码已复制");
    if (action === "mail") {
      showSection("mail");
      $("#mail-account").value = account.id;
    }
    if (action === "delete") deleteAccount(account.id);
  });

  $("#bulk-tag-button").addEventListener("click", addBulkTags);
  $("#delete-selected-button").addEventListener("click", deleteSelected);
  $("#export-selected-button").addEventListener("click", () => exportMarkdown(getSelectedAccounts()));

  $("#reveal-button").addEventListener("click", toggleRevealSecrets);
  $("#save-vault-button").addEventListener("click", saveAndExportBackup);

  $("#file-input").addEventListener("change", handleFileImport);
  $("#parse-import-button").addEventListener("click", importFromText);
  $("#clear-paste-button").addEventListener("click", () => {
    $("#paste-input").value = "";
    $("#import-summary").innerHTML = "<p>输入已清空。</p>";
  });

  $("#detail-form").addEventListener("submit", saveDetail);
  $("#detail-delete-button").addEventListener("click", () => {
    if (state.activeDetailId) deleteAccount(state.activeDetailId);
  });
  $("#close-detail-button").addEventListener("click", () => {
    state.activeDetailId = null;
    renderDetail();
  });
  $("#unlock-button").addEventListener("click", loadAccountsFromFile);
  $("#lock-button").addEventListener("click", loadAccountsFromFile);
  $("#clear-vault-button").addEventListener("click", migrateLegacyVault);

  $("#check-account-button").addEventListener("click", checkSelectedAccount);
  $("#start-auth-button").addEventListener("click", startReauthorization);
  $("#poll-auth-button").addEventListener("click", pollReauthorization);
  $("#mail-limit").addEventListener("change", normalizeMailLimitInput);
  $("#load-inbox-button").addEventListener("click", () => loadMailbox("INBOX"));
  $("#load-junk-button").addEventListener("click", () => loadMailbox("Junk"));
  $("#mail-list").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-mail-index]");
    if (!button) return;
    state.activeMailIndex = Number(button.dataset.mailIndex);
    renderMails();
    renderMailDetail();
  });
}

function showSection(sectionId) {
  state.currentSection = sectionId;
  $$(".content-section").forEach((section) => section.classList.toggle("active", section.id === sectionId));
  $$(".nav-item").forEach((button) => button.classList.toggle("active", button.dataset.section === sectionId));
  $("#page-title").textContent = $(".nav-item.active")?.textContent || "邮箱资产管理台";
}

function renderAll() {
  renderVaultState();
  renderMetrics();
  renderFilters();
  renderTable();
  renderPagination();
  renderBulkState();
  renderDetail();
  renderMailAccounts();
  renderMails();
  renderMailDetail();
  renderRiskDetails();
}

function renderVaultState() {
  const pill = $("#vault-state");
  pill.className = "vault-pill";

  if (state.store.loading) {
    pill.textContent = "正在读取文件";
    pill.classList.add("dirty");
    return;
  }

  if (state.store.saving) {
    pill.textContent = "正在保存文件";
    pill.classList.add("dirty");
    return;
  }

  if (state.store.error) {
    pill.textContent = "文件保存失败";
    pill.classList.add("locked");
    return;
  }

  if (state.store.dirty) {
    pill.textContent = "文件有未保存修改";
    pill.classList.add("dirty");
    return;
  }

  if (state.store.savedAt) {
    pill.textContent = `文件已保存 · ${formatDate(state.store.savedAt)}`;
    return;
  }

  pill.textContent = state.accounts.length ? "文件未保存" : "文件为空";
}

function renderMetrics() {
  const health = buildHealth();
  const domains = getDomainCounts();
  $("#metric-total").textContent = state.accounts.length;
  $("#metric-total-note").textContent = state.store.loading ? "正在读取本地文件" : `${getFilteredAccounts().length} 条符合筛选`;
  $("#metric-domains").textContent = domains.length;
  $("#metric-risks").textContent = health.totalRisk;
  $("#metric-selected").textContent = state.selected.size;
  $("#domain-count-label").textContent = `${domains.length} 个域名`;

  const maxCount = Math.max(1, ...domains.map((item) => item.count));
  $("#domain-bars").innerHTML = domains.length
    ? domains.map((item) => `
        <div class="bar-row">
          <strong>${escapeHtml(item.domain)}</strong>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.max(4, (item.count / maxCount) * 100)}%"></div></div>
          <span>${item.count}</span>
        </div>
      `).join("")
    : `<div class="empty-state">导入后会显示域名分布。</div>`;

  $("#risk-list").innerHTML = health.messages.length
    ? health.messages.map((item) => `<li><strong>${escapeHtml(item.title)}</strong>：${escapeHtml(item.text)}</li>`).join("")
    : `<li><strong>状态良好</strong>：目前没有发现明显的结构问题。</li>`;
}

function renderFilters() {
  const domains = getDomainCounts().map((item) => item.domain);
  setSelectOptions("#domain-filter", ["all", ...domains], state.filters.domain, (value) => value === "all" ? "全部" : value);

  const tags = [...new Set(state.accounts.flatMap((account) => account.tags || []))].sort();
  setSelectOptions("#tag-filter", ["all", ...tags], state.filters.tag, (value) => value === "all" ? "全部" : value);
}

function setSelectOptions(selector, values, selectedValue, labeler) {
  const select = $(selector);
  const safeValue = values.includes(selectedValue) ? selectedValue : "all";
  select.innerHTML = values.map((value) => `<option value="${escapeAttr(value)}">${escapeHtml(labeler(value))}</option>`).join("");
  select.value = safeValue;
}

function renderTable() {
  const tbody = $("#account-table-body");
  const pageAccounts = getCurrentPageAccounts();

  if (!pageAccounts.length) {
    tbody.innerHTML = `<tr><td colspan="8"><div class="empty-state">没有符合条件的邮箱。</div></td></tr>`;
    $("#select-page").checked = false;
    return;
  }

  tbody.innerHTML = pageAccounts.map((account) => {
    const domain = getDomain(account.email);
    const issues = getAccountIssues(account);
    const status = account.status || "active";
    const tags = (account.tags || []).map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join("");
    const checked = state.selected.has(account.id) ? "checked" : "";
    const issueHint = issues.length ? `<small>${escapeHtml(issues.join("；"))}</small>` : `<small>${escapeHtml(domain)}</small>`;
    return `
      <tr>
        <td><input type="checkbox" data-id="${escapeAttr(account.id)}" ${checked} aria-label="选择 ${escapeAttr(account.email)}"></td>
        <td class="email-cell">
          <strong>${escapeHtml(account.email)}</strong>
          ${issueHint}
        </td>
        <td>
          <span class="status-pill ${escapeAttr(status)}">${escapeHtml(statusLabels[status] || status)}</span>
          <div class="tag-list">${tags || `<span class="tag">未打标</span>`}</div>
        </td>
        <td><div class="secret">${escapeHtml(maskSecret(account.password))}</div></td>
        <td><div class="secret">${escapeHtml(maskSecret(account.clientId))}</div></td>
        <td><div class="secret">${escapeHtml(maskSecret(account.refreshToken))}</div></td>
        <td>${escapeHtml(trimText(account.notes || "", 42)) || `<span class="secret">无</span>`}</td>
        <td>
          <div class="row-actions">
            <button class="icon-button" data-action="detail" data-id="${escapeAttr(account.id)}" type="button">详情</button>
            <button class="icon-button" data-action="mail" data-id="${escapeAttr(account.id)}" type="button">邮件</button>
            <button class="icon-button" data-action="copy-email" data-id="${escapeAttr(account.id)}" type="button">复制邮箱</button>
            <button class="icon-button" data-action="copy-password" data-id="${escapeAttr(account.id)}" type="button">复制密码</button>
            <button class="icon-button" data-action="delete" data-id="${escapeAttr(account.id)}" type="button">删除</button>
          </div>
        </td>
      </tr>
    `;
  }).join("");

  const allPageSelected = pageAccounts.every((account) => state.selected.has(account.id));
  $("#select-page").checked = allPageSelected;
}

function renderPagination() {
  const filtered = getFilteredAccounts();
  const totalPages = Math.max(1, Math.ceil(filtered.length / state.pageSize));
  state.page = Math.min(state.page, totalPages);

  const pagination = $("#pagination");
  if (filtered.length <= state.pageSize) {
    pagination.innerHTML = "";
    return;
  }

  const pages = [];
  const start = Math.max(1, state.page - 2);
  const end = Math.min(totalPages, start + 4);
  if (state.page > 1) pages.push({ label: "上一页", page: state.page - 1 });
  for (let page = start; page <= end; page += 1) pages.push({ label: String(page), page });
  if (state.page < totalPages) pages.push({ label: "下一页", page: state.page + 1 });

  pagination.innerHTML = pages.map((item) => {
    const active = item.page === state.page && /^\d+$/.test(item.label) ? "active" : "";
    return `<button class="${active}" data-page="${item.page}" type="button">${escapeHtml(item.label)}</button>`;
  }).join("");

  pagination.querySelectorAll("button[data-page]").forEach((button) => {
    button.addEventListener("click", () => {
      state.page = Number(button.dataset.page);
      renderTable();
      renderPagination();
    });
  });
}

function renderBulkState() {
  $("#bulk-count").textContent = state.selected.size ? `已选择 ${state.selected.size} 条` : "未选择";
}

function renderDetail() {
  const account = state.accounts.find((item) => item.id === state.activeDetailId);
  $("#detail-empty").classList.toggle("hidden", Boolean(account));
  $("#detail-form").classList.toggle("hidden", !account);
  if (!account) return;

  $("#detail-email").value = account.email || "";
  $("#detail-password").value = account.password || "";
  $("#detail-client-id").value = OUTLOOK_CLIENT_ID;
  $("#detail-refresh-token").value = account.refreshToken || "";
  $("#detail-status").value = account.status || "active";
  $("#detail-tags").value = (account.tags || []).join(", ");
  $("#detail-notes").value = account.notes || "";
}

function renderMailAccounts() {
  const select = $("#mail-account");
  if (!state.accounts.length) {
    select.innerHTML = `<option value="">暂无账号</option>`;
    return;
  }
  const current = select.value;
  select.innerHTML = state.accounts.map((account) => `<option value="${escapeAttr(account.id)}">${escapeHtml(account.email)}</option>`).join("");
  if (state.accounts.some((account) => account.id === current)) {
    select.value = current;
  }
  $("#replacement-client-id").value = OUTLOOK_CLIENT_ID;
}

function renderMails() {
  const list = $("#mail-list");
  $("#mail-count-label").textContent = `${state.mails.length} 封`;
  if (!state.mails.length) {
    list.innerHTML = `<div class="empty-state">尚未读取邮件。</div>`;
    return;
  }

  list.innerHTML = state.mails.map((raw, index) => {
    const mail = normalizeMail(raw);
    const active = index === state.activeMailIndex ? "active" : "";
    return `
      <article class="mail-item ${active}">
        <button data-mail-index="${index}" type="button">
          <strong>${escapeHtml(trimText(mail.subject || "无主题", 76))}</strong>
          <small>${escapeHtml(mail.sender || "未知发件人")}</small>
          <small>${escapeHtml(mail.date || "")}</small>
        </button>
      </article>
    `;
  }).join("");
}

function renderMailDetail() {
  const frame = $("#mail-frame");
  const empty = $("#mail-detail-empty");
  const raw = state.mails[state.activeMailIndex];
  if (!raw) {
    frame.classList.add("hidden");
    empty.classList.remove("hidden");
    frame.removeAttribute("srcdoc");
    return;
  }

  const mail = normalizeMail(raw);
  const body = mail.html
    ? String(mail.html)
    : `<pre>${escapeHtml(mail.text || "无正文")}</pre>`;
  frame.srcdoc = `
    <!doctype html>
    <html lang="zh-CN">
    <head>
      <meta charset="utf-8">
      <base target="_blank">
      <style>
        body{font-family:Arial,"Microsoft YaHei",sans-serif;margin:0;padding:18px;color:#202421;line-height:1.55}
        img{max-width:100%;height:auto}
        pre{white-space:pre-wrap;word-break:break-word}
        a{color:#0f766e}
      </style>
    </head>
    <body>${body}</body>
    </html>
  `;
  empty.classList.add("hidden");
  frame.classList.remove("hidden");
}

function renderRiskDetails() {
  const health = buildHealth();
  const tiles = [
    ["缺失字段", health.missingFields],
    ["疑似短令牌", health.shortTokens],
    ["重复邮箱", health.duplicateEmails],
    ["重复令牌", health.reusedTokens],
    ["复用密码组", health.reusedPasswordGroups],
    ["异常状态", health.problemStatus]
  ];

  $("#risk-detail-grid").innerHTML = tiles.map(([label, value]) => `
    <div class="risk-tile">
      <strong>${value}</strong>
      <span>${escapeHtml(label)}</span>
    </div>
  `).join("");
}

async function handleFileImport(event) {
  const file = event.target.files[0];
  if (!file) return;
  const text = await file.text();
  $("#paste-input").value = text;
  $("#import-summary").innerHTML = `<p>已读取文件：${escapeHtml(file.name)}。检查无误后点击“解析并导入”。</p>`;
}

async function importFromText() {
  const text = $("#paste-input").value;
  const delimiter = $("#delimiter-input").value || "----";
  const duplicateMode = $("#duplicate-mode").value;
  const importTags = splitTags($("#import-tags").value);
  const parsed = parseAccounts(text, delimiter, importTags);
  const isFullBackup = parsed.source === "backup";

  if (!parsed.valid.length) {
    $("#import-summary").innerHTML = `<p>没有解析到有效邮箱。请确认分隔符和字段顺序。</p>`;
    toast("没有解析到有效邮箱");
    return;
  }

  let added = 0;
  let updated = 0;
  let skipped = 0;
  let merged = 0;

  parsed.valid.forEach((account) => {
    const existing = state.accounts.find((item) => item.email.toLowerCase() === account.email.toLowerCase());
    if (!existing) {
      state.accounts.push(account);
      added += 1;
      return;
    }
    if (duplicateMode === "update") {
      Object.assign(existing, {
        password: account.password,
        clientId: account.clientId,
        refreshToken: account.refreshToken,
        tags: isFullBackup ? account.tags : uniqueTags([...(existing.tags || []), ...(account.tags || [])]),
        status: isFullBackup ? account.status : existing.status,
        notes: isFullBackup ? account.notes : existing.notes,
        createdAt: isFullBackup ? (account.createdAt || existing.createdAt) : existing.createdAt,
        updatedAt: new Date().toISOString()
      });
      updated += 1;
      return;
    }
    if (duplicateMode === "merge") {
      existing.tags = uniqueTags([...(existing.tags || []), ...(account.tags || [])]);
      existing.updatedAt = new Date().toISOString();
      merged += 1;
      return;
    }
    skipped += 1;
  });

  markStoreDirty();
  state.page = 1;
  state.selected.clear();
  renderAll();
  $("#import-summary").innerHTML = `
    <div class="field-chip">来源 ${isFullBackup ? "完整备份" : "四段清单"}</div>
    <div class="field-chip">新增 ${added}</div>
    <div class="field-chip">更新 ${updated}</div>
    <div class="field-chip">合并标签 ${merged}</div>
    <div class="field-chip">跳过重复 ${skipped}</div>
    <div class="field-chip">无效行 ${parsed.invalid.length}</div>
  `;
  await saveAccountsToFile(`导入完成，已保存 ${state.accounts.length} 条邮箱`);
}

function parseAccounts(text, delimiter, tags) {
  const backupAccounts = parseBackupMarkdown(text, tags);
  if (backupAccounts) {
    return { valid: backupAccounts, invalid: [], source: "backup" };
  }

  const valid = [];
  const invalid = [];
  const lines = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/);

  lines.forEach((line, index) => {
    const raw = line.trim();
    if (!raw || raw.startsWith("#")) return;
    const parts = raw.split(delimiter);
    if (parts.length < 4) {
      invalid.push({ line: index + 1, reason: "字段不足" });
      return;
    }

    const email = (parts[0] || "").trim();
    const password = (parts[1] || "").trim();
    const clientId = (parts[2] || OUTLOOK_CLIENT_ID).trim();
    const refreshToken = parts.slice(3).join(delimiter).trim();
    if (!isEmail(email) || !password || !refreshToken) {
      invalid.push({ line: index + 1, reason: "邮箱或必要字段无效" });
      return;
    }

    valid.push(normalizeAccount({
      email,
      password,
      clientId,
      refreshToken,
      tags
    }));
  });

  return { valid, invalid, source: "lines" };
}

function parseBackupMarkdown(text, extraTags) {
  const source = String(text || "").replace(/^\uFEFF/, "");
  const match = source.match(/(?:^|\n)(`{3,})outlook-mail-manager-backup[^\n]*\n([\s\S]*?)\n\1(?:\n|$)/i);
  if (!match) return null;

  try {
    const payload = JSON.parse(match[2].trim());
    const accounts = Array.isArray(payload.accounts) ? payload.accounts : [];
    return accounts
      .filter((account) => account && isEmail(account.email))
      .map((account) => normalizeAccount({
        ...account,
        tags: uniqueTags([...(account.tags || []), ...(extraTags || [])])
      }));
  } catch (error) {
    console.error(error);
    return [];
  }
}

function normalizeAccount(account) {
  const now = new Date().toISOString();
  return {
    id: account.id || createId(),
    email: String(account.email || "").trim(),
    password: String(account.password || "").trim(),
    clientId: OUTLOOK_CLIENT_ID,
    refreshToken: String(account.refreshToken || "").trim(),
    tags: uniqueTags(account.tags || []),
    notes: account.notes || "",
    status: account.status || "active",
    createdAt: account.createdAt || now,
    updatedAt: account.updatedAt || now
  };
}

function serializeAccount(account) {
  return {
    id: account.id,
    email: account.email,
    password: account.password,
    clientId: OUTLOOK_CLIENT_ID,
    refreshToken: account.refreshToken,
    tags: account.tags || [],
    notes: account.notes || "",
    status: account.status || "active",
    createdAt: account.createdAt || "",
    updatedAt: account.updatedAt || ""
  };
}

function openDetail(id) {
  state.activeDetailId = id;
  renderDetail();
  $("#detail-drawer").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function saveDetail(event) {
  event.preventDefault();
  const account = state.accounts.find((item) => item.id === state.activeDetailId);
  if (!account) return;

  const email = $("#detail-email").value.trim();
  const password = $("#detail-password").value.trim();
  const refreshToken = $("#detail-refresh-token").value.trim();
  if (!isEmail(email)) {
    toast("邮箱格式不正确");
    return;
  }
  if (!password) {
    toast("邮箱密码不能为空");
    return;
  }
  if (!refreshToken) {
    toast("Refresh Token 不能为空");
    return;
  }

  account.email = email;
  account.password = password;
  account.clientId = OUTLOOK_CLIENT_ID;
  account.refreshToken = refreshToken;
  account.status = $("#detail-status").value;
  account.tags = uniqueTags(splitTags($("#detail-tags").value));
  account.notes = $("#detail-notes").value.trim();
  account.updatedAt = new Date().toISOString();
  markStoreDirty();
  renderAll();
  await saveAccountsToFile(refreshToken.length < 80 ? "详情已保存，Refresh Token 偏短，建议体检账号" : "详情已保存到文件");
}

async function deleteAccount(id) {
  const account = state.accounts.find((item) => item.id === id);
  if (!account) return;
  if (!confirm(`确定删除 ${account.email} 吗？`)) return;
  state.accounts = state.accounts.filter((item) => item.id !== id);
  state.selected.delete(id);
  if (state.activeDetailId === id) state.activeDetailId = null;
  markStoreDirty();
  renderAll();
  await saveAccountsToFile("已删除并保存到文件");
}

async function addBulkTags() {
  const tags = splitTags($("#bulk-tag-input").value);
  if (!tags.length || !state.selected.size) {
    toast("请选择邮箱并输入标签");
    return;
  }
  state.accounts.forEach((account) => {
    if (state.selected.has(account.id)) {
      account.tags = uniqueTags([...(account.tags || []), ...tags]);
      account.updatedAt = new Date().toISOString();
    }
  });
  $("#bulk-tag-input").value = "";
  markStoreDirty();
  renderAll();
  await saveAccountsToFile("标签已添加并保存到文件");
}

async function deleteSelected() {
  if (!state.selected.size) {
    toast("还没有选择邮箱");
    return;
  }
  if (!confirm(`确定删除选中的 ${state.selected.size} 条邮箱吗？`)) return;
  state.accounts = state.accounts.filter((account) => !state.selected.has(account.id));
  state.selected.clear();
  state.activeDetailId = null;
  markStoreDirty();
  renderAll();
  await saveAccountsToFile("选中邮箱已删除并保存到文件");
}

async function copySecret(value, message) {
  if (!value) {
    toast("没有可复制的内容");
    return;
  }
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
    } else {
      const input = document.createElement("textarea");
      input.value = value;
      document.body.appendChild(input);
      input.select();
      document.execCommand("copy");
      input.remove();
    }
    toast(message);
  } catch {
    toast("复制失败，浏览器限制了剪贴板权限");
  }
}

function toggleRevealSecrets() {
  const button = $("#reveal-button");
  if (Date.now() < state.revealUntil) {
    state.revealUntil = 0;
    clearTimeout(state.revealTimer);
    button.textContent = "临时显示敏感字段";
    renderTable();
    return;
  }

  state.revealUntil = Date.now() + 30000;
  button.textContent = "隐藏敏感字段";
  clearTimeout(state.revealTimer);
  state.revealTimer = setTimeout(() => {
    state.revealUntil = 0;
    button.textContent = "临时显示敏感字段";
    renderTable();
  }, 30000);
  renderTable();
}

async function saveVault() {
  await saveAccountsToFile("账号文件已保存");
}

async function saveAndExportBackup() {
  if (!state.accounts.length) {
    toast("没有可保存或导出的邮箱");
    return;
  }
  await saveAccountsToFile("账号文件已保存，准备导出备份");
  exportMarkdown(state.accounts);
}

async function unlockVault() {
  await loadAccountsFromFile();
}

async function migrateLegacyVault() {
  const saved = readStoredVault();
  if (!saved) {
    toast("没有发现旧浏览器缓存库");
    return;
  }

  const password = prompt("请输入旧浏览器加密库的主密码。迁移成功后会写入 data/accounts.json。");
  if (!password) {
    toast("已取消迁移");
    return;
  }

  try {
    const salt = base64ToBytes(saved.salt);
    const iv = base64ToBytes(saved.iv);
    const key = await deriveKey(password, salt);
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, base64ToBytes(saved.ciphertext));
    const payload = JSON.parse(new TextDecoder().decode(decrypted));
    state.accounts = (payload.accounts || []).map(normalizeAccount);
    state.selected.clear();
    state.activeDetailId = null;
    markStoreDirty();
    renderAll();
    await saveAccountsToFile(`已迁移 ${state.accounts.length} 条邮箱到本地文件`);
  } catch (error) {
    console.error(error);
    toast("迁移失败：主密码不正确或旧缓存已损坏");
  }
}

function lockVault() {
  loadAccountsFromFile();
}

function clearStoredVault() {
  migrateLegacyVault();
}

async function checkSelectedAccount() {
  const settings = getMailRequestSettings();
  if (!settings) return;
  if (settings.mode === "legacy") {
    toast("体检只支持安全 POST JSON 接口");
    return;
  }

  renderMailStatus({
    status: "checking",
    message: "正在体检账号、refresh token 和 Graph 邮件权限..."
  });

  try {
    const response = await fetch(buildSiblingApiUrl(settings.apiUrl, "/api/check-account"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildMailPayload(settings.account, settings.mailbox, settings.limit, settings.servicePassword))
    });
    const data = await readResponseJson(response);
    if (!response.ok || data.ok === false) throw createApiError(data, `体检失败：接口返回 ${response.status}`);
    renderMailStatus(data);
    toast("账号体检通过");
  } catch (error) {
    console.error(error);
    renderMailStatus(error.payload || {
      status: "network_error",
      message: error.message || "体检失败"
    });
    toast("账号体检失败");
  }
}

async function startReauthorization() {
  const settings = getMailRequestSettings();
  if (!settings) return;
  if (settings.mode === "legacy") {
    toast("重新授权只支持安全 POST JSON 接口");
    return;
  }

  showAuthPanel({
    message: "正在向微软申请设备授权码...",
    userCode: "",
    verificationUri: ""
  });

  try {
    const authClientId = getAuthorizationClientId(settings.account);
    const response = await fetch(buildSiblingApiUrl(settings.apiUrl, "/api/auth/device/start"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        clientId: authClientId,
        servicePassword: settings.servicePassword
      })
    });
    const data = await readResponseJson(response);
    if (!response.ok || data.ok === false) throw createApiError(data, `授权启动失败：接口返回 ${response.status}`);

    state.authSession = {
      accountId: settings.account.id,
      originalClientId: settings.account.clientId,
      clientId: authClientId,
      apiUrl: settings.apiUrl,
      servicePassword: settings.servicePassword,
      deviceCode: data.deviceCode,
      authority: data.authority || "consumers"
    };
    showAuthPanel(data);
    $("#poll-auth-button").classList.remove("hidden");
    toast("请在微软页面完成授权");
  } catch (error) {
    console.error(error);
    state.authSession = null;
    $("#poll-auth-button").classList.add("hidden");
    showAuthPanel({
      message: error.message || "授权启动失败",
      userCode: "",
      verificationUri: ""
    });
  }
}

async function pollReauthorization() {
  const session = state.authSession;
  if (!session) {
    toast("请先获取授权码");
    return;
  }

  try {
    const response = await fetch(buildSiblingApiUrl(session.apiUrl, "/api/auth/device/poll"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        clientId: session.clientId,
        deviceCode: session.deviceCode,
        authority: session.authority,
        servicePassword: session.servicePassword
      })
    });
    const data = await readResponseJson(response);
    if (!response.ok || data.ok === false) throw createApiError(data, `授权检查失败：接口返回 ${response.status}`);
    const account = state.accounts.find((item) => item.id === session.accountId);
    if (!account) throw new Error("找不到正在授权的账号");
    if (data.graphEmail && !emailsEqual(data.graphEmail, account.email)) {
      renderMailStatus({
        status: "account_mismatch",
        message: "微软登录成功，但登录账号与当前邮箱不一致。",
        solution: `请重新授权 ${account.email}，不要使用 ${data.graphEmail} 的登录会话。`,
        graphEmail: data.graphEmail
      });
      return;
    }
    if (!data.refreshToken) throw new Error("微软没有返回新的 refresh token");

    account.clientId = OUTLOOK_CLIENT_ID;
    account.refreshToken = data.refreshToken;
    account.updatedAt = new Date().toISOString();
    account.status = "active";
    markStoreDirty();
    renderAll();
    state.authSession = null;
    $("#poll-auth-button").classList.add("hidden");
    showAuthPanel({
      message: "重新授权成功，新的 refresh token 已写入当前账号并保存到文件。",
      userCode: "",
      verificationUri: ""
    });
    renderMailStatus({
      status: "ok",
      message: "重新授权成功，新的 refresh token 已更新。",
      graphEmail: data.graphEmail || ""
    });
    await saveAccountsToFile("新的 refresh token 已更新并保存到文件");
  } catch (error) {
    console.error(error);
    if (error.payload?.status === "authorization_pending") {
      showAuthPanel({
        message: "微软授权还没有完成。请在打开的微软页面登录并同意权限后，再点“检查授权结果”。",
        userCode: "",
        verificationUri: ""
      });
    }
    renderMailStatus(error.payload || {
      status: "network_error",
      message: error.message || "授权检查失败"
    });
    toast(error.payload?.status === "authorization_pending" ? "微软授权还未完成" : "授权检查失败");
  }
}

function getAuthorizationClientId(account) {
  return OUTLOOK_CLIENT_ID;
}

async function loadMailbox(mailbox) {
  const settings = getMailRequestSettings(mailbox);
  if (!settings) return;

  $("#mail-list").innerHTML = `<div class="empty-state">正在读取 ${mailbox}...</div>`;
  state.activeMailIndex = null;
  renderMailDetail();
  if (settings.mode !== "legacy") {
    renderMailStatus({
      status: "checking",
      message: "正在先验证 refresh token，再读取邮件..."
    });
  }

  try {
    let response;
    if (settings.mode === "legacy") {
      const params = new URLSearchParams({
        refresh_token: settings.account.refreshToken,
        client_id: settings.account.clientId,
        email: settings.account.email,
        mailbox,
        limit: String(settings.limit),
        response_type: "json",
        password: settings.servicePassword
      });
      const joiner = settings.apiUrl.includes("?") ? "&" : "?";
      response = await fetch(`${settings.apiUrl}${joiner}${params.toString()}`);
    } else {
      response = await fetch(settings.apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildMailPayload(settings.account, mailbox, settings.limit, settings.servicePassword))
      });
    }

    const data = await readResponseJson(response);
    if (!response.ok) {
      throw createApiError(data, `接口返回 ${response.status}`);
    }

    state.mails = Array.isArray(data) ? data : (data.messages || data.value || []);
    state.activeMailIndex = state.mails.length ? 0 : null;
    renderMails();
    renderMailDetail();
    if (settings.mode !== "legacy" && data.ok !== false) renderMailStatus(data);
    toast(`读取到 ${state.mails.length} 封邮件`);
  } catch (error) {
    console.error(error);
    state.mails = [];
    const message = error.message || "接口不可用";
    $("#mail-list").innerHTML = `<div class="empty-state">读取失败：${escapeHtml(message)}</div>`;
    $("#mail-count-label").textContent = "0 封";
    if (error.payload) renderMailStatus(error.payload);
  }
}

function getMailRequestSettings(mailbox = "INBOX") {
  const account = state.accounts.find((item) => item.id === $("#mail-account").value);
  const apiUrl = $("#api-url").value.trim() || DEFAULT_MAIL_API_URL;
  const mode = $("#api-mode").value;
  const servicePassword = $("#service-password").value;
  const limit = normalizeMailLimitInput();
  if (!account) {
    toast("请选择账号");
    return null;
  }
  if (!apiUrl) {
    toast("请输入你自建的接口地址");
    return null;
  }
  if (mode === "legacy" && !$("#allow-legacy").checked) {
    toast("兼容旧接口需要先勾选风险确认");
    return null;
  }
  return { account, apiUrl, mode, servicePassword, mailbox, limit };
}

function buildMailPayload(account, mailbox, limit, servicePassword) {
  return {
    email: account.email,
    password: account.password,
    clientId: OUTLOOK_CLIENT_ID,
    refreshToken: account.refreshToken,
    mailbox,
    limit,
    servicePassword
  };
}

function normalizeMailLimitInput() {
  const input = $("#mail-limit");
  const parsed = Number.parseInt(input.value, 10);
  const next = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), MAX_MAIL_LIMIT) : DEFAULT_MAIL_LIMIT;
  input.value = String(next);
  return next;
}

function buildSiblingApiUrl(apiUrl, fallbackPath) {
  const url = new URL(apiUrl, window.location.href);
  url.pathname = fallbackPath;
  url.search = "";
  return url.toString();
}

async function readResponseJson(response) {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
}

function createApiError(payload, fallbackMessage) {
  const error = new Error(formatApiMessage(payload, fallbackMessage));
  error.payload = payload && typeof payload === "object" ? payload : null;
  return error;
}

function formatApiMessage(payload, fallbackMessage) {
  if (!payload || typeof payload !== "object") return fallbackMessage;
  return [payload.message, payload.solution].filter(Boolean).join(" ") || fallbackMessage;
}

function renderMailStatus(result) {
  const node = $("#mail-check-result");
  if (!node) return;
  const status = result.status || (result.ok ? "ok" : "network_error");
  const variant = status === "ok" ? "success" : status === "checking" ? "pending" : "danger";
  const titleMap = {
    ok: "体检通过",
    checking: "正在体检",
    missing_fields: "账号信息不完整",
    service_password_unconfigured: "本机服务未设置服务密码",
    service_password_invalid: "服务密码不正确",
    refresh_expired: "Refresh token 已失效",
    wrong_client: "Client ID 不匹配",
    permission_missing: "缺少邮件权限",
    account_mismatch: "账号与令牌不一致",
    network_error: "微软接口连接失败"
  };
  const details = [
    result.message,
    result.solution,
    result.graphEmail ? `微软返回账号：${result.graphEmail}` : "",
    result.note || result.passwordLoginNote || ""
  ].filter(Boolean);

  node.className = `mail-status ${variant}`;
  node.innerHTML = `
    <strong>${escapeHtml(titleMap[status] || "体检结果")}</strong>
    ${details.map((item) => `<p>${escapeHtml(item)}</p>`).join("")}
  `;
}

function showAuthPanel(result) {
  const panel = $("#auth-panel");
  const code = $("#auth-code");
  const message = $("#auth-message");
  const link = $("#auth-link");
  const hasCode = Boolean(result.userCode || result.verificationUri);

  panel.classList.toggle("hidden", !hasCode && !result.message);
  message.textContent = result.message || "请按提示完成微软登录。";
  code.textContent = result.userCode || "";
  code.classList.toggle("hidden", !result.userCode);
  link.classList.toggle("hidden", !result.verificationUri);
  if (result.verificationUri) {
    link.href = result.verificationUriComplete || result.verificationUri;
    link.textContent = `打开 ${result.verificationUri}`;
  } else {
    link.removeAttribute("href");
    link.textContent = "打开微软授权页面";
  }
}

function emailsEqual(left, right) {
  return String(left || "").trim().toLowerCase() === String(right || "").trim().toLowerCase();
}

function exportMarkdown(accounts) {
  if (!accounts.length) {
    toast("没有可导出的邮箱");
    return;
  }
  if (!confirm("完整备份会包含明文密码、刷新令牌、标签、状态和备注。确认导出吗？")) return;
  const content = buildBackupMarkdown(accounts);
  downloadFile(`outlook_full_backup_${todayStamp()}.md`, content, "text/markdown;charset=utf-8");
  toast(`已导出 ${accounts.length} 条`);
}

function buildBackupMarkdown(accounts) {
  const payload = {
    app: "outlook-mail-manager",
    version: 1,
    exportedAt: new Date().toISOString(),
    count: accounts.length,
    accounts: accounts.map((account) => ({
      email: account.email,
      password: account.password,
      clientId: OUTLOOK_CLIENT_ID,
      refreshToken: account.refreshToken,
      tags: account.tags || [],
      status: account.status || "active",
      notes: account.notes || "",
      createdAt: account.createdAt || "",
      updatedAt: account.updatedAt || ""
    }))
  };

  const summary = accounts.map((account, index) => {
    const tags = (account.tags || []).join(", ") || "无";
    const notes = account.notes ? account.notes.replace(/\r?\n/g, " ").trim() : "无";
    return [
      `## ${index + 1}. ${account.email}`,
      ``,
      `- 状态：${statusLabels[account.status] || account.status || "正常"}`,
      `- 标签：${tags}`,
      `- 备注：${notes || "无"}`
    ].join("\n");
  }).join("\n\n");

  const json = JSON.stringify(payload, null, 2);
  const fence = chooseMarkdownFence(json);

  return [
    "# Outlook 邮箱完整备份",
    "",
    `导出时间：${payload.exportedAt}`,
    `账号数量：${accounts.length}`,
    "",
    "> 这是明文备份文件，包含邮箱密码和刷新令牌。请只放在你信任的位置。",
    "",
    "## 可读摘要",
    "",
    summary || "无账号",
    "",
    "## 恢复数据",
    "",
    "导入页面会优先读取下面这个数据块，用于恢复标签、状态和备注。",
    "",
    `${fence}outlook-mail-manager-backup`,
    json,
    fence,
    ""
  ].join("\n");
}

function chooseMarkdownFence(content) {
  const runs = String(content || "").match(/`{3,}/g) || [];
  const maxRun = runs.reduce((max, run) => Math.max(max, run.length), 2);
  return "`".repeat(maxRun + 1);
}

function getFilteredAccounts() {
  return state.accounts.filter((account) => {
    const q = state.filters.query;
    const tags = account.tags || [];
    const haystack = [
      account.email,
      account.notes,
      ...tags
    ].join(" ").toLowerCase();
    const queryMatch = !q || haystack.includes(q);
    const statusMatch = state.filters.status === "all" || (account.status || "active") === state.filters.status;
    const domainMatch = state.filters.domain === "all" || getDomain(account.email) === state.filters.domain;
    const tagMatch = state.filters.tag === "all" || tags.includes(state.filters.tag);
    return queryMatch && statusMatch && domainMatch && tagMatch;
  });
}

function getCurrentPageAccounts() {
  const filtered = getFilteredAccounts();
  const start = (state.page - 1) * state.pageSize;
  return filtered.slice(start, start + state.pageSize);
}

function getSelectedAccounts() {
  return state.accounts.filter((account) => state.selected.has(account.id));
}

function getDomainCounts() {
  const counts = new Map();
  state.accounts.forEach((account) => {
    const domain = getDomain(account.email);
    if (!domain) return;
    counts.set(domain, (counts.get(domain) || 0) + 1);
  });
  return Array.from(counts.entries())
    .map(([domain, count]) => ({ domain, count }))
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain));
}

function buildHealth() {
  const accounts = state.accounts;
  const emailCounts = countBy(accounts.map((account) => account.email.toLowerCase()));
  const passwordCounts = countBy(accounts.map((account) => account.password).filter(Boolean));
  const tokenCounts = countBy(accounts.map((account) => account.refreshToken).filter(Boolean));
  const missingFields = accounts.filter((account) => getAccountIssues(account).some((issue) => issue.includes("缺"))).length;
  const shortTokens = accounts.filter((account) => account.refreshToken && account.refreshToken.length < 80).length;
  const duplicateEmails = Array.from(emailCounts.values()).filter((count) => count > 1).reduce((sum, count) => sum + count, 0);
  const reusedTokens = Array.from(tokenCounts.values()).filter((count) => count > 1).reduce((sum, count) => sum + count, 0);
  const reusedPasswordGroups = Array.from(passwordCounts.values()).filter((count) => count > 1).length;
  const problemStatus = accounts.filter((account) => account.status === "problem").length;
  const totalRisk = missingFields + shortTokens + duplicateEmails + reusedTokens + problemStatus;

  const messages = [];
  if (!accounts.length) {
    messages.push({ title: "暂无数据", text: "导入后会自动生成体检结果" });
  }
  if (state.store.error) {
    messages.push({ title: "文件保存失败", text: "请确认本机服务仍在运行" });
  }
  if (missingFields) messages.push({ title: "字段缺失", text: `${missingFields} 条邮箱缺少密码或刷新令牌` });
  if (shortTokens) messages.push({ title: "令牌偏短", text: `${shortTokens} 条刷新令牌长度异常，建议核验来源` });
  if (duplicateEmails) messages.push({ title: "重复邮箱", text: `${duplicateEmails} 条记录命中重复邮箱` });
  if (reusedTokens) messages.push({ title: "重复令牌", text: `${reusedTokens} 条记录复用了同一个刷新令牌` });
  if (reusedPasswordGroups) messages.push({ title: "密码复用", text: `${reusedPasswordGroups} 组密码被多个邮箱使用，建议分组轮换` });
  if (problemStatus) messages.push({ title: "异常状态", text: `${problemStatus} 条邮箱被标记为异常` });

  return {
    missingFields,
    shortTokens,
    duplicateEmails,
    reusedTokens,
    reusedPasswordGroups,
    problemStatus,
    totalRisk,
    messages
  };
}

function getAccountIssues(account) {
  const issues = [];
  if (!isEmail(account.email)) issues.push("邮箱格式异常");
  if (!account.password) issues.push("缺密码");
  if (!account.refreshToken) issues.push("缺刷新令牌");
  if (account.refreshToken && account.refreshToken.length < 80) issues.push("刷新令牌偏短");
  return issues;
}

function normalizeMail(raw) {
  const fromObject = raw.from?.emailAddress || raw.sender?.emailAddress || {};
  const body = raw.body || {};
  return {
    sender: raw.send || raw.sender || fromObject.address || fromObject.name || "",
    subject: raw.subject || "",
    date: raw.date || raw.receivedDateTime || raw.sentDateTime || "",
    html: raw.html || (String(body.contentType || "").toLowerCase() === "html" ? body.content : ""),
    text: raw.text || raw.bodyPreview || (String(body.contentType || "").toLowerCase() !== "html" ? body.content : "")
  };
}

function readStoredVault() {
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function deriveKey(password, salt) {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 250000, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function downloadFile(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function countBy(values) {
  const map = new Map();
  values.forEach((value) => map.set(value, (map.get(value) || 0) + 1));
  return map;
}

function splitTags(value) {
  return uniqueTags(String(value || "").split(","));
}

function uniqueTags(tags) {
  return [...new Set(tags.map((tag) => String(tag).trim()).filter(Boolean))].sort();
}

function getDomain(email) {
  return String(email || "").split("@")[1]?.toLowerCase() || "";
}

function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || ""));
}

function maskSecret(value) {
  const text = String(value || "");
  if (!text) return "缺失";
  if (Date.now() < state.revealUntil) return text;
  if (text.length <= 8) return "••••";
  return `•••• ${text.slice(-4)}`;
}

function trimText(value, length) {
  const text = String(value || "");
  return text.length > length ? `${text.slice(0, length)}...` : text;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttr(value) {
  return escapeHtml(value).replaceAll("`", "&#096;");
}

function createId() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function todayStamp() {
  return new Date().toISOString().slice(0, 10);
}

function formatDate(value) {
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    }).format(new Date(value));
  } catch {
    return "";
  }
}

function toast(message) {
  const node = $("#toast");
  node.textContent = message;
  node.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.remove("show"), 2600);
}
