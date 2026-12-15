(function () {
  "use strict";

  const authState = {
    status: {
      configured: false,
      enabled: false,
      authenticated: false,
      username: "",
      mfa_enabled: false,
      has_recovery_key: false,
      recovery_created_at: null,
      cli_reset_hint: "python3 studio/server.py --reset-auth",
    },
    gateTab: "login", // "login" | "recover"
    loginMfaStep: false,
    loginPendingUser: "",
    loginPendingPass: "",
    setupPending: null, // { setup_token, recovery_key }
    recoverPending: null, // { recover_token, new_recovery_key, mfa_was_enabled, username }
    rotatePending: null, // { rotate_token, recovery_key }
    mfaPending: null, // { secret_base32, otpauth_uri, issuer, account }
    mfaDisableMode: "totp", // "totp" | "recovery"
    toggleTargetEnabled: true,
    onUnlocked: null,
    showToast: null,
    rateLimitTimer: null,
    initialized: false,
  };

  function t(key, vars) {
    return window.ChameleonI18n ? window.ChameleonI18n.t(key, vars) : key;
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function toast(msg) {
    if (typeof authState.showToast === "function") {
      authState.showToast(msg);
    }
  }

  function normalizeKey(str) {
    return String(str || "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();
  }

  function matchesBackupProof(input, fullKey) {
    const cleanInput = normalizeKey(input);
    const cleanFull = normalizeKey(fullKey);
    if (!cleanFull || cleanInput.length < 4) return false;
    return cleanInput === cleanFull.slice(-4) || cleanInput === cleanFull;
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {}
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      return true;
    } catch (_) {
      return false;
    }
  }

  function downloadRecoveryKit(recoveryKey, username) {
    const now = new Date();
    const stamp = now.toISOString();
    const dateTag = stamp.slice(0, 10);
    const cli = authState.status.cli_reset_hint || "python3 studio/server.py --reset-auth";
    const lines = [
      "============================================================",
      "TARN // NORN LAB — LOCAL ACCESS RECOVERY KIT",
      "Tarn (Norn Lab) 本地访问恢复密钥包",
      "============================================================",
      "",
      `Account / 账号:       ${username || authState.status.username || "(local)"}`,
      `Generated / 生成时间: ${stamp}`,
      "",
      `Recovery Key / 恢复密钥:`,
      `  ${recoveryKey}`,
      "",
      "------------------------------------------------------------",
      "SECURITY NOTICE / 安全提示:",
      "- Stored locally as a salted hash only. Zero cloud backup.",
      "- 凭据与恢复密钥仅在本机加盐哈希保存，零云端上传。",
      "- Store this file in a password manager or offline vault.",
      "- 请将此文件妥善保存在密码管理器或离线介质中。",
      "- If you lose both password and Recovery Key, run locally:",
      `  ${cli}`,
      "  (Clears local lock only; card slots are never deleted.)",
      "============================================================",
      "",
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `chameleon-studio-recovery-key-${dateTag}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(t("setup.kitDownloaded"));
  }

  async function authApi(path, body) {
    const lang = window.ChameleonI18n?.getLocale() || "zh-CN";
    if (window.ChameleonWebBridge?.isWebMode?.()) {
      return window.ChameleonWebBridge.handleApi(path, {
        method: body === undefined ? "GET" : "POST",
        headers: { "Content-Type": "application/json", "X-Studio-Lang": lang },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    }
    const opts = {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Studio-Lang": lang,
      },
    };
    if (body !== undefined) opts.body = JSON.stringify(body);
    const res = await fetch(path, opts);
    let data = {};
    try {
      data = await res.json();
    } catch (_) {}
    if (!res.ok) {
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.status = res.status;
      err.code = data.code || "";
      err.retryAfter = data.retry_after || 0;
      throw err;
    }
    return data;
  }

  function formatAuthError(err) {
    if (!err) return "";
    if (err.code === "RATE_LIMITED" || err.status === 429) {
      return t("gate.rateLimited", { sec: err.retryAfter || 10 });
    }
    if (err.code === "INVALID_CREDENTIALS") return t("gate.invalidCreds");
    if (err.code === "INVALID_TOTP") return t("gate.invalidTotp");
    const mappedCodes = new Set([
      "INVALID_USERNAME",
      "INVALID_RECOVERY_KEY",
      "INVALID_TOKEN",
      "NOT_CONFIGURED",
      "MFA_SETUP_REQUIRED",
      "INVALID_PARAM",
      "AUTH_REQUIRED",
    ]);
    if (err.code && mappedCodes.has(err.code)) {
      return t(`authErr.${err.code}`);
    }
    return err.message || "Error";
  }

  function isLocked() {
    const s = authState.status;
    return Boolean(s && s.enabled && !s.authenticated);
  }

  function formatCreatedDate(iso) {
    if (!iso) return "";
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
      return d.toISOString().slice(0, 10);
    } catch (_) {
      return String(iso).slice(0, 10);
    }
  }

  function syncTopbarLockButton() {
    const btn = document.getElementById("btn-lock-now");
    if (!btn) return;
    const show = Boolean(authState.status.enabled && authState.status.authenticated);
    btn.hidden = !show;
  }

  function showGate() {
    const gate = document.getElementById("auth-gate");
    if (!gate) return;
    if (gate._hideTimer) {
      window.clearTimeout(gate._hideTimer);
      gate._hideTimer = 0;
    }
    gate.classList.remove("is-leaving");
    // Close any open dialogs so they don't sit above the lock screen
    document.querySelectorAll("dialog[open]").forEach((d) => {
      try { d.close("cancel"); } catch (_) {}
    });
    gate.hidden = false;
    document.body.classList.add("auth-locked");
    renderGate();
    window.setTimeout(() => {
      if (authState.gateTab === "login") {
        const target = authState.loginMfaStep
          ? document.getElementById("gate-totp")
          : document.getElementById("gate-username");
        target?.focus();
      } else {
        document.getElementById("gate-rec-user")?.focus();
      }
    }, 30);
  }

  function hideGate(immediate = false) {
    const gate = document.getElementById("auth-gate");
    if (!gate) return;
    if (gate._hideTimer) {
      window.clearTimeout(gate._hideTimer);
      gate._hideTimer = 0;
    }
    const finishHide = () => {
      gate.hidden = true;
      gate.classList.remove("is-leaving");
      document.body.classList.remove("auth-locked");
      resetGateTransient();
    };
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (immediate || gate.hidden || reduced) {
      finishHide();
      return;
    }
    gate.classList.add("is-leaving");
    gate._hideTimer = window.setTimeout(() => {
      gate._hideTimer = 0;
      finishHide();
    }, 190);
  }

  function resetGateTransient() {
    authState.gateTab = "login";
    authState.loginMfaStep = false;
    authState.loginPendingUser = "";
    authState.loginPendingPass = "";
    authState.recoverPending = null;
    if (authState.rateLimitTimer) {
      window.clearInterval(authState.rateLimitTimer);
      authState.rateLimitTimer = null;
    }
  }

  function setGateError(elId, msg) {
    const el = document.getElementById(elId);
    if (!el) return;
    el.textContent = msg || "";
    el.hidden = !msg;
    if (msg) {
      const card = el.closest(".auth-gate-card");
      window.ChameleonUI?.triggerShake(card || el);
    }
  }

  function startRateLimitCountdown(elId, seconds) {
    if (authState.rateLimitTimer) window.clearInterval(authState.rateLimitTimer);
    let left = Math.max(1, Number(seconds) || 5);
    setGateError(elId, t("gate.rateLimited", { sec: left }));
    authState.rateLimitTimer = window.setInterval(() => {
      left--;
      if (left <= 0) {
        window.clearInterval(authState.rateLimitTimer);
        authState.rateLimitTimer = null;
        setGateError(elId, "");
      } else {
        setGateError(elId, t("gate.rateLimited", { sec: left }));
      }
    }, 1000);
  }

  function renderGate() {
    const body = document.getElementById("auth-gate-body");
    if (!body) return;

    document.querySelectorAll("[data-gate-tab]").forEach((b) => {
      const active = b.getAttribute("data-gate-tab") === authState.gateTab;
      b.classList.toggle("btn-primary", active);
      b.setAttribute("aria-selected", String(active));
    });

    const cliHint = authState.status.cli_reset_hint || "python3 studio/server.py --reset-auth";

    if (authState.gateTab === "login") {
      if (!authState.loginMfaStep) {
        const prefillUser = authState.loginPendingUser || authState.status.username || "";
        body.innerHTML = `
          <form id="form-gate-login" class="dlg-form" autocomplete="on">
            <div class="field-group">
              <label class="field-label" for="gate-username">${esc(t("gate.username"))}</label>
              <input id="gate-username" class="field-input" type="text" autocomplete="username" maxlength="32" value="${esc(prefillUser)}" placeholder="${esc(t("gate.usernamePlaceholder"))}" required />
            </div>
            <div class="field-group">
              <label class="field-label" for="gate-password">${esc(t("gate.password"))}</label>
              <input id="gate-password" class="field-input" type="password" autocomplete="current-password" placeholder="${esc(t("gate.passwordPlaceholder"))}" required />
            </div>
            <div id="gate-login-err" class="auth-error" role="alert" hidden></div>
            <button type="submit" id="btn-gate-login" class="btn btn-primary auth-full-btn">${esc(t("gate.unlockBtn"))}</button>
          </form>
        `;
        document.getElementById("form-gate-login").addEventListener("submit", handleGateLoginSubmit);
      } else {
        body.innerHTML = `
          <form id="form-gate-totp" class="dlg-form" autocomplete="off">
            <p class="auth-note">${esc(t("gate.totpHint"))}</p>
            <div class="field-group">
              <label class="field-label" for="gate-totp">${esc(t("gate.totpLabel"))}</label>
              <input id="gate-totp" class="field-input mono auth-code-input" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" placeholder="${esc(t("gate.totpPlaceholder"))}" required />
            </div>
            <div id="gate-totp-err" class="auth-error" role="alert" hidden></div>
            <div class="auth-btn-row">
              <button type="button" id="btn-gate-back" class="btn">${esc(t("gate.backToPwd"))}</button>
              <button type="submit" id="btn-gate-verify-totp" class="btn btn-primary" style="flex:1;">${esc(t("gate.verifyTotpBtn"))}</button>
            </div>
          </form>
        `;
        document.getElementById("btn-gate-back").addEventListener("click", () => {
          authState.loginMfaStep = false;
          renderGate();
          document.getElementById("gate-password")?.focus();
        });
        document.getElementById("form-gate-totp").addEventListener("submit", handleGateTotpSubmit);
      }
      return;
    }

    // Recovery Key tab
    if (!authState.recoverPending) {
      const prefillUser = authState.status.username || "";
      body.innerHTML = `
        <form id="form-gate-rec-init" class="dlg-form" autocomplete="off">
          <p class="auth-note">${esc(t("rec.intro"))}</p>
          <div class="field-group">
            <label class="field-label" for="gate-rec-user">${esc(t("gate.username"))}</label>
            <input id="gate-rec-user" class="field-input" type="text" maxlength="32" value="${esc(prefillUser)}" placeholder="${esc(t("gate.usernamePlaceholder"))}" required />
          </div>
          <div class="field-group">
            <label class="field-label" for="gate-rec-key">${esc(t("rec.keyLabel"))}</label>
            <input id="gate-rec-key" class="field-input mono" type="text" placeholder="${esc(t("rec.keyPlaceholder"))}" required />
          </div>
          <div id="gate-rec-err" class="auth-error" role="alert" hidden></div>
          <button type="submit" id="btn-rec-init" class="btn btn-primary auth-full-btn">${esc(t("rec.verifyBtn"))}</button>
          <details class="manual-keys-box auth-cli-box">
            <summary>${esc(t("rec.cliSummary"))}</summary>
            <div class="manual-keys-body">
              <p class="keys-hint">${esc(t("rec.cliBody"))}</p>
              <code class="auth-cli-code mono">${esc(cliHint)}</code>
            </div>
          </details>
        </form>
      `;
      document.getElementById("form-gate-rec-init").addEventListener("submit", handleRecoverInitSubmit);
    } else {
      const pending = authState.recoverPending;
      body.innerHTML = `
        <form id="form-gate-rec-complete" class="dlg-form" autocomplete="off">
          <div class="field-group">
            <span class="field-label">${esc(t("rec.newKeyTitle"))}</span>
            <div class="recovery-key-box">
              <code class="recovery-key-code mono">${esc(pending.new_recovery_key)}</code>
              <div class="recovery-key-actions">
                <button type="button" id="btn-rec-copy" class="btn btn-sm">${esc(t("common.copy"))}</button>
                <button type="button" id="btn-rec-dl" class="btn btn-sm">${esc(t("setup.downloadKit"))}</button>
              </div>
            </div>
            <p class="auth-warn">${esc(t("setup.warning"))}</p>
          </div>
          <div class="field-group">
            <label class="field-label" for="rec-new-pwd">${esc(t("rec.newPwdLabel"))}</label>
            <input id="rec-new-pwd" class="field-input" type="password" minlength="8" autocomplete="new-password" required />
          </div>
          <div class="field-group">
            <label class="field-label" for="rec-new-pwd2">${esc(t("rec.confirmPwdLabel"))}</label>
            <input id="rec-new-pwd2" class="field-input" type="password" minlength="8" autocomplete="new-password" required />
          </div>
          ${
            pending.mfa_was_enabled
              ? `<label class="toggle-row" for="rec-disable-mfa">
                  <span>${esc(t("rec.disableMfaCheck"))}</span>
                  <input type="checkbox" id="rec-disable-mfa" class="toggle-input" switch checked />
                </label>`
              : ""
          }
          <label class="check-row">
            <input type="checkbox" id="rec-ack" />
            <span>${esc(t("setup.ackLabel"))}</span>
          </label>
          <div class="field-group">
            <label class="field-label" for="rec-last4">${esc(t("setup.last4Label"))}</label>
            <input id="rec-last4" class="field-input mono" type="text" autocomplete="off" placeholder="${esc(t("setup.last4Placeholder"))}" required />
          </div>
          <div id="gate-rec2-err" class="auth-error" role="alert" hidden></div>
          <div class="auth-btn-row">
            <button type="button" id="btn-rec-cancel" class="btn">${esc(t("dlg.cancel"))}</button>
            <button type="submit" id="btn-recover-complete" class="btn btn-primary" style="flex:1;" disabled>${esc(t("rec.completeBtn"))}</button>
          </div>
        </form>
      `;

      document.getElementById("btn-rec-copy").addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        if (await copyText(pending.new_recovery_key)) {
          window.ChameleonUI?.flashCopied(btn);
          toast(t("setup.kitCopied"));
        }
      });
      document.getElementById("btn-rec-dl").addEventListener("click", () => {
        downloadRecoveryKit(pending.new_recovery_key, pending.username);
      });
      document.getElementById("btn-rec-cancel").addEventListener("click", () => {
        authState.recoverPending = null;
        renderGate();
      });

      const syncRecoverSubmit = () => {
        const p1 = document.getElementById("rec-new-pwd")?.value || "";
        const p2 = document.getElementById("rec-new-pwd2")?.value || "";
        const ack = Boolean(document.getElementById("rec-ack")?.checked);
        const last4 = document.getElementById("rec-last4")?.value || "";
        const ok =
          p1.length >= 8 &&
          p1 === p2 &&
          ack &&
          matchesBackupProof(last4, pending.new_recovery_key);
        const btn = document.getElementById("btn-recover-complete");
        if (btn) btn.disabled = !ok;
      };
      ["rec-new-pwd", "rec-new-pwd2", "rec-last4"].forEach((id) => {
        document.getElementById(id)?.addEventListener("input", syncRecoverSubmit);
      });
      document.getElementById("rec-ack")?.addEventListener("change", syncRecoverSubmit);
      document.getElementById("form-gate-rec-complete").addEventListener("submit", handleRecoverCompleteSubmit);
    }
  }

  async function handleGateLoginSubmit(e) {
    e.preventDefault();
    const username = (document.getElementById("gate-username")?.value || "").trim();
    const password = document.getElementById("gate-password")?.value || "";
    const btn = document.getElementById("btn-gate-login");
    setGateError("gate-login-err", "");
    if (btn) btn.disabled = true;
    try {
      const res = await authApi("/api/auth/login", { username, password });
      if (res.mfa_required) {
        authState.loginPendingUser = username;
        authState.loginPendingPass = password;
        authState.loginMfaStep = true;
        renderGate();
        document.getElementById("gate-totp")?.focus();
        return;
      }
      await onAuthSuccess(res.username || username);
    } catch (err) {
      if (err.status === 429 || err.code === "RATE_LIMITED") {
        startRateLimitCountdown("gate-login-err", err.retryAfter);
      } else {
        setGateError("gate-login-err", formatAuthError(err));
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function handleGateTotpSubmit(e) {
    e.preventDefault();
    const code = (document.getElementById("gate-totp")?.value || "").replace(/\s+/g, "");
    const btn = document.getElementById("btn-gate-verify-totp");
    setGateError("gate-totp-err", "");
    if (btn) btn.disabled = true;
    try {
      const res = await authApi("/api/auth/login", {
        username: authState.loginPendingUser,
        password: authState.loginPendingPass,
        totp_code: code,
      });
      await onAuthSuccess(res.username || authState.loginPendingUser);
    } catch (err) {
      if (err.status === 429 || err.code === "RATE_LIMITED") {
        startRateLimitCountdown("gate-totp-err", err.retryAfter);
      } else {
        setGateError("gate-totp-err", formatAuthError(err));
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function handleRecoverInitSubmit(e) {
    e.preventDefault();
    const username = (document.getElementById("gate-rec-user")?.value || "").trim();
    const recovery_key = (document.getElementById("gate-rec-key")?.value || "").trim();
    const btn = document.getElementById("btn-rec-init");
    setGateError("gate-rec-err", "");
    if (btn) btn.disabled = true;
    try {
      const res = await authApi("/api/auth/recover/init", { username, recovery_key });
      authState.recoverPending = {
        recover_token: res.recover_token,
        new_recovery_key: res.new_recovery_key,
        mfa_was_enabled: Boolean(res.mfa_was_enabled),
        username,
      };
      renderGate();
    } catch (err) {
      if (err.status === 429 || err.code === "RATE_LIMITED") {
        startRateLimitCountdown("gate-rec-err", err.retryAfter);
      } else {
        setGateError("gate-rec-err", formatAuthError(err));
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function handleRecoverCompleteSubmit(e) {
    e.preventDefault();
    const pending = authState.recoverPending;
    if (!pending) return;
    const new_password = document.getElementById("rec-new-pwd")?.value || "";
    const confirm_pwd = document.getElementById("rec-new-pwd2")?.value || "";
    const new_recovery_confirm = (document.getElementById("rec-last4")?.value || "").trim();
    const disable_mfa = pending.mfa_was_enabled
      ? Boolean(document.getElementById("rec-disable-mfa")?.checked)
      : false;
    setGateError("gate-rec2-err", "");
    if (new_password.length < 8) {
      setGateError("gate-rec2-err", t("setup.pwdTooShort"));
      return;
    }
    if (new_password !== confirm_pwd) {
      setGateError("gate-rec2-err", t("setup.pwdMismatch"));
      return;
    }
    if (!matchesBackupProof(new_recovery_confirm, pending.new_recovery_key)) {
      setGateError("gate-rec2-err", t("setup.last4Mismatch"));
      return;
    }
    const btn = document.getElementById("btn-recover-complete");
    if (btn) btn.disabled = true;
    try {
      const res = await authApi("/api/auth/recover/complete", {
        recover_token: pending.recover_token,
        new_password,
        new_recovery_confirm,
        disable_mfa,
      });
      toast(t("rec.completeOk"));
      await onAuthSuccess(res.username || pending.username, true);
    } catch (err) {
      setGateError("gate-rec2-err", formatAuthError(err));
      if (btn) btn.disabled = false;
    }
  }

  async function onAuthSuccess(username, silentToast = false) {
    await refreshStatus();
    hideGate();
    if (!silentToast) {
      toast(t("gate.unlockedToast", { user: username || authState.status.username || "" }));
    }
    if (typeof authState.onUnlocked === "function") {
      try {
        await authState.onUnlocked();
      } catch (_) {}
    }
  }

  async function lockNow() {
    try {
      await authApi("/api/auth/logout", {});
    } catch (_) {}
    await refreshStatus();
    if (authState.status.enabled) {
      showGate();
      toast(t("gate.lockedToast"));
    }
  }

  /* =========================================================
     Security Settings Section (Desktop Dialog + Mobile Device Tab)
     ========================================================= */
  function buildSecuritySectionHtml(scope) {
    const s = authState.status;
    if (s.static_web_mode) {
      return `
        <div class="panel-title-row">
          <strong>${esc(t("sec.staticModeTitle"))}</strong>
          <span class="sec-badge on mono">${esc(t("sec.staticModeBadge"))}</span>
        </div>
        <p class="setting-desc">${esc(t("sec.staticModeDesc"))}</p>
      `;
    }
    if (!s.configured) {
      return `
        <div class="panel-title-row">
          <strong>${esc(t("sec.title"))}</strong>
          <span class="sec-badge off mono">${esc(t("common.disabled"))}</span>
        </div>
        <p class="setting-desc">${esc(t("sec.descOff"))}</p>
        <div class="telemetry-actions">
          <button type="button" class="btn btn-sm btn-primary" data-auth-act="open-setup">${esc(t("sec.setupBtn"))}</button>
        </div>
      `;
    }

    const badgeCls = s.enabled ? "on" : "paused";
    const badgeLabel = s.enabled ? t("common.enabled") : t("common.paused");
    const createdDate = formatCreatedDate(s.recovery_created_at);
    const cli = s.cli_reset_hint || "python3 studio/server.py --reset-auth";

    return `
      <div class="panel-title-row">
        <strong>${esc(t("sec.title"))}</strong>
        <span class="sec-badge ${badgeCls} mono">${esc(badgeLabel)}</span>
      </div>
      <div class="setting-row">
        <div class="setting-copy">
          <strong>${esc(t("sec.lockToggle"))}</strong>
          <p class="setting-desc">${esc(t("sec.lockToggleDesc"))}</p>
        </div>
        <label class="toggle-wrap" aria-label="${esc(t("sec.lockToggle"))}">
          <input type="checkbox" class="toggle-input" id="auth-lock-switch-${scope}" data-auth-lock-switch switch ${s.enabled ? "checked" : ""} />
        </label>
      </div>
      <div class="sec-meta-strip">
        <div class="sec-meta-cell">
          <span class="gauge-k mono">${esc(t("sec.account"))}</span>
          <span class="sec-meta-val mono">${esc(s.username || "--")}</span>
        </div>
        <div class="sec-meta-cell">
          <span class="gauge-k mono">${esc(t("sec.mfaStatus"))}</span>
          <span class="sec-meta-val mono">${esc(s.mfa_enabled ? t("common.enabled") : t("common.disabled"))}</span>
        </div>
        <div class="sec-meta-cell">
          <span class="gauge-k mono">${esc(t("sec.recoveryKey"))}</span>
          <span class="sec-meta-val mono">${esc(createdDate ? t("sec.recoveryCreated", { date: createdDate }) : "--")}</span>
        </div>
      </div>
      <div class="telemetry-actions">
        ${s.enabled && s.authenticated ? `<button type="button" class="btn btn-sm" data-auth-act="lock-now">${esc(t("sec.lockNow"))}</button>` : ""}
        <button type="button" class="btn btn-sm" data-auth-act="open-password">${esc(t("sec.changePwd"))}</button>
        <button type="button" class="btn btn-sm" data-auth-act="open-mfa">${esc(s.mfa_enabled ? t("sec.disableMfa") : t("sec.manageMfa"))}</button>
        <button type="button" class="btn btn-sm" data-auth-act="open-rotate">${esc(t("sec.rotateKey"))}</button>
      </div>
      <div class="sec-cli-foot mono">${esc(t("sec.cliHint", { cmd: cli }))}</div>
    `;
  }

  function renderPanels() {
    [
      { id: "security-panel-desktop", scope: "desktop" },
      { id: "security-panel-mobile", scope: "mobile" },
    ].forEach(({ id, scope }) => {
      const mount = document.getElementById(id);
      if (!mount) return;
      mount.innerHTML = buildSecuritySectionHtml(scope);
      mount.querySelectorAll("[data-auth-act]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const act = btn.getAttribute("data-auth-act");
          if (act === "open-setup") openSetupDialog();
          else if (act === "lock-now") lockNow();
          else if (act === "open-password") openPasswordDialog();
          else if (act === "open-mfa") openMfaDialog();
          else if (act === "open-rotate") openRotateDialog();
        });
      });
      const sw = mount.querySelector("[data-auth-lock-switch]");
      if (sw) {
        sw.addEventListener("change", () => {
          const desired = sw.checked;
          // Revert visually until password verification completes
          sw.checked = Boolean(authState.status.enabled);
          openToggleDialog(desired);
        });
      }
    });
    syncTopbarLockButton();
    const gate = document.getElementById("auth-gate");
    if (gate && !gate.hidden) renderGate();
  }

  /* =========================================================
     Modal 1: Setup Wizard (#dlg-auth-setup)
     ========================================================= */
  async function openSetupDialog() {
    const dlg = document.getElementById("dlg-auth-setup");
    const body = document.getElementById("dlg-auth-setup-body");
    if (!dlg || !body) return;

    body.innerHTML = `<div class="auth-note">${esc(t("xray.loading"))}</div>`;
    dlg.showModal();

    try {
      const res = await authApi("/api/auth/setup/init", {});
      authState.setupPending = {
        setup_token: res.setup_token,
        recovery_key: res.recovery_key,
      };
      renderSetupBody();
    } catch (err) {
      body.innerHTML = `<div class="auth-error" role="alert">${esc(formatAuthError(err))}</div>`;
    }
  }

  function renderSetupBody() {
    const body = document.getElementById("dlg-auth-setup-body");
    const pending = authState.setupPending;
    if (!body || !pending) return;

    body.innerHTML = `
      <form id="form-auth-setup" class="dlg-form" autocomplete="off">
        <div class="field-group">
          <label class="field-label" for="setup-user">${esc(t("gate.username"))}</label>
          <input id="setup-user" class="field-input" type="text" minlength="2" maxlength="32" placeholder="${esc(t("setup.usernamePlaceholder"))}" value="admin" required autofocus />
        </div>
        <div class="auth-two-col">
          <div class="field-group">
            <label class="field-label" for="setup-pwd">${esc(t("setup.pwdLabel"))}</label>
            <input id="setup-pwd" class="field-input" type="password" minlength="8" autocomplete="new-password" required />
          </div>
          <div class="field-group">
            <label class="field-label" for="setup-pwd2">${esc(t("setup.pwdConfirmLabel"))}</label>
            <input id="setup-pwd2" class="field-input" type="password" minlength="8" autocomplete="new-password" required />
          </div>
        </div>
        <div class="field-group">
          <span class="field-label">${esc(t("setup.keyTitle"))}</span>
          <div class="recovery-key-box">
            <code id="setup-recovery-key" class="recovery-key-code mono">${esc(pending.recovery_key)}</code>
            <div class="recovery-key-actions">
              <button type="button" id="btn-setup-copy" class="btn btn-sm">${esc(t("common.copy"))}</button>
              <button type="button" id="btn-setup-dl" class="btn btn-sm">${esc(t("setup.downloadKit"))}</button>
            </div>
          </div>
          <p class="auth-warn">${esc(t("setup.warning"))}</p>
        </div>
        <label class="check-row">
          <input type="checkbox" id="setup-ack" />
          <span>${esc(t("setup.ackLabel"))}</span>
        </label>
        <div class="field-group">
          <label class="field-label" for="setup-last4">${esc(t("setup.last4Label"))}</label>
          <input id="setup-last4" class="field-input mono" type="text" autocomplete="off" placeholder="${esc(t("setup.last4Placeholder"))}" required />
        </div>
        <div id="setup-err" class="auth-error" role="alert" hidden></div>
        <div class="dlg-actions">
          <button type="button" class="btn" data-close-dialog="dlg-auth-setup">${esc(t("dlg.cancel"))}</button>
          <button type="submit" id="btn-setup-confirm" class="btn btn-primary" disabled>${esc(t("setup.confirmBtn"))}</button>
        </div>
      </form>
    `;

    body.querySelector("[data-close-dialog]")?.addEventListener("click", () => {
      const d = document.getElementById("dlg-auth-setup");
      if (window.ChameleonUI) window.ChameleonUI.closeDialog(d, "cancel");
      else d?.close("cancel");
    });

    document.getElementById("btn-setup-copy").addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      if (await copyText(pending.recovery_key)) {
        window.ChameleonUI?.flashCopied(btn);
        toast(t("setup.kitCopied"));
      }
    });
    document.getElementById("btn-setup-dl").addEventListener("click", () => {
      const u = (document.getElementById("setup-user")?.value || "").trim() || "admin";
      downloadRecoveryKit(pending.recovery_key, u);
    });

    const syncEnable = () => {
      const u = (document.getElementById("setup-user")?.value || "").trim();
      const p1 = document.getElementById("setup-pwd")?.value || "";
      const p2 = document.getElementById("setup-pwd2")?.value || "";
      const ack = Boolean(document.getElementById("setup-ack")?.checked);
      const last4 = document.getElementById("setup-last4")?.value || "";
      const ok =
        u.length >= 2 &&
        u.length <= 32 &&
        p1.length >= 8 &&
        p1 === p2 &&
        ack &&
        matchesBackupProof(last4, pending.recovery_key);
      const btn = document.getElementById("btn-setup-confirm");
      if (btn) btn.disabled = !ok;
    };

    ["setup-user", "setup-pwd", "setup-pwd2", "setup-last4"].forEach((id) => {
      document.getElementById(id)?.addEventListener("input", syncEnable);
    });
    document.getElementById("setup-ack")?.addEventListener("change", syncEnable);

    document.getElementById("form-auth-setup").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("setup-err");
      const showErr = (m) => {
        if (!errEl) return;
        errEl.textContent = m;
        errEl.hidden = !m;
        if (m) window.ChameleonUI?.triggerShake(errEl);
      };
      showErr("");

      const username = (document.getElementById("setup-user")?.value || "").trim();
      const password = document.getElementById("setup-pwd")?.value || "";
      const pwd2 = document.getElementById("setup-pwd2")?.value || "";
      const recovery_confirm = (document.getElementById("setup-last4")?.value || "").trim();

      if (username.length < 2 || username.length > 32) return showErr(t("setup.userInvalid"));
      if (password.length < 8) return showErr(t("setup.pwdTooShort"));
      if (password !== pwd2) return showErr(t("setup.pwdMismatch"));
      if (!matchesBackupProof(recovery_confirm, pending.recovery_key)) return showErr(t("setup.last4Mismatch"));

      const btn = document.getElementById("btn-setup-confirm");
      if (btn) btn.disabled = true;
      try {
        await authApi("/api/auth/setup/confirm", {
          setup_token: pending.setup_token,
          username,
          password,
          recovery_confirm,
        });
        authState.setupPending = null;
        document.getElementById("dlg-auth-setup")?.close("confirm");
        await refreshStatus();
        toast(t("setup.doneToast"));
      } catch (err) {
        showErr(formatAuthError(err));
        if (btn) btn.disabled = false;
      }
    });
  }

  /* =========================================================
     Modal 2: Toggle Access Lock ON / OFF (#dlg-auth-toggle)
     ========================================================= */
  function openToggleDialog(desiredEnabled) {
    authState.toggleTargetEnabled = Boolean(desiredEnabled);
    const dlg = document.getElementById("dlg-auth-toggle");
    const title = document.getElementById("dlg-auth-toggle-title");
    const sub = document.getElementById("dlg-auth-toggle-sub");
    const body = document.getElementById("dlg-auth-toggle-body");
    if (!dlg || !body) return;

    if (title) title.textContent = desiredEnabled ? t("toggle.titleOn") : t("toggle.titleOff");
    if (sub) sub.textContent = desiredEnabled ? t("toggle.subOn") : t("toggle.subOff");

    const needMfa = Boolean(authState.status.mfa_enabled);
    body.innerHTML = `
      <form id="form-auth-toggle" class="dlg-form" autocomplete="off">
        <div class="field-group">
          <label class="field-label" for="toggle-pwd">${esc(t("gate.password"))}</label>
          <input id="toggle-pwd" class="field-input" type="password" autocomplete="current-password" required autofocus />
        </div>
        ${
          needMfa
            ? `<div class="field-group">
                <label class="field-label" for="toggle-totp">${esc(t("gate.totpLabel"))}</label>
                <input id="toggle-totp" class="field-input mono auth-code-input" type="text" inputmode="numeric" maxlength="6" placeholder="000000" required />
              </div>`
            : ""
        }
        <div id="toggle-err" class="auth-error" role="alert" hidden></div>
        <div class="dlg-actions">
          <button type="button" class="btn" data-close-dialog="dlg-auth-toggle">${esc(t("dlg.cancel"))}</button>
          <button type="submit" id="btn-toggle-submit" class="btn btn-primary">${esc(t("toggle.confirm"))}</button>
        </div>
      </form>
    `;

    body.querySelector("[data-close-dialog]")?.addEventListener("click", () => {
      if (window.ChameleonUI) window.ChameleonUI.closeDialog(dlg, "cancel");
      else dlg.close("cancel");
    });
    document.getElementById("form-auth-toggle").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("toggle-err");
      if (errEl) { errEl.textContent = ""; errEl.hidden = true; }
      const password = document.getElementById("toggle-pwd")?.value || "";
      const totp_code = needMfa ? (document.getElementById("toggle-totp")?.value || "").trim() : undefined;
      const btn = document.getElementById("btn-toggle-submit");
      if (btn) btn.disabled = true;
      try {
        const payload = { enabled: authState.toggleTargetEnabled, password };
        if (totp_code) payload.totp_code = totp_code;
        await authApi("/api/auth/toggle", payload);
        dlg.close("confirm");
        await refreshStatus();
        toast(authState.toggleTargetEnabled ? t("toggle.okOn") : t("toggle.okOff"));
      } catch (err) {
        if (errEl) {
          errEl.textContent = formatAuthError(err);
          errEl.hidden = false;
          window.ChameleonUI?.triggerShake(errEl);
        }
        if (btn) btn.disabled = false;
      }
    });

    dlg.showModal();
  }

  /* =========================================================
     Modal 3: Change Password (#dlg-auth-password)
     ========================================================= */
  function openPasswordDialog() {
    const dlg = document.getElementById("dlg-auth-password");
    const body = document.getElementById("dlg-auth-password-body");
    if (!dlg || !body) return;

    const needMfa = Boolean(authState.status.mfa_enabled);
    body.innerHTML = `
      <form id="form-auth-pwd" class="dlg-form" autocomplete="off">
        <div class="field-group">
          <label class="field-label" for="pwd-cur">${esc(t("pwd.current"))}</label>
          <input id="pwd-cur" class="field-input" type="password" autocomplete="current-password" required autofocus />
        </div>
        <div class="field-group">
          <label class="field-label" for="pwd-new">${esc(t("pwd.new"))}</label>
          <input id="pwd-new" class="field-input" type="password" minlength="8" autocomplete="new-password" required />
        </div>
        <div class="field-group">
          <label class="field-label" for="pwd-new2">${esc(t("pwd.confirm"))}</label>
          <input id="pwd-new2" class="field-input" type="password" minlength="8" autocomplete="new-password" required />
        </div>
        ${
          needMfa
            ? `<div class="field-group">
                <label class="field-label" for="pwd-totp">${esc(t("gate.totpLabel"))}</label>
                <input id="pwd-totp" class="field-input mono auth-code-input" type="text" inputmode="numeric" maxlength="6" placeholder="000000" required />
              </div>`
            : ""
        }
        <div id="pwd-err" class="auth-error" role="alert" hidden></div>
        <div class="dlg-actions">
          <button type="button" class="btn" data-close-dialog="dlg-auth-password">${esc(t("dlg.cancel"))}</button>
          <button type="submit" id="btn-pwd-submit" class="btn btn-primary">${esc(t("pwd.submit"))}</button>
        </div>
      </form>
    `;

    body.querySelector("[data-close-dialog]")?.addEventListener("click", () => {
      if (window.ChameleonUI) window.ChameleonUI.closeDialog(dlg, "cancel");
      else dlg.close("cancel");
    });
    document.getElementById("form-auth-pwd").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("pwd-err");
      const showErr = (m) => {
        if (errEl) {
          errEl.textContent = m;
          errEl.hidden = !m;
          if (m) window.ChameleonUI?.triggerShake(errEl);
        }
      };
      showErr("");

      const current_password = document.getElementById("pwd-cur")?.value || "";
      const new_password = document.getElementById("pwd-new")?.value || "";
      const new_password2 = document.getElementById("pwd-new2")?.value || "";
      const totp_code = needMfa ? (document.getElementById("pwd-totp")?.value || "").trim() : undefined;

      if (new_password.length < 8) return showErr(t("setup.pwdTooShort"));
      if (new_password !== new_password2) return showErr(t("setup.pwdMismatch"));

      const btn = document.getElementById("btn-pwd-submit");
      if (btn) btn.disabled = true;
      try {
        const payload = { current_password, new_password };
        if (totp_code) payload.totp_code = totp_code;
        await authApi("/api/auth/password/change", payload);
        dlg.close("confirm");
        toast(t("pwd.ok"));
      } catch (err) {
        showErr(formatAuthError(err));
        if (btn) btn.disabled = false;
      }
    });

    dlg.showModal();
  }

  /* =========================================================
     Modal 4: MFA Setup (Offline SVG QR) & Disable (#dlg-auth-mfa)
     ========================================================= */
  async function openMfaDialog() {
    const dlg = document.getElementById("dlg-auth-mfa");
    const title = document.getElementById("dlg-auth-mfa-title");
    const sub = document.getElementById("dlg-auth-mfa-sub");
    const body = document.getElementById("dlg-auth-mfa-body");
    if (!dlg || !body) return;

    if (authState.status.mfa_enabled) {
      if (title) title.textContent = t("mfa.disableTitle");
      if (sub) sub.textContent = t("mfa.disableSub");
      authState.mfaDisableMode = "totp";
      renderMfaDisableBody();
      dlg.showModal();
      return;
    }

    if (title) title.textContent = t("mfa.setupTitle");
    if (sub) sub.textContent = t("mfa.setupSub");
    body.innerHTML = `<div class="auth-note">${esc(t("xray.loading"))}</div>`;
    dlg.showModal();

    try {
      const res = await authApi("/api/auth/mfa/setup", {});
      authState.mfaPending = res;
      renderMfaSetupBody();
    } catch (err) {
      body.innerHTML = `<div class="auth-error" role="alert">${esc(formatAuthError(err))}</div>`;
    }
  }

  function renderMfaSetupBody() {
    const body = document.getElementById("dlg-auth-mfa-body");
    const p = authState.mfaPending;
    if (!body || !p) return;

    let qrSvg = "";
    try {
      if (window.ChameleonQR && p.otpauth_uri) {
        qrSvg = window.ChameleonQR.toSvg(p.otpauth_uri, { ariaLabel: "TOTP QR Code" });
      }
    } catch (err) {
      qrSvg = `<div class="auth-error">${esc(err.message)}</div>`;
    }

    body.innerHTML = `
      <form id="form-mfa-enable" class="dlg-form" autocomplete="off">
        <div class="mfa-qr-stage">
          <div class="mfa-qr-frame">${qrSvg}</div>
        </div>
        <div class="field-group">
          <span class="field-label">${esc(t("mfa.secretLabel"))}</span>
          <div class="mfa-secret-row">
            <code class="mfa-secret-code mono">${esc(p.secret_base32)}</code>
            <button type="button" id="btn-mfa-copy-secret" class="btn btn-sm">${esc(t("common.copy"))}</button>
          </div>
        </div>
        <div class="field-group">
          <label class="field-label" for="mfa-enable-code">${esc(t("mfa.codeLabel"))}</label>
          <input id="mfa-enable-code" class="field-input mono auth-code-input" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="000000" required autofocus />
        </div>
        <div id="mfa-err" class="auth-error" role="alert" hidden></div>
        <div class="dlg-actions">
          <button type="button" class="btn" data-close-dialog="dlg-auth-mfa">${esc(t("dlg.cancel"))}</button>
          <button type="submit" id="btn-mfa-enable" class="btn btn-primary">${esc(t("mfa.enableBtn"))}</button>
        </div>
      </form>
    `;

    body.querySelector("[data-close-dialog]")?.addEventListener("click", () => {
      const d = document.getElementById("dlg-auth-mfa");
      if (window.ChameleonUI) window.ChameleonUI.closeDialog(d, "cancel");
      else d?.close("cancel");
    });
    document.getElementById("btn-mfa-copy-secret").addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      if (await copyText(p.secret_base32)) {
        window.ChameleonUI?.flashCopied(btn);
        toast(t("common.copied"));
      }
    });
    document.getElementById("form-mfa-enable").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("mfa-err");
      if (errEl) { errEl.textContent = ""; errEl.hidden = true; }
      const totp_code = (document.getElementById("mfa-enable-code")?.value || "").replace(/\s+/g, "");
      const btn = document.getElementById("btn-mfa-enable");
      if (btn) btn.disabled = true;
      try {
        await authApi("/api/auth/mfa/enable", { totp_code });
        authState.mfaPending = null;
        document.getElementById("dlg-auth-mfa")?.close("confirm");
        await refreshStatus();
        toast(t("mfa.enabledToast"));
      } catch (err) {
        if (errEl) {
          errEl.textContent = formatAuthError(err);
          errEl.hidden = false;
          window.ChameleonUI?.triggerShake(errEl);
        }
        if (btn) btn.disabled = false;
      }
    });
  }

  function renderMfaDisableBody() {
    const body = document.getElementById("dlg-auth-mfa-body");
    if (!body) return;
    const isTotp = authState.mfaDisableMode === "totp";
    body.innerHTML = `
      <form id="form-mfa-disable" class="dlg-form" autocomplete="off">
        <div class="segmented" role="group">
          <button type="button" class="seg-btn ${isTotp ? "btn-primary" : ""}" data-mfa-dis-mode="totp">${esc(t("mfa.useTotp"))}</button>
          <button type="button" class="seg-btn ${!isTotp ? "btn-primary" : ""}" data-mfa-dis-mode="recovery">${esc(t("mfa.useRecovery"))}</button>
        </div>
        <div class="field-group">
          <label class="field-label" for="mfa-dis-pwd">${esc(t("gate.password"))}</label>
          <input id="mfa-dis-pwd" class="field-input" type="password" autocomplete="current-password" required autofocus />
        </div>
        ${
          isTotp
            ? `<div class="field-group">
                <label class="field-label" for="mfa-dis-totp">${esc(t("gate.totpLabel"))}</label>
                <input id="mfa-dis-totp" class="field-input mono auth-code-input" type="text" inputmode="numeric" maxlength="6" placeholder="000000" required />
              </div>`
            : `<div class="field-group">
                <label class="field-label" for="mfa-dis-rec">${esc(t("rec.keyLabel"))}</label>
                <input id="mfa-dis-rec" class="field-input mono" type="text" placeholder="${esc(t("rec.keyPlaceholder"))}" required />
              </div>`
        }
        <div id="mfa-dis-err" class="auth-error" role="alert" hidden></div>
        <div class="dlg-actions">
          <button type="button" class="btn" data-close-dialog="dlg-auth-mfa">${esc(t("dlg.cancel"))}</button>
          <button type="submit" id="btn-mfa-disable" class="btn btn-danger">${esc(t("mfa.disableBtn"))}</button>
        </div>
      </form>
    `;

    body.querySelector("[data-close-dialog]")?.addEventListener("click", () => {
      const d = document.getElementById("dlg-auth-mfa");
      if (window.ChameleonUI) window.ChameleonUI.closeDialog(d, "cancel");
      else d?.close("cancel");
    });
    body.querySelectorAll("[data-mfa-dis-mode]").forEach((b) => {
      b.addEventListener("click", () => {
        authState.mfaDisableMode = b.getAttribute("data-mfa-dis-mode");
        renderMfaDisableBody();
      });
    });
    document.getElementById("form-mfa-disable").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("mfa-dis-err");
      if (errEl) { errEl.textContent = ""; errEl.hidden = true; }
      const password = document.getElementById("mfa-dis-pwd")?.value || "";
      const payload = { password };
      if (authState.mfaDisableMode === "totp") {
        payload.totp_code = (document.getElementById("mfa-dis-totp")?.value || "").replace(/\s+/g, "");
      } else {
        payload.recovery_key = (document.getElementById("mfa-dis-rec")?.value || "").trim();
      }
      const btn = document.getElementById("btn-mfa-disable");
      if (btn) btn.disabled = true;
      try {
        await authApi("/api/auth/mfa/disable", payload);
        document.getElementById("dlg-auth-mfa")?.close("confirm");
        await refreshStatus();
        toast(t("mfa.disabledToast"));
      } catch (err) {
        if (errEl) {
          errEl.textContent = formatAuthError(err);
          errEl.hidden = false;
          window.ChameleonUI?.triggerShake(errEl);
        }
        if (btn) btn.disabled = false;
      }
    });
  }

  /* =========================================================
     Modal 5: Rotate Recovery Key (#dlg-auth-rotate)
     ========================================================= */
  function openRotateDialog() {
    authState.rotatePending = null;
    const dlg = document.getElementById("dlg-auth-rotate");
    if (!dlg) return;
    renderRotateStep();
    dlg.showModal();
  }

  function renderRotateStep() {
    const body = document.getElementById("dlg-auth-rotate-body");
    if (!body) return;
    const needMfa = Boolean(authState.status.mfa_enabled);

    if (!authState.rotatePending) {
      body.innerHTML = `
        <form id="form-rotate-init" class="dlg-form" autocomplete="off">
          <div class="field-group">
            <label class="field-label" for="rot-pwd">${esc(t("gate.password"))}</label>
            <input id="rot-pwd" class="field-input" type="password" autocomplete="current-password" required autofocus />
          </div>
          ${
            needMfa
              ? `<div class="field-group">
                  <label class="field-label" for="rot-totp">${esc(t("gate.totpLabel"))}</label>
                  <input id="rot-totp" class="field-input mono auth-code-input" type="text" inputmode="numeric" maxlength="6" placeholder="000000" required />
                </div>`
              : ""
          }
          <div id="rot-err" class="auth-error" role="alert" hidden></div>
          <div class="dlg-actions">
            <button type="button" class="btn" data-close-dialog="dlg-auth-rotate">${esc(t("dlg.cancel"))}</button>
            <button type="submit" id="btn-rot-init" class="btn btn-primary">${esc(t("rotate.verifyBtn"))}</button>
          </div>
        </form>
      `;
      body.querySelector("[data-close-dialog]")?.addEventListener("click", () => {
        const d = document.getElementById("dlg-auth-rotate");
        if (window.ChameleonUI) window.ChameleonUI.closeDialog(d, "cancel");
        else d?.close("cancel");
      });
      document.getElementById("form-rotate-init").addEventListener("submit", async (e) => {
        e.preventDefault();
        const errEl = document.getElementById("rot-err");
        if (errEl) { errEl.textContent = ""; errEl.hidden = true; }
        const password = document.getElementById("rot-pwd")?.value || "";
        const payload = { password };
        if (needMfa) payload.totp_code = (document.getElementById("rot-totp")?.value || "").replace(/\s+/g, "");
        const btn = document.getElementById("btn-rot-init");
        if (btn) btn.disabled = true;
        try {
          const res = await authApi("/api/auth/recovery/rotate/init", payload);
          authState.rotatePending = { rotate_token: res.rotate_token, recovery_key: res.recovery_key };
          renderRotateStep();
        } catch (err) {
          if (errEl) {
            errEl.textContent = formatAuthError(err);
            errEl.hidden = false;
            window.ChameleonUI?.triggerShake(errEl);
          }
          if (btn) btn.disabled = false;
        }
      });
      return;
    }

    const p = authState.rotatePending;
    body.innerHTML = `
      <form id="form-rotate-confirm" class="dlg-form" autocomplete="off">
        <div class="field-group">
          <span class="field-label">${esc(t("rec.newKeyTitle"))}</span>
          <div class="recovery-key-box">
            <code class="recovery-key-code mono">${esc(p.recovery_key)}</code>
            <div class="recovery-key-actions">
              <button type="button" id="btn-rot-copy" class="btn btn-sm">${esc(t("common.copy"))}</button>
              <button type="button" id="btn-rot-dl" class="btn btn-sm">${esc(t("setup.downloadKit"))}</button>
            </div>
          </div>
          <p class="auth-warn">${esc(t("setup.warning"))}</p>
        </div>
        <label class="check-row">
          <input type="checkbox" id="rot-ack" />
          <span>${esc(t("setup.ackLabel"))}</span>
        </label>
        <div class="field-group">
          <label class="field-label" for="rot-last4">${esc(t("setup.last4Label"))}</label>
          <input id="rot-last4" class="field-input mono" type="text" autocomplete="off" placeholder="${esc(t("setup.last4Placeholder"))}" required />
        </div>
        <div id="rot2-err" class="auth-error" role="alert" hidden></div>
        <div class="dlg-actions">
          <button type="button" class="btn" data-close-dialog="dlg-auth-rotate">${esc(t("dlg.cancel"))}</button>
          <button type="submit" id="btn-rot-confirm" class="btn btn-primary" disabled>${esc(t("rotate.confirmBtn"))}</button>
        </div>
      </form>
    `;

    body.querySelector("[data-close-dialog]")?.addEventListener("click", () => {
      const d = document.getElementById("dlg-auth-rotate");
      if (window.ChameleonUI) window.ChameleonUI.closeDialog(d, "cancel");
      else d?.close("cancel");
    });
    document.getElementById("btn-rot-copy").addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      if (await copyText(p.recovery_key)) {
        window.ChameleonUI?.flashCopied(btn);
        toast(t("setup.kitCopied"));
      }
    });
    document.getElementById("btn-rot-dl").addEventListener("click", () => {
      downloadRecoveryKit(p.recovery_key, authState.status.username);
    });
    const syncRot = () => {
      const ack = Boolean(document.getElementById("rot-ack")?.checked);
      const last4 = document.getElementById("rot-last4")?.value || "";
      const btn = document.getElementById("btn-rot-confirm");
      if (btn) btn.disabled = !(ack && matchesBackupProof(last4, p.recovery_key));
    };
    document.getElementById("rot-ack")?.addEventListener("change", syncRot);
    document.getElementById("rot-last4")?.addEventListener("input", syncRot);
    document.getElementById("form-rotate-confirm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("rot2-err");
      if (errEl) { errEl.textContent = ""; errEl.hidden = true; }
      const recovery_confirm = (document.getElementById("rot-last4")?.value || "").trim();
      const btn = document.getElementById("btn-rot-confirm");
      if (btn) btn.disabled = true;
      try {
        await authApi("/api/auth/recovery/rotate/confirm", {
          rotate_token: p.rotate_token,
          recovery_confirm,
        });
        authState.rotatePending = null;
        document.getElementById("dlg-auth-rotate")?.close("confirm");
        await refreshStatus();
        toast(t("rotate.ok"));
      } catch (err) {
        if (errEl) {
          errEl.textContent = formatAuthError(err);
          errEl.hidden = false;
          window.ChameleonUI?.triggerShake(errEl);
        }
        if (btn) btn.disabled = false;
      }
    });
  }

  /* =========================================================
     Lifecycle & Global Hooks
     ========================================================= */
  async function refreshStatus() {
    try {
      const s = await authApi("/api/auth/status");
      authState.status = { ...authState.status, ...s };
    } catch (_) {
      // Backend might not expose auth yet; default unlocked gracefully
      authState.status.enabled = false;
    }
    renderPanels();
    return authState.status;
  }

  function handleUnauthorized() {
    authState.status.enabled = true;
    authState.status.authenticated = false;
    syncTopbarLockButton();
    showGate();
  }

  function bindStaticHandlers() {
    if (authState.initialized) return;
    authState.initialized = true;

    document.querySelectorAll("[data-gate-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        authState.gateTab = btn.getAttribute("data-gate-tab") || "login";
        authState.loginMfaStep = false;
        authState.recoverPending = null;
        renderGate();
      });
    });

    document.getElementById("btn-lock-now")?.addEventListener("click", lockNow);

    ["dlg-auth-setup", "dlg-auth-toggle", "dlg-auth-password", "dlg-auth-mfa", "dlg-auth-rotate"].forEach((id) => {
      const dlg = document.getElementById(id);
      if (!dlg) return;
      dlg.addEventListener("close", () => {
        dlg.returnValue = "";
        if (id === "dlg-auth-setup") authState.setupPending = null;
        if (id === "dlg-auth-mfa") authState.mfaPending = null;
        if (id === "dlg-auth-rotate") authState.rotatePending = null;
        // Clear sensitive DOM nodes on close
        const body = document.getElementById(`${id}-body`);
        if (body) body.innerHTML = "";
      });
    });

    if (window.ChameleonI18n) {
      window.ChameleonI18n.onChange(() => {
        renderPanels();
      });
    }
  }

  async function boot(opts = {}) {
    authState.onUnlocked = opts.onUnlocked || null;
    authState.showToast = opts.showToast || null;
    bindStaticHandlers();
    await refreshStatus();
    if (isLocked()) {
      showGate();
    } else {
      hideGate(true);
    }
    return { status: authState.status, locked: isLocked() };
  }

  window.ChameleonAuth = {
    boot,
    refreshStatus,
    isLocked,
    handleUnauthorized,
    renderPanels,
    lockNow,
    getStatus: () => authState.status,
  };
})();
