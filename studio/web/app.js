(function () {
  "use strict";

  function t(key, vars) {
    return window.ChameleonI18n ? window.ChameleonI18n.t(key, vars) : key;
  }

  function localizeSlotType(slot) {
    return window.ChameleonI18n ? window.ChameleonI18n.localizeSlotType(slot) : (slot?.friendly_type || "");
  }

  function localizeScanCardType(raw) {
    return window.ChameleonI18n ? window.ChameleonI18n.localizeScanCardType(raw) : (raw || "");
  }

  function localizeFirmwareLabel(pkg) {
    return window.ChameleonI18n ? window.ChameleonI18n.localizeFirmwareLabel(pkg) : (pkg?.label || "");
  }

  const SVG_PATHS = {
    office: '<path d="M3 21h18M5 21V7l8-4v18M19 21V11l-6-4M9 9v.01M9 12v.01M9 15v.01M9 18v.01"/>',
    elevator: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 10l3-3 3 3M9 14l3 3 3-3"/>',
    home: '<path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/>',
    garage: '<path d="M4 20V8l8-4 8 4v12"/><path d="M8 20v-7h8v7M8 16h8"/>',
    key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="M21 2l-9.6 9.6M15.5 7.5l3 3M18 5l2.5 2.5"/>',
    card: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
    nfc: '<path d="M6 8.32a7.43 7.43 0 0 1 0 7.36M9.46 6.21a11.76 11.76 0 0 1 0 11.58M12.91 4.1a15.91 15.91 0 0 1 0 15.8M16.37 2a20.16 20.16 0 0 1 0 20"/>',
    chevronLeft: '<path d="M15 18l-6-6 6-6"/>',
    chevronRight: '<path d="M9 18l6-6-6-6"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/>',
    keys: '<circle cx="8" cy="15" r="4"/><path d="M10.85 12.15L19 4m0 0h-3m3 0v3"/>',
    layers: '<path d="M12 2L2 7l10 5 10-5-10-5Z"/><path d="M2 12l10 5 10-5"/><path d="M2 17l10 5 10-5"/>',
    trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/>',
    chip: '<rect x="2" y="4" width="20" height="16" rx="2.5"/><path d="M2 10h6M16 10h6M2 14h6M16 14h6M8 4v16M16 4v16"/>',
    more: '<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  };

  const ICON_LIST = [
    { id: "elevator", labelKey: "icon.elevator" },
    { id: "home", labelKey: "icon.home" },
    { id: "office", labelKey: "icon.office" },
    { id: "garage", labelKey: "icon.garage" },
    { id: "key", labelKey: "icon.key" },
    { id: "card", labelKey: "icon.card" },
  ];

  const FINISHES = [
    { id: "graphite", hex: "#1c1e24", labelKey: "finish.graphite" },
    { id: "silver", hex: "#e4e7ed", labelKey: "finish.silver" },
    { id: "navy", hex: "#1b2a42", labelKey: "finish.navy" },
    { id: "pine", hex: "#182d26", labelKey: "finish.pine" },
  ];

  const state = {
    status: null,
    slots: [],
    activeSlot: 0,
    selectedSlot: 0,
    lastFingerprint: null,
    rttHistory: [],
    lastValidRtt: null,
    inlineScan: null, // null | { scanning, found, ignoreDuplicate, nick, icon, theme, useFactoryKeys, manualKeysText, keysOpen, error }
    editIcon: "card",
    editTheme: "graphite",
    xraySector: 0,
    xrayMode: "plain",
    xrayDump: null,
    xraySlot: null,
    firmwarePackages: null,
    settingsTab: "general",
    mobileTab: "wallet",
    mobileSelectedBeforeScan: 0,
    lastRenderedStageKey: null,
    slotAnimDir: 0,
    lastHardwareActiveSlot: null,
    lastStatSlotText: "",
    hw3dIsBack: false,
    hw3dIsCustom: false,
    hwGuideOpen: false,
    hwGuideEdition: "ultra-v4",
    hwGuideEditionManual: false,
    hwGuideTab: "led",
    stageSheenBound: false,
    autoSenseEnabled: true,
    detectedCard: null,
    dismissedCardKey: "",
    lastRenderedDetectSig: "",
    missedProbeCount: 0,
    probeInFlight: false,
    probeTickCount: 0,
    probeTimer: null,
    autoRecoverEnabled: true,
    autoRecoverBusy: false,
    autoRecoverPhase: "",
    autoRecoverData: null,
    autoRecoverLastWatermark: "",
    autoRecoverDismissedRunId: 0,
    autoRecoverLastSig: "",
    autoRecoverPollTimer: null,
    lastCompleteBySlot: {},
  };

  let activeWakeLock = null;
  async function acquireWakeLock() {
    try {
      if (typeof navigator !== "undefined" && navigator.wakeLock && typeof navigator.wakeLock.request === "function" && !activeWakeLock) {
        activeWakeLock = await navigator.wakeLock.request("screen");
        activeWakeLock?.addEventListener?.("release", () => { activeWakeLock = null; }, { once: true });
      }
    } catch (_) {}
  }

  async function releaseWakeLock() {
    try {
      if (activeWakeLock && typeof activeWakeLock.release === "function") {
        await activeWakeLock.release();
      }
    } catch (_) {} finally {
      activeWakeLock = null;
    }
  }

  const AUTOSENSE_KEY = "chameleon_studio_autosense";
  const AUTORECOVER_KEY = "chameleon_studio_autorecover";

  let suppressCarouselSync = false;
  let carouselScrollTimer = null;
  let carouselDepthRaf = 0;
  let supportsDisplayTransitionCache;

  function prefersReducedMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function canTransitionDisplay() {
    if (supportsDisplayTransitionCache !== undefined) return supportsDisplayTransitionCache;
    if (!window.CSS?.supports?.("transition-behavior", "allow-discrete") || !document.body) {
      return false;
    }
    const probe = document.createElement("div");
    probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
    document.body.appendChild(probe);
    getComputedStyle(probe).display;
    probe.style.display = "none";
    supportsDisplayTransitionCache = getComputedStyle(probe).display === "block";
    probe.remove();
    return supportsDisplayTransitionCache;
  }

  function supportsTopLayerExit() {
    return Boolean(window.CSS?.supports?.("overlay", "auto") && canTransitionDisplay());
  }

  async function closeDialogSmooth(dlg, returnVal = "cancel") {
    if (!dlg || !dlg.open) return;
    if (dlg.hasAttribute("data-closing")) return;
    if (!prefersReducedMotion() && !supportsTopLayerExit()) {
      dlg.setAttribute("data-closing", "");
      const anims = typeof dlg.getAnimations === "function" ? dlg.getAnimations({ subtree: true }) : [];
      if (anims.length > 0) {
        await Promise.race([
          Promise.allSettled(anims.map((a) => a.finished)),
          new Promise((r) => window.setTimeout(r, 280)),
        ]);
      }
      if (!dlg.hasAttribute("data-closing")) return;
      dlg.removeAttribute("data-closing");
    }
    if (dlg.open) dlg.close(returnVal);
  }

  function flashCopied(btn) {
    if (!btn) return;
    if (!btn.dataset.origLabel) btn.dataset.origLabel = btn.textContent;
    if (btn._copyTimer) window.clearTimeout(btn._copyTimer);
    btn.classList.add("is-copied");
    btn.textContent = `✓ ${t("common.copied")}`;
    btn._copyTimer = window.setTimeout(() => {
      if (!btn.isConnected) return;
      btn.classList.remove("is-copied");
      btn.textContent = btn.dataset.origLabel || t("common.copy");
      btn._copyTimer = 0;
    }, 1400);
  }

  function triggerShake(el) {
    if (!el || prefersReducedMotion()) return;
    el.classList.remove("is-shaking");
    void el.offsetWidth;
    el.classList.add("is-shaking");
    if (el._shakeTimer) window.clearTimeout(el._shakeTimer);
    el._shakeTimer = window.setTimeout(() => {
      el.classList.remove("is-shaking");
      el._shakeTimer = 0;
    }, 360);
  }

  function pulseButtonPress(id) {
    if (id === "hw-prev") window.ChameleonHW3D?.pulseButton("prev");
    else if (id === "hw-next") window.ChameleonHW3D?.pulseButton("next");
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.classList.add("is-pressed");
    if (btn._pressTimer) window.clearTimeout(btn._pressTimer);
    btn._pressTimer = window.setTimeout(() => {
      btn.classList.remove("is-pressed");
      btn._pressTimer = 0;
    }, 140);
  }

  function withViewTransition(updateFn, types) {
    if (prefersReducedMotion() || typeof document.startViewTransition !== "function") {
      updateFn();
      return;
    }
    let ran = false;
    const safeUpdate = () => {
      if (ran) return;
      ran = true;
      updateFn();
    };
    try {
      if (types && types.length) {
        try {
          document.startViewTransition({ update: safeUpdate, types });
          return;
        } catch (_) {
          if (ran) return;
        }
      }
      document.startViewTransition(safeUpdate);
    } catch (_) {
      safeUpdate();
    }
  }

  window.ChameleonUI = {
    closeDialog: closeDialogSmooth,
    flashCopied,
    triggerShake,
    withViewTransition,
  };

  function isMobileViewport() {
    return window.matchMedia("(max-width: 768px)").matches;
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function svgIcon(name, cls = "icon") {
    const path = SVG_PATHS[name] || SVG_PATHS.card;
    return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
  }

  function dismissToast(toast, immediate = false) {
    if (!toast || !toast.isConnected) return;
    if (toast._hideTimer) {
      window.clearTimeout(toast._hideTimer);
      toast._hideTimer = 0;
    }
    const removeNow = () => {
      if (typeof toast.hidePopover === "function") {
        try { if (toast.matches(":popover-open")) toast.hidePopover(); } catch (_) {}
      }
      toast.classList.remove(":popover-open");
      toast.remove();
    };
    if (immediate || prefersReducedMotion()) {
      removeNow();
      return;
    }
    if (supportsTopLayerExit()) {
      if (typeof toast.hidePopover === "function") {
        try { if (toast.matches(":popover-open")) toast.hidePopover(); } catch (_) {}
      }
      window.setTimeout(() => { if (toast.isConnected) toast.remove(); }, 240);
      return;
    }
    toast.setAttribute("data-closing", "");
    window.setTimeout(removeNow, 220);
  }

  function showToast(msg) {
    const region = document.getElementById("toast-region");
    const sr = document.getElementById("sr-live");
    if (sr) sr.textContent = msg;
    if (!region) return;

    // Replace any active toast immediately so top-layer popovers never stack or overlap.
    region.querySelectorAll(".toast-item").forEach((prev) => dismissToast(prev, true));

    const toast = document.createElement("div");
    toast.className = "toast-item";
    toast.setAttribute("popover", "manual");

    const text = document.createElement("span");
    text.textContent = msg;

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-sm";
    closeBtn.textContent = t("dlg.close");
    closeBtn.addEventListener("click", () => dismissToast(toast, false));

    toast.appendChild(text);
    toast.appendChild(closeBtn);
    region.appendChild(toast);

    if (typeof toast.showPopover === "function") {
      try { toast.showPopover(); } catch (_) { toast.classList.add(":popover-open"); }
    } else {
      toast.classList.add(":popover-open");
    }

    const delay = isMobileViewport() ? 2200 : 3000;
    toast._hideTimer = window.setTimeout(() => dismissToast(toast, false), delay);
  }

  async function api(path, opts) {
    const lang = window.ChameleonI18n?.getLocale() || "zh-CN";
    const mergedHeaders = {
      "Content-Type": "application/json",
      "X-Studio-Lang": lang,
      ...(opts && opts.headers ? opts.headers : {}),
    };
    if (window.ChameleonWebBridge?.isWebMode?.()) {
      return window.ChameleonWebBridge.handleApi(path, {
        ...opts,
        headers: mergedHeaders,
      });
    }
    const res = await fetch(path, {
      ...opts,
      headers: mergedHeaders,
    });
    let data = {};
    try {
      data = await res.json();
    } catch (_) {}
    if (res.status === 401 && !String(path).startsWith("/api/auth/")) {
      window.ChameleonAuth?.handleUnauthorized();
      const err = new Error(data.error || "Authentication required");
      err.status = 401;
      err.code = data.code || "AUTH_REQUIRED";
      throw err;
    }
    if (!res.ok) {
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.status = res.status;
      err.code = data.code || "";
      throw err;
    }
    return data;
  }

  function isFilled(s) {
    return s && (s.hf_type !== 0 || s.lf_type !== 0);
  }

  function cardTitle(s) {
    // Display title: strip the device's own "~"/"?" completion markers.
    const nick = (s.hf_nick || s.lf_nick || "").replace(/[~?]$/, "");
    return nick || t("slot.defaultName", { slot: String(s.slot + 1).padStart(2, "0") });
  }

  // Nickname markers written by the device's smart clone: "~" = partial (detection on),
  // "?" = UID only / detection on. They mark a slot whose keys are worth completing.
  function pendingSuffix(s) {
    const nick = s.hf_nick || "";
    if (nick.endsWith("~")) return "partial";
    if (nick.endsWith("?")) return "detect";
    return null;
  }

  const MIFARE_TYPES = [1000, 1001, 1002, 1003];

  function shortFreqTag(s) {
    const hasHf = s.hf_type !== 0 && s.hf_enabled;
    const hasLf = s.lf_type !== 0 && s.lf_enabled;
    if (hasHf && hasLf) return t("freq.dual");
    if (hasHf) return t("freq.hf");
    if (hasLf) return t("freq.lf");
    return "";
  }

  function freqTagClass(s) {
    const hasHf = s.hf_type !== 0 && s.hf_enabled;
    const hasLf = s.lf_type !== 0 && s.lf_enabled;
    if (hasHf && hasLf) return "freq-dual";
    if (hasHf) return "freq-hf";
    if (hasLf) return "freq-lf";
    return "";
  }

  function renderIconPicker(containerId, current, onPick) {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.innerHTML = ICON_LIST.map((item) => {
      const label = t(item.labelKey);
      return `<button type="button" class="pick-btn ${item.id === current ? "selected" : ""}" data-pick-icon="${item.id}" title="${esc(label)}" aria-label="${esc(label)}">${svgIcon(item.id)}</button>`;
    }).join("");
    el.querySelectorAll("[data-pick-icon]").forEach((btn) => {
      btn.addEventListener("click", () => {
        onPick(btn.dataset.pickIcon);
        renderIconPicker(containerId, btn.dataset.pickIcon, onPick);
      });
    });
  }

  function renderFinishPicker(containerId, current, onPick) {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.innerHTML = FINISHES.map((f) => {
      const label = t(f.labelKey);
      return `<button type="button" class="finish-chip ${f.id === current ? "selected" : ""}" data-pick-finish="${f.id}" title="${esc(label)}" aria-label="${esc(label)}"><span class="finish-dot" style="background:${f.hex};"></span><span>${esc(label)}</span></button>`;
    }).join("");
    el.querySelectorAll("[data-pick-finish]").forEach((btn) => {
      btn.addEventListener("click", () => {
        onPick(btn.dataset.pickFinish);
        renderFinishPicker(containerId, btn.dataset.pickFinish, onPick);
      });
    });
  }

  function renderConnection() {
    const s = state.status;
    if (!s) return;
    const row = document.getElementById("conn-pill");
    const txt = document.getElementById("conn-text");
    const batt = document.getElementById("conn-batt");

    const isWeb = Boolean(window.ChameleonWebBridge?.isWebMode?.());
    if (s.connected) {
      row?.classList.add("live");
      if (txt) txt.textContent = s.transport === "ble" ? t("conn.bleReady") : t("conn.usbReady");
      if (batt) batt.textContent = `${s.battery_pct}%`;
    } else {
      row?.classList.remove("live");
      if (txt) txt.textContent = isWeb ? t("conn.webTapConnect") : t("conn.preview");
      if (batt) batt.textContent = isWeb ? "WEB" : t("conn.previewShort");
    }

    if (s.connected && !s.busy && typeof s.rtt_ms === "number" && s.rtt_ms > 0) {
      state.lastValidRtt = s.rtt_ms;
      state.rttHistory.push(s.rtt_ms);
      if (state.rttHistory.length > 16) state.rttHistory.shift();
    }
    const max = Math.max(10, ...state.rttHistory);
    const formatPts = (w, topY, spanY, flatY) => {
      if (!state.rttHistory.length) return `0,${flatY} ${w},${flatY}`;
      if (state.rttHistory.length === 1) {
        const y = (topY + spanY) - (state.rttHistory[0] / max) * spanY;
        return `0,${y.toFixed(1)} ${w},${y.toFixed(1)}`;
      }
      return state.rttHistory
        .map((v, i) => {
          const x = (i / (state.rttHistory.length - 1)) * w;
          const y = (topY + spanY) - (v / max) * spanY;
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(" ");
    };
    document.getElementById("hw-spark")?.setAttribute("points", formatPts(54, 2, 10, 12));
    document.getElementById("hw-spark-svg")?.classList.toggle("offline", !s.connected);

    const displayRtt = s.connected
      ? (typeof s.rtt_ms === "number" && s.rtt_ms > 0 ? s.rtt_ms : state.lastValidRtt)
      : null;

    const battEl = document.getElementById("hw-batt-segs");
    if (battEl) {
      const spans = battEl.querySelectorAll("span");
      if (s.connected) {
        const pct = Number(s.battery_pct) || 0;
        const lit = pct > 0 ? Math.max(1, Math.min(5, Math.ceil(pct / 20))) : 0;
        battEl.classList.toggle("low", pct <= 20);
        battEl.classList.toggle("ok", pct > 20);
        spans.forEach((sp, i) => sp.classList.toggle("on", i < lit));
      } else {
        battEl.classList.remove("low", "ok");
        spans.forEach((sp) => sp.classList.remove("on"));
      }
    }

    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    setVal("set-model", s.model);
    setVal("set-fw", `${s.app_version} (${s.git_version || "local"})`);
    setVal("set-port", s.port || t("conn.portNone"));

    const statBatt = document.getElementById("hw-stat-batt");
    if (statBatt) {
      statBatt.textContent = s.connected ? `${s.battery_pct}%` : t("conn.battDemo");
      const mvTip = s.connected && s.battery_mv ? `${s.battery_mv} mV` : "";
      statBatt.title = mvTip;
      const battGauge = statBatt.closest(".hw-gauge");
      if (battGauge) battGauge.title = mvTip;
    }
    const statRtt = document.getElementById("hw-stat-rtt");
    if (statRtt) statRtt.textContent = s.connected && displayRtt !== null ? `${displayRtt} ms` : "-- ms";
    if (!s.connected && state.detectedCard) {
      state.detectedCard = null;
      state.dismissedCardKey = "";
      state.lastRenderedDetectSig = "";
      renderDetectBanner();
    }
    renderHardwareUnit();
    renderMobileConnection();
  }

  function unitLedFreqClass(s) {
    if (!isFilled(s)) return "led-empty";
    const hasHf = s.hf_type !== 0 && s.hf_enabled;
    const hasLf = s.lf_type !== 0 && s.lf_enabled;
    if (hasHf && hasLf) return "led-dual";
    if (hasHf) return "led-hf";
    if (hasLf) return "led-lf";
    return "led-empty";
  }

  const GUIDE_EDITIONS = [
    { id: "ultra-v4", labelKey: "guide.edUltraV4" },
    { id: "ultra-stock", labelKey: "guide.edUltraStock" },
    { id: "lite", labelKey: "guide.edLite" },
  ];

  const GUIDE_PARTS = ["btnA", "btnB", "led", "rf", "usbc"];

  const GUIDE_PART_META = {
    btnA: "guide.tabBtnA",
    btnB: "guide.tabBtnB",
    led: "guide.tabLed",
    rf: "guide.tabRf",
    usbc: "guide.tabUsbc",
  };

  function detectLiveHwEdition() {
    const s = state.status;
    if (s && s.model_code === 1) return "lite";
    const gitVer = String(s?.git_version || "").toLowerCase();
    if (gitVer.includes("ux")) return "ultra-v4";
    if (s && s.connected) return "ultra-stock";
    return "ultra-v4";
  }

  function applyGuideEditionPreview() {
    if (!state.hwGuideOpen) return;
    const preview = state.hwGuideEdition === "lite" ? "lite" : "ultra";
    window.ChameleonHW3D?.setVariantPreview?.(preview);
  }

  function renderGuideKvRows(rows) {
    return `<div class="hw-guide-kv-list">${rows
      .map(
        (r) => `<div class="hw-guide-kv">
          <span class="hw-guide-k mono">${esc(r.label)}</span>
          <span class="hw-guide-v${r.muted ? " is-muted" : ""}">${esc(r.value)}</span>
        </div>`
      )
      .join("")}</div>`;
  }

  function renderGuideBodyHtml(edition, part) {
    if (part === "btnA" || part === "btnB") {
      const isA = part === "btnA";
      const longKey = isA
        ? edition === "lite"
          ? "guide.btnALongLite"
          : edition === "ultra-stock"
            ? "guide.btnALongStock"
            : "guide.btnALongV4"
        : "guide.btnBLong";
      const rows = [
        {
          label: t("guide.shortPress"),
          value: t(isA ? "guide.btnAShort" : "guide.btnBShort"),
        },
        {
          label: t("guide.longPress"),
          value: t(longKey),
          muted: isA && edition === "lite",
        },
      ];
      return `
        <div class="hw-guide-subhead">
          <span class="hw-guide-title">${esc(t(isA ? "guide.btnATitle" : "guide.btnBTitle"))}</span>
          <button type="button" id="btn-guide-pulse" class="hw-guide-pulse-btn" data-pulse-part="${part}">${esc(t(isA ? "guide.pulseA" : "guide.pulseB"))}</button>
        </div>
        ${renderGuideKvRows(rows)}
      `;
    }

    if (part === "led") {
      const activeIdx = Math.max(0, Math.min(7, Number(state.activeSlot) || 0));
      const ledNum = activeIdx + 1;
      const ch = String(ledNum).padStart(2, "0");
      const slotObj = state.slots[activeIdx];
      const freqCls = unitLedFreqClass(slotObj);
      const isFilledSlot = freqCls !== "led-empty" && Boolean(slotObj);
      const name = isFilledSlot ? cardTitle(slotObj) : "";
      const liveMap = {
        "led-dual": { dot: "is-dual", titleKey: "guide.ledLiveDual" },
        "led-hf": { dot: "is-hf", titleKey: "guide.ledLiveHf" },
        "led-lf": { dot: "is-lf", titleKey: "guide.ledLiveLf" },
        "led-empty": { dot: "is-empty", titleKey: "guide.ledLiveEmpty" },
      };
      const meta = liveMap[freqCls] || liveMap["led-empty"];
      const headline = t(meta.titleKey, { ch, led: ledNum, name });
      const desc = t(isFilledSlot ? "guide.ledExplainFilled" : "guide.ledExplainEmpty", {
        ch,
        led: ledNum,
        name,
      });
      return `
        <div class="hw-guide-legend">
          <span class="hw-guide-dot-item"><span class="hw-guide-dot is-dual" aria-hidden="true"></span>${esc(t("guide.ledLegendDual"))}</span>
          <span class="hw-guide-dot-item"><span class="hw-guide-dot is-hf" aria-hidden="true"></span>${esc(t("guide.ledLegendHf"))}</span>
          <span class="hw-guide-dot-item"><span class="hw-guide-dot is-lf" aria-hidden="true"></span>${esc(t("guide.ledLegendLf"))}</span>
          <span class="hw-guide-dot-item"><span class="hw-guide-dot is-empty" aria-hidden="true"></span>${esc(t("guide.ledLegendEmpty"))}</span>
        </div>
        <div class="hw-guide-live-box">
          <div class="hw-guide-live-title">
            <span class="hw-guide-dot ${meta.dot}" aria-hidden="true"></span>
            <span>${esc(headline)}</span>
          </div>
          <p class="hw-guide-live-desc">${esc(desc)}</p>
        </div>
        ${edition === "lite" ? `<p class="hw-guide-note">${esc(t("guide.ledLiteNote"))}</p>` : ""}
      `;
    }

    if (part === "rf") {
      const modeMap = {
        "ultra-v4": { label: "guide.rfModeLabelV4", body: "guide.rfModeBodyV4", muted: false },
        "ultra-stock": { label: "guide.rfModeLabelStock", body: "guide.rfModeBodyStock", muted: false },
        lite: { label: "guide.rfModeLabelLite", body: "guide.rfModeBodyLite", muted: true },
      };
      const m = modeMap[edition] || modeMap["ultra-v4"];
      return renderGuideKvRows([
        { label: t("guide.rfAlignLabel"), value: t("guide.rfAlignBody") },
        { label: t(m.label), value: t(m.body), muted: m.muted },
      ]);
    }

    return renderGuideKvRows([
      { label: t("guide.usbcCableLabel"), value: t("guide.usbcCableBody") },
      { label: t("guide.usbcBusLabel"), value: t("guide.usbcBusBody") },
    ]);
  }

  let lastCalloutInfo = null;
  let lastCalloutPart = null;
  let wasCalloutVisible = false;
  let calloutDrawTimer = 0;

  function renderHwCallout(info) {
    if (info !== undefined) lastCalloutInfo = info;
    const svg = document.getElementById("hw-callout-svg");
    if (!svg) return;
    if (!state.hwGuideOpen || !info || !info.visible) {
      svg.setAttribute("hidden", "");
      svg.classList.remove("is-occluded", "is-flipping");
      wasCalloutVisible = false;
      if (calloutDrawTimer) {
        window.clearTimeout(calloutDrawTimer);
        calloutDrawTimer = 0;
      }
      return;
    }

    const stageEl = svg.parentElement;
    const canvasEl = document.querySelector("#hw-unit-mount canvas");
    const cardEl = document.getElementById("hw-guide-card");
    if (!stageEl || !canvasEl || !cardEl || cardEl.hidden) {
      svg.setAttribute("hidden", "");
      wasCalloutVisible = false;
      return;
    }

    const stageRect = stageEl.getBoundingClientRect();
    const canvasRect = canvasEl.getBoundingClientRect();
    const cardRect = cardEl.getBoundingClientRect();
    if (!canvasRect.width || !canvasRect.height || !cardRect.height) {
      svg.setAttribute("hidden", "");
      wasCalloutVisible = false;
      return;
    }

    const ax = canvasRect.left - stageRect.left + (info.ndcX * 0.5 + 0.5) * canvasRect.width;
    const ay = canvasRect.top - stageRect.top + (-info.ndcY * 0.5 + 0.5) * canvasRect.height;

    const cardTop = cardRect.top - stageRect.top;
    const cardBottom = cardRect.bottom - stageRect.top;
    const cx = cardRect.left - stageRect.left;
    const pad = Math.min(26, Math.max(12, (cardBottom - cardTop) * 0.22));
    const minY = cardTop + pad;
    const maxY = cardBottom - pad;
    let cy = Math.min(maxY, Math.max(minY, ay));
    if (Math.abs(cy - ay) < 18) {
      const midY = (cardTop + cardBottom) / 2;
      const dir = cy <= midY ? 1 : -1;
      cy = Math.min(maxY, Math.max(minY, cy + dir * 22));
    }

    const ey = cy;
    const dxNeed = Math.abs(cy - ay);
    const ex = Math.min(cx - 18, Math.max(ax + 14, ax + dxNeed));

    const vx = ex - ax;
    const vy = ey - ay;
    const dist = Math.hypot(vx, vy) || 1;
    const sx = dist > 11 ? ax + (vx / dist) * 8.5 : ax;
    const sy = dist > 11 ? ay + (vy / dist) * 8.5 : ay;

    const pts = `${sx.toFixed(1)},${sy.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)} ${cx.toFixed(1)},${cy.toFixed(1)}`;
    const lineEl = document.getElementById("hw-callout-line");
    lineEl?.setAttribute("points", pts);
    document.getElementById("hw-callout-reticle")?.setAttribute("transform", `translate(${ax.toFixed(1)} ${ay.toFixed(1)})`);
    const portEl = document.getElementById("hw-callout-port");
    if (portEl) {
      portEl.setAttribute("cx", cx.toFixed(1));
      portEl.setAttribute("cy", cy.toFixed(1));
    }

    const isFlipping = Boolean(info.settling && Number(info.facing) < 0.15);
    const isOccluded = !isFlipping && Number(info.facing) < -0.05;
    svg.classList.toggle("is-flipping", isFlipping);
    svg.classList.toggle("is-occluded", isOccluded);
    svg.removeAttribute("hidden");

    const nowShown = !isFlipping;
    const partChanged = info.part !== lastCalloutPart;
    const shouldAnimate = nowShown && (partChanged || !wasCalloutVisible) && !prefersReducedMotion();

    if (shouldAnimate) {
      const reticleInner = document.getElementById("hw-callout-reticle-inner");
      if (reticleInner) {
        reticleInner.classList.remove("is-locking");
        void reticleInner.getBoundingClientRect();
        reticleInner.classList.add("is-locking");
      }
      if (!isOccluded && lineEl) {
        const len = Math.max(12, Math.hypot(ex - sx, ey - sy) + Math.abs(cx - ex));
        const lenStr = len.toFixed(1);
        lineEl.style.transition = "none";
        lineEl.style.strokeDasharray = lenStr;
        lineEl.style.strokeDashoffset = lenStr;
        void lineEl.getBoundingClientRect();
        lineEl.style.transition = "stroke-dashoffset 220ms cubic-bezier(0.22, 1, 0.36, 1)";
        lineEl.style.strokeDashoffset = "0";
        if (calloutDrawTimer) window.clearTimeout(calloutDrawTimer);
        calloutDrawTimer = window.setTimeout(() => {
          calloutDrawTimer = 0;
          lineEl.style.transition = "";
          lineEl.style.strokeDasharray = "";
          lineEl.style.strokeDashoffset = "";
        }, 240);
      }
    } else if (isOccluded && lineEl) {
      lineEl.style.transition = "";
      lineEl.style.strokeDasharray = "";
      lineEl.style.strokeDashoffset = "";
    }

    lastCalloutPart = info.part;
    wasCalloutVisible = nowShown;
  }

  function renderHwGuide({ animate = false } = {}) {
    if (!state.hwGuideOpen) return;
    const editionsEl = document.getElementById("hw-guide-editions");
    const tabsEl = document.getElementById("hw-guide-tabs");
    const bodyEl = document.getElementById("hw-guide-body");
    if (!editionsEl || !tabsEl || !bodyEl) return;

    const liveEd = detectLiveHwEdition();
    const hasLive = Boolean(state.status);

    editionsEl.innerHTML = GUIDE_EDITIONS.map((ed) => {
      const active = ed.id === state.hwGuideEdition;
      const isLive = hasLive && ed.id === liveEd;
      const label = t(ed.labelKey);
      const titleAttr = isLive ? `${label} (${t("guide.liveTag")})` : label;
      return `<button type="button" class="hw-guide-ed-btn${active ? " active" : ""}" data-guide-edition="${ed.id}" aria-pressed="${active}" title="${esc(titleAttr)}">
        ${isLive ? '<span class="hw-guide-live-dot" aria-hidden="true"></span>' : ""}
        <span>${esc(label)}</span>
      </button>`;
    }).join("");

    tabsEl.innerHTML = GUIDE_PARTS.map((part) => {
      const active = part === state.hwGuideTab;
      return `<button type="button" role="tab" class="hw-guide-tab${active ? " active" : ""}" data-guide-part="${part}" aria-selected="${active}">${esc(t(GUIDE_PART_META[part]))}</button>`;
    }).join("");

    bodyEl.innerHTML = renderGuideBodyHtml(state.hwGuideEdition, state.hwGuideTab);
    if (animate && !prefersReducedMotion()) {
      bodyEl.classList.remove("is-swapping");
      void bodyEl.offsetWidth;
      bodyEl.classList.add("is-swapping");
    } else {
      bodyEl.classList.remove("is-swapping");
    }
    window.requestAnimationFrame(() => renderHwCallout(lastCalloutInfo));
  }

  function syncGuideToPart(part, { focus3d = true } = {}) {
    if (!state.hwGuideOpen || !GUIDE_PARTS.includes(part)) return;
    if (state.hwGuideTab !== part) {
      state.hwGuideTab = part;
      renderHwGuide({ animate: true });
    }
    if (focus3d) {
      window.ChameleonHW3D?.focusPart?.(part);
    }
  }

  function openHwGuide() {
    state.hwGuideOpen = true;
    if (!state.hwGuideEditionManual) {
      state.hwGuideEdition = detectLiveHwEdition();
    }
    const card = document.getElementById("hw-guide-card");
    if (card) card.hidden = false;
    syncHw3dControls();
    renderHwGuide();
    applyGuideEditionPreview();
    window.ChameleonHW3D?.setGuideLayout?.(true);
    window.ChameleonHW3D?.focusPart?.(state.hwGuideTab);
  }

  function closeHwGuide(opts = {}) {
    state.hwGuideOpen = false;
    state.hwGuideEditionManual = false;
    const card = document.getElementById("hw-guide-card");
    if (card) card.hidden = true;
    renderHwCallout(null);
    syncHw3dControls();
    if (!opts.skipReset3d) {
      window.ChameleonHW3D?.setGuideLayout?.(false);
      window.ChameleonHW3D?.focusPart?.(null);
      window.ChameleonHW3D?.setVariantPreview?.(null);
      window.ChameleonHW3D?.resetView?.();
    }
  }

  function toggleHwGuide() {
    if (state.hwGuideOpen) closeHwGuide();
    else openHwGuide();
  }

  function syncHw3dControls() {
    const ctrl = document.getElementById("hw-3d-controls");
    const guideBtn = document.getElementById("btn-hw-guide");
    const flipBtn = document.getElementById("btn-hw-flip");
    const resetBtn = document.getElementById("btn-hw-reset");
    const active3d = Boolean(!isMobileViewport() && window.ChameleonHW3D?.isReady());
    if (ctrl) ctrl.hidden = !active3d;
    if (guideBtn) {
      guideBtn.textContent = t("hw3d.guide");
      guideBtn.classList.toggle("is-active", state.hwGuideOpen);
      guideBtn.setAttribute("aria-expanded", String(state.hwGuideOpen));
    }
    if (flipBtn) flipBtn.textContent = t(state.hw3dIsBack ? "hw3d.flipFront" : "hw3d.flipBack");
    if (resetBtn) resetBtn.hidden = !(state.hw3dIsBack || state.hw3dIsCustom);
    if (!active3d && state.hwGuideOpen) {
      closeHwGuide({ skipReset3d: true });
    }
  }

  function formatHw3dTip(hit) {
    if (!hit) return "";
    if (hit.hitType === "slot") {
      const s = state.slots[hit.slot];
      const slotNum = String(hit.slot + 1).padStart(2, "0");
      if (s && isFilled(s)) return t("hw3d.ledTip", { slot: slotNum, name: cardTitle(s) });
      return t("hw3d.ledTipEmpty", { slot: slotNum });
    }
    if (hit.hitType === "btn") {
      return t(hit.id === "prev" ? "hw3d.btnATip" : "hw3d.btnBTip");
    }
    if (hit.hitType === "part") {
      if (hit.part === "rf") return t("hw3d.rfTip");
      if (hit.part === "usbc") return t("hw3d.usbcTip");
    }
    return "";
  }

  function renderHardwareUnit() {
    const mount = document.getElementById("hw-unit-mount");
    if (!mount) return;
    const connected = Boolean(state.status && state.status.connected);
    const verLabel = state.status ? `${state.status.app_version || "v2.3"}` : "ULTRA";

    const is3dReady = Boolean(window.ChameleonHW3D?.isReady());
    const use3d = !isMobileViewport() && window.ChameleonHW3D;
    let hw3dMounted = false;
    if (use3d) {
      hw3dMounted = window.ChameleonHW3D.mount(mount, {
        ariaLabel: t("hw.unitAria"),
        onSelectSlot: (idx) => {
          activateSlot(idx, true);
          if (state.hwGuideOpen) {
            syncGuideToPart("led", { focus3d: state.hwGuideTab !== "led" });
          }
        },
        onPrev: () => {
          state.slotAnimDir = -1;
          activateSlot((state.activeSlot + 7) % 8, true);
          if (state.hwGuideOpen) syncGuideToPart("btnA", { focus3d: true });
        },
        onNext: () => {
          state.slotAnimDir = 1;
          activateSlot((state.activeSlot + 1) % 8, true);
          if (state.hwGuideOpen) syncGuideToPart("btnB", { focus3d: true });
        },
        onInspectPart: (part) => {
          if (state.hwGuideOpen) syncGuideToPart(part, { focus3d: true });
        },
        onCalloutUpdate: (info) => renderHwCallout(info),
        getTip: formatHw3dTip,
        onPoseChange: ({ isBack, isCustom }) => {
          state.hw3dIsBack = Boolean(isBack);
          state.hw3dIsCustom = Boolean(isCustom);
          syncHw3dControls();
        },
      });
    }

    if (hw3dMounted || is3dReady) {
      window.ChameleonHW3D.updateState({
        slots: state.slots,
        activeSlot: state.activeSlot,
        selectedSlot: state.selectedSlot,
        connected,
        version: verLabel,
        variant: state.status?.model_code === 1 ? "lite" : "ultra",
      });
      syncHw3dControls();
      if (state.hwGuideOpen) {
        if (!state.hwGuideEditionManual) {
          state.hwGuideEdition = detectLiveHwEdition();
        }
        renderHwGuide();
      }
    } else {
      syncHw3dControls();
      const existingUnit = mount.querySelector(".chameleon-unit");
      const existingLeds = existingUnit ? existingUnit.querySelectorAll("[data-hw-slot]") : [];

    if (!existingUnit || existingLeds.length !== state.slots.length) {
      const slotsHtml = state.slots.length
        ? state.slots
            .map((s) => {
              const cls = [
                "unit-led-btn",
                isFilled(s) ? "filled" : "",
                s.slot === state.activeSlot ? "active" : "",
                s.slot === state.selectedSlot ? "selected" : "",
                unitLedFreqClass(s),
              ]
                .filter(Boolean)
                .join(" ");
              const slotLabel = t("hw.slotTitle", { slot: s.slot + 1 });
              return `<button type="button" class="${cls}" data-hw-slot="${s.slot}" title="${esc(slotLabel)}" aria-label="${esc(slotLabel)}">
                <span class="unit-led-lens"></span>
                <span class="unit-led-idx mono">${s.slot + 1}</span>
              </button>`;
            })
            .join("")
        : "";

      mount.innerHTML = `
        <div class="chameleon-unit" role="region" aria-label="${esc(t("hw.unitAria"))}">
          <span class="unit-screw us-tl" aria-hidden="true"></span>
          <span class="unit-screw us-tr" aria-hidden="true"></span>
          <span class="unit-screw us-bl" aria-hidden="true"></span>
          <span class="unit-screw us-br" aria-hidden="true"></span>
          <div class="unit-usbc ${connected ? "live" : ""}" title="${esc(connected ? t("conn.usbConnected") : t("conn.usbDisconnected"))}">
            <span class="unit-usbc-led" aria-hidden="true"></span>
          </div>

          <div class="unit-ctrl-zone">
            <div class="unit-silk-head">
              <span class="unit-model mono">CHAMELEON ULTRA</span>
              <span class="unit-rev mono">${esc(verLabel)}</span>
            </div>

            <div class="unit-led-bank">
              <div class="unit-led-row">${slotsHtml}</div>
            </div>

            <div class="unit-btn-row">
              <button type="button" id="hw-prev" class="unit-phys-btn" title="${esc(t("hw.prevTitle"))}" aria-label="${esc(t("hw.prevTitle"))}">
                <span class="phys-cap mono">A</span>
                <span class="phys-lbl mono">PREV</span>
              </button>
              <button type="button" id="hw-next" class="unit-phys-btn" title="${esc(t("hw.nextTitle"))}" aria-label="${esc(t("hw.nextTitle"))}">
                <span class="phys-cap mono">B</span>
                <span class="phys-lbl mono">NEXT</span>
              </button>
            </div>
          </div>

          <div class="unit-antenna-zone" aria-hidden="true">
            <svg class="unit-coil-svg" viewBox="0 0 96 126" fill="none" stroke="currentColor" stroke-width="1.5">
              <rect x="6" y="6" width="84" height="114" rx="10" />
              <rect x="12" y="12" width="72" height="102" rx="8" />
              <rect x="18" y="18" width="60" height="90" rx="6" />
              <rect x="24" y="24" width="48" height="78" rx="4" opacity="0.65" />
              <circle cx="48" cy="63" r="14" stroke-dasharray="3 3" opacity="0.7" />
              <path d="M40 63h16M48 55v16" opacity="0.6" />
            </svg>
            <span class="unit-ant-label mono">13.56 / 125</span>
          </div>
        </div>
      `;
      bindHardwareStrip();
    } else {
      existingUnit.setAttribute("aria-label", t("hw.unitAria"));
      const usbc = existingUnit.querySelector(".unit-usbc");
      if (usbc) {
        usbc.classList.toggle("live", connected);
        usbc.title = connected ? t("conn.usbConnected") : t("conn.usbDisconnected");
      }
      const rev = existingUnit.querySelector(".unit-rev");
      if (rev) rev.textContent = verLabel;
      const prevBtn = document.getElementById("hw-prev");
      if (prevBtn) {
        prevBtn.title = t("hw.prevTitle");
        prevBtn.setAttribute("aria-label", t("hw.prevTitle"));
      }
      const nextBtn = document.getElementById("hw-next");
      if (nextBtn) {
        nextBtn.title = t("hw.nextTitle");
        nextBtn.setAttribute("aria-label", t("hw.nextTitle"));
      }

      const activeSwitched =
        state.lastHardwareActiveSlot !== null && state.lastHardwareActiveSlot !== state.activeSlot;

      state.slots.forEach((s, idx) => {
        const btn = existingLeds[idx];
        if (!btn) return;
        const wasIgniting = btn.classList.contains("led-ignite");
        btn.className = [
          "unit-led-btn",
          isFilled(s) ? "filled" : "",
          s.slot === state.activeSlot ? "active" : "",
          s.slot === state.selectedSlot ? "selected" : "",
          unitLedFreqClass(s),
          wasIgniting ? "led-ignite" : "",
        ].filter(Boolean).join(" ");
        const slotLabel = t("hw.slotTitle", { slot: s.slot + 1 });
        btn.title = slotLabel;
        btn.setAttribute("aria-label", slotLabel);

          if (activeSwitched && s.slot === state.activeSlot && !prefersReducedMotion()) {
            btn.classList.remove("led-ignite");
            void btn.offsetWidth;
            btn.classList.add("led-ignite");
            window.setTimeout(() => btn.classList.remove("led-ignite"), 380);
          }
        });
      }
    }

    if (state.slots.length) state.lastHardwareActiveSlot = state.activeSlot;

    const statSlot = document.getElementById("hw-stat-slot");
    if (statSlot) {
      const activeObj = state.slots[state.activeSlot];
      const slotNum = String(state.activeSlot + 1).padStart(2, "0");
      const nextText = activeObj && isFilled(activeObj) ? `${slotNum} · ${cardTitle(activeObj)}` : `CH ${slotNum} / 08`;
      if (state.lastStatSlotText && state.lastStatSlotText !== nextText && !prefersReducedMotion()) {
        statSlot.classList.remove("gauge-tick");
        void statSlot.offsetWidth;
        statSlot.classList.add("gauge-tick");
        window.setTimeout(() => statSlot.classList.remove("gauge-tick"), 340);
      }
      statSlot.textContent = nextText;
      state.lastStatSlotText = nextText;
    }

    const matrix = document.getElementById("hw-ch-matrix");
    if (matrix && state.slots.length) {
      let ticks = matrix.querySelectorAll(".micro-tick");
      if (ticks.length !== state.slots.length) {
        matrix.innerHTML = state.slots.map(() => '<span class="micro-tick"></span>').join("");
        ticks = matrix.querySelectorAll(".micro-tick");
      }
      state.slots.forEach((s, idx) => {
        const tick = ticks[idx];
        if (!tick) return;
        tick.className = [
          "micro-tick",
          isFilled(s) ? "filled" : "",
          s.slot === state.activeSlot ? "active" : "",
          unitLedFreqClass(s),
        ].filter(Boolean).join(" ");
      });
    }
  }

  function selectSlot(nextIdx, explicitDir = 0) {
    const dir = explicitDir || (nextIdx === state.selectedSlot ? 0 : nextIdx > state.selectedSlot ? 1 : -1);
    state.slotAnimDir = dir;
    state.selectedSlot = nextIdx;
    state.inlineScan = null;
    renderRail();
    renderStage();
  }

  function renderRail() {
    const usageEl = document.getElementById("rail-usage");
    if (usageEl) {
      const used = state.slots.filter(isFilled).length;
      usageEl.textContent = t("rack.usageShort", { used });
    }
    const list = document.getElementById("slot-list");
    if (!list) return;

    const existingItems = list.querySelectorAll("[data-select-slot]");
    if (existingItems.length !== state.slots.length) {
      list.innerHTML = state.slots
        .map((s) => {
          const filled = isFilled(s);
          const isActive = s.slot === state.activeSlot;
          const isSelected = s.slot === state.selectedSlot;
          const isPending = Boolean(pendingSuffix(s));
          const freqLabel = shortFreqTag(s);
          const freqCls = freqTagClass(s);
          const slotNum = String(s.slot + 1).padStart(2, "0");
          const ariaLabel = filled ? `${slotNum} · ${cardTitle(s)}` : t("rack.emptyAria", { slot: slotNum });
          const cls = [
            "slot-cart",
            filled ? "filled" : "",
            freqCls,
            isPending ? "pending" : "",
            isActive ? "active" : "",
            isSelected ? "selected" : "",
          ].filter(Boolean).join(" ");
          return `
            <button type="button" class="${cls}" data-select-slot="${s.slot}" aria-label="${esc(ariaLabel)}">
              <div class="cart-top">
                <span class="slot-idx mono">${slotNum}</span>
                <span class="slot-dot ${isPending ? "pending" : ""}" aria-hidden="true"></span>
              </div>
              <span class="slot-name">${filled ? esc(cardTitle(s)) : ""}</span>
              <div class="cart-foot">
                <span class="slot-tag mono">${filled ? esc(freqLabel) : ""}</span>
                ${filled ? "" : '<span class="slot-empty-cue mono" aria-hidden="true">+</span>'}
              </div>
            </button>
          `;
        })
        .join("");

      list.querySelectorAll("[data-select-slot]").forEach((btn) => {
        btn.addEventListener("click", () => selectSlot(Number(btn.dataset.selectSlot)));
      });
    } else {
      state.slots.forEach((s, idx) => {
        const btn = existingItems[idx];
        if (!btn) return;
        const filled = isFilled(s);
        const isActive = s.slot === state.activeSlot;
        const isSelected = s.slot === state.selectedSlot;
        const isPending = Boolean(pendingSuffix(s));
        const freqLabel = shortFreqTag(s);
        const freqCls = freqTagClass(s);
        const slotNum = String(s.slot + 1).padStart(2, "0");
        btn.setAttribute("aria-label", filled ? `${slotNum} · ${cardTitle(s)}` : t("rack.emptyAria", { slot: slotNum }));
        btn.className = [
          "slot-cart",
          filled ? "filled" : "",
          freqCls,
          isPending ? "pending" : "",
          isActive ? "active" : "",
          isSelected ? "selected" : "",
        ].filter(Boolean).join(" ");
        const dot = btn.querySelector(".slot-dot");
        if (dot) dot.className = `slot-dot ${isPending ? "pending" : ""}`;
        const nameEl = btn.querySelector(".slot-name");
        if (nameEl) nameEl.textContent = filled ? cardTitle(s) : "";
        const tagEl = btn.querySelector(".slot-tag");
        if (tagEl) tagEl.textContent = filled ? freqLabel : "";
        const foot = btn.querySelector(".cart-foot");
        const cue = foot?.querySelector(".slot-empty-cue");
        if (filled && cue) {
          cue.remove();
        } else if (!filled && !cue && foot) {
          const span = document.createElement("span");
          span.className = "slot-empty-cue mono";
          span.setAttribute("aria-hidden", "true");
          span.textContent = "+";
          foot.appendChild(span);
        }
      });
    }

    renderHardwareUnit();
    renderMobile();
  }

  function bindHardwareStrip() {
    document.getElementById("hw-prev")?.addEventListener("click", () => {
      state.slotAnimDir = -1;
      activateSlot((state.activeSlot + 7) % 8, true);
    });
    document.getElementById("hw-next")?.addEventListener("click", () => {
      state.slotAnimDir = 1;
      activateSlot((state.activeSlot + 1) % 8, true);
    });
    document.querySelectorAll("[data-hw-slot]").forEach((btn) => {
      btn.addEventListener("click", () => activateSlot(Number(btn.dataset.hwSlot), true));
    });
  }

  function initStageSheen() {
    if (state.stageSheenBound) return;
    const stage = document.getElementById("stage-inner");
    if (!stage) return;
    state.stageSheenBound = true;
    let rafId = 0;
    let lastCard = null;

    stage.addEventListener("pointermove", (e) => {
      if (prefersReducedMotion()) return;
      const card = e.target.closest?.(".card-placement .cr80-card");
      if (!card) return;
      lastCard = card;
      if (rafId) return;
      const clientX = e.clientX;
      const clientY = e.clientY;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        if (!lastCard || !lastCard.isConnected) return;
        const rect = lastCard.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const x = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
        const y = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));
        lastCard.style.setProperty("--mx", `${x.toFixed(1)}%`);
        lastCard.style.setProperty("--my", `${y.toFixed(1)}%`);
      });
    });

    stage.addEventListener("pointerleave", () => {
      if (lastCard && lastCard.isConnected) {
        lastCard.style.removeProperty("--mx");
        lastCard.style.removeProperty("--my");
      }
      lastCard = null;
    });
  }

  function nextStageAnimClass(stageKey) {
    if (stageKey === state.lastRenderedStageKey) {
      state.slotAnimDir = 0;
      return { enterCls: "", actionsCls: "" };
    }
    state.lastRenderedStageKey = stageKey;
    const dir = state.slotAnimDir;
    state.slotAnimDir = 0;
    const enterCls = dir > 0 ? "stage-enter-right" : dir < 0 ? "stage-enter-left" : "stage-enter-up";
    return { enterCls, actionsCls: "stage-actions-enter" };
  }

  function renderStage() {
    const container = document.getElementById("stage-inner");
    const slot = state.slots[state.selectedSlot];
    if (!container || !slot) return;
    initStageSheen();

    if (isMobileViewport()) {
      container.innerHTML = "";
      state.lastRenderedStageKey = null;
      renderMobile();
      return;
    }

    const mobileScanStage = document.getElementById("m-scan-stage");
    if (mobileScanStage) mobileScanStage.innerHTML = "";

    if (!isFilled(slot)) {
      renderEmptyStage(container, slot);
      return;
    }

    const { enterCls, actionsCls } = nextStageAnimClass(`${slot.slot}:filled`);
    const isAct = slot.slot === state.activeSlot;
    const isMf = MIFARE_TYPES.includes(slot.hf_type);
    const isPending = Boolean(pendingSuffix(slot));
    const finish = slot.theme || "graphite";
    const icon = slot.icon || "card";
    const typeLabel = localizeSlotType(slot);

    const canWrite = slotCanWriteCard(slot);
    const needsDataRead = isMf && !isPending && Boolean(slot.needs_data_read);

    let secondaryActionHtml;
    let moreEditHtml = "";
    let moreCompleteHtml = "";
    let moreWriteHtml = "";

    if (isMf && isPending) {
      secondaryActionHtml = `<button type="button" id="btn-complete-keys" class="btn ${isAct ? "btn-primary" : ""}">${svgIcon("keys")}<span>${esc(t("card.completeKeys"))}</span></button>`;
      moreEditHtml = `<button type="button" id="btn-edit-slot" class="more-item">${svgIcon("edit")}<span>${esc(t("card.edit"))}</span></button>`;
      if (canWrite) {
        moreWriteHtml = `<button type="button" id="btn-write-card" class="more-item">${svgIcon("nfc")}<span>${esc(t("card.writeCard"))}</span></button>`;
      }
    } else if (needsDataRead) {
      secondaryActionHtml = `<button type="button" id="btn-read-data-slot" class="btn ${isAct ? "btn-primary" : ""}">${svgIcon("layers")}<span>${esc(t("card.readDataBtn"))}</span></button>`;
      moreEditHtml = `<button type="button" id="btn-edit-slot" class="more-item">${svgIcon("edit")}<span>${esc(t("card.edit"))}</span></button>`;
      moreCompleteHtml = `<button type="button" id="btn-complete-keys" class="more-item">${svgIcon("keys")}<span>${esc(t("card.completeKeys"))}</span></button>`;
      if (canWrite) {
        moreWriteHtml = `<button type="button" id="btn-write-card" class="more-item">${svgIcon("nfc")}<span>${esc(t("card.writeCard"))}</span></button>`;
      }
    } else if (canWrite) {
      secondaryActionHtml = `<button type="button" id="btn-write-card" class="btn">${svgIcon("nfc")}<span>${esc(t("card.writeCardShort"))}</span></button>`;
      moreEditHtml = `<button type="button" id="btn-edit-slot" class="more-item">${svgIcon("edit")}<span>${esc(t("card.edit"))}</span></button>`;
      moreCompleteHtml = isMf ? `<button type="button" id="btn-complete-keys" class="more-item">${svgIcon("keys")}<span>${esc(t("card.completeKeys"))}</span></button>` : "";
    } else {
      secondaryActionHtml = `<button type="button" id="btn-edit-slot" class="btn">${svgIcon("edit")}<span>${esc(t("card.edit"))}</span></button>`;
      moreCompleteHtml = isMf ? `<button type="button" id="btn-complete-keys" class="more-item">${svgIcon("keys")}<span>${esc(t("card.completeKeys"))}</span></button>` : "";
    }

    container.innerHTML = `
      <div class="card-placement ${esc(enterCls)}">
        <span class="dock-corner dc-tl" aria-hidden="true"></span>
        <span class="dock-corner dc-tr" aria-hidden="true"></span>
        <span class="dock-corner dc-bl" aria-hidden="true"></span>
        <span class="dock-corner dc-br" aria-hidden="true"></span>
        <div class="cr80-card finish-${esc(finish)}">
          ${svgIcon("nfc", "cr80-watermark")}
          <div class="cr80-top">
            <div class="cr80-id">
              ${svgIcon(icon)}
              <span class="mono">SLOT ${String(slot.slot + 1).padStart(2, "0")}</span>
            </div>
            <div class="cr80-status-row">
              ${isPending ? `<span class="cr80-status pending"><span class="cr80-status-dot"></span><span>${esc(t("card.pending"))}</span></span>` : ""}
              ${isAct ? `<span class="cr80-status"><span class="cr80-status-dot"></span><span>${esc(t("card.active"))}</span></span>` : ""}
            </div>
          </div>
          <div class="cr80-mid">
            <div class="cr80-chip" aria-hidden="true">${svgIcon("chip")}</div>
          </div>
          <div class="cr80-bottom">
            <h2 class="cr80-title">${esc(cardTitle(slot))}</h2>
            <span class="cr80-type">${esc(typeLabel)}</span>
          </div>
        </div>
      </div>

      <div class="stage-actions ${esc(actionsCls)}">
        ${
          isAct
            ? `<span class="active-pill">${svgIcon("check")}<span>${esc(t("card.activePill"))}</span></span>`
            : `<button type="button" id="btn-set-active" class="btn btn-primary">${esc(t("card.activate"))}</button>`
        }
        ${secondaryActionHtml}
        <button type="button" id="btn-stage-more" class="icon-btn stage-more-btn" popovertarget="stage-more-menu" aria-expanded="false" aria-label="${esc(t("card.moreAria"))}" title="${esc(t("card.moreAria"))}">${svgIcon("more")}</button>
        <div id="stage-more-menu" class="stage-more-popover" popover="auto">
          ${moreEditHtml}
          ${moreWriteHtml}
          ${moreCompleteHtml}
          <button type="button" id="btn-xray-slot" class="more-item">${svgIcon("layers")}<span>${esc(t("card.sectorMap"))}</span></button>
          <hr class="more-sep" aria-hidden="true" />
          <button type="button" id="btn-clear-slot" class="more-item danger">${svgIcon("trash")}<span>${esc(t("card.clear"))}</span></button>
        </div>
      </div>
    `;

    const moreTrigger = document.getElementById("btn-stage-more");
    const moreMenu = document.getElementById("stage-more-menu");
    const closeMore = () => {
      if (!moreMenu) return;
      try {
        if (moreMenu.matches(":popover-open")) moreMenu.hidePopover?.();
      } catch (_) {}
    };

    if (moreMenu && moreTrigger) {
      moreMenu.addEventListener("toggle", (ev) => {
        const isOpen = ev.newState === "open";
        moreTrigger.setAttribute("aria-expanded", String(isOpen));
        if (isOpen && !window.CSS?.supports?.("position-area", "block-end")) {
          const trRect = moreTrigger.getBoundingClientRect();
          const mRect = moreMenu.getBoundingClientRect();
          const gap = 6;
          let left = Math.min(trRect.right - mRect.width, window.innerWidth - mRect.width - 12);
          left = Math.max(12, left);
          let top = trRect.bottom + gap;
          if (top + mRect.height > window.innerHeight - 12 && trRect.top - gap - mRect.height > 12) {
            top = trRect.top - gap - mRect.height;
          }
          moreMenu.style.position = "fixed";
          moreMenu.style.inset = "auto";
          moreMenu.style.margin = "0";
          moreMenu.style.left = `${Math.round(left)}px`;
          moreMenu.style.top = `${Math.round(top)}px`;
        }
      });
    }

    document.getElementById("btn-set-active")?.addEventListener("click", () => activateSlot(slot.slot, false));
    document.getElementById("btn-edit-slot")?.addEventListener("click", () => { closeMore(); openEditDialog(slot); });
    document.getElementById("btn-write-card")?.addEventListener("click", () => { closeMore(); openWriteCardDialog(slot); });
    document.getElementById("btn-read-data-slot")?.addEventListener("click", () => { closeMore(); openCompleteDialog(slot, { mode: "card", readDataPrompt: true }); });
    document.getElementById("btn-complete-keys")?.addEventListener("click", () => { closeMore(); openCompleteDialog(slot); });
    document.getElementById("btn-xray-slot")?.addEventListener("click", () => { closeMore(); openXrayDialog(slot); });
    document.getElementById("btn-clear-slot")?.addEventListener("click", () => { closeMore(); openClearDialog(slot); });
  }

  function renderEmptyStage(container, slot, opts = {}) {
    const scanState = state.inlineScan;
    const slotStr = String(slot.slot + 1).padStart(2, "0");
    const mobileScanTab = Boolean(opts.mobileScanTab);

    if (!scanState || !scanState.found) {
      const { enterCls } = mobileScanTab ? { enterCls: "" } : nextStageAnimClass(`${slot.slot}:empty-idle`);
      const scanning = Boolean(scanState && scanState.scanning);
      const errText = scanState && scanState.error ? scanState.error : "";
      const titleText = mobileScanTab
        ? t("scan.targetTitle", { slot: slotStr })
        : t("scan.emptyTitle", { slot: slotStr });
      const innerHtml = `
        <div class="${mobileScanTab ? "m-scan-box" : "empty-card-shell"}" id="empty-card-shell">
          ${mobileScanTab ? "" : `<span class="empty-slot-badge mono">SLOT ${slotStr}</span>`}
          <div class="nfc-beacon ${scanning ? "scanning" : ""}">${svgIcon("nfc")}</div>
          <h2 class="empty-title">${esc(titleText)}</h2>
          <p class="empty-sub">${esc(errText || t("scan.emptyHint"))}</p>
          <button type="button" id="btn-inline-scan" class="btn btn-primary ${mobileScanTab ? "m-hero-btn" : ""}" ${scanning ? "disabled" : ""}>
            ${esc(scanning ? t("scan.scanning") : t("scan.start"))}
          </button>
        </div>
      `;
      container.innerHTML = mobileScanTab
        ? innerHtml
        : `
          <div class="card-placement ${esc(enterCls)}">
            <span class="dock-corner dc-tl" aria-hidden="true"></span>
            <span class="dock-corner dc-tr" aria-hidden="true"></span>
            <span class="dock-corner dc-bl" aria-hidden="true"></span>
            <span class="dock-corner dc-br" aria-hidden="true"></span>
            ${innerHtml}
          </div>
        `;
      document.getElementById("btn-inline-scan")?.addEventListener("click", runInlineScan);
      return;
    }

    const dup = scanState.found.duplicate;
    if (dup && dup.source === "device" && typeof dup.slot === "number" && !scanState.ignoreDuplicate) {
      const { enterCls } = mobileScanTab ? { enterCls: "stage-enter-up" } : nextStageAnimClass(`${slot.slot}:empty-dup`);
      const dupSlotStr = String(dup.slot + 1).padStart(2, "0");
      const dupNickClean = cleanNick(dup.nick, dup.slot);
      const scanHintHtml = window.ChameleonAnatomy?.renderScanHint?.(scanState.found, { t, esc }) || "";
      container.innerHTML = `
        <div class="dup-notice ${esc(enterCls)}">
          <div class="dup-badge">${svgIcon("check")}</div>
          <h2 class="empty-title">${esc(t("scan.dupTitle"))}</h2>
          <p class="empty-sub">${esc(t("scan.dupDesc", { slot: dupSlotStr, nick: dupNickClean }))}</p>
          <div class="dup-uid mono">UID ${esc(scanState.found.uid_hex)} · ${esc(scanState.found.freq)}</div>
          ${scanHintHtml}
          <div class="stage-actions" style="width:100%; margin-top:4px;">
            <button type="button" id="btn-dup-jump" class="btn btn-primary">${esc(t("scan.dupJump", { slot: dupSlotStr }))}</button>
            <button type="button" id="btn-dup-copy" class="btn">${esc(t("scan.dupCopy"))}</button>
            <button type="button" id="btn-dup-rescan" class="btn btn-ghost-danger">${esc(t("scan.rescan"))}</button>
          </div>
        </div>
      `;
      document.getElementById("btn-dup-jump").addEventListener("click", () => {
        if (isMobileViewport()) setMobileTab("wallet");
        selectSlot(dup.slot);
      });
      document.getElementById("btn-dup-copy").addEventListener("click", () => {
        state.inlineScan.ignoreDuplicate = true;
        renderStage();
      });
      document.getElementById("btn-dup-rescan").addEventListener("click", () => {
        state.inlineScan = null;
        renderStage();
      });
      return;
    }

    const { enterCls } = mobileScanTab ? { enterCls: "stage-enter-up" } : nextStageAnimClass(`${slot.slot}:empty-found`);
    const previewName = scanState.nick.trim() || t("scan.newCard");
    const isMfClassic = !String(scanState.found.freq || "").includes("LF")
      && ["08", "01", "09", "10", "18"].includes(String(scanState.found.sak || "").toUpperCase());
    const hasCustomKeys = Boolean(scanState.useFactoryKeys || (scanState.manualKeysText || "").trim());
    const targetText =
      typeof scanState.found.suggested_slot === "number" && scanState.found.suggested_slot === slot.slot
        ? t("scan.autoAssign", { slot: slotStr })
        : t("scan.willWrite", { slot: slotStr });
    const historySuffix = dup && dup.source === "history" && dup.nick ? t("scan.historySeen", { nick: dup.nick }) : "";
    const scanCardType = localizeScanCardType(scanState.found.card_type);
    const scanHintHtml = window.ChameleonAnatomy?.renderScanHint?.(scanState.found, { t, esc }) || "";

    container.innerHTML = `
      <div class="cr80-card finish-${esc(scanState.theme)} ${esc(enterCls)}">
        ${svgIcon("nfc", "cr80-watermark")}
        <div class="cr80-top">
          <div class="cr80-id">
            ${svgIcon(scanState.icon)}
            <span class="mono">SLOT ${slotStr}</span>
          </div>
          <span class="cr80-status"><span class="mono">${esc(scanState.found.uid_hex)}</span></span>
        </div>
        <div class="cr80-mid">
          <div class="cr80-chip" aria-hidden="true">${svgIcon("chip")}</div>
        </div>
        <div class="cr80-bottom">
          <h2 id="preview-card-title" class="cr80-title">${esc(previewName)}</h2>
          <span class="cr80-type">${esc(scanCardType)}</span>
        </div>
      </div>

      <div class="target-pill mono">${esc(targetText)}${esc(historySuffix)}</div>
      ${scanHintHtml}

      <form id="inline-save-form" class="inline-form">
        <div class="field-group">
          <label class="field-label" for="inline-nick">${esc(t("scan.nickLabel"))}</label>
          <input id="inline-nick" class="field-input" type="text" maxlength="24" value="${esc(scanState.nick)}" placeholder="${esc(t("scan.nickPlaceholder"))}" required ${isMobileViewport() ? "" : "autofocus"} />
        </div>
        <div class="field-group">
          <span class="field-label">${esc(t("scan.iconLabel"))}</span>
          <div id="inline-icon-picker" class="picker-row"></div>
        </div>
        <div class="field-group">
          <span class="field-label">${esc(t("scan.finishLabel"))}</span>
          <div id="inline-theme-picker" class="finish-grid"></div>
        </div>
        ${
          isMfClassic
            ? `<details id="inline-keys-details" class="manual-keys-box" ${scanState.keysOpen ? "open" : ""}>
                <summary>${esc(t("scan.keysSummary"))}</summary>
                <div class="manual-keys-body">
                  <label class="check-row">
                    <input type="checkbox" id="inline-factory-keys" ${scanState.useFactoryKeys ? "checked" : ""} />
                    <span>${esc(t("scan.factoryKeys"))}</span>
                  </label>
                  <textarea id="inline-manual-keys" class="field-textarea" rows="2" placeholder="${esc(t("scan.keysPlaceholder"))}">${esc(scanState.manualKeysText || "")}</textarea>
                  <p class="keys-hint">${esc(t("scan.keysHint"))}</p>
                </div>
              </details>`
            : ""
        }
        <div id="inline-decrypt-status" class="inline-decrypt-status mono" ${scanState.decrypting ? "" : "hidden"}>${esc(scanState.decryptPhase || t("scan.autoDecryptSaving"))}</div>
        <div class="stage-actions" style="justify-content:stretch;">
          <button type="button" id="btn-inline-cancel" class="btn" style="flex:1;" ${scanState.decrypting ? "disabled" : ""}>${esc(t("scan.rescan"))}</button>
          <button type="submit" id="inline-submit-btn" class="btn btn-primary" style="flex:2;" ${scanState.decrypting ? "disabled" : ""}>
            ${esc(isMfClassic && hasCustomKeys ? t("scan.writeWithKeys", { slot: slotStr }) : t("scan.writeUid", { slot: slotStr }))}
          </button>
        </div>
      </form>
    `;

    const nickInput = document.getElementById("inline-nick");
    nickInput.addEventListener("input", () => {
      state.inlineScan.nick = nickInput.value;
      document.getElementById("preview-card-title").textContent = nickInput.value.trim() || t("scan.newCard");
    });

    const submitBtn = document.getElementById("inline-submit-btn");
    const syncSubmitText = () => {
      if (!isMfClassic || !submitBtn) return;
      const withKeys = Boolean(state.inlineScan.useFactoryKeys || (state.inlineScan.manualKeysText || "").trim());
      submitBtn.textContent = withKeys ? t("scan.writeWithKeys", { slot: slotStr }) : t("scan.writeUid", { slot: slotStr });
    };

    if (isMfClassic) {
      const detailsEl = document.getElementById("inline-keys-details");
      const factoryCb = document.getElementById("inline-factory-keys");
      const keysTa = document.getElementById("inline-manual-keys");
      detailsEl?.addEventListener("toggle", () => {
        state.inlineScan.keysOpen = detailsEl.open;
      });
      factoryCb?.addEventListener("change", () => {
        state.inlineScan.useFactoryKeys = factoryCb.checked;
        syncSubmitText();
      });
      keysTa?.addEventListener("input", () => {
        state.inlineScan.manualKeysText = keysTa.value;
        syncSubmitText();
      });
    }

    renderIconPicker("inline-icon-picker", scanState.icon, (ic) => {
      state.inlineScan.icon = ic;
      renderStage();
    });
    renderFinishPicker("inline-theme-picker", scanState.theme, (th) => {
      state.inlineScan.theme = th;
      renderStage();
    });

    document.getElementById("btn-inline-cancel").addEventListener("click", () => {
      if (state.inlineScan?.decrypting) return;
      state.inlineScan = null;
      renderStage();
    });

    document.getElementById("inline-save-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (state.inlineScan?.decrypting || completeBusy) return;
      const nick = nickInput.value.trim() || t("scan.newCard");
      const sectorKeys = (state.inlineScan.manualKeysText || "")
        .split(/[\s,;，；]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const useFactoryKeys = Boolean(state.inlineScan.useFactoryKeys);
      const runAutoDecrypt = isMfClassic && useFactoryKeys;
      const cancelBtn = document.getElementById("btn-inline-cancel");
      const statusEl = document.getElementById("inline-decrypt-status");

      const setInlineBusy = (busy, text = "", pct = null) => {
        if (state.inlineScan) {
          state.inlineScan.decrypting = busy;
          state.inlineScan.decryptPhase = text;
        }
        if (submitBtn) submitBtn.disabled = busy;
        if (cancelBtn) cancelBtn.disabled = busy;
        if (nickInput) nickInput.disabled = busy;
        if (statusEl) {
          statusEl.hidden = !busy;
          if (busy) {
            const pVal = typeof pct === "number" ? ` value="${Math.max(0, Math.min(100, Math.round(pct)))}"` : "";
            const stayHint = isMobileViewport() || state.status?.static_web_mode
              ? `<div class="complete-wakelock-hint">${esc(t("complete.wakeLockHint"))}</div>`
              : "";
            statusEl.innerHTML = `<div class="inline-progress-wrap"><progress class="inst-progress" max="100"${pVal}></progress><div class="inline-progress-text">${esc(text || t("complete.starting"))}</div>${stayHint}</div>`;
          } else {
            statusEl.innerHTML = "";
          }
        }
      };

      try {
        if (runAutoDecrypt) {
          setInlineBusy(true, t("scan.autoDecryptSaving"));
          const res = await api("/api/slots/import-scan", {
            method: "POST",
            body: JSON.stringify({
              slot: slot.slot,
              freq: scanState.found.freq,
              uid_hex: scanState.found.uid_hex,
              atqa: scanState.found.atqa || "0400",
              sak: scanState.found.sak || "08",
              nick,
              icon: scanState.icon,
              theme: scanState.theme,
              sector_keys: [],
              use_factory_keys: false,
              defer_decrypt: true,
            }),
          });

          if (res.demo_mode) {
            state.inlineScan = null;
            state.activeSlot = slot.slot;
            showToast(t("scan.savedUid", { slot: slotStr, nick }));
            if (isMobileViewport()) state.mobileTab = "wallet";
            await refreshAll();
            if (isMobileViewport()) setMobileTab("wallet");
            return;
          }

          completeBusy = true;
          await acquireWakeLock();
          setInlineBusy(true, t("scan.autoDecryptRunning", { phase: t("complete.starting"), sec: 0 }), 12);
          const pollTimer = window.setInterval(async () => {
            try {
              const st = await api("/api/complete-status");
              if (st.running && st.phase) {
                const msg = t("scan.autoDecryptRunning", { phase: st.phase, sec: Math.round(st.elapsed || 0) });
                const inf = inferCompleteStage(st.phase, st.stage, "card");
                setInlineBusy(true, msg, inf.pct);
              }
            } catch (_) {}
          }, 700);

          try {
            const comp = await api(`/api/slot/${slot.slot}/complete-keys`, {
              method: "POST",
              body: JSON.stringify({
                mode: "card",
                dict_tier: "fast",
                known_keys: sectorKeys,
              }),
              ...(typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
                ? { signal: AbortSignal.timeout(600000) }
                : {}),
            });
            state.lastCompleteBySlot[slot.slot] = comp;
            if (comp.complete) {
              showToast(t("scan.autoDecryptDone", {
                slot: slotStr,
                nick,
                open: comp.sectors_open ?? 16,
                total: comp.sectors_total ?? 16,
              }));
            } else if (comp.hardnested_detected) {
              showToast(comp.message || t("complete.inlineHardnested"));
            } else {
              showToast(t("scan.autoDecryptDetect", {
                slot: slotStr,
                nick,
                open: comp.sectors_open ?? 0,
                total: comp.sectors_total ?? 16,
              }));
            }
          } catch (err) {
            if (err.code === "NO_CARD") {
              showToast(t("scan.autoDecryptNoCard", { slot: slotStr, nick }));
            } else {
              showToast(t("scan.autoDecryptPartialErr", { slot: slotStr, nick, err: err.message }));
            }
          } finally {
            window.clearInterval(pollTimer);
            await releaseWakeLock();
            completeBusy = false;
            state.inlineScan = null;
            state.activeSlot = slot.slot;
            if (isMobileViewport()) state.mobileTab = "wallet";
            await refreshAll();
            if (isMobileViewport()) setMobileTab("wallet");
          }
          return;
        }

        const res = await api("/api/slots/import-scan", {
          method: "POST",
          body: JSON.stringify({
            slot: slot.slot,
            freq: scanState.found.freq,
            uid_hex: scanState.found.uid_hex,
            atqa: scanState.found.atqa || "0400",
            sak: scanState.found.sak || "08",
            nick,
            icon: scanState.icon,
            theme: scanState.theme,
            sector_keys: sectorKeys,
            use_factory_keys: false,
            defer_decrypt: false,
          }),
        });
        state.inlineScan = null;
        state.activeSlot = slot.slot;
        const usedKeys = sectorKeys.length > 0;
        const toastMsg =
          isMfClassic && usedKeys
            ? t("scan.savedWithKeys", { slot: slotStr, nick, count: res.unlocked_sectors || 0 })
            : t("scan.savedUid", { slot: slotStr, nick });
        showToast(toastMsg);
        if (isMobileViewport()) state.mobileTab = "wallet";
        await refreshAll();
        if (isMobileViewport()) setMobileTab("wallet");
      } catch (err) {
        setInlineBusy(false, "");
        showToast(t("scan.writeFailed", { err: err.message }));
      }
    });
  }

  async function runInlineScan() {
    state.inlineScan = {
      scanning: true,
      found: null,
      ignoreDuplicate: false,
      nick: "",
      icon: "elevator",
      theme: "graphite",
      useFactoryKeys: true,
      manualKeysText: "",
      keysOpen: false,
      error: "",
    };
    renderStage();
    try {
      const res = await api("/api/read/scan", { method: "POST", body: "{}" });
      if (!res.found) {
        state.inlineScan = {
          scanning: false,
          found: null,
          ignoreDuplicate: false,
          nick: "",
          icon: "elevator",
          theme: "graphite",
          useFactoryKeys: true,
          manualKeysText: "",
          keysOpen: false,
          error: t("scan.noCard"),
        };
        renderStage();
        return;
      }
      if (!res.duplicate && typeof res.suggested_slot === "number" && isFilled(state.slots[state.selectedSlot])) {
        state.selectedSlot = res.suggested_slot;
      }
      const prefillNick = res.duplicate && res.duplicate.source === "history" ? res.duplicate.nick || "" : "";
      state.inlineScan = {
        scanning: false,
        found: res,
        ignoreDuplicate: false,
        nick: prefillNick,
        icon: "elevator",
        theme: "graphite",
        useFactoryKeys: true,
        manualKeysText: "",
        keysOpen: false,
        error: "",
      };
      renderRail();
      renderStage();
    } catch (err) {
      state.inlineScan = {
        scanning: false,
        found: null,
        ignoreDuplicate: false,
        nick: "",
        icon: "elevator",
        theme: "graphite",
        useFactoryKeys: true,
        manualKeysText: "",
        keysOpen: false,
        error: t("scan.failed", { err: err.message }),
      };
      renderStage();
    }
  }

  async function activateSlot(idx, followSelection) {
    if (state.autoSenseEnabled) scheduleNextProbe(2000);
    try {
      await api("/api/slots/active", { method: "POST", body: JSON.stringify({ slot: idx }) });
      state.activeSlot = idx;
      if (followSelection) {
        if (!state.slotAnimDir && idx !== state.selectedSlot) {
          state.slotAnimDir = idx > state.selectedSlot ? 1 : -1;
        }
        state.selectedSlot = idx;
      }
      state.inlineScan = null;
      state.lastFingerprint = null;
      renderRail();
      renderStage();
      const s = state.slots[idx];
      const name = isFilled(s)
        ? cardTitle(s)
        : t("slot.switchedEmpty", { slot: String(idx + 1).padStart(2, "0") });
      showToast(t("slot.switched", { name }));
    } catch (err) {
      showToast(t("slot.switchFail", { err: err.message }));
    }
  }

  function openEditDialog(slot) {
    state.editIcon = slot.icon || "card";
    state.editTheme = slot.theme || "graphite";
    document.getElementById("edit-nick").value = slot.hf_nick || slot.lf_nick || "";
    renderIconPicker("edit-icon-picker", state.editIcon, (ic) => { state.editIcon = ic; });
    renderFinishPicker("edit-theme-picker", state.editTheme, (th) => { state.editTheme = th; });
    document.getElementById("dlg-edit").showModal();
  }

  function openClearDialog(slot) {
    document.getElementById("dlg-clear-desc").textContent = t("dlg.clearDesc", {
      slot: String(slot.slot + 1).padStart(2, "0"),
      title: cardTitle(slot),
    });
    document.getElementById("dlg-clear").showModal();
  }

  function hexToBytes(hex) {
    const out = [];
    for (let i = 0; i < hex.length; i += 2) out.push(parseInt(hex.slice(i, i + 2), 16));
    return out;
  }

  function hexPairs(hex) {
    const out = [];
    for (let i = 0; i < hex.length; i += 2) out.push(hex.slice(i, i + 2));
    return out.join(" ");
  }

  function syncXrayTabsUI(hasSectors) {
    const tabs = document.querySelectorAll("[data-xray-mode]");
    const activeMode = hasSectors ? state.xrayMode : "anatomy";
    tabs.forEach((btn) => {
      const m = btn.dataset.xrayMode;
      const isSectorOnly = m !== "anatomy";
      btn.disabled = !hasSectors && isSectorOnly;
      btn.classList.toggle("btn-primary", m === activeMode);
    });
  }

  function slotCanWriteHf(slot) {
    return Boolean(slot && MIFARE_TYPES.includes(slot.hf_type));
  }

  function slotCanWriteLf(slot) {
    return Boolean(slot && (slot.lf_type === 100 || slot.lf_type === 200));
  }

  function slotCanWriteCard(slot) {
    return slotCanWriteHf(slot) || slotCanWriteLf(slot);
  }

  function renderXray() {
    const dump = state.xrayDump;
    const summaryEl = document.getElementById("xray-summary");
    const gridEl = document.getElementById("xray-grid");
    const lockers = document.getElementById("xray-lockers");
    const drawers = document.getElementById("xray-drawers");
    const sub = document.getElementById("dlg-xray-sub");
    const titleEl = document.getElementById("dlg-xray-title");

    if (titleEl && state.xraySlot) {
      titleEl.textContent = t("xray.titleWithCard", { title: cardTitle(state.xraySlot) });
    }

    const isPendingSlot = Boolean(state.xraySlot && pendingSuffix(state.xraySlot));
    const summaryHtml = dump && window.ChameleonAnatomy?.renderVerdictBanner
      ? window.ChameleonAnatomy.renderVerdictBanner({
          slot: state.xraySlot,
          dump,
          isPending: isPendingSlot,
          t,
          esc,
        })
      : "";
    if (summaryEl) {
      summaryEl.innerHTML = summaryHtml;
      summaryEl.hidden = !summaryHtml;
      summaryEl.querySelector('[data-xray-action="write"]')?.addEventListener("click", () => {
        const s = state.xraySlot;
        const dlg = document.getElementById("dlg-xray");
        if (dlg?.open) closeDialogSmooth(dlg, "cancel");
        if (s) openWriteCardDialog(s);
      });
      summaryEl.querySelector('[data-xray-action="complete"]')?.addEventListener("click", () => {
        const s = state.xraySlot;
        const dlg = document.getElementById("dlg-xray");
        if (dlg?.open) closeDialogSmooth(dlg, "cancel");
        if (s) openCompleteDialog(s);
      });
      summaryEl.querySelector('[data-xray-action="complete-read"]')?.addEventListener("click", () => {
        const s = state.xraySlot;
        const dlg = document.getElementById("dlg-xray");
        if (dlg?.open) closeDialogSmooth(dlg, "cancel");
        if (s) openCompleteDialog(s, { mode: "card", readDataPrompt: true });
      });
    }

    if (!dump) {
      if (gridEl) gridEl.classList.add("is-single-col");
      if (lockers) lockers.innerHTML = "";
      syncXrayTabsUI(false);
      if (sub) sub.textContent = t("xray.loading");
      if (drawers) drawers.innerHTML = `<div class="box-panel">${esc(t("xray.loadingBody"))}</div>`;
      return;
    }

    const isLf = dump.kind === "lf";
    const hasSectors = Boolean(dump.supported && Array.isArray(dump.sectors) && dump.sectors.length > 0);
    syncXrayTabsUI(hasSectors);

    if (isLf) {
      if (gridEl) gridEl.classList.add("is-single-col");
      if (lockers) lockers.innerHTML = "";
      const lfUid = dump.anatomy?.lf?.uid_hex || dump.uid_hex || "--";
      if (sub) sub.textContent = t("xray.subLf", { uid: lfUid });
      if (drawers) {
        drawers.innerHTML = window.ChameleonAnatomy
          ? window.ChameleonAnatomy.renderAnatomyTab({ dump, sectorIndex: 0, t, esc, state })
          : `<div class="box-panel">${esc(t("anatomy.noExtraData"))}</div>`;
        window.ChameleonAnatomy?.bindAnatomyEvents?.(drawers, {
          dump,
          sectorIndex: 0,
          t,
          esc,
          onRerender: renderXray,
        });
      }
      return;
    }

    if (!dump.supported || !hasSectors) {
      if (gridEl) gridEl.classList.add("is-single-col");
      if (lockers) lockers.innerHTML = "";
      const isEn = window.ChameleonI18n?.getLocale() === "en";
      const fallbackReason = !isEn && dump.reason ? dump.reason : t("xray.unsupported");
      if (sub) {
        const chipLabel = dump.anatomy?.chip
          ? (isEn ? dump.anatomy.chip.label_en || dump.anatomy.chip.label_zh : dump.anatomy.chip.label_zh || dump.anatomy.chip.label_en)
          : "";
        sub.textContent = chipLabel ? t("xray.subNonMf", { type: chipLabel }) : fallbackReason;
      }
      if (drawers) {
        const anatomyBody = dump.anatomy && window.ChameleonAnatomy
          ? window.ChameleonAnatomy.renderAnatomyTab({ dump, sectorIndex: 0, t, esc, state })
          : "";
        drawers.innerHTML = `${anatomyBody}<div class="box-panel">${esc(fallbackReason)}</div>`;
        window.ChameleonAnatomy?.bindAnatomyEvents?.(drawers, {
          dump,
          sectorIndex: 0,
          t,
          esc,
          onRerender: renderXray,
        });
      }
      return;
    }

    if (gridEl) gridEl.classList.remove("is-single-col");
    const bizTotal = Math.max(0, dump.sectors.length - 1);
    const bizUsed = dump.sectors.filter(
      (s) => s.sector > 0 && Array.isArray(s.blocks) && s.blocks.some((b) => !b.is_trailer && !/^0+$/.test(b.hex || ""))
    ).length;
    sub.textContent = t("xray.subStats", {
      uid: dump.uid_hex || dump.uid_dec_be || "--",
      used: bizUsed,
      total: bizTotal,
    });
    if (drawers) drawers.scrollTop = 0;
    lockers.innerHTML = dump.sectors
      .map((sec) => {
        const hasData = sec.sector === 0 || sec.blocks.some((b) => !b.is_trailer && !/^0+$/.test(b.hex));
        const secNum = String(sec.sector).padStart(2, "0");
        const secLabel = sec.sector === 0 ? t("xray.sec0") : (hasData ? t("xray.secHasData") : t("xray.secEmpty"));
        return `<button type="button" class="locker-item ${sec.sector === state.xraySector ? "selected" : ""} ${hasData ? "has-data" : "is-empty"}" data-xsec="${sec.sector}" title="S${secNum} · ${esc(secLabel)}" aria-label="S${secNum} · ${esc(secLabel)}"><span class="locker-num mono">${secNum}</span><span class="locker-dot" aria-hidden="true"></span></button>`;
      })
      .join("");

    lockers.querySelectorAll("[data-xsec]").forEach((b) => {
      b.addEventListener("click", () => {
        state.xraySector = Number(b.dataset.xsec);
        renderXray();
      });
    });

    const secObj = dump.sectors[state.xraySector] || dump.sectors[0];
    if (state.xrayMode === "anatomy" && window.ChameleonAnatomy) {
      drawers.innerHTML = window.ChameleonAnatomy.renderAnatomyTab({
        dump,
        sectorIndex: state.xraySector,
        t,
        esc,
        state,
      });
      window.ChameleonAnatomy.bindAnatomyEvents(drawers, {
        dump,
        sectorIndex: state.xraySector,
        t,
        esc,
        onRerender: renderXray,
      });
      return;
    }

    const isEn = window.ChameleonI18n?.getLocale() === "en";
    drawers.innerHTML = secObj.blocks
      .map((blk, off) => {
        if (blk.is_trailer) {
          const dec = blk.access_decoded;
          let inlineHtml = "";
          if (state.xrayMode === "plain" && dec) {
            const sumText = isEn ? (dec.summary_en || dec.summary_zh) : (dec.summary_zh || dec.summary_en);
            const warnCls = dec.corrupted || !dec.valid
              ? " is-danger"
              : (dec.trailer?.permanently_locked || dec.trailer?.key_b_readable ? " is-warn" : "");
            if (sumText) {
              inlineHtml = `<div class="xray-trailer-inline${warnCls}">${esc(sumText)}</div>`;
            }
          }
          return `<div class="xray-drawer-row"><strong>${esc(t("xray.trailerTitle", { off }))}</strong><span class="mono">${esc(t("xray.trailerBody", { access: blk.access }))}</span>${inlineHtml}</div>`;
        }
        const isEmptyBlk = /^0+$/.test(blk.hex);
        let content = "";
        if (state.xrayMode === "plain") {
          if (secObj.sector === 0 && off === 0) {
            content = esc(t("xray.blockMfr", { uid: dump.uid_hex, dec: dump.uid_dec_be }));
          } else if (isEmptyBlk) {
            content = esc(t("xray.blockEmpty"));
          } else {
            content = `${esc(t("xray.blockData", { hex: "" }))}<span class="mono">${esc(hexPairs(blk.hex))}</span>`;
          }
        } else if (state.xrayMode === "ascii") {
          const bytes = hexToBytes(blk.hex);
          content = `<div class="ascii-strip">${bytes
            .map((b) => {
              const ok = b >= 32 && b < 127;
              return `<span class="ascii-cell mono ${ok ? "" : "dim"}">${ok ? esc(String.fromCharCode(b)) : "·"}</span>`;
            })
            .join("")}</div>`;
        } else if (state.xrayMode === "dec") {
          const bytes = hexToBytes(blk.hex);
          content = `<div class="dec-grid">${bytes.map((b) => `<span class="dec-cell mono">${b}</span>`).join("")}</div>`;
        } else {
          content = `<div class="mono" style="word-break:break-all;">${esc(hexPairs(blk.hex))}</div>`;
        }
        return `<div class="xray-drawer-row${isEmptyBlk ? " is-empty-block" : ""}"><strong>${esc(t("xray.blockTitle", { off, index: blk.index }))}</strong><div>${content}</div></div>`;
      })
      .join("");
  }

  let completeMode = "card";
  let completeDictTier = "fast";
  let completeDictMeta = { fast_count: 33, extended_count: 230, max_custom_keys: 2000 };
  let completeCustomDicText = "";
  let completeCustomDicCount = 0;
  let completeCustomDicError = "";
  let completeSlotIdx = null;
  let completeBusy = false;
  let completeDialogToken = 0;

  let writeSlotIdx = null;
  let writeBand = "hf";
  let writeMode = "auto";
  let writeBusy = false;
  let writeProbeData = null;
  let writeReadinessMode = null;

  function renderWriteReadinessWarn(slot) {
    const box = document.getElementById("write-readiness-warn");
    const titleEl = document.getElementById("write-readiness-title");
    const bodyEl = document.getElementById("write-readiness-body");
    const btnEl = document.getElementById("btn-write-goto-complete");
    if (!box || !titleEl || !bodyEl || !btnEl) return;
    writeReadinessMode = null;
    if (writeBand !== "hf" || !slot) {
      box.hidden = true;
      return;
    }
    const isPending = Boolean(pendingSuffix(slot));
    const needsRead = Boolean(
      slot.needs_data_read ||
      (state.xrayDump && state.xrayDump.slot === slot.slot && state.xrayDump.needs_data_read)
    );
    if (isPending) {
      writeReadinessMode = "pending";
      titleEl.textContent = t("writeCard.warnPendingTitle");
      bodyEl.textContent = t("writeCard.warnPendingBody");
      btnEl.textContent = t("writeCard.warnPendingBtn");
      box.hidden = false;
    } else if (needsRead) {
      writeReadinessMode = "read-data";
      titleEl.textContent = t("writeCard.warnNeedsDataTitle");
      bodyEl.textContent = t("writeCard.warnNeedsDataBody");
      btnEl.textContent = t("writeCard.warnNeedsDataBtn");
      box.hidden = false;
    } else {
      box.hidden = true;
    }
  }

  function renderWriteBandUI() {
    const bandRow = document.getElementById("write-band-row");
    const slot = writeSlotIdx !== null ? state.slots[writeSlotIdx] : null;
    const hasHf = slotCanWriteHf(slot);
    const hasLf = slotCanWriteLf(slot);
    if (bandRow) bandRow.hidden = !(hasHf && hasLf);
    document.querySelectorAll("[data-write-band]").forEach((b) => {
      b.classList.toggle("btn-primary", b.dataset.writeBand === writeBand);
    });
    const modeGrp = document.getElementById("write-mode-group");
    const tkeysGrp = document.getElementById("write-tkeys-group");
    const nonMagicRow = document.getElementById("write-nonmagic-row");
    const isHf = writeBand === "hf";
    if (modeGrp) modeGrp.hidden = !isHf;
    if (tkeysGrp) tkeysGrp.hidden = !isHf;
    if (nonMagicRow) nonMagicRow.hidden = !isHf;
    renderWriteReadinessWarn(slot);
  }

  function renderWriteModeUI() {
    document.querySelectorAll("[data-write-mode]").forEach((b) => {
      b.classList.toggle("btn-primary", b.dataset.writeMode === writeMode);
    });
  }

  function renderWriteProbeCard() {
    const card = document.getElementById("write-probe-card");
    const title = document.getElementById("write-probe-title");
    const desc = document.getElementById("write-probe-desc");
    if (!card || !title || !desc) return;
    card.className = "write-probe-card";
    if (!writeProbeData) {
      title.textContent = t("writeCard.probeIdleTitle");
      desc.textContent = t("writeCard.probeIdleDesc");
      return;
    }
    if (writeProbeData.loading) {
      title.textContent = t("writeCard.probing");
      desc.textContent = "";
      return;
    }
    if (writeProbeData.noCard) {
      card.classList.add("is-warn");
      title.textContent = t("writeCard.probeNoCardTitle");
      desc.textContent = writeProbeData.message || t("writeCard.probeNoCardDesc");
      return;
    }
    if (writeProbeData.error) {
      card.classList.add("is-error");
      title.textContent = t("writeCard.probeWarnTitle");
      desc.textContent = writeProbeData.error;
      return;
    }
    const kindLabel = t(`writeCard.kind_${writeProbeData.target_kind || "other_hf"}`);
    if (writeProbeData.compatible) {
      card.classList.add("is-ready");
      title.textContent = t("writeCard.probeReadyTitle", { kind: kindLabel });
    } else {
      card.classList.add("is-warn");
      title.textContent = t("writeCard.probeWarnTitle");
    }
    desc.textContent = writeProbeData.warning || writeProbeData.message || "";
  }

  function setWriteControlsDisabled(disabled) {
    ["btn-write-run", "btn-write-cancel", "btn-write-close", "btn-write-probe", "btn-write-goto-complete", "write-target-keys", "write-allow-nonmagic"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.disabled = disabled;
    });
    document.querySelectorAll("[data-write-band], [data-write-mode]").forEach((b) => {
      b.disabled = disabled;
    });
  }

  function openWriteCardDialog(slot) {
    if (!slot || writeBusy || completeBusy) return;
    writeSlotIdx = slot.slot;
    writeBand = slotCanWriteHf(slot) ? "hf" : "lf";
    writeMode = "auto";
    writeProbeData = null;
    document.getElementById("dlg-write-sub").textContent = t("writeCard.sub", {
      slot: String(slot.slot + 1).padStart(2, "0"),
      title: cardTitle(slot),
    });
    const keysEl = document.getElementById("write-target-keys");
    if (keysEl) keysEl.value = "";
    const nmEl = document.getElementById("write-allow-nonmagic");
    if (nmEl) nmEl.checked = false;
    const advEl = document.getElementById("write-advanced");
    if (advEl) advEl.open = false;
    const stEl = document.getElementById("write-status");
    if (stEl) {
      stEl.hidden = true;
      stEl.textContent = "";
    }
    renderWriteBandUI();
    renderWriteModeUI();
    renderWriteProbeCard();
    setWriteControlsDisabled(false);
    document.getElementById("dlg-write-card").showModal();
  }

  async function probeWritableTarget() {
    if (writeSlotIdx === null || writeBusy || completeBusy) return;
    writeProbeData = { loading: true };
    renderWriteProbeCard();
    try {
      const res = await api(`/api/slot/${writeSlotIdx}/probe-writable`, {
        method: "POST",
        body: JSON.stringify({ band: writeBand }),
      });
      writeProbeData = res;
      if (res.target_kind === "gen1a") {
        writeMode = "gen1a";
        renderWriteModeUI();
      } else if (res.target_kind === "cuid_or_s50" && writeMode === "gen1a") {
        writeMode = "auto";
        renderWriteModeUI();
      }
    } catch (err) {
      if (err.code === "NO_CARD") {
        writeProbeData = { noCard: true, message: err.message };
      } else {
        writeProbeData = { error: err.message };
      }
    }
    renderWriteProbeCard();
  }

  async function runWriteCard() {
    if (writeSlotIdx === null || writeBusy || completeBusy) return;
    const status = document.getElementById("write-status");
    const keys = (document.getElementById("write-target-keys")?.value || "")
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const allowNonMagic = Boolean(document.getElementById("write-allow-nonmagic")?.checked);
    writeBusy = true;
    completeBusy = true;
    setWriteControlsDisabled(true);
    if (status) {
      status.hidden = false;
      status.textContent = t("writeCard.starting");
    }
    const poll = window.setInterval(async () => {
      try {
        const st = await api("/api/complete-status");
        if (st.running && status) {
          status.textContent = t("writeCard.progress", {
            phase: st.phase,
            sec: Math.round(st.elapsed || 0),
          });
        }
      } catch (_) {}
    }, 700);
    try {
      const res = await api(`/api/slot/${writeSlotIdx}/write-card`, {
        method: "POST",
        body: JSON.stringify({
          band: writeBand,
          target_mode: writeMode,
          target_keys: keys,
          allow_non_magic: allowNonMagic,
        }),
        signal: AbortSignal.timeout(300000),
      });
      const warnSuffix = Array.isArray(res.warnings) && res.warnings.length
        ? `\n${res.warnings.join("；")}`
        : "";
      if (status) status.textContent = (res.message || t("writeCard.done")) + warnSuffix;
      showToast(res.message || t("writeCard.done"));
    } catch (err) {
      if (status) status.textContent = t("writeCard.failed", { err: err.message });
      showToast(t("writeCard.failed", { err: err.message }));
    } finally {
      window.clearInterval(poll);
      writeBusy = false;
      completeBusy = false;
      setWriteControlsDisabled(false);
    }
  }

  function countValidDicKeys(text) {
    const seen = new Set();
    const lines = String(text || "").split(/\r?\n/);
    for (const rawLine of lines) {
      const stripped = rawLine.split(/#|\/\/|;/)[0].trim();
      if (!stripped) continue;
      const tokens = stripped.split(/[\s,;]+/).filter(Boolean);
      for (const tok of tokens) {
        const up = tok.toUpperCase();
        if (/^[0-9A-F]{12}$/.test(up)) seen.add(up);
      }
    }
    return seen.size;
  }

  function renderCompleteDictUI() {
    const fastBtn = document.querySelector('[data-complete-dict="fast"]');
    const extBtn = document.querySelector('[data-complete-dict="extended"]');
    const noneBtn = document.querySelector('[data-complete-dict="none"]');
    if (fastBtn) fastBtn.textContent = t("complete.dictFastCount", { count: completeDictMeta.fast_count });
    if (extBtn) extBtn.textContent = t("complete.dictExtendedCount", { count: completeDictMeta.extended_count });
    if (noneBtn) noneBtn.textContent = t("complete.dictNone");
    document.querySelectorAll("[data-complete-dict]").forEach((b) => {
      b.classList.toggle("btn-primary", b.dataset.completeDict === completeDictTier);
    });
    const badge = document.getElementById("complete-dic-badge");
    const clearBtn = document.getElementById("btn-complete-dic-clear");
    if (badge) {
      if (completeCustomDicCount > 0) {
        badge.textContent = t("complete.dicBadge", { count: completeCustomDicCount });
        badge.classList.remove("is-error");
        badge.hidden = false;
      } else if (completeCustomDicError) {
        badge.textContent = completeCustomDicError;
        badge.classList.add("is-error");
        badge.hidden = false;
      } else {
        badge.textContent = "";
        badge.classList.remove("is-error");
        badge.hidden = true;
      }
    }
    if (clearBtn) {
      clearBtn.hidden = !(completeCustomDicCount > 0 || Boolean(completeCustomDicError));
    }
  }

  const CARD_PIPELINE_STAGES = [
    { id: "dict", key: "complete.stepDict", pct: 18 },
    { id: "probe", key: "complete.stepProbe", pct: 36 },
    { id: "crack", key: "complete.stepCrack", pct: 62 },
    { id: "read", key: "complete.stepRead", pct: 84 },
    { id: "write", key: "complete.stepWrite", pct: 95 },
  ];

  const LOGS_PIPELINE_STAGES = [
    { id: "logs_read", key: "complete.stepLogsRead", pct: 35 },
    { id: "logs_solve", key: "complete.stepLogsSolve", pct: 82 },
  ];

  function inferCompleteStage(phase, explicitStage, mode) {
    const m = mode === "logs" ? "logs" : "card";
    const s = String(explicitStage || "").toLowerCase();
    const p = String(phase || "").toLowerCase();
    if (m === "logs") {
      if (s === "logs_read" || p.includes("下载") || p.includes("download")) return { idx: 0, pct: 35 };
      if (s === "crack" || s === "write" || p.includes("反推") || p.includes("solve") || p.includes("写入") || p.includes("write")) return { idx: 1, pct: 82 };
      return { idx: 0, pct: 20 };
    }
    if (s === "dict" || p.includes("字典") || p.includes("dict")) return { idx: 0, pct: 18 };
    if (s === "probe" || p.includes("darkside") || p.includes("rf08s") || p.includes("后门")) return { idx: 1, pct: 36 };
    if (s === "crack" || p.includes("nested") || p.includes("hardnested") || p.includes("解密")) return { idx: 2, pct: 62 };
    if (s === "read" || p.includes("读取")) return { idx: 3, pct: 84 };
    if (s === "write" || p.includes("写入") || p.includes("同步")) return { idx: 4, pct: 95 };
    return { idx: 0, pct: 10 };
  }

  function renderCompleteCapRail() {
    const rail = document.getElementById("complete-cap-rail");
    if (!rail) return;
    const isWeb = Boolean(window.ChameleonWebBridge?.isWebMode?.() || state.status?.static_web_mode);
    if (completeMode === "logs") {
      rail.innerHTML = `<span class="complete-cap-pill"><span class="complete-cap-dot"></span><span>${esc(t("complete.capLogs"))}</span></span>`;
      return;
    }
    if (isWeb) {
      rail.innerHTML = `
        <span class="complete-cap-pill"><span class="complete-cap-dot"></span><span>${esc(t("complete.capWeb"))}</span></span>
        <span class="complete-cap-pill is-muted"><span class="complete-cap-dot"></span><span>${esc(t("complete.capWebHardNote"))}</span></span>
      `;
    } else {
      rail.innerHTML = `<span class="complete-cap-pill"><span class="complete-cap-dot"></span><span>${esc(t("complete.capDesktop"))}</span></span>`;
    }
  }

  function renderCompleteStepper(mode, activeIdx = -1, outcome = null) {
    const el = document.getElementById("complete-stepper");
    if (!el) return;
    const stages = mode === "logs" ? LOGS_PIPELINE_STAGES : CARD_PIPELINE_STAGES;
    el.innerHTML = stages.map((st, idx) => {
      let cls = "complete-step";
      if (outcome) {
        if (outcome.complete) {
          cls += " is-done";
        } else if (outcome.hardnested_detected && st.id === "crack") {
          cls += " is-warn";
        } else if (idx === stages.length - 1 || (outcome.keys_found > 0 && idx === 0)) {
          cls += outcome.keys_found > 0 ? " is-done" : " is-warn";
        }
      } else if (activeIdx >= 0) {
        if (idx < activeIdx) cls += " is-done";
        else if (idx === activeIdx) cls += " is-active";
      }
      return `<li class="${cls}"><span class="complete-step-dot" aria-hidden="true"></span><span>${esc(t(st.key))}</span></li>`;
    }).join("");
  }

  function setCompleteProgressBar({ visible = false, value = null, elapsedSec = null } = {}) {
    const prog = document.getElementById("complete-progress");
    const elapsedEl = document.getElementById("complete-elapsed");
    if (prog) {
      prog.hidden = !visible;
      if (value === null || typeof value !== "number") {
        prog.removeAttribute("value");
      } else {
        prog.value = Math.max(0, Math.min(100, Math.round(value)));
      }
    }
    if (elapsedEl) {
      if (elapsedSec !== null && visible) {
        elapsedEl.hidden = false;
        elapsedEl.textContent = `${Math.max(0, Math.round(elapsedSec))}s`;
      } else {
        elapsedEl.hidden = true;
      }
    }
  }

  function localizeMethodBadge(rawMethod) {
    const m = String(rawMethod || "").toLowerCase();
    if (m.includes("dict") || m.includes("字典")) return t("complete.methodDict");
    if (m.includes("rf08s")) return t("complete.methodRf08s");
    if (m.includes("darkside")) return t("complete.methodDarkside");
    if (m.includes("hardnested")) return t("complete.methodHardnested");
    if (m.includes("staticnested")) return t("complete.methodStaticNested");
    if (m.includes("nested")) return t("complete.methodNested");
    if (m.includes("mfkey32")) return t("complete.methodMfkey32");
    return rawMethod;
  }

  function resetCompleteOutcomeUI() {
    const strip = document.getElementById("complete-result-strip");
    if (strip) { strip.hidden = true; strip.innerHTML = ""; }
    const nextBox = document.getElementById("complete-next-box");
    if (nextBox) { nextBox.hidden = true; }
    const wakeEl = document.getElementById("complete-wakelock-hint");
    if (wakeEl) { wakeEl.hidden = true; wakeEl.textContent = ""; }
  }

  function renderCompleteOutcome(res, slotIdx) {
    const strip = document.getElementById("complete-result-strip");
    const nextBox = document.getElementById("complete-next-box");
    const nextTitle = document.getElementById("complete-next-title");
    const nextBody = document.getElementById("complete-next-body");
    const nextActions = document.getElementById("complete-next-actions");
    const slot = state.slots[slotIdx] || { slot: slotIdx };

    if (strip && res) {
      const pills = [];
      const open = res.sectors_open ?? 0;
      const total = res.sectors_total ?? 16;
      pills.push(`<span class="complete-method-pill ${res.complete ? "is-ok" : "is-warn"}">${esc(t("complete.sectorsUnlocked", { open, total }))}</span>`);
      (res.methods || []).forEach((m) => {
        pills.push(`<span class="complete-method-pill">${esc(localizeMethodBadge(m))}</span>`);
      });
      if (res.hardnested_detected && !(res.methods || []).some((m) => String(m).toLowerCase().includes("hardnested"))) {
        pills.push(`<span class="complete-method-pill is-warn">${esc(t("complete.methodHardnested"))}</span>`);
      }
      let timingHtml = "";
      if (res.timings && typeof res.timings.total_ms === "number") {
        const sec = (res.timings.total_ms / 1000).toFixed(1);
        timingHtml = `<span class="complete-timing-note">${esc(t("complete.timingBrief", { sec, read: res.timings.read_ms || 0, write: res.timings.slot_write_ms || 0 }))}</span>`;
      }
      strip.innerHTML = `${pills.join("")}${timingHtml}`;
      strip.hidden = false;
    }

    if (!nextBox || !nextTitle || !nextBody || !nextActions || !res) return;
    nextBox.classList.remove("is-ok", "is-warn");

    const closeAndRun = (fn) => {
      document.getElementById("dlg-complete")?.close("done");
      const freshSlot = state.slots[slotIdx] || slot;
      fn(freshSlot);
    };

    if (completeMode === "logs" && (res.keys_found || 0) > 0) {
      nextBox.classList.add("is-warn");
      nextTitle.textContent = t("complete.logsNextTitle");
      nextBody.textContent = t("complete.logsNextBody");
      nextActions.innerHTML = `<button type="button" id="btn-complete-switch-card" class="btn btn-sm btn-primary">${esc(t("complete.logsNextBtn"))}</button>`;
      document.getElementById("btn-complete-switch-card")?.addEventListener("click", () => {
        if (completeBusy) return;
        completeMode = "card";
        setCompleteModeUI();
        resetCompleteOutcomeUI();
        renderCompleteStepper(completeMode, -1, null);
        const status = document.getElementById("complete-status");
        if (status) status.textContent = t("complete.hintReadData");
        document.getElementById("btn-complete-run")?.focus();
      });
      nextBox.hidden = false;
      return;
    }

    if (res.complete) {
      nextBox.classList.add("is-ok");
      nextTitle.textContent = t("complete.okNextTitle");
      nextBody.textContent = t("complete.okNextBody");
      nextActions.innerHTML = `
        <button type="button" id="btn-complete-next-write" class="btn btn-sm btn-primary">${esc(t("complete.okWriteBtn"))}</button>
        <button type="button" id="btn-complete-next-xray" class="btn btn-sm">${esc(t("complete.okXrayBtn"))}</button>
      `;
      document.getElementById("btn-complete-next-write")?.addEventListener("click", () => closeAndRun(openWriteCardDialog));
      document.getElementById("btn-complete-next-xray")?.addEventListener("click", () => closeAndRun(openXrayDialog));
      nextBox.hidden = false;
      return;
    }

    nextBox.classList.add("is-warn");
    if (res.hardnested_detected) {
      nextTitle.textContent = t("complete.hnNextTitle");
      nextBody.textContent = t("complete.hnNextBody");
    } else {
      nextTitle.textContent = t("complete.detectNextTitle");
      nextBody.textContent = t("complete.detectNextBody");
    }
    nextActions.innerHTML = `<button type="button" id="btn-complete-switch-logs" class="btn btn-sm btn-primary">${esc(t("complete.switchLogsBtn"))}</button>`;
    document.getElementById("btn-complete-switch-logs")?.addEventListener("click", () => {
      if (completeBusy) return;
      completeMode = "logs";
      setCompleteModeUI();
      resetCompleteOutcomeUI();
      renderCompleteStepper(completeMode, -1, null);
      document.getElementById("btn-complete-run")?.focus();
    });
    nextBox.hidden = false;
  }

  function setCompleteModeUI() {
    document.querySelectorAll("[data-complete-mode]").forEach((b) => {
      b.classList.toggle("btn-primary", b.dataset.completeMode === completeMode);
    });
    renderCompleteCapRail();
    renderCompleteStepper(completeMode, -1, null);
    setCompleteProgressBar({ visible: false });
    const status = document.getElementById("complete-status");
    if (!status) return;
    status.textContent = completeMode === "card" ? t("complete.hintCard") : t("complete.hintLogs");
  }

  function setCompleteControlsDisabled(disabled) {
    const ids = ["btn-complete-run", "btn-complete-close", "btn-complete-cancel", "btn-complete-dic-pick", "btn-complete-dic-clear", "btn-complete-switch-card", "btn-complete-switch-logs", "btn-complete-next-write", "btn-complete-next-xray", "complete-keys"];
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.disabled = disabled;
    });
    document.querySelectorAll("[data-complete-mode], [data-complete-dict]").forEach((b) => { b.disabled = disabled; });
  }

  async function openCompleteDialog(slot, opts = {}) {
    completeSlotIdx = slot.slot;
    completeMode = opts.mode === "logs" ? "logs" : "card";
    completeDictTier = "fast";
    completeCustomDicText = "";
    completeCustomDicCount = 0;
    completeCustomDicError = "";
    const readDataPrompt = Boolean(opts.readDataPrompt);
    const token = ++completeDialogToken;
    document.getElementById("dlg-complete-sub").textContent =
      `${cardTitle(slot)} · SLOT ${String(slot.slot + 1).padStart(2, "0")} · ${slot.hf_name}`;
    document.getElementById("complete-keys").value = "";
    const dicInput = document.getElementById("complete-dic-file");
    if (dicInput) dicInput.value = "";
    const advDetails = document.getElementById("complete-advanced");
    if (advDetails) advDetails.open = false;
    resetCompleteOutcomeUI();
    setCompleteModeUI();
    renderCompleteDictUI();
    const status = document.getElementById("complete-status");
    const pend = pendingSuffix(slot);
    if (readDataPrompt) {
      status.textContent = t("complete.hintReadData");
    } else if (pend === "detect") {
      status.textContent = t("complete.hintDetect");
    } else if (pend === "partial") {
      status.textContent = t("complete.hintPartial");
    }
    const prevComp = state.lastCompleteBySlot[slot.slot];
    if (prevComp && !prevComp.complete && prevComp.hardnested_detected && completeMode === "card") {
      renderCompleteOutcome(prevComp, slot.slot);
    }
    document.getElementById("dlg-complete").showModal();
    try {
      const meta = await api("/api/dictionaries");
      if (token === completeDialogToken && meta && typeof meta.fast_count === "number") {
        completeDictMeta = meta;
        renderCompleteDictUI();
      }
    } catch (_) {}
    try {
      const d = await api(`/api/slot/${slot.slot}/detection-count`);
      if (token === completeDialogToken && !completeBusy && d.count > 0) {
        status.textContent += t("complete.hintHasLogs", { count: d.count });
      }
    } catch (_) {}
  }

  async function runComplete() {
    if (completeSlotIdx === null || completeBusy) return;
    const status = document.getElementById("complete-status");
    const wakeEl = document.getElementById("complete-wakelock-hint");
    resetCompleteOutcomeUI();
    const keys = document.getElementById("complete-keys").value
      .split(/[\s,;，；]+/).map((s) => s.trim()).filter(Boolean);
    completeBusy = true;
    setCompleteControlsDisabled(true);
    await acquireWakeLock();
    if (wakeEl && (isMobileViewport() || state.status?.static_web_mode)) {
      wakeEl.textContent = t("complete.wakeLockHint");
      wakeEl.hidden = false;
    }
    renderCompleteStepper(completeMode, 0, null);
    setCompleteProgressBar({ visible: true, value: null, elapsedSec: 0 });
    const poll = window.setInterval(async () => {
      try {
        const st = await api("/api/complete-status");
        if (!st.running) return;
        const inf = inferCompleteStage(st.phase, st.stage, completeMode);
        renderCompleteStepper(completeMode, inf.idx, null);
        setCompleteProgressBar({ visible: true, value: inf.pct, elapsedSec: st.elapsed || 0 });
        status.textContent = t("complete.progress", { phase: st.phase, sec: Math.round(st.elapsed) });
      } catch (_) {}
    }, 900);
    status.textContent = t("complete.starting");
    try {
      const payload = {
        mode: completeMode,
        known_keys: keys,
        dict_tier: completeDictTier,
      };
      if (completeCustomDicText) {
        payload.custom_dic_text = completeCustomDicText;
      }
      const res = await api(`/api/slot/${completeSlotIdx}/complete-keys`, {
        method: "POST",
        body: JSON.stringify(payload),
        ...(typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
          ? { signal: AbortSignal.timeout(600000) }
          : {}),
      });
      state.lastCompleteBySlot[completeSlotIdx] = res;
      status.textContent = res.message || t("complete.done");
      setCompleteProgressBar({ visible: true, value: 100, elapsedSec: res.timings ? res.timings.total_ms / 1000 : null });
      renderCompleteStepper(completeMode, -1, res);
      renderCompleteOutcome(res, completeSlotIdx);
      showToast(res.message || t("complete.done"));
      await refreshAll();
    } catch (err) {
      setCompleteProgressBar({ visible: false });
      renderCompleteStepper(completeMode, -1, null);
      status.textContent = t("complete.failed", { err: err.message });
      showToast(t("complete.failed", { err: err.message }));
    } finally {
      completeBusy = false;
      window.clearInterval(poll);
      if (wakeEl) { wakeEl.hidden = true; wakeEl.textContent = ""; }
      await releaseWakeLock();
      setCompleteControlsDisabled(false);
    }
  }

  async function openXrayDialog(slot) {
    state.xraySector = 0;
    state.xrayDump = null;
    state.xraySlot = slot;
    document.getElementById("dlg-xray-title").textContent = t("xray.titleWithCard", { title: cardTitle(slot) });
    renderXray();
    document.getElementById("dlg-xray").showModal();
    try {
      state.xrayDump = await api(`/api/slot/${slot.slot}/dump`);
      renderXray();
    } catch (err) {
      state.xrayDump = { supported: false, reason: err.message };
      renderXray();
    }
  }

  function setPollingControlsDisabled(disabled) {
    ["set-polling-enable", "set-polling-interval", "btn-polling-save", "m-polling-enable", "m-polling-interval", "btn-m-polling-save"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.disabled = disabled;
    });
  }

  async function loadPollingConfig() {
    const status = document.getElementById("set-polling-status");
    const mStatus = document.getElementById("m-polling-status");
    try {
      const d = await api("/api/settings/polling");
      document.getElementById("set-polling-enable").checked = d.enabled;
      document.getElementById("set-polling-interval").value = String(d.interval_ms);
      const mEn = document.getElementById("m-polling-enable");
      const mInt = document.getElementById("m-polling-interval");
      if (mEn) mEn.checked = d.enabled;
      if (mInt) mInt.value = String(d.interval_ms);
      setPollingControlsDisabled(false);
      if (status) status.textContent = "";
      if (mStatus) mStatus.textContent = "";
    } catch (err) {
      setPollingControlsDisabled(true);
      const msg = t("settings.pollingLoadFail", { err: err.message });
      if (status) status.textContent = msg;
      if (mStatus) mStatus.textContent = msg;
    }
  }

  async function savePollingConfig(fromMobile = false) {
    const status = document.getElementById("set-polling-status");
    const mStatus = document.getElementById("m-polling-status");
    const enabledEl = document.getElementById(fromMobile ? "m-polling-enable" : "set-polling-enable");
    const intervalEl = document.getElementById(fromMobile ? "m-polling-interval" : "set-polling-interval");
    const enabled = Boolean(enabledEl?.checked);
    const interval_ms = Number(intervalEl?.value || 1000);
    try {
      const res = await api("/api/settings/polling", {
        method: "POST",
        body: JSON.stringify({ enabled, interval_ms }),
      });
      document.getElementById("set-polling-enable").checked = enabled;
      document.getElementById("set-polling-interval").value = String(interval_ms);
      const mEn = document.getElementById("m-polling-enable");
      const mInt = document.getElementById("m-polling-interval");
      if (mEn) mEn.checked = enabled;
      if (mInt) mInt.value = String(interval_ms);
      const msg = res.ok ? t("settings.pollingSaved") : t("settings.pollingFail");
      if (status) status.textContent = msg;
      if (mStatus) mStatus.textContent = msg;
      showToast(res.ok ? t("settings.pollingSavedToast") : t("settings.pollingFail"));
    } catch (err) {
      const errMsg = t("settings.pollingFailDetail", { err: err.message });
      if (status) status.textContent = errMsg;
      if (mStatus) mStatus.textContent = errMsg;
      showToast(errMsg);
    }
  }

  function renderFirmwareList() {
    const box = document.getElementById("set-fw-list");
    const mBox = document.getElementById("m-fw-list");
    const packages = state.firmwarePackages;
    if (!packages) return;
    const activeGit = String(state.status?.git_version || "");
    const html = packages
      .map((p) => {
        const label = localizeFirmwareLabel(p);
        if (!p.exists) return `<div class="fw-row">${esc(t("settings.fwMissing", { label }))}</div>`;
        const isCurrent =
          (activeGit.includes("ux5") && p.filename.includes("v5")) ||
          (activeGit.includes("ux4") && p.filename.includes("v4")) ||
          (activeGit.includes("ux3") && p.filename.includes("v3")) ||
          (activeGit.endsWith("-ux") && p.filename === "ultra-dfu-app-ux.zip");
        return `<div class="fw-row ${isCurrent ? "current" : ""}">
          <div class="fw-top">
            <div class="fw-title-wrap">
              <strong>${esc(label)}</strong>
              ${isCurrent ? `<span class="fw-badge">${esc(t("settings.fwCurrent"))}</span>` : ""}
            </div>
            <span class="fw-meta mono">${(p.size_bytes / 1024).toFixed(1)} KB · <span class="${p.zip_valid ? "ok" : ""}">${esc(p.zip_valid ? t("settings.fwValid") : t("settings.fwInvalid"))}</span></span>
          </div>
          <div class="fw-path mono">
            <span title="${esc(p.path)}">${esc(p.filename)}</span>
            <span title="${esc(p.sha256)}">SHA-256 ${esc(p.sha256.slice(0, 16))}…</span>
          </div>
        </div>`;
      })
      .join("");
    if (state.staticFwMode && !packages.length) {
      const msg = esc(t("webConnect.fwUnsupportedStatic"));
      if (box) box.innerHTML = `<div class="fw-row">${msg}</div>`;
      if (mBox) mBox.innerHTML = `<div class="fw-row">${msg}</div>`;
      const sumTxt = t("settings.fwSummary", { count: 0 });
      const setSum = document.getElementById("set-fw-summary");
      if (setSum) setSum.textContent = sumTxt;
      const mSum = document.getElementById("m-fw-summary");
      if (mSum) mSum.textContent = sumTxt;
      return;
    }
    if (box) box.innerHTML = html;
    if (mBox) mBox.innerHTML = html;
    const summaryText = t("settings.fwSummary", { count: packages.length });
    const setSum = document.getElementById("set-fw-summary");
    if (setSum) setSum.textContent = summaryText;
    const mSum = document.getElementById("m-fw-summary");
    if (mSum) mSum.textContent = summaryText;
  }

  async function loadFirmwareList() {
    const box = document.getElementById("set-fw-list");
    const mBox = document.getElementById("m-fw-list");
    try {
      const data = await api("/api/firmware/packages");
      state.staticFwMode = Boolean(data.static_web_mode);
      state.firmwarePackages = data.packages || [];
      renderFirmwareList();
    } catch (err) {
      const msg = t("settings.fwLoadFail", { err: err.message });
      if (box) box.textContent = msg;
      if (mBox) mBox.textContent = msg;
    }
  }

  function initDialogs() {
    document.querySelectorAll("[data-close-dialog]").forEach((btn) => {
      btn.addEventListener("click", () => {
        closeDialogSmooth(document.getElementById(btn.dataset.closeDialog), "cancel");
      });
    });

    const editDlg = document.getElementById("dlg-edit");
    editDlg.addEventListener("close", async () => {
      const rv = editDlg.returnValue;
      editDlg.returnValue = "";
      if (rv === "confirm") {
        const s = state.slots[state.selectedSlot];
        const nick = document.getElementById("edit-nick").value.trim();
        const sense = s && s.hf_type === 0 && s.lf_type !== 0 ? 1 : 2;
        try {
          await api("/api/styles", {
            method: "POST",
            body: JSON.stringify({ slot: s.slot, icon: state.editIcon, theme: state.editTheme }),
          });
          if (nick) {
            await api("/api/slots/nick", {
              method: "POST",
              body: JSON.stringify({ slot: s.slot, sense, nick }),
            });
          }
          showToast(t("dlg.editSaved"));
          await refreshAll();
        } catch (err) {
          showToast(t("dlg.editFailed", { err: err.message }));
        }
      }
    });

    const clearDlg = document.getElementById("dlg-clear");
    clearDlg.addEventListener("close", async () => {
      const rv = clearDlg.returnValue;
      clearDlg.returnValue = "";
      if (rv === "confirm") {
        const s = state.slots[state.selectedSlot];
        try {
          await api("/api/slots/clear", {
            method: "POST",
            body: JSON.stringify({ slot: s.slot }),
          });
          showToast(t("dlg.cleared", { slot: String(s.slot + 1).padStart(2, "0") }));
          await refreshAll();
        } catch (err) {
          showToast(t("dlg.clearFailed", { err: err.message }));
        }
      }
    });

    ["dlg-xray", "dlg-settings", "dlg-usb-help", "dlg-complete", "dlg-write-card", "dlg-m-more"].forEach((id) => {
      const d = document.getElementById(id);
      if (d) d.addEventListener("close", () => { d.returnValue = ""; });
    });

    // Route Esc / light-dismiss cancel through closeDialogSmooth when exit fallback is needed
    document.querySelectorAll("dialog").forEach((dlg) => {
      dlg.addEventListener("cancel", (e) => {
        if (dlg.id === "dlg-complete" && completeBusy) {
          e.preventDefault();
          showToast(t("complete.busyGuard"));
          return;
        }
        if (dlg.id === "dlg-write-card" && writeBusy) {
          e.preventDefault();
          showToast(t("writeCard.busyGuard"));
          return;
        }
        if (!prefersReducedMotion() && !supportsTopLayerExit()) {
          e.preventDefault();
          closeDialogSmooth(dlg, "cancel");
        }
      });
    });

    // Light-dismiss fallback for browsers without native <dialog closedby="any">
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      document.querySelectorAll('dialog[closedby="any"]').forEach((dialog) => {
        dialog.addEventListener("click", (event) => {
          if (event.target !== dialog) return;
          if ((dialog.id === "dlg-write-card" && writeBusy) || (dialog.id === "dlg-complete" && completeBusy)) return;
          const rect = dialog.getBoundingClientRect();
          const inside =
            rect.top <= event.clientY &&
            event.clientY <= rect.top + rect.height &&
            rect.left <= event.clientX &&
            event.clientX <= rect.left + rect.width;
          if (!inside) closeDialogSmooth(dialog, "cancel");
        });
      });
    }

    document.querySelectorAll("[data-write-band]").forEach((b) => {
      b.addEventListener("click", () => {
        if (writeBusy) return;
        writeBand = b.dataset.writeBand;
        writeProbeData = null;
        renderWriteBandUI();
        renderWriteProbeCard();
      });
    });
    document.querySelectorAll("[data-write-mode]").forEach((b) => {
      b.addEventListener("click", () => {
        if (writeBusy) return;
        writeMode = b.dataset.writeMode;
        renderWriteModeUI();
      });
    });
    document.getElementById("btn-write-probe")?.addEventListener("click", () => { probeWritableTarget(); });
    document.getElementById("btn-write-run")?.addEventListener("click", () => { runWriteCard(); });
    document.getElementById("btn-write-goto-complete")?.addEventListener("click", () => {
      if (writeBusy || completeBusy || writeSlotIdx === null) return;
      const slotObj = state.slots[writeSlotIdx];
      const actionMode = writeReadinessMode;
      const dlg = document.getElementById("dlg-write-card");
      if (dlg?.open) closeDialogSmooth(dlg, "cancel");
      if (slotObj) openCompleteDialog(slotObj, { mode: "card", readDataPrompt: actionMode === "read-data" });
    });

    document.querySelectorAll("[data-complete-mode]").forEach((b) => {
      b.addEventListener("click", () => {
        if (completeBusy) return;
        completeMode = b.dataset.completeMode;
        resetCompleteOutcomeUI();
        setCompleteModeUI();
      });
    });
    document.querySelectorAll("[data-complete-dict]").forEach((b) => {
      b.addEventListener("click", () => {
        if (completeBusy) return;
        completeDictTier = b.dataset.completeDict;
        renderCompleteDictUI();
      });
    });
    const dicFileEl = document.getElementById("complete-dic-file");
    document.getElementById("btn-complete-dic-pick")?.addEventListener("click", () => {
      if (completeBusy || !dicFileEl) return;
      dicFileEl.value = "";
      dicFileEl.click();
    });
    dicFileEl?.addEventListener("change", () => {
      const file = dicFileEl.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const txt = String(reader.result || "");
        const cnt = countValidDicKeys(txt);
        if (cnt > 0) {
          completeCustomDicText = txt;
          completeCustomDicCount = cnt;
          completeCustomDicError = "";
        } else {
          completeCustomDicText = "";
          completeCustomDicCount = 0;
          completeCustomDicError = t("complete.dicEmpty");
        }
        renderCompleteDictUI();
      };
      reader.onerror = () => {
        completeCustomDicText = "";
        completeCustomDicCount = 0;
        completeCustomDicError = t("complete.dicReadFail");
        renderCompleteDictUI();
      };
      reader.readAsText(file);
    });
    document.getElementById("btn-complete-dic-clear")?.addEventListener("click", () => {
      if (completeBusy) return;
      completeCustomDicText = "";
      completeCustomDicCount = 0;
      completeCustomDicError = "";
      if (dicFileEl) dicFileEl.value = "";
      renderCompleteDictUI();
    });
    document.getElementById("btn-complete-run")?.addEventListener("click", () => { runComplete(); });
  }

  async function refreshAll() {
    if (window.ChameleonAuth?.isLocked()) return;
    // Sequential on purpose: parallel status+slots queries race each other for the serial lock.
    const slotsData = await fetchSlotsFresh();
    const status = await api("/api/status");
    state.status = status;
    state.slots = slotsData.slots || [];
    state.activeSlot = slotsData.active_slot ?? 0;
    if (slotsData.busy) {
      state.lastFingerprint = null;
    } else {
      state.lastFingerprint = status.slots_fingerprint || null;
    }
    renderConnection();
    renderRail();
    renderStage();
  }

  async function fetchSlotsFresh() {
    let data = await api("/api/slots");
    for (let i = 0; i < 10 && data.busy; i++) {
      await new Promise((r) => setTimeout(r, 350));
      data = await api("/api/slots");
    }
    return data;
  }

  const SETTINGS_TABS = ["general", "security", "hardware"];

  function setSettingsTab(tab, focusTab = false) {
    const nextTab = SETTINGS_TABS.includes(tab) ? tab : "general";
    state.settingsTab = nextTab;
    SETTINGS_TABS.forEach((name) => {
      const active = name === nextTab;
      const btn = document.getElementById(`set-tab-${name}`);
      const panel = document.getElementById(`set-panel-${name}`);
      if (btn) {
        btn.setAttribute("aria-selected", String(active));
        btn.setAttribute("tabindex", active ? "0" : "-1");
        if (active && focusTab) btn.focus();
      }
      if (panel) panel.hidden = !active;
    });
  }

  function openSettingsDialog(defaultTab = "general") {
    setSettingsTab(defaultTab, false);
    syncAutoRecoverCheckboxes();
    const fwDetails = document.getElementById("set-fw-details");
    if (fwDetails) fwDetails.open = false;
    loadFirmwareList();
    loadPollingConfig();
    window.ChameleonAuth?.refreshStatus();
    document.getElementById("dlg-settings").showModal();
  }

  function loadAutoRecoverPref() {
    try {
      const v = window.localStorage.getItem(AUTORECOVER_KEY);
      if (v === "0" || v === "false") return false;
      if (v === "1" || v === "true") return true;
    } catch (_) {}
    return true;
  }

  function saveAutoRecoverPref(enabled) {
    try {
      window.localStorage.setItem(AUTORECOVER_KEY, enabled ? "1" : "0");
    } catch (_) {}
  }

  function syncAutoRecoverCheckboxes() {
    ["set-autorecover-enable", "m-autorecover-enable"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.checked = Boolean(state.autoRecoverEnabled);
    });
  }

  function setAutoRecoverEnabled(enabled, announce = true) {
    state.autoRecoverEnabled = Boolean(enabled);
    saveAutoRecoverPref(state.autoRecoverEnabled);
    syncAutoRecoverCheckboxes();
    if (announce) {
      showToast(t(state.autoRecoverEnabled ? "autoRecover.enabledToast" : "autoRecover.disabledToast"));
    }
    if (state.autoRecoverEnabled && state.status?.connected) {
      state.autoRecoverLastWatermark = "";
      maybeTriggerAutoRecover(state.status, { reconnected: false });
    }
  }

  function loadAutoSensePref() {
    try {
      const v = window.localStorage.getItem(AUTOSENSE_KEY);
      if (v === "0" || v === "false") return false;
      if (v === "1" || v === "true") return true;
    } catch (_) {}
    return true;
  }

  function saveAutoSensePref(enabled) {
    try {
      window.localStorage.setItem(AUTOSENSE_KEY, enabled ? "1" : "0");
    } catch (_) {}
  }

  function renderAutoSensePills() {
    const on = Boolean(state.autoSenseEnabled);
    const label = t(on ? "sense.on" : "sense.off");
    const tip = t(on ? "sense.titleOn" : "sense.titleOff");
    ["btn-auto-sense", "m-btn-auto-sense"].forEach((id) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-pressed", String(on));
      btn.title = tip;
      btn.setAttribute("aria-label", tip);
      const lbl = btn.querySelector(".sense-label");
      if (lbl) lbl.textContent = label;
    });
  }

  function cleanNick(rawNick, slotIdx) {
    const cleaned = String(rawNick || "").replace(/[~?]$/, "").trim();
    if (cleaned) return cleaned;
    if (typeof slotIdx === "number") {
      return t("slot.defaultName", { slot: String(slotIdx + 1).padStart(2, "0") });
    }
    return "";
  }

  function cardKeyOf(card) {
    if (!card || !card.found) return "";
    return `${card.freq || "HF"}:${card.uid_hex || ""}`;
  }

  function flashAntennaDetected() {
    window.ChameleonHW3D?.flashAntenna();
    const zone = document.querySelector(".unit-antenna-zone");
    if (!zone || prefersReducedMotion()) return;
    zone.classList.add("detected");
    if (zone._detTimer) window.clearTimeout(zone._detTimer);
    zone._detTimer = window.setTimeout(() => {
      zone.classList.remove("detected");
      zone._detTimer = 0;
    }, 900);
  }

  function renderDetectBanner() {
    const card = state.autoSenseEnabled ? state.detectedCard : null;
    const key = cardKeyOf(card);
    const show = Boolean(card && card.found && key && key !== state.dismissedCardKey);
    const containers = [
      document.getElementById("card-detect-banner"),
      document.getElementById("m-card-detect-banner"),
    ].filter(Boolean);

    if (!show) {
      state.lastRenderedDetectSig = "";
      containers.forEach((el) => {
        el.hidden = true;
        el.innerHTML = "";
        el.className = "detect-banner";
      });
      return;
    }

    const dup = card.duplicate;
    const isDeviceDup = Boolean(dup && dup.source === "device" && typeof dup.slot === "number");
    const isHistoryDup = Boolean(dup && dup.source === "history");
    const hasSuggested = typeof card.suggested_slot === "number";
    const cardTypeLabel = localizeScanCardType(card.card_type);
    const metaVars = { uid: card.uid_hex || "--", freq: card.freq || "HF" };
    const lang = window.ChameleonI18n?.getLocale() || "zh-CN";
    const chipLabel = card.chip
      ? (lang === "en" ? (card.chip.label_en || card.chip.label_zh) : (card.chip.label_zh || card.chip.label_en))
      : "";
    const sig = `${key}|${isDeviceDup ? dup.slot : ""}|${dup?.nick || ""}|${hasSuggested ? card.suggested_slot : ""}|${card.chip?.chip_id || ""}|${lang}`;
    if (sig === state.lastRenderedDetectSig && containers.every((el) => !el.hidden)) {
      return;
    }
    state.lastRenderedDetectSig = sig;

    let stateCls = "";
    let titleHtml = "";
    let metaHtml = "";
    const chipSuffix = chipLabel ? ` · ${chipLabel}` : "";
    if (isDeviceDup) {
      stateCls = "is-saved";
      const dupSlotStr = String(dup.slot + 1).padStart(2, "0");
      const dupNickClean = cleanNick(dup.nick, dup.slot);
      const slotObj = state.slots[dup.slot];
      const isPending = /[~?]$/.test(dup.nick || "") || Boolean(slotObj && pendingSuffix(slotObj));
      titleHtml = esc(t("detect.savedTitle", { nick: dupNickClean, slot: dupSlotStr }));
      metaHtml = esc(t(isPending ? "detect.metaSavedPending" : "detect.metaSaved", metaVars) + chipSuffix);
    } else if (isHistoryDup && cleanNick(dup.nick)) {
      stateCls = "is-history";
      titleHtml = esc(t("detect.historyTitle", { nick: cleanNick(dup.nick) }));
      metaHtml = esc(t("detect.metaHistory", metaVars) + chipSuffix);
    } else {
      titleHtml = esc(t("detect.newTitle", { type: cardTypeLabel }));
      metaHtml = esc(t("detect.metaNew", metaVars) + chipSuffix);
    }

    const sugStr = hasSuggested ? String(card.suggested_slot + 1).padStart(2, "0") : "";
    const dupSlotStr = isDeviceDup ? String(dup.slot + 1).padStart(2, "0") : "";

    let actionsHtml = "";
    if (isDeviceDup) {
      actionsHtml += `<button type="button" class="btn btn-sm btn-primary" data-detect-view="${dup.slot}">${esc(t("detect.viewSlot", { slot: dupSlotStr }))}</button>`;
      if (hasSuggested) {
        actionsHtml += `<button type="button" class="btn btn-sm" data-detect-save="${card.suggested_slot}">${esc(t("detect.saveCopy"))}</button>`;
      }
    } else if (hasSuggested) {
      const saveKey = isHistoryDup ? "detect.restoreToSlot" : "detect.saveToSlot";
      actionsHtml += `<button type="button" class="btn btn-sm btn-primary" data-detect-save="${card.suggested_slot}">${esc(t(saveKey, { slot: sugStr }))}</button>`;
    } else {
      actionsHtml += `<span class="bay-meta mono">${esc(t("detect.slotsFull"))}</span>`;
    }

    const closeSvg = `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>`;
    const html = `
      <div class="detect-main">
        <div class="detect-title-row">
          <span class="detect-badge-dot" aria-hidden="true"></span>
          <span class="detect-title">${titleHtml}</span>
        </div>
        <div class="detect-meta mono">${metaHtml}</div>
      </div>
      <div class="detect-actions">
        ${actionsHtml}
        <button type="button" class="icon-btn detect-close" data-detect-dismiss aria-label="${esc(t("detect.dismiss"))}" title="${esc(t("detect.dismiss"))}">${closeSvg}</button>
      </div>
    `;

    containers.forEach((el) => {
      el.className = `detect-banner${stateCls ? ` ${stateCls}` : ""}`;
      el.innerHTML = html;
      el.hidden = false;

      el.querySelector("[data-detect-view]")?.addEventListener("click", (ev) => {
        jumpToDetectedSlot(Number(ev.currentTarget.dataset.detectView));
      });
      el.querySelector("[data-detect-save]")?.addEventListener("click", (ev) => {
        prefillDetectedScan(card, Number(ev.currentTarget.dataset.detectSave));
      });
      el.querySelector("[data-detect-dismiss]")?.addEventListener("click", () => {
        state.dismissedCardKey = cardKeyOf(state.detectedCard);
        renderDetectBanner();
      });
    });
  }

  function jumpToDetectedSlot(slotIdx) {
    state.dismissedCardKey = cardKeyOf(state.detectedCard);
    renderDetectBanner();
    selectSlot(slotIdx);
    if (isMobileViewport()) {
      setMobileTab("wallet");
      scrollMobileCarouselTo(slotIdx, true);
    }
  }

  function prefillDetectedScan(card, targetSlot) {
    state.dismissedCardKey = cardKeyOf(card);
    renderDetectBanner();
    const dup = card.duplicate;
    const prefillNick = dup && dup.source === "history" ? (dup.nick || "") : "";
    const dir = targetSlot === state.selectedSlot ? 0 : (targetSlot > state.selectedSlot ? 1 : -1);
    state.slotAnimDir = dir;
    state.selectedSlot = targetSlot;
    state.inlineScan = {
      scanning: false,
      found: card,
      ignoreDuplicate: true,
      nick: prefillNick,
      icon: "elevator",
      theme: "graphite",
      useFactoryKeys: true,
      manualKeysText: "",
      keysOpen: false,
      error: "",
    };
    renderRail();
    renderStage();
    if (isMobileViewport()) {
      setMobileTab("scan");
    }
    if (!isMobileViewport()) {
      window.setTimeout(() => document.getElementById("inline-nick")?.focus(), 40);
    }
  }

  function toggleAutoSense() {
    state.autoSenseEnabled = !state.autoSenseEnabled;
    saveAutoSensePref(state.autoSenseEnabled);
    if (!state.autoSenseEnabled) {
      state.detectedCard = null;
      state.dismissedCardKey = "";
      state.lastRenderedDetectSig = "";
    }
    renderAutoSensePills();
    renderDetectBanner();
    if (state.autoSenseEnabled) {
      scheduleNextProbe(120);
    }
  }

  function canRunProbe() {
    const busyWithScan = Boolean(state.inlineScan && (state.inlineScan.scanning || state.inlineScan.found));
    const onMobileDeviceTab = isMobileViewport() && state.mobileTab === "device";
    return (
      state.autoSenseEnabled &&
      Boolean(state.status?.connected) &&
      !completeBusy &&
      !writeBusy &&
      !state.autoRecoverBusy &&
      !state.probeInFlight &&
      !onMobileDeviceTab &&
      !window.ChameleonAuth?.isLocked() &&
      !document.hidden &&
      !document.querySelector("dialog[open]") &&
      !busyWithScan
    );
  }

  function jumpToRecoveredSlot(slotIdx) {
    if (state.autoRecoverData?.run_id) {
      state.autoRecoverDismissedRunId = state.autoRecoverData.run_id;
      renderAutoRecoverBanner();
    }
    selectSlot(slotIdx);
    if (isMobileViewport()) {
      setMobileTab("wallet");
      scrollMobileCarouselTo(slotIdx, true);
    }
  }

  function openCompleteFromAutoRecover(slotIdx, opts = {}) {
    if (state.autoRecoverData?.run_id) {
      state.autoRecoverDismissedRunId = state.autoRecoverData.run_id;
      renderAutoRecoverBanner();
    }
    selectSlot(slotIdx);
    const slotObj = state.slots[slotIdx];
    if (slotObj) openCompleteDialog(slotObj, opts);
  }

  function renderAutoRecoverBanner() {
    const containers = [
      document.getElementById("auto-recover-banner"),
      document.getElementById("m-auto-recover-banner"),
    ].filter(Boolean);
    if (!containers.length) return;

    const data = state.autoRecoverData;
    const hasResult = Boolean(
      data &&
      data.status === "recovered" &&
      Array.isArray(data.updated_slots) &&
      data.updated_slots.length > 0 &&
      data.run_id !== state.autoRecoverDismissedRunId
    );

    if (!state.autoRecoverBusy && !hasResult) {
      state.autoRecoverLastSig = "";
      containers.forEach((el) => {
        el.hidden = true;
        el.innerHTML = "";
        el.className = "detect-banner recover-banner";
      });
      return;
    }

    const lang = window.ChameleonI18n?.getLocale() || "zh-CN";
    const closeSvg = `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>`;

    if (state.autoRecoverBusy) {
      const sig = `running|${state.autoRecoverPhase || ""}|${lang}`;
      if (sig === state.autoRecoverLastSig && containers.every((el) => !el.hidden)) return;
      state.autoRecoverLastSig = sig;
      const html = `
        <div class="detect-main">
          <div class="detect-title-row">
            <span class="detect-badge-dot" aria-hidden="true"></span>
            <span class="detect-title">${esc(t("autoRecover.runningTitle"))}</span>
          </div>
          <div class="detect-meta mono">${esc(state.autoRecoverPhase || t("autoRecover.runningMeta"))}</div>
        </div>
      `;
      containers.forEach((el) => {
        el.className = "detect-banner recover-banner is-running";
        el.innerHTML = html;
        el.hidden = false;
      });
      return;
    }

    const updated = data.updated_slots;
    const first = updated[0];
    const sig = `done|${data.run_id}|${updated.map((u) => `${u.slot}:${u.keys_found}:${u.sectors_open}:${u.complete}`).join(",")}|${lang}`;
    if (sig === state.autoRecoverLastSig && containers.every((el) => !el.hidden)) return;
    state.autoRecoverLastSig = sig;

    let titleText = "";
    let metaText = "";
    if (updated.length === 1) {
      const slotStr = String(first.slot + 1).padStart(2, "0");
      titleText = t("autoRecover.doneTitle", {
        keys: first.keys_found,
        slot: slotStr,
        nick: cleanNick(first.nick, first.slot),
      });
      metaText = t(first.complete ? "autoRecover.doneMeta" : "autoRecover.donePartialMeta", {
        open: first.sectors_open,
        total: first.sectors_total,
      });
    } else {
      const totalKeys = updated.reduce((acc, item) => acc + (Number(item.keys_found) || 0), 0);
      titleText = t("autoRecover.doneMultiTitle", {
        slots: updated.length,
        keys: totalKeys,
      });
      metaText = data.message || "";
    }

    const primarySlotStr = String(first.slot + 1).padStart(2, "0");
    let actionsHtml = `<button type="button" class="btn btn-sm btn-primary" data-recover-view="${first.slot}">${esc(t("autoRecover.viewSlot", { slot: primarySlotStr }))}</button>`;
    if (updated.length === 1) {
      actionsHtml += `<button type="button" class="btn btn-sm" data-recover-read="${first.slot}">${esc(t("autoRecover.readCardBtn"))}</button>`;
      if (!first.complete) {
        actionsHtml += `<button type="button" class="btn btn-sm" data-recover-complete="${first.slot}">${esc(t("autoRecover.continueSlot"))}</button>`;
      }
    }

    const html = `
      <div class="detect-main">
        <div class="detect-title-row">
          <span class="detect-badge-dot" aria-hidden="true"></span>
          <span class="detect-title">${esc(titleText)}</span>
        </div>
        <div class="detect-meta mono">${esc(metaText)}</div>
      </div>
      <div class="detect-actions">
        ${actionsHtml}
        <button type="button" class="icon-btn detect-close" data-recover-dismiss aria-label="${esc(t("autoRecover.dismiss"))}" title="${esc(t("autoRecover.dismiss"))}">${closeSvg}</button>
      </div>
    `;

    containers.forEach((el) => {
      el.className = "detect-banner recover-banner is-recovered";
      el.innerHTML = html;
      el.hidden = false;
      el.querySelector("[data-recover-view]")?.addEventListener("click", (ev) => {
        jumpToRecoveredSlot(Number(ev.currentTarget.dataset.recoverView));
      });
      el.querySelector("[data-recover-read]")?.addEventListener("click", (ev) => {
        openCompleteFromAutoRecover(Number(ev.currentTarget.dataset.recoverRead), { mode: "card", readDataPrompt: true });
      });
      el.querySelector("[data-recover-complete]")?.addEventListener("click", (ev) => {
        openCompleteFromAutoRecover(Number(ev.currentTarget.dataset.recoverComplete));
      });
      el.querySelector("[data-recover-dismiss]")?.addEventListener("click", () => {
        state.autoRecoverDismissedRunId = data.run_id;
        renderAutoRecoverBanner();
      });
    });
  }

  function scheduleAutoRecoverPoll(delayMs = 700) {
    if (state.autoRecoverPollTimer) {
      window.clearTimeout(state.autoRecoverPollTimer);
      state.autoRecoverPollTimer = null;
    }
    state.autoRecoverPollTimer = window.setTimeout(async () => {
      try {
        const st = await api("/api/auto-recover/status");
        if (st && st.running) {
          state.autoRecoverBusy = true;
          state.autoRecoverPhase = st.phase || "";
          renderAutoRecoverBanner();
          scheduleAutoRecoverPoll(700);
          return;
        }
        state.autoRecoverBusy = false;
        state.autoRecoverPhase = "";
        if (st && st.status === "recovered" && Array.isArray(st.updated_slots) && st.updated_slots.length > 0) {
          state.autoRecoverData = st;
          await refreshAll();
          renderAutoRecoverBanner();
          showToast(t("autoRecover.toastDone", { msg: st.message || "" }));
        } else {
          renderAutoRecoverBanner();
        }
      } catch (_) {
        state.autoRecoverBusy = false;
        state.autoRecoverPhase = "";
        renderAutoRecoverBanner();
      }
    }, delayMs);
  }

  async function startBackgroundAutoRecover() {
    if (state.autoRecoverBusy || completeBusy) return;
    try {
      const res = await api("/api/auto-recover-logs", {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (res && (res.started || res.state?.running)) {
        state.autoRecoverBusy = true;
        state.autoRecoverPhase = res.state?.phase || "";
        renderAutoRecoverBanner();
        scheduleAutoRecoverPoll(500);
      }
    } catch (_) {}
  }

  function maybeTriggerAutoRecover(status, { reconnected = false } = {}) {
    if (!status || !status.connected || status.demo_mode) {
      state.autoRecoverLastWatermark = "";
      return;
    }
    if (
      !state.autoRecoverEnabled ||
      status.busy ||
      completeBusy ||
      state.autoRecoverBusy ||
      window.ChameleonAuth?.isLocked() ||
      state.inlineScan
    ) {
      return;
    }
    const logCount = Number(status.detection_log_count || 0);
    if (logCount < 1) return;
    const watermark = `${status.port || "usb"}:${logCount}:${status.slots_fingerprint || ""}`;
    if (!reconnected && watermark === state.autoRecoverLastWatermark) {
      return;
    }
    state.autoRecoverLastWatermark = watermark;
    startBackgroundAutoRecover();
  }

  async function runProbeOnce() {
    if (!canRunProbe()) return;
    state.probeInFlight = true;
    const trackingLf = Boolean(state.detectedCard?.freq?.includes("LF"));
    const includeLf = trackingLf || state.probeTickCount % 3 === 0;
    state.probeTickCount += 1;
    try {
      const res = await api("/api/read/probe", {
        method: "POST",
        body: JSON.stringify({ include_lf: includeLf }),
      });
      if (res.busy) return;
      if (res.found) {
        const nextKey = cardKeyOf(res);
        const prevKey = cardKeyOf(state.detectedCard);
        state.missedProbeCount = 0;
        state.detectedCard = res;
        if (nextKey !== prevKey) {
          state.dismissedCardKey = "";
          state.lastRenderedDetectSig = "";
          flashAntennaDetected();
          const sr = document.getElementById("sr-live");
          if (sr) sr.textContent = res.duplicate?.source === "device"
            ? t("detect.savedTitle", {
                nick: cleanNick(res.duplicate.nick, res.duplicate.slot),
                slot: String((res.duplicate.slot ?? 0) + 1).padStart(2, "0"),
              })
            : t("detect.newTitle", { type: localizeScanCardType(res.card_type) });
        }
        renderDetectBanner();
      } else {
        if (trackingLf && !includeLf) return;
        state.missedProbeCount += 1;
        if (state.missedProbeCount >= 1 && state.detectedCard) {
          state.detectedCard = null;
          state.dismissedCardKey = "";
          state.lastRenderedDetectSig = "";
          renderDetectBanner();
        }
      }
    } catch (_) {
    } finally {
      state.probeInFlight = false;
    }
  }

  function scheduleNextProbe(delayMs) {
    if (state.probeTimer) {
      window.clearTimeout(state.probeTimer);
      state.probeTimer = null;
    }
    const isBle = state.status?.transport === "ble";
    const defaultDelay = isBle ? (state.detectedCard ? 2500 : 3500) : (state.detectedCard ? 450 : 750);
    const nextDelay = typeof delayMs === "number" ? delayMs : defaultDelay;
    state.probeTimer = window.setTimeout(async () => {
      await runProbeOnce();
      scheduleNextProbe();
    }, nextDelay);
  }

  function bindEvents() {
    document.getElementById("btn-hw-guide")?.addEventListener("click", toggleHwGuide);
    document.querySelectorAll("[data-open-tarnfw]").forEach((btn) => {
      btn.addEventListener("click", () => openTarnfwDialog());
    });
    document.getElementById("btn-hw-guide-close")?.addEventListener("click", () => closeHwGuide());
    document.getElementById("hw-guide-card")?.addEventListener("click", (ev) => {
      const edBtn = ev.target.closest("[data-guide-edition]");
      if (edBtn) {
        const nextEd = edBtn.dataset.guideEdition;
        if (nextEd === "ultra-v4" || nextEd === "ultra-stock" || nextEd === "lite") {
          state.hwGuideEdition = nextEd;
          state.hwGuideEditionManual = true;
          renderHwGuide({ animate: true });
          applyGuideEditionPreview();
        }
        return;
      }
      const tabBtn = ev.target.closest("[data-guide-part]");
      if (tabBtn) {
        const nextPart = tabBtn.dataset.guidePart;
        if (GUIDE_PARTS.includes(nextPart)) {
          state.hwGuideTab = nextPart;
          renderHwGuide({ animate: true });
          window.ChameleonHW3D?.focusPart?.(nextPart);
        }
        return;
      }
      const pulseBtn = ev.target.closest("#btn-guide-pulse");
      if (pulseBtn) {
        const which = pulseBtn.dataset.pulsePart === "btnB" ? "btnB" : "btnA";
        window.ChameleonHW3D?.pulseButton?.(which);
        pulseBtn.classList.add("is-pulsing");
        if (pulseBtn._pulseTimer) window.clearTimeout(pulseBtn._pulseTimer);
        pulseBtn._pulseTimer = window.setTimeout(() => {
          pulseBtn.classList.remove("is-pulsing");
          pulseBtn._pulseTimer = 0;
        }, 200);
      }
    });
    document.getElementById("hw-guide-tabs")?.addEventListener("keydown", (ev) => {
      const idx = GUIDE_PARTS.indexOf(state.hwGuideTab);
      if (idx < 0) return;
      let nextIdx = -1;
      if (ev.key === "ArrowRight") nextIdx = (idx + 1) % GUIDE_PARTS.length;
      else if (ev.key === "ArrowLeft") nextIdx = (idx - 1 + GUIDE_PARTS.length) % GUIDE_PARTS.length;
      if (nextIdx >= 0) {
        ev.preventDefault();
        ev.stopPropagation();
        state.hwGuideTab = GUIDE_PARTS[nextIdx];
        renderHwGuide({ animate: true });
        window.ChameleonHW3D?.focusPart?.(state.hwGuideTab);
        document.querySelector(`#hw-guide-tabs [data-guide-part="${state.hwGuideTab}"]`)?.focus();
      }
    });
    document.getElementById("btn-hw-flip")?.addEventListener("click", () => {
      window.ChameleonHW3D?.flip();
    });
    document.getElementById("btn-hw-reset")?.addEventListener("click", () => {
      window.ChameleonHW3D?.resetView();
    });
    document.getElementById("btn-auto-sense")?.addEventListener("click", toggleAutoSense);
    document.getElementById("m-btn-auto-sense")?.addEventListener("click", toggleAutoSense);
    document.getElementById("set-autorecover-enable")?.addEventListener("change", (ev) => {
      setAutoRecoverEnabled(Boolean(ev.currentTarget.checked), true);
    });
    document.getElementById("m-autorecover-enable")?.addEventListener("change", (ev) => {
      setAutoRecoverEnabled(Boolean(ev.currentTarget.checked), true);
    });
    document.getElementById("conn-pill").addEventListener("click", () => {
      if (window.ChameleonWebBridge?.isWebMode?.()) {
        openWebConnectDialog();
        return;
      }
      if (state.status && state.status.connected) {
        openSettingsDialog("hardware");
      } else {
        document.getElementById("dlg-usb-help").showModal();
      }
    });

    document.getElementById("btn-settings").addEventListener("click", () => {
      openSettingsDialog("general");
    });

    document.querySelectorAll("[data-settings-tab]").forEach((btn) => {
      btn.addEventListener("click", () => setSettingsTab(btn.dataset.settingsTab, false));
    });
    document.querySelector(".settings-tablist")?.addEventListener("keydown", (ev) => {
      const idx = SETTINGS_TABS.indexOf(state.settingsTab);
      if (idx < 0) return;
      let nextIdx = -1;
      if (ev.key === "ArrowRight") nextIdx = (idx + 1) % SETTINGS_TABS.length;
      else if (ev.key === "ArrowLeft") nextIdx = (idx - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length;
      else if (ev.key === "Home") nextIdx = 0;
      else if (ev.key === "End") nextIdx = SETTINGS_TABS.length - 1;
      if (nextIdx >= 0) {
        ev.preventDefault();
        setSettingsTab(SETTINGS_TABS[nextIdx], true);
      }
    });

    document.getElementById("btn-add-card").addEventListener("click", () => {
      const firstEmpty = state.slots.find((s) => !isFilled(s));
      if (!firstEmpty) {
        showToast(t("scan.slotsFull"));
        return;
      }
      const nextDir = firstEmpty.slot > state.selectedSlot ? 1 : -1;
      state.slotAnimDir = nextDir;
      state.selectedSlot = firstEmpty.slot;
      state.inlineScan = {
        scanning: false,
        found: null,
        ignoreDuplicate: false,
        nick: "",
        icon: "elevator",
        theme: "graphite",
        useFactoryKeys: true,
        manualKeysText: "",
        keysOpen: false,
        error: "",
      };
      renderRail();
      renderStage();
      const shell = document.getElementById("empty-card-shell");
      const scanBtn = document.getElementById("btn-inline-scan");
      if (shell) {
        shell.classList.add("pulse-once");
        window.setTimeout(() => shell.classList.remove("pulse-once"), 700);
      }
      if (scanBtn) scanBtn.focus();
    });

    document.getElementById("btn-polling-save")?.addEventListener("click", () => { savePollingConfig(); });
    document.getElementById("btn-export-backup").addEventListener("click", async () => {
      try {
        const res = await api("/api/backup/export", { method: "POST", body: "{}" });
        showToast(t("settings.exportOk", { file: res.filename }));
      } catch (err) {
        showToast(t("settings.exportFail", { err: err.message }));
      }
    });

    document.getElementById("btn-force-save").addEventListener("click", async () => {
      try {
        await api("/api/slots/save", { method: "POST", body: "{}" });
        showToast(t("settings.saveFlashOk"));
      } catch (err) {
        showToast(t("settings.saveFlashFail", { err: err.message }));
      }
    });

    document.querySelectorAll("[data-xray-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.xrayMode = btn.dataset.xrayMode;
        document.querySelectorAll("[data-xray-mode]").forEach((b) => b.classList.toggle("btn-primary", b === btn));
        renderXray();
      });
    });

    document.addEventListener("keydown", (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (window.ChameleonAuth?.isLocked()) return;
      if (document.querySelector("dialog[open]")) return;
      const tEl = event.target;
      if (tEl && (tEl.tagName === "INPUT" || tEl.tagName === "TEXTAREA" || tEl.tagName === "SELECT" || tEl.isContentEditable)) {
        return;
      }
      if (event.key === "Escape" && state.hwGuideOpen) {
        event.preventDefault();
        closeHwGuide();
        return;
      }
      if (event.key >= "1" && event.key <= "8") {
        event.preventDefault();
        selectSlot(Number(event.key) - 1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        pulseButtonPress("hw-prev");
        selectSlot((state.selectedSlot + 7) % 8, -1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        pulseButtonPress("hw-next");
        selectSlot((state.selectedSlot + 1) % 8, 1);
      }
    });

    bindMobileEvents();
  }

  /* =========================================================
     Mobile Pocket Wallet Controllers (<= 768px)
     ========================================================= */
  const MOBILE_TAB_ORDER = { wallet: 0, scan: 1, device: 2 };

  function setMobileTab(tab) {
    const prevTab = state.mobileTab;
    const prevIdx = MOBILE_TAB_ORDER[prevTab] ?? 0;
    const nextIdx = MOBILE_TAB_ORDER[tab] ?? 0;
    const types = tab !== prevTab ? [nextIdx >= prevIdx ? "tab-forward" : "tab-backward"] : [];

    const applyTabSwitch = () => {
      state.mobileTab = tab;
      document.querySelectorAll("[data-m-tab]").forEach((b) => {
        b.classList.toggle("active", b.dataset.mTab === tab);
      });
      document.getElementById("m-view-wallet")?.classList.toggle("active", tab === "wallet");
      document.getElementById("m-view-scan")?.classList.toggle("active", tab === "scan");
      document.getElementById("m-view-device")?.classList.toggle("active", tab === "device");

      if (tab === "scan") {
        const cur = state.slots[state.selectedSlot];
        if (!cur || isFilled(cur)) {
          const firstEmpty = state.slots.find((s) => !isFilled(s));
          if (firstEmpty) state.selectedSlot = firstEmpty.slot;
        }
        renderMobileScan();
      } else if (tab === "wallet") {
        renderMobileWallet();
      }
    };

    if (tab !== prevTab && isMobileViewport()) {
      withViewTransition(applyTabSwitch, types);
    } else {
      applyTabSwitch();
    }

    if (tab === "device") {
      syncAutoRecoverCheckboxes();
      loadFirmwareList();
      loadPollingConfig();
      window.ChameleonAuth?.refreshStatus();
    }
  }

  function renderMobileConnection() {
    const s = state.status;
    if (!s) return;
    const pill = document.getElementById("m-conn-pill");
    const txt = document.getElementById("m-conn-text");
    const batt = document.getElementById("m-conn-batt");
    const isWeb = Boolean(window.ChameleonWebBridge?.isWebMode?.());
    if (pill && txt && batt) {
      pill.classList.toggle("live", Boolean(s.connected));
      txt.textContent = s.connected
        ? (s.transport === "ble" ? "BLE" : t("conn.mobileOnline"))
        : (isWeb ? t("conn.webTapConnect") : t("conn.mobileOffline"));
      batt.textContent = s.connected ? `${s.battery_pct}%` : (isWeb ? "BLE" : t("conn.mobileGuide"));
    }

    const displayRtt = s.connected
      ? (typeof s.rtt_ms === "number" && s.rtt_ms > 0 ? s.rtt_ms : state.lastValidRtt)
      : null;

    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = v;
    };
    setVal("m-dev-model", s.model || "ChameleonUltra");
    setVal("m-dev-fw", s.git_version || s.app_version || "--");
    setVal("m-dev-batt", s.connected ? `${s.battery_pct}%` : t("conn.mobileOffline"));
    const mBattEl = document.getElementById("m-dev-batt");
    if (mBattEl) mBattEl.title = s.connected && s.battery_mv ? `${s.battery_mv} mV` : "";
    setVal("m-dev-rtt", s.connected && displayRtt !== null ? `${displayRtt} ms` : "-- ms");

    const bluefyCard = document.getElementById("m-bluefy-card");
    if (bluefyCard) bluefyCard.hidden = !isWeb && Boolean(s.connected);
    const mBleBtn = document.getElementById("btn-m-ble-connect");
    const mBleDiscBtn = document.getElementById("btn-m-ble-disconnect");
    if (mBleBtn) mBleBtn.hidden = !isWeb || Boolean(s.connected);
    if (mBleDiscBtn) mBleDiscBtn.hidden = !isWeb || !s.connected;

    const badge = document.getElementById("m-ble-env-badge");
    const copyBtn = document.getElementById("btn-copy-url");
    const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    const hasWebBle = Boolean(navigator.bluetooth);
    if (badge) {
      if (s.connected) {
        badge.textContent = t("mobile.bleUsbOnline");
        copyBtn?.classList.remove("btn-primary");
      } else if (isIOS && !hasWebBle) {
        badge.textContent = t("mobile.bleNeedBluefy");
        copyBtn?.classList.add("btn-primary");
      } else if (hasWebBle) {
        badge.textContent = t("mobile.bleReady");
        copyBtn?.classList.remove("btn-primary");
      } else {
        badge.textContent = t("mobile.bleWaiting");
      }
    }
  }

  function syncMobileCarouselCurrent(activeIdx) {
    const car = document.getElementById("m-carousel");
    if (!car) return;
    car.querySelectorAll("[data-m-slide]").forEach((el) => {
      el.classList.toggle("is-current", Number(el.dataset.mSlide) === activeIdx);
    });
  }

  function findCenteredCarouselSlot(car) {
    const center = car.scrollLeft + car.clientWidth / 2;
    let bestIdx = state.selectedSlot;
    let bestDist = Infinity;
    car.querySelectorAll("[data-m-slide]").forEach((el) => {
      const elCenter = el.offsetLeft + el.clientWidth / 2;
      const d = Math.abs(elCenter - center);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = Number(el.dataset.mSlide);
      }
    });
    return bestIdx;
  }

  function scrollMobileCarouselTo(slotIdx, smooth = false) {
    const car = document.getElementById("m-carousel");
    if (!car) return;
    const target = car.querySelector(`[data-m-slide="${slotIdx}"]`);
    if (!target) return;
    syncMobileCarouselCurrent(slotIdx);
    suppressCarouselSync = true;
    const left = target.offsetLeft - (car.clientWidth - target.clientWidth) / 2;
    car.scrollTo({ left: Math.max(0, left), behavior: smooth ? "smooth" : "auto" });
    window.setTimeout(() => { suppressCarouselSync = false; }, smooth ? 320 : 60);
  }

  function renderMobileLedBar() {
    const bar = document.getElementById("m-led-bar");
    if (!bar) return;
    const existingLeds = bar.querySelectorAll("[data-m-hw-slot]");
    if (existingLeds.length !== state.slots.length) {
      const ledsHtml = state.slots
        .map((s) => {
          const cls = [
            "unit-led-btn",
            isFilled(s) ? "filled" : "",
            s.slot === state.activeSlot ? "active" : "",
            s.slot === state.selectedSlot ? "selected" : "",
            unitLedFreqClass(s),
          ].filter(Boolean).join(" ");
          return `<button type="button" class="${cls}" data-m-hw-slot="${s.slot}" aria-label="${esc(t("hw.slotTitle", { slot: s.slot + 1 }))}">
            <span class="unit-led-lens"></span>
            <span class="unit-led-idx mono">${s.slot + 1}</span>
          </button>`;
        })
        .join("");

      bar.innerHTML = `
        <button type="button" id="m-hw-prev" class="m-mini-btn mono" aria-label="${esc(t("hw.prevShort"))}">A</button>
        <div class="m-led-row">${ledsHtml}</div>
        <button type="button" id="m-hw-next" class="m-mini-btn mono" aria-label="${esc(t("hw.nextShort"))}">B</button>
      `;

      document.getElementById("m-hw-prev")?.addEventListener("click", () => {
        if (typeof navigator.vibrate === "function") navigator.vibrate(12);
        pulseButtonPress("m-hw-prev");
        activateSlot((state.activeSlot + 7) % 8, true);
      });
      document.getElementById("m-hw-next")?.addEventListener("click", () => {
        if (typeof navigator.vibrate === "function") navigator.vibrate(12);
        pulseButtonPress("m-hw-next");
        activateSlot((state.activeSlot + 1) % 8, true);
      });
      bar.querySelectorAll("[data-m-hw-slot]").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (typeof navigator.vibrate === "function") navigator.vibrate(12);
          activateSlot(Number(btn.dataset.mHwSlot), true);
        });
      });
    } else {
      const prevBtn = document.getElementById("m-hw-prev");
      if (prevBtn) prevBtn.setAttribute("aria-label", t("hw.prevShort"));
      const nextBtn = document.getElementById("m-hw-next");
      if (nextBtn) nextBtn.setAttribute("aria-label", t("hw.nextShort"));
      state.slots.forEach((s, idx) => {
        const btn = existingLeds[idx];
        if (!btn) return;
        btn.className = [
          "unit-led-btn",
          isFilled(s) ? "filled" : "",
          s.slot === state.activeSlot ? "active" : "",
          s.slot === state.selectedSlot ? "selected" : "",
          unitLedFreqClass(s),
        ].filter(Boolean).join(" ");
        btn.setAttribute("aria-label", t("hw.slotTitle", { slot: s.slot + 1 }));
      });
    }
  }

  function renderMobileWalletActions() {
    const box = document.getElementById("m-wallet-actions");
    const counter = document.getElementById("m-wallet-counter");
    const slot = state.slots[state.selectedSlot];
    if (!box || !slot) return;

    const slotStr = String(slot.slot + 1).padStart(2, "0");
    if (counter) counter.textContent = `${slotStr} / 08`;

    if (!isFilled(slot)) {
      box.innerHTML = `
        <button type="button" id="m-btn-go-scan" class="btn btn-primary m-hero-btn">${esc(t("mobile.scanToSlot", { slot: slotStr }))}</button>
        <div class="m-quick-row">
          <button type="button" class="btn" disabled>${esc(t("mobile.editShort"))}</button>
          <button type="button" class="btn" disabled>${esc(t("mobile.sectorShort"))}</button>
          <button type="button" class="btn" disabled>${esc(t("mobile.moreShort"))}</button>
        </div>
      `;
      document.getElementById("m-btn-go-scan")?.addEventListener("click", () => {
        state.inlineScan = null;
        setMobileTab("scan");
      });
      return;
    }

    const isAct = slot.slot === state.activeSlot;
    const isMf = MIFARE_TYPES.includes(slot.hf_type);
    const pend = isMf ? pendingSuffix(slot) : null;
    const needsData = isMf && !pend && Boolean(slot.needs_data_read);

    let pendingHintHtml = "";
    if (pend) {
      pendingHintHtml = `<div class="m-pending-hint">${svgIcon("keys")}<span>${esc(t(pend === "detect" ? "mobile.pendingDetectHint" : "mobile.pendingPartialHint"))}</span></div>`;
    } else if (needsData) {
      pendingHintHtml = `<div class="m-pending-hint">${svgIcon("layers")}<span>${esc(t("mobile.needsDataHint"))}</span></div>`;
    }

    let heroHtml;
    if (!isAct) {
      heroHtml = `<button type="button" id="m-btn-activate" class="btn btn-primary m-hero-btn">${esc(t("card.activate"))}</button>`;
    } else if (pend) {
      heroHtml = `<button type="button" id="m-btn-hero-complete" class="btn btn-primary m-hero-btn">${svgIcon("keys")}<span>${esc(t("mobile.heroCompleteKeys"))}</span></button>`;
    } else if (needsData) {
      heroHtml = `<button type="button" id="m-btn-hero-readdata" class="btn btn-primary m-hero-btn">${svgIcon("layers")}<span>${esc(t("mobile.heroReadData"))}</span></button>`;
    } else {
      heroHtml = `<div class="active-pill m-hero-active">${svgIcon("check")}<span>${esc(t("card.activePillMobile"))}</span></div>`;
    }

    const canWrite = slotCanWriteCard(slot);
    let quickMidBtn;
    if (canWrite && !pend && !needsData) {
      quickMidBtn = `<button type="button" id="m-q-write" class="btn">${svgIcon("nfc")}<span>${esc(t("mobile.writeShort"))}</span></button>`;
    } else if (isMf) {
      quickMidBtn = `<button type="button" id="m-q-keys" class="btn${!isAct && pend ? " btn-pending-cta" : ""}">${svgIcon("keys")}<span>${esc(t("mobile.keysShort"))}</span></button>`;
    } else {
      quickMidBtn = `<button type="button" id="m-q-xray" class="btn">${svgIcon("layers")}<span>${esc(t("mobile.sectorShort"))}</span></button>`;
    }

    box.innerHTML = `
      ${pendingHintHtml}
      ${heroHtml}
      <div class="m-quick-row">
        <button type="button" id="m-q-edit" class="btn">${svgIcon("edit")}<span>${esc(t("mobile.editShort"))}</span></button>
        ${quickMidBtn}
        <button type="button" id="m-q-more" class="btn">${esc(t("mobile.moreShort"))}</button>
      </div>
    `;

    document.getElementById("m-btn-activate")?.addEventListener("click", () => {
      if (typeof navigator.vibrate === "function") navigator.vibrate(15);
      activateSlot(slot.slot, false);
    });
    document.getElementById("m-btn-hero-complete")?.addEventListener("click", () => openCompleteDialog(slot));
    document.getElementById("m-btn-hero-readdata")?.addEventListener("click", () => openCompleteDialog(slot, { mode: "card", readDataPrompt: true }));
    document.getElementById("m-q-edit")?.addEventListener("click", () => openEditDialog(slot));
    document.getElementById("m-q-write")?.addEventListener("click", () => openWriteCardDialog(slot));
    document.getElementById("m-q-keys")?.addEventListener("click", () => openCompleteDialog(slot));
    document.getElementById("m-q-xray")?.addEventListener("click", () => openXrayDialog(slot));
    document.getElementById("m-q-more")?.addEventListener("click", () => openMobileMoreSheet(slot));
  }

  function openMobileMoreSheet(slot) {
    const sub = document.getElementById("dlg-m-more-sub");
    if (sub) sub.textContent = `SLOT ${String(slot.slot + 1).padStart(2, "0")} · ${cardTitle(slot)}`;
    const writeBtn = document.getElementById("m-act-write-card");
    if (writeBtn) writeBtn.style.display = slotCanWriteCard(slot) ? "" : "none";
    const completeBtn = document.getElementById("m-act-complete");
    if (completeBtn) completeBtn.style.display = MIFARE_TYPES.includes(slot.hf_type) ? "" : "none";
    document.getElementById("dlg-m-more")?.showModal();
  }

  function renderMobileWallet() {
    const car = document.getElementById("m-carousel");
    if (!car || !state.slots.length) return;

    car.innerHTML = state.slots
      .map((s) => {
        const slotStr = String(s.slot + 1).padStart(2, "0");
        const curCls = s.slot === state.selectedSlot ? " is-current" : "";
        if (!isFilled(s)) {
          return `<div class="m-slide${curCls}" data-m-slide="${s.slot}">
            <div class="empty-card-shell">
              <span class="empty-slot-badge mono">SLOT ${slotStr}</span>
              <div class="nfc-beacon">${svgIcon("nfc")}</div>
              <h2 class="empty-title">${esc(t("mobile.emptySlotTitle", { slot: slotStr }))}</h2>
              <p class="empty-sub">${esc(t("mobile.emptySlotSub"))}</p>
            </div>
          </div>`;
        }
        const isAct = s.slot === state.activeSlot;
        const finish = s.theme || "graphite";
        const icon = s.icon || "card";
        return `<div class="m-slide${curCls}" data-m-slide="${s.slot}">
          <div class="cr80-card finish-${esc(finish)}">
            ${svgIcon("nfc", "cr80-watermark")}
            <div class="cr80-top">
              <div class="cr80-id">${svgIcon(icon)}<span class="mono">SLOT ${slotStr}</span></div>
              <div class="cr80-status-row">
                ${pendingSuffix(s) ? `<button type="button" class="cr80-status pending cr80-status-btn" data-m-open-complete="${s.slot}"><span class="cr80-status-dot"></span><span>${esc(t("card.pending"))}</span></button>` : ""}
                ${isAct ? `<span class="cr80-status"><span class="cr80-status-dot"></span><span>${esc(t("card.active"))}</span></span>` : ""}
              </div>
            </div>
            <div class="cr80-mid"><div class="cr80-chip" aria-hidden="true">${svgIcon("chip")}</div></div>
            <div class="cr80-bottom">
              <h2 class="cr80-title">${esc(cardTitle(s))}</h2>
              <span class="cr80-type">${esc(localizeSlotType(s))}</span>
            </div>
          </div>
        </div>`;
      })
      .join("");

    renderMobileLedBar();
    renderMobileWalletActions();
    scrollMobileCarouselTo(state.selectedSlot, false);
    car.querySelectorAll("[data-m-open-complete]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const target = state.slots[Number(btn.dataset.mOpenComplete)];
        if (target) {
          state.selectedSlot = target.slot;
          openCompleteDialog(target);
        }
      });
    });
  }

  function renderMobileScan() {
    const box = document.getElementById("m-scan-stage");
    const tag = document.getElementById("m-scan-target-tag");
    const slot = state.slots[state.selectedSlot];
    if (!box || !slot) return;
    if (tag) tag.textContent = `TARGET SLOT ${String(slot.slot + 1).padStart(2, "0")}`;
    renderEmptyStage(box, slot, { mobileScanTab: true });
  }

  function renderMobile() {
    if (!isMobileViewport()) return;
    renderMobileConnection();
    renderMobileWallet();
    if (state.mobileTab === "scan") renderMobileScan();
  }

  function bindMobileEvents() {
    document.querySelectorAll("[data-m-tab]").forEach((btn) => {
      btn.addEventListener("click", () => setMobileTab(btn.dataset.mTab));
    });

    document.getElementById("m-conn-pill")?.addEventListener("click", () => {
      if (window.ChameleonWebBridge?.isWebMode?.()) {
        openWebConnectDialog();
        return;
      }
      setMobileTab("device");
    });

    document.getElementById("btn-m-usb-help")?.addEventListener("click", () => {
      document.getElementById("dlg-usb-help")?.showModal();
    });

    document.getElementById("btn-copy-url")?.addEventListener("click", async (e) => {
      try {
        await navigator.clipboard.writeText(window.location.href);
        flashCopied(e.currentTarget);
        showToast(t("mobile.urlCopied"));
      } catch (_) {
        showToast(t("mobile.urlCopyFallback"));
      }
    });

    document.getElementById("btn-m-polling-save")?.addEventListener("click", () => savePollingConfig(true));
    document.getElementById("btn-m-force-save")?.addEventListener("click", () => document.getElementById("btn-force-save")?.click());
    document.getElementById("btn-m-export-backup")?.addEventListener("click", () => document.getElementById("btn-export-backup")?.click());

    const closeMoreThen = (fn) => {
      const dlg = document.getElementById("dlg-m-more");
      if (dlg?.open) dlg.close("cancel");
      const slot = state.slots[state.selectedSlot];
      if (slot) fn(slot);
    };
    document.getElementById("m-act-edit")?.addEventListener("click", () => closeMoreThen(openEditDialog));
    document.getElementById("m-act-write-card")?.addEventListener("click", () => closeMoreThen(openWriteCardDialog));
    document.getElementById("m-act-complete")?.addEventListener("click", () => closeMoreThen(openCompleteDialog));
    document.getElementById("m-act-xray")?.addEventListener("click", () => closeMoreThen(openXrayDialog));
    document.getElementById("m-act-clear")?.addEventListener("click", () => closeMoreThen(openClearDialog));

    const car = document.getElementById("m-carousel");
    if (car) {
      car.addEventListener("scroll", () => {
        if (suppressCarouselSync) return;
        if (!carouselDepthRaf) {
          carouselDepthRaf = window.requestAnimationFrame(() => {
            carouselDepthRaf = 0;
            syncMobileCarouselCurrent(findCenteredCarouselSlot(car));
          });
        }
        window.clearTimeout(carouselScrollTimer);
        carouselScrollTimer = window.setTimeout(() => {
          const bestIdx = findCenteredCarouselSlot(car);
          syncMobileCarouselCurrent(bestIdx);
          if (bestIdx !== state.selectedSlot) {
            state.selectedSlot = bestIdx;
            if (typeof navigator.vibrate === "function") navigator.vibrate(8);
            renderMobileLedBar();
            renderMobileWalletActions();
          }
        }, 70);
      }, { passive: true });
    }

    const mq = window.matchMedia("(max-width: 768px)");
    mq.addEventListener("change", () => {
      renderRail();
      renderStage();
      renderMobile();
    });
  }

  function renderTarnfwDialogStatus() {
    const strip = document.getElementById("tarnfw-live-badge");
    if (!strip) return;
    const st = state.status;
    const ver = String(st?.git_version || st?.app_version || "").trim();
    const live = Boolean(st?.connected && !st?.demo_mode);
    const isTarnfw = live && /-(ux|tarn)/i.test(ver);
    strip.classList.toggle("active", isTarnfw);
    if (isTarnfw) {
      strip.textContent = t("tarnfw.liveRunning", { ver });
    } else if (live && ver) {
      strip.textContent = t("tarnfw.liveOther", { ver });
    } else {
      strip.textContent = t("tarnfw.liveOffline");
    }
  }

  function openTarnfwDialog() {
    const settingsDlg = document.getElementById("dlg-settings");
    if (settingsDlg?.open) settingsDlg.close("cancel");
    renderTarnfwDialogStatus();
    const dlg = document.getElementById("dlg-tarnfw");
    if (dlg && !dlg.open) dlg.showModal();
  }

  function rerenderDynamicUI() {
    renderConnection();
    renderRail();
    renderStage();
    renderFirmwareList();
    renderTarnfwDialogStatus();
    syncAutoRecoverCheckboxes();
    renderAutoSensePills();
    renderAutoRecoverBanner();
    renderDetectBanner();
    syncHw3dControls();
    if (state.hwGuideOpen) renderHwGuide();
    if (document.getElementById("dlg-xray")?.open) renderXray();
    if (document.getElementById("dlg-complete")?.open && !completeBusy) {
      setCompleteModeUI();
      if (completeSlotIdx !== null && state.lastCompleteBySlot[completeSlotIdx]) {
        const last = state.lastCompleteBySlot[completeSlotIdx];
        renderCompleteStepper(completeMode, -1, last);
        renderCompleteOutcome(last, completeSlotIdx);
      }
    }
    if (document.getElementById("dlg-edit")?.open) {
      renderIconPicker("edit-icon-picker", state.editIcon, (ic) => { state.editIcon = ic; });
      renderFinishPicker("edit-theme-picker", state.editTheme, (th) => { state.editTheme = th; });
    }
    if (document.getElementById("dlg-complete")?.open) {
      renderCompleteDictUI();
      if (!completeBusy) setCompleteModeUI();
    }
    if (document.getElementById("dlg-write-card")?.open) {
      const slot = writeSlotIdx !== null ? state.slots[writeSlotIdx] : null;
      if (slot) {
        document.getElementById("dlg-write-sub").textContent = t("writeCard.sub", {
          slot: String(slot.slot + 1).padStart(2, "0"),
          title: cardTitle(slot),
        });
      }
      renderWriteBandUI();
      renderWriteModeUI();
      renderWriteProbeCard();
    }
  }

  function renderWebConnectDialog() {
    const bridge = window.ChameleonWebBridge;
    const tr = bridge?.getTransport?.();
    const caps = tr?.detectCapabilities?.() || { isIos: false, hasBle: false, hasSerial: false };
    const connected = Boolean(tr?.isConnected?.());
    const mode = tr?.getMode?.();
    const name = tr?.getDeviceName?.() || "ChameleonUltra";

    const card = document.getElementById("web-conn-state-card");
    const titleEl = document.getElementById("web-conn-state-title");
    const descEl = document.getElementById("web-conn-state-desc");
    const badgeEl = document.getElementById("web-conn-mode-badge");
    const iosHint = document.getElementById("web-ios-safari-hint");
    const bleBtn = document.getElementById("btn-web-connect-ble");
    const usbBtn = document.getElementById("btn-web-connect-usb");
    const discBtn = document.getElementById("btn-web-disconnect");

    if (card) {
      card.className = `write-probe-card${connected ? " is-ready" : ""}`;
    }
    if (titleEl) {
      titleEl.textContent = connected
        ? t(mode === "ble" ? "webConnect.stateConnectedBle" : "webConnect.stateConnectedSerial", { name })
        : t("webConnect.stateDisconnected");
    }
    if (descEl) {
      descEl.textContent = t(connected ? "webConnect.stateConnectedDesc" : "webConnect.stateDisconnectedDesc");
    }
    if (badgeEl) {
      badgeEl.textContent = connected ? (mode === "ble" ? "BLE" : "USB") : "WEB";
    }
    if (iosHint) {
      iosHint.hidden = !(caps.isIos && !caps.hasBle);
    }
    if (bleBtn) bleBtn.disabled = !caps.hasBle;
    if (usbBtn) usbBtn.disabled = !caps.hasSerial;
    if (discBtn) discBtn.hidden = !connected;
  }

  function openWebConnectDialog() {
    const stEl = document.getElementById("web-connect-status");
    if (stEl) {
      stEl.hidden = true;
      stEl.textContent = "";
    }
    renderWebConnectDialog();
    document.getElementById("dlg-web-connect")?.showModal();
  }

  function bindWebConnectHandlers() {
    const tr = window.ChameleonWebBridge?.getTransport?.();
    if (!tr) return;
    tr.setOnDisconnect(() => {
      if (state.status?.connected) {
        showToast(t("webConnect.disconnectedToast"));
        refreshAll().catch(() => {});
        renderWebConnectDialog();
      }
    });

    const runConnect = async (kind) => {
      const stEl = document.getElementById("web-connect-status");
      const bleBtn = document.getElementById("btn-web-connect-ble");
      const usbBtn = document.getElementById("btn-web-connect-usb");
      if (bleBtn) bleBtn.disabled = true;
      if (usbBtn) usbBtn.disabled = true;
      if (stEl) {
        stEl.hidden = false;
        stEl.textContent = t(kind === "ble" ? "webConnect.connectingBle" : "webConnect.connectingUsb");
      }
      try {
        const res = kind === "ble" ? await tr.connectBle() : await tr.connectSerial();
        if (stEl) stEl.hidden = true;
        renderWebConnectDialog();
        showToast(t("webConnect.connectedToast", { mode: res.mode === "ble" ? "BLE" : "USB" }));
        const dlg = document.getElementById("dlg-web-connect");
        if (dlg?.open) closeDialogSmooth(dlg, "confirm");
        await refreshAll();
        maybeTriggerAutoRecover(state.status, { reconnected: true });
        scheduleNextProbe(500);
      } catch (err) {
        const msg = t("webConnect.failed", { err: err.message || String(err) });
        if (stEl) {
          stEl.hidden = false;
          stEl.textContent = msg;
        }
        showToast(msg);
      } finally {
        renderWebConnectDialog();
      }
    };

    document.getElementById("btn-web-connect-ble")?.addEventListener("click", () => runConnect("ble"));
    document.getElementById("btn-web-connect-usb")?.addEventListener("click", () => runConnect("serial"));
    document.getElementById("btn-m-ble-connect")?.addEventListener("click", () => runConnect("ble"));

    const handleDisconnect = async () => {
      await tr.disconnect();
      renderWebConnectDialog();
      await refreshAll();
      showToast(t("webConnect.disconnectedToast"));
    };
    document.getElementById("btn-web-disconnect")?.addEventListener("click", handleDisconnect);
    document.getElementById("btn-m-ble-disconnect")?.addEventListener("click", handleDisconnect);

    document.getElementById("btn-web-copy-bluefy")?.addEventListener("click", async (e) => {
      try {
        await navigator.clipboard.writeText(window.location.href);
        flashCopied(e.currentTarget);
        showToast(t("mobile.urlCopied"));
      } catch (_) {
        showToast(t("mobile.urlCopyFallback"));
      }
    });
  }

  async function init() {
    state.autoSenseEnabled = loadAutoSensePref();
    state.autoRecoverEnabled = loadAutoRecoverPref();
    await window.ChameleonWebBridge?.init();
    window.ChameleonI18n?.init();
    window.ChameleonI18n?.onChange(() => {
      rerenderDynamicUI();
      if (state.status?.demo_mode) refreshAll().catch(() => {});
      if (document.getElementById("dlg-web-connect")?.open) renderWebConnectDialog();
    });

    initDialogs();
    bindEvents();
    bindWebConnectHandlers();
    syncAutoRecoverCheckboxes();
    renderAutoSensePills();
    window.addEventListener("chameleon:hw3d-ready", () => {
      renderHardwareUnit();
    });

    let locked = false;
    if (window.ChameleonAuth) {
      const bootRes = await window.ChameleonAuth.boot({
        showToast,
        onUnlocked: async () => {
          await refreshAll();
          maybeTriggerAutoRecover(state.status, { reconnected: true });
          scheduleNextProbe(400);
        },
      });
      locked = Boolean(bootRes?.locked);
    }

    if (!locked) {
      try {
        await refreshAll();
        maybeTriggerAutoRecover(state.status, { reconnected: true });
      } catch (_) {}
    }

    scheduleNextProbe(600);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && state.autoSenseEnabled) {
        scheduleNextProbe(200);
      }
    });

    let bleStatusTick = 0;
    window.setInterval(async () => {
      if (completeBusy || writeBusy || state.autoRecoverBusy || state.probeInFlight || document.hidden) return;
      if (window.ChameleonAuth?.isLocked()) return;
      if (state.status?.transport === "ble" && (bleStatusTick++ % 2 === 1)) return;
      try {
        const prevConnected = state.status ? state.status.connected : false;
        const nextStatus = await api("/api/status");
        if (nextStatus.busy) {
          state.status = nextStatus;
          renderConnection();
          return;
        }
        const slotChanged =
          nextStatus.active_slot !== state.activeSlot ||
          (Boolean(nextStatus.slots_fingerprint) && nextStatus.slots_fingerprint !== state.lastFingerprint);
        const changed = nextStatus.connected !== prevConnected || slotChanged;
        state.status = nextStatus;
        renderConnection();
        if (changed && !state.inlineScan) {
          if (slotChanged && typeof nextStatus.active_slot === "number") {
            if (nextStatus.active_slot !== state.selectedSlot) {
              state.slotAnimDir = nextStatus.active_slot > state.selectedSlot ? 1 : -1;
            }
            state.selectedSlot = nextStatus.active_slot;
          }
          await refreshAll();
        }
        maybeTriggerAutoRecover(nextStatus, {
          reconnected: !prevConnected && Boolean(nextStatus.connected),
        });
      } catch (_) {}
    }, 3000);
  }

  init();
})();
