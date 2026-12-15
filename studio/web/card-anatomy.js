(function () {
  "use strict";

  const SCHEMA_STORAGE_KEY = "chameleon_xray_schema_v1";
  const SUPPORTED_TYPES = new Set([
    "hex",
    "ascii",
    "uint8",
    "uint16be",
    "uint16le",
    "uint32be",
    "uint32le",
    "bcd",
  ]);

  const SAMPLE_SCHEMA = {
    name: "Sample Access Card (MIFARE Classic 1K)",
    fields: [
      { label: "UID Prefix (Hex)", sector: 0, block: 0, offset: 0, length: 4, type: "hex" },
      { label: "Card Serial (uint32 BE)", sector: 1, block: 0, offset: 0, length: 4, type: "uint32be" },
      { label: "Facility Code (uint16 LE)", sector: 1, block: 0, offset: 4, length: 2, type: "uint16le" },
      { label: "Flag Byte (uint8)", sector: 1, block: 0, offset: 6, length: 1, type: "uint8" },
      { label: "Issuer Tag (ASCII)", sector: 1, block: 1, offset: 0, length: 8, type: "ascii" },
      { label: "Counter / Date (BCD)", sector: 1, block: 2, offset: 0, length: 4, type: "bcd" },
    ],
  };

  let lastSchemaError = "";

  function defaultEsc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function resolveHelpers(tOrOpts) {
    if (typeof tOrOpts === "function") {
      return { t: tOrOpts, esc: defaultEsc };
    }
    const opts = tOrOpts || {};
    const t =
      typeof opts.t === "function"
        ? opts.t
        : (key, vars) => (window.ChameleonI18n ? window.ChameleonI18n.t(key, vars) : key);
    const esc = typeof opts.esc === "function" ? opts.esc : defaultEsc;
    return { t, esc };
  }

  function isEnglish() {
    return window.ChameleonI18n?.getLocale?.() === "en";
  }

  function pickBi(obj, key, fallback = "") {
    if (!obj || typeof obj !== "object") return fallback;
    if (isEnglish()) {
      return obj[`${key}_en`] ?? obj[`${key}_zh`] ?? obj[key] ?? fallback;
    }
    return obj[`${key}_zh`] ?? obj[`${key}_en`] ?? obj[key] ?? fallback;
  }

  function copyabilityTone(copyability) {
    if (copyability === "full") return "ok";
    if (copyability === "partial_uid_only" || copyability === "emulation_uid_only") return "warn";
    if (copyability === "unsupported_crypto") return "danger";
    return "info";
  }

  function diagTone(severity) {
    if (severity === "ok") return "ok";
    if (severity === "warn" || severity === "warning") return "warn";
    if (severity === "danger" || severity === "error") return "danger";
    return "info";
  }

  function renderVerdictBanner({ slot, dump, isPending, t, esc: optEsc } = {}) {
    const { t: tr, esc } = resolveHelpers({ t, esc: optEsc });
    if (!dump || typeof dump !== "object") return "";
    const anatomy = dump.anatomy || {};
    const chip = anatomy.chip || null;
    const isLf = dump.kind === "lf";
    const hasSectors = Boolean(dump.supported && Array.isArray(dump.sectors) && dump.sectors.length > 0);
    const hasLfId = Boolean(
      isLf ||
      (slot && (slot.lf_type === 100 || slot.lf_type === 200) && slot.lf_enabled) ||
      dump.lf_type === 100 ||
      dump.lf_type === 200
    );
    const canWriteHf = Boolean(hasSectors && dump.supported);
    const canWriteLf = Boolean(hasLfId);
    const canWrite = canWriteHf || canWriteLf;

    let title = "";
    let body = "";
    let tone = "ok";
    let needsDataRead = false;

    if (isPending) {
      tone = "warn";
      title = tr("xray.verdictPendingTitle");
      body = tr("xray.verdictPendingBody");
    } else if (hasSectors) {
      const bizTotal = Math.max(0, dump.sectors.length - 1);
      const bizUsed = dump.sectors.filter(
        (s) => s.sector > 0 && Array.isArray(s.blocks) && s.blocks.some((b) => !b.is_trailer && !/^0+$/.test(b.hex || ""))
      ).length;
      needsDataRead = Boolean(slot?.needs_data_read || dump?.needs_data_read || (bizUsed === 0 && (dump?.custom_key_empty_sectors || 0) > 0));
      if (needsDataRead) {
        tone = "warn";
        title = tr("xray.verdictNeedsDataTitle");
        body = tr("xray.verdictNeedsDataBody");
      } else if (bizUsed === 0) {
        tone = "ok";
        title = tr("xray.verdictUidBlankTitle");
        body = tr("xray.verdictUidBlankBody");
      } else {
        tone = "info";
        title = tr("xray.verdictDataTitle", { used: bizUsed, total: bizTotal });
        body = tr("xray.verdictDataBody");
      }
    } else if (isLf) {
      tone = "ok";
      title = tr("xray.verdictLfTitle");
      body = tr("xray.verdictLfBody");
    } else if (!dump.supported) {
      tone = chip?.copyability === "unsupported_crypto" ? "danger" : "warn";
      title = chip ? pickBi(chip, "label", tr("xray.verdictOtherTitle")) : tr("xray.verdictOtherTitle");
      body = tr("xray.verdictOtherBody");
    }

    const badges = [];
    if (chip) {
      const chipLabel = pickBi(chip, "label", chip.family || chip.chip_id || "");
      if (chipLabel) badges.push(`<span class="anatomy-pill anatomy-pill-chip">${esc(chipLabel)}</span>`);
      if (chip.uid_size) badges.push(`<span class="anatomy-pill mono">${esc(tr("anatomy.uidSize", { bytes: chip.uid_size }))}</span>`);
      const copyTone = copyabilityTone(chip.copyability);
      const copyLabel = pickBi(chip, "copyability", tr(`anatomy.copy_${chip.copyability || "unknown"}`));
      if (copyLabel) badges.push(`<span class="anatomy-pill is-${copyTone}">${esc(copyLabel)}</span>`);
    }

    const actions = [];
    if (isPending && slot) {
      actions.push(`<button type="button" class="btn btn-sm btn-primary" data-xray-action="complete">${esc(tr("card.completeKeys"))}</button>`);
    } else if (needsDataRead && slot) {
      actions.push(`<button type="button" class="btn btn-sm btn-primary" data-xray-action="complete-read">${esc(tr("xray.actionReadData"))}</button>`);
    }
    if (canWrite && slot) {
      actions.push(`<button type="button" class="btn btn-sm ${(isPending || needsDataRead) ? "" : "btn-primary"}" data-xray-action="write">${esc(tr("xray.actionWriteCard"))}</button>`);
    }

    return `
      <div class="xray-verdict-card is-${tone}">
        <div class="xray-verdict-main">
          ${badges.length ? `<div class="anatomy-badges">${badges.join("")}</div>` : ""}
          ${title ? `<strong class="xray-verdict-title">${esc(title)}</strong>` : ""}
          ${body ? `<p class="xray-verdict-body">${esc(body)}</p>` : ""}
        </div>
        ${actions.length ? `<div class="xray-verdict-actions">${actions.join("")}</div>` : ""}
      </div>
    `;
  }

  function renderSummaryStrip(anatomy, tOrOpts) {
    const { t, esc } = resolveHelpers(tOrOpts);
    if (!anatomy || typeof anatomy !== "object") return "";
    const chip = anatomy.chip || null;
    const diags = Array.isArray(anatomy.diagnostics) ? anatomy.diagnostics : [];
    if (!chip && diags.length === 0) return "";

    let chipsHtml = "";
    if (chip) {
      const chipLabel = pickBi(chip, "label", chip.family || chip.chip_id || "");
      const uidTag = chip.uid_size ? t("anatomy.uidSize", { bytes: chip.uid_size }) : "";
      const prngTag = chip.prng ? t("anatomy.prngTag", { prng: chip.prng }) : "";
      const copyTone = copyabilityTone(chip.copyability);
      const copyLabel = pickBi(
        chip,
        "copyability",
        t(`anatomy.copy_${chip.copyability || "unknown"}`)
      );

      chipsHtml = `
        <div class="anatomy-badges">
          ${chipLabel ? `<span class="anatomy-pill anatomy-pill-chip">${esc(chipLabel)}</span>` : ""}
          ${uidTag ? `<span class="anatomy-pill mono">${esc(uidTag)}</span>` : ""}
          ${prngTag ? `<span class="anatomy-pill mono">${esc(prngTag)}</span>` : ""}
          ${copyLabel ? `<span class="anatomy-pill is-${copyTone}">${esc(copyLabel)}</span>` : ""}
        </div>
      `;
    }

    const diagsHtml = diags.length
      ? `<div class="anatomy-diag-list">${diags
          .map((d) => {
            const tone = diagTone(d.severity);
            const title = pickBi(d, "title", d.code || "");
            const detail = pickBi(d, "detail", "");
            return `<div class="anatomy-diag is-${tone}">
              <span class="anatomy-diag-dot" aria-hidden="true"></span>
              <div class="anatomy-diag-copy">
                ${title ? `<strong>${esc(title)}</strong>` : ""}
                ${detail ? `<span>${esc(detail)}</span>` : ""}
              </div>
            </div>`;
          })
          .join("")}</div>`
      : "";

    return `<div class="anatomy-summary-strip">${chipsHtml}${diagsHtml}</div>`;
  }

  function renderScanHint(scanRes, tOrOpts) {
    const { t, esc } = resolveHelpers(tOrOpts);
    if (!scanRes || typeof scanRes !== "object") return "";
    const chip = scanRes.chip || null;
    const diags = Array.isArray(scanRes.diagnostics) ? scanRes.diagnostics : [];
    if (!chip && diags.length === 0) return "";

    const chipLabel = chip ? pickBi(chip, "label", chip.family || "") : "";
    const copyTone = chip ? copyabilityTone(chip.copyability) : "info";
    const copyLabel = chip
      ? pickBi(chip, "copyability", t(`anatomy.copy_${chip.copyability || "unknown"}`))
      : "";
    const firstDiag = diags.find((d) => d.severity === "warn" || d.severity === "warning") || diags[0];
    const diagText = firstDiag
      ? [pickBi(firstDiag, "title", ""), pickBi(firstDiag, "detail", "")].filter(Boolean).join(" — ")
      : "";

    return `
      <div class="scan-diag-box">
        <div class="anatomy-badges">
          ${chipLabel ? `<span class="anatomy-pill anatomy-pill-chip">${esc(chipLabel)}</span>` : ""}
          ${copyLabel ? `<span class="anatomy-pill is-${copyTone}">${esc(copyLabel)}</span>` : ""}
        </div>
        ${diagText ? `<p class="scan-diag-note">${esc(diagText)}</p>` : ""}
      </div>
    `;
  }

  function formatPerm(val, t) {
    const s = String(val ?? "").trim();
    if (!s || s === "-" || s.toLowerCase() === "never") return t("anatomy.permNever");
    if (s === "A|B") return "A | B";
    return s;
  }

  function renderAccessMatrix(secObj, { t, esc }) {
    if (!secObj || !Array.isArray(secObj.blocks)) return "";
    const trailerBlk = secObj.blocks[3];
    const acc = trailerBlk?.access_decoded;
    const secLabel = `S${String(secObj.sector).padStart(2, "0")}`;

    if (!acc) {
      return `
        <section class="anatomy-section">
          <div class="anatomy-sec-head">
            <h3>${esc(t("anatomy.accessTitle", { sector: secLabel }))}</h3>
            ${trailerBlk?.access ? `<span class="mono anatomy-meta-tag">${esc(trailerBlk.access)}</span>` : ""}
          </div>
          <p class="anatomy-empty-note">${esc(t("anatomy.noAccessData"))}</p>
        </section>
      `;
    }

    const isCorrupted = Boolean(acc.corrupted || !acc.valid);
    const trailer = acc.trailer || {};
    const blocks = Array.isArray(acc.blocks) ? acc.blocks : [];

    const alerts = [];
    if (isCorrupted) {
      alerts.push(`<div class="anatomy-diag is-danger"><span class="anatomy-diag-dot" aria-hidden="true"></span><div class="anatomy-diag-copy"><strong>${esc(t("anatomy.accessCorruptedTitle"))}</strong><span>${esc(t("anatomy.accessCorruptedBody"))}</span></div></div>`);
    }
    if (trailer.permanently_locked) {
      alerts.push(`<div class="anatomy-diag is-warn"><span class="anatomy-diag-dot" aria-hidden="true"></span><div class="anatomy-diag-copy"><strong>${esc(t("anatomy.trailerLockedTitle"))}</strong><span>${esc(t("anatomy.trailerLockedBody"))}</span></div></div>`);
    }
    if (trailer.key_b_readable) {
      alerts.push(`<div class="anatomy-diag is-info"><span class="anatomy-diag-dot" aria-hidden="true"></span><div class="anatomy-diag-copy"><strong>${esc(t("anatomy.keyBExposedTitle"))}</strong><span>${esc(t("anatomy.keyBExposedBody"))}</span></div></div>`);
    }

    const dataRowsHtml = [0, 1, 2]
      .map((idx) => {
        const b = blocks[idx] || {};
        return `
          <tr>
            <td class="mono">${esc(t("anatomy.rowBlock", { idx }))}</td>
            <td class="mono">${esc(b.bits || "---")}</td>
            <td class="mono">${esc(formatPerm(b.read, t))}</td>
            <td class="mono">${esc(formatPerm(b.write, t))}</td>
            <td class="mono">${esc(formatPerm(b.inc, t))}</td>
            <td class="mono">${esc(formatPerm(b.dec, t))}</td>
          </tr>
        `;
      })
      .join("");

    const trailerRowHtml = `
      <tr class="is-trailer-row">
        <td class="mono">${esc(t("anatomy.rowTrailer"))}</td>
        <td class="mono">${esc(trailer.bits || "---")}</td>
        <td colspan="4">
          <div class="trailer-perm-grid">
            <span class="trailer-perm-item"><span class="acc-k">${esc(t("anatomy.keyAWrite"))}</span> <span class="mono">${esc(formatPerm(trailer.key_a_write, t))}</span></span>
            <span class="trailer-perm-item"><span class="acc-k">${esc(t("anatomy.accessRW"))}</span> <span class="mono">${esc(formatPerm(trailer.access_read, t))} / ${esc(formatPerm(trailer.access_write, t))}</span></span>
            <span class="trailer-perm-item"><span class="acc-k">${esc(t("anatomy.keyBRW"))}</span> <span class="mono">${esc(formatPerm(trailer.key_b_read, t))} / ${esc(formatPerm(trailer.key_b_write, t))}</span></span>
            <span class="trailer-perm-item"><span class="acc-k">${esc(t("anatomy.keyBReadableShort"))}</span> <span class="mono ${trailer.key_b_readable ? "text-warn" : ""}">${esc(trailer.key_b_readable ? t("anatomy.yesExposed") : t("anatomy.noHidden"))}</span></span>
          </div>
        </td>
      </tr>
    `;

    const summaryLine = pickBi(acc, "summary", "") || pickBi(trailer, "summary", "");
    const rawHex = String(acc.raw_hex || trailerBlk?.access || "").toUpperCase();
    const isFactoryDefault = !isCorrupted && !trailer.permanently_locked && rawHex.startsWith("FF0780");
    const autoOpenMatrix = isCorrupted || trailer.permanently_locked || !isFactoryDefault;
    const quickVerdict = isCorrupted
      ? t("anatomy.quickBad")
      : (isFactoryDefault ? t("anatomy.quickFactory") : t("anatomy.quickCustom"));
    const quickTone = isCorrupted ? "is-danger" : (isFactoryDefault ? "is-ok" : "is-warn");

    return `
      <section class="anatomy-section">
        <div class="anatomy-sec-head">
          <h3>${esc(t("anatomy.accessTitle", { sector: secLabel }))}</h3>
          <div class="anatomy-head-meta">
            <span class="anatomy-pill ${quickTone}">${esc(quickVerdict)}</span>
          </div>
        </div>
        ${summaryLine ? `<p class="anatomy-sub-note">${esc(summaryLine)}</p>` : ""}
        ${alerts.length ? `<div class="anatomy-diag-list">${alerts.join("")}</div>` : ""}
        <details class="anatomy-fold" ${autoOpenMatrix ? "open" : ""}>
          <summary>
            <span>${esc(t("anatomy.foldMatrix"))}</span>
            <span class="mono anatomy-meta-tag">${esc(acc.raw_hex || trailerBlk?.access || "--")}</span>
          </summary>
          <div class="anatomy-fold-body">
            <div class="anatomy-table-wrap">
              <table class="anatomy-table">
                <thead>
                  <tr>
                    <th>${esc(t("anatomy.colBlock"))}</th>
                    <th>C1C2C3</th>
                    <th>${esc(t("anatomy.colRead"))}</th>
                    <th>${esc(t("anatomy.colWrite"))}</th>
                    <th>${esc(t("anatomy.colInc"))}</th>
                    <th>${esc(t("anatomy.colDec"))}</th>
                  </tr>
                </thead>
                <tbody>
                  ${dataRowsHtml}
                  ${trailerRowHtml}
                </tbody>
              </table>
            </div>
          </div>
        </details>
      </section>
    `;
  }

  function renderMadSection(mad, { t, esc }) {
    if (!mad || !mad.present) return "";
    const entries = Array.isArray(mad.entries) ? mad.entries : [];
    const crcBadge =
      mad.crc_ok === true
        ? `<span class="anatomy-pill is-ok">${esc(t("anatomy.madCrcOk"))}</span>`
        : mad.crc_ok === false
          ? `<span class="anatomy-pill is-warn">${esc(t("anatomy.madCrcBad"))}</span>`
          : "";

    return `
      <section class="anatomy-section">
        <div class="anatomy-sec-head">
          <h3>${esc(t("anatomy.madTitle"))}</h3>
          <div class="anatomy-head-meta">
            <span class="anatomy-pill mono">MAD v${esc(mad.version || 1)}</span>
            ${mad.multi_app ? `<span class="anatomy-pill">${esc(t("anatomy.madMultiApp"))}</span>` : ""}
            ${crcBadge}
          </div>
        </div>
        ${
          entries.length
            ? `<div class="anatomy-table-wrap">
                <table class="anatomy-table">
                  <thead>
                    <tr>
                      <th>${esc(t("anatomy.madColSector"))}</th>
                      <th>${esc(t("anatomy.madColAid"))}</th>
                      <th>${esc(t("anatomy.madColApp"))}</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${entries
                      .map((e) => {
                        const secStr = `S${String(e.sector).padStart(2, "0")}`;
                        const label = pickBi(e, "label", "");
                        return `<tr>
                          <td class="mono">${esc(secStr)}</td>
                          <td class="mono">${esc(e.aid || "--")}</td>
                          <td>${esc(label || "--")}</td>
                        </tr>`;
                      })
                      .join("")}
                  </tbody>
                </table>
              </div>`
            : `<p class="anatomy-empty-note">${esc(t("anatomy.madNoEntries"))}</p>`
        }
      </section>
    `;
  }

  function renderNdefSection(ndef, { t, esc }) {
    if (!Array.isArray(ndef) || ndef.length === 0) return "";
    return `
      <section class="anatomy-section">
        <div class="anatomy-sec-head">
          <h3>${esc(t("anatomy.ndefTitle"))}</h3>
          <span class="anatomy-pill mono">${esc(t("anatomy.ndefCount", { count: ndef.length }))}</span>
        </div>
        <div class="anatomy-ndef-list">
          ${ndef
            .map((rec, i) => {
              const kind = String(rec.kind || "other").toUpperCase();
              return `
                <div class="anatomy-ndef-card">
                  <div class="anatomy-ndef-top">
                    <span class="mono anatomy-meta-tag">#${i + 1}</span>
                    <span class="anatomy-pill">${esc(kind)}</span>
                    ${rec.tnf ? `<span class="mono anatomy-meta-tag">${esc(rec.tnf)}</span>` : ""}
                    ${rec.type ? `<span class="mono anatomy-meta-tag">${esc(rec.type)}</span>` : ""}
                    ${rec.lang ? `<span class="mono anatomy-meta-tag">${esc(rec.lang)}</span>` : ""}
                  </div>
                  <div class="anatomy-ndef-val mono">${esc(rec.value || "")}</div>
                </div>
              `;
            })
            .join("")}
        </div>
      </section>
    `;
  }

  function renderLfSection(lf, { t, esc }) {
    if (!lf || typeof lf !== "object") return "";
    const w26 = lf.wiegand26 && typeof lf.wiegand26 === "object" ? lf.wiegand26 : null;
    const fc = w26?.fc ?? lf.facility_code ?? lf.fc;
    const cn = w26?.cn ?? lf.card_number ?? lf.cn;
    const hasW26 = fc !== undefined && fc !== null && cn !== undefined && cn !== null;
    const fmt8h10d = lf.fmt_8h10d ?? lf.dec_32_str ?? lf.dec_32;
    const fmt10h13d = lf.fmt_10h13d ?? lf.dec_40_str ?? lf.dec_40;
    const fmt6h8d =
      lf.fmt_6h8d ??
      w26?.fmt_6h8d ??
      lf.dec_24 ??
      lf.six_h_eight_d ??
      (hasW26 ? String((((Number(fc) & 0xff) << 16) | (Number(cn) & 0xffff)) >>> 0).padStart(8, "0") : null);

    const rows = [];
    if (lf.protocol || lf.format || lf.kind) {
      rows.push([t("anatomy.lfProtocol"), lf.format ? `${lf.protocol || ""} · ${lf.format}`.replace(/^ · /, "") : (lf.protocol || lf.kind)]);
    }
    if (lf.uid_hex) rows.push([t("anatomy.lfUidHex"), lf.uid_hex]);
    if (lf.customer_id !== undefined && lf.customer_id !== null && lf.customer_id !== "") {
      const cidVal = lf.customer_id_hex ? `${lf.customer_id} (${lf.customer_id_hex})` : String(lf.customer_id);
      rows.push([t("anatomy.lfCustomerId"), cidVal]);
    }
    if (fmt8h10d !== undefined && fmt8h10d !== null && fmt8h10d !== "") {
      rows.push([t("anatomy.lf8h10d"), String(fmt8h10d)]);
    }
    if (fmt6h8d !== undefined && fmt6h8d !== null && fmt6h8d !== "") {
      rows.push([t("anatomy.lf6h8d"), String(fmt6h8d)]);
    }
    if (fmt10h13d !== undefined && fmt10h13d !== null && fmt10h13d !== "") {
      rows.push([t("anatomy.lf10h13d"), String(fmt10h13d)]);
    }
    if (hasW26) {
      const parityTag = w26?.parity_ok === true ? " ✓" : w26?.parity_ok === false ? " (!)" : "";
      rows.push([t("anatomy.lfWiegand26"), `FC ${fc} · CN ${cn}${parityTag}`]);
    }
    const note = pickBi(lf, "parity_note", "") || pickBi(lf, "note", lf.parity_hint || "");

    return `
      <section class="anatomy-section">
        <div class="anatomy-sec-head">
          <h3>${esc(t("anatomy.lfTitle"))}</h3>
          ${lf.protocol || lf.format ? `<span class="anatomy-pill mono">${esc(lf.format || lf.protocol)}</span>` : ""}
        </div>
        <div class="anatomy-kv-grid">
          ${rows
            .map(
              ([k, v]) => `<div class="anatomy-kv">
                <span class="anatomy-kv-k">${esc(k)}</span>
                <span class="anatomy-kv-v mono">${esc(v)}</span>
              </div>`
            )
            .join("")}
        </div>
        ${note ? `<p class="anatomy-sub-note">${esc(note)}</p>` : ""}
      </section>
    `;
  }

  function loadSavedSchema() {
    try {
      const raw = window.localStorage.getItem(SCHEMA_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      const res = validateSchema(parsed);
      return res.ok ? res.schema : null;
    } catch (_) {
      return null;
    }
  }

  function saveSchema(schema) {
    try {
      window.localStorage.setItem(SCHEMA_STORAGE_KEY, JSON.stringify(schema));
      return true;
    } catch (_) {
      return false;
    }
  }

  function clearSavedSchema() {
    try {
      window.localStorage.removeItem(SCHEMA_STORAGE_KEY);
    } catch (_) {}
  }

  function validateSchema(obj) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
      return { ok: false, errorKey: "anatomy.schemaErrRoot" };
    }
    if (!Array.isArray(obj.fields) || obj.fields.length === 0) {
      return { ok: false, errorKey: "anatomy.schemaErrFields" };
    }
    const normalized = [];
    for (let i = 0; i < obj.fields.length; i++) {
      const f = obj.fields[i];
      if (!f || typeof f !== "object") {
        return { ok: false, errorKey: "anatomy.schemaErrFieldItem" };
      }
      const sector = Number(f.sector);
      const block = Number(f.block);
      const offset = Number(f.offset ?? 0);
      const length = Number(f.length ?? 1);
      const type = String(f.type || "hex").toLowerCase();
      if (
        !Number.isInteger(sector) ||
        sector < 0 ||
        !Number.isInteger(block) ||
        block < 0 ||
        block > 3 ||
        !Number.isInteger(offset) ||
        offset < 0 ||
        offset > 15 ||
        !Number.isInteger(length) ||
        length < 1 ||
        offset + length > 16 ||
        !SUPPORTED_TYPES.has(type)
      ) {
        return { ok: false, errorKey: "anatomy.schemaErrRange" };
      }
      normalized.push({
        label: String(f.label || `Field ${i + 1}`),
        sector,
        block,
        offset,
        length,
        type,
      });
    }
    return {
      ok: true,
      schema: {
        name: String(obj.name || "Custom Schema"),
        fields: normalized,
      },
    };
  }

  function hexToBytes(hex) {
    const out = [];
    for (let i = 0; i < hex.length; i += 2) {
      out.push(parseInt(hex.slice(i, i + 2), 16));
    }
    return out;
  }

  function evaluateField(dump, field, t) {
    const sectors = Array.isArray(dump?.sectors) ? dump.sectors : [];
    const sec = sectors.find((s) => s.sector === field.sector) || sectors[field.sector];
    if (!sec || !Array.isArray(sec.blocks) || !sec.blocks[field.block]) {
      return { ok: false, text: t("anatomy.schemaOutOfRange") };
    }
    const blk = sec.blocks[field.block];
    if (blk.is_trailer && (!blk.hex || typeof blk.hex !== "string")) {
      return { ok: false, text: t("anatomy.schemaRedacted") };
    }
    if (!blk.hex || blk.hex.length < 32) {
      return { ok: false, text: t("anatomy.schemaUnavailable") };
    }
    const bytes = hexToBytes(blk.hex).slice(field.offset, field.offset + field.length);
    if (bytes.length < field.length) {
      return { ok: false, text: t("anatomy.schemaOutOfRange") };
    }
    const rawHex = bytes.map((b) => b.toString(16).padStart(2, "0").toUpperCase()).join(" ");
    switch (field.type) {
      case "hex":
        return { ok: true, text: rawHex };
      case "ascii": {
        const str = bytes.map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : "·")).join("");
        return { ok: true, text: str };
      }
      case "uint8":
        return { ok: true, text: String(bytes[0]) };
      case "uint16be":
        if (bytes.length < 2) return { ok: false, text: t("anatomy.schemaShortBytes", { need: 2 }) };
        return { ok: true, text: String((bytes[0] << 8) | bytes[1]) };
      case "uint16le":
        if (bytes.length < 2) return { ok: false, text: t("anatomy.schemaShortBytes", { need: 2 }) };
        return { ok: true, text: String((bytes[1] << 8) | bytes[0]) };
      case "uint32be":
        if (bytes.length < 4) return { ok: false, text: t("anatomy.schemaShortBytes", { need: 4 }) };
        return {
          ok: true,
          text: String((bytes[0] * 16777216 + (bytes[1] << 16) + (bytes[2] << 8) + bytes[3]) >>> 0),
        };
      case "uint32le":
        if (bytes.length < 4) return { ok: false, text: t("anatomy.schemaShortBytes", { need: 4 }) };
        return {
          ok: true,
          text: String((bytes[3] * 16777216 + (bytes[2] << 16) + (bytes[1] << 8) + bytes[0]) >>> 0),
        };
      case "bcd": {
        let digits = "";
        for (const b of bytes) {
          const hi = (b >> 4) & 0x0f;
          const lo = b & 0x0f;
          if (hi > 9 || lo > 9) {
            return { ok: false, text: `${t("anatomy.schemaInvalidBcd")} (${rawHex})` };
          }
          digits += `${hi}${lo}`;
        }
        return { ok: true, text: digits };
      }
      default:
        return { ok: true, text: rawHex };
    }
  }

  function renderSchemaSection(dump, { t, esc }) {
    if (!dump || !Array.isArray(dump.sectors) || dump.sectors.length === 0) return "";
    const activeSchema = loadSavedSchema();
    const hasSchema = Boolean(activeSchema);

    const rowsHtml = hasSchema
      ? activeSchema.fields
          .map((f) => {
            const res = evaluateField(dump, f, t);
            const loc = `S${String(f.sector).padStart(2, "0")}:B${f.block}+${f.offset} (${f.length}B)`;
            return `<tr>
              <td>${esc(f.label)}</td>
              <td class="mono">${esc(loc)}</td>
              <td class="mono">${esc(f.type)}</td>
              <td class="mono ${res.ok ? "" : "text-warn"}">${esc(res.text)}</td>
            </tr>`;
          })
          .join("")
      : "";

    return `
      <section class="anatomy-section anatomy-schema-box">
        <details class="anatomy-fold" ${hasSchema || Boolean(lastSchemaError) ? "open" : ""}>
          <summary>
            <span>${esc(t("anatomy.schemaTitle"))}</span>
            ${hasSchema ? `<span class="anatomy-pill is-ok">${esc(activeSchema.name)}</span>` : `<span class="anatomy-meta-tag">${esc(t("anatomy.foldOptional"))}</span>`}
          </summary>
          <div class="anatomy-fold-body">
            <p class="anatomy-sub-note">${esc(t("anatomy.schemaHint"))}</p>
            <div class="anatomy-schema-actions">
              <button type="button" id="btn-schema-sample" class="btn btn-sm">${esc(t("anatomy.schemaLoadSample"))}</button>
              <button type="button" id="btn-schema-import" class="btn btn-sm">${esc(t("anatomy.schemaImport"))}</button>
              <input type="file" id="input-schema-file" accept=".json,application/json" hidden />
              <button type="button" id="btn-schema-export" class="btn btn-sm">${esc(t("anatomy.schemaExportSample"))}</button>
              ${hasSchema ? `<button type="button" id="btn-schema-clear" class="btn btn-sm btn-ghost-danger">${esc(t("anatomy.schemaClear"))}</button>` : ""}
            </div>

            ${lastSchemaError ? `<div class="anatomy-diag is-danger"><span class="anatomy-diag-dot" aria-hidden="true"></span><div class="anatomy-diag-copy"><span>${esc(lastSchemaError)}</span></div></div>` : ""}

            ${
              hasSchema
                ? `<div class="anatomy-table-wrap">
                    <table class="anatomy-table">
                      <thead>
                        <tr>
                          <th>${esc(t("anatomy.schemaColField"))}</th>
                          <th>${esc(t("anatomy.schemaColLoc"))}</th>
                          <th>${esc(t("anatomy.schemaColType"))}</th>
                          <th>${esc(t("anatomy.schemaColVal"))}</th>
                        </tr>
                      </thead>
                      <tbody>${rowsHtml}</tbody>
                    </table>
                  </div>`
                : `<p class="anatomy-empty-note">${esc(t("anatomy.schemaEmpty"))}</p>`
            }
          </div>
        </details>
      </section>
    `;
  }

  function renderAnatomyTab(opts) {
    const { dump, sectorIndex = 0 } = opts || {};
    const { t, esc } = resolveHelpers(opts);
    if (!dump) return "";

    const anatomy = dump.anatomy || {};
    const sections = [];

    if (Array.isArray(dump.sectors) && dump.sectors.length > 0) {
      const secObj = dump.sectors[sectorIndex] || dump.sectors[0];
      sections.push(renderAccessMatrix(secObj, { t, esc }));
    }

    if (anatomy.lf) {
      sections.push(renderLfSection(anatomy.lf, { t, esc }));
    }
    if (anatomy.mad?.present) {
      sections.push(renderMadSection(anatomy.mad, { t, esc }));
    }
    if (Array.isArray(anatomy.ndef) && anatomy.ndef.length > 0) {
      sections.push(renderNdefSection(anatomy.ndef, { t, esc }));
    }

    if (Array.isArray(dump.sectors) && dump.sectors.length > 0) {
      sections.push(renderSchemaSection(dump, { t, esc }));
    }

    if (sections.length === 0) {
      return `<div class="box-panel">${esc(t("anatomy.noExtraData"))}</div>`;
    }
    return `<div class="anatomy-stack">${sections.join("")}</div>`;
  }

  function downloadSampleJson() {
    const active = loadSavedSchema() || SAMPLE_SCHEMA;
    const blob = new Blob([JSON.stringify(active, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "chameleon-card-schema-sample.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function bindAnatomyEvents(container, opts) {
    if (!container) return;
    const { t } = resolveHelpers(opts);
    const onRerender = typeof opts?.onRerender === "function" ? opts.onRerender : () => {};

    container.querySelector("#btn-schema-sample")?.addEventListener("click", () => {
      lastSchemaError = "";
      saveSchema(SAMPLE_SCHEMA);
      onRerender();
    });

    container.querySelector("#btn-schema-export")?.addEventListener("click", () => {
      downloadSampleJson();
    });

    container.querySelector("#btn-schema-clear")?.addEventListener("click", () => {
      lastSchemaError = "";
      clearSavedSchema();
      onRerender();
    });

    const fileInput = container.querySelector("#input-schema-file");
    container.querySelector("#btn-schema-import")?.addEventListener("click", () => {
      if (fileInput) {
        fileInput.value = "";
        fileInput.click();
      }
    });

    fileInput?.addEventListener("change", () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || ""));
          const res = validateSchema(parsed);
          if (!res.ok) {
            lastSchemaError = t(res.errorKey);
          } else {
            lastSchemaError = "";
            saveSchema(res.schema);
          }
        } catch (_) {
          lastSchemaError = t("anatomy.schemaErrJson");
        }
        onRerender();
      };
      reader.onerror = () => {
        lastSchemaError = t("anatomy.schemaErrRead");
        onRerender();
      };
      reader.readAsText(file);
    });
  }

  window.ChameleonAnatomy = {
    SCHEMA_STORAGE_KEY,
    SAMPLE_SCHEMA,
    renderVerdictBanner,
    renderSummaryStrip,
    renderScanHint,
    renderAnatomyTab,
    bindAnatomyEvents,
  };
})();
