(() => {
  const STORAGE_KEY_LEADS = 'leadpulse_leads_v1';
  const STORAGE_KEY_FILENAME = 'leadpulse_filename_v1';
  const STORAGE_KEY_WEBHOOK = 'leadpulse_webhook_v1';

  const $ = id => document.getElementById(id);
  const V2 = 'leadpulse_campaigns_v2';
  let campaigns = [], campaignId = '', mode = 'all', draftTimer;
  let leads = [];
  let filteredIndices = [];
  let activeLeadIndex = 0; // Index inside the main `leads` array
  let currentFilter = 'All';
  let searchQuery = '';
  let currentFileName = window.DEFAULT_CSV_FILENAME || 'No file loaded';
  let webhookUrl = localStorage.getItem(STORAGE_KEY_WEBHOOK) || '';

  // DOM Elements
  const elFileName = document.getElementById('activeFileName');
  const elCsvInput = document.getElementById('csvFileInput');
  const elExportBtn = document.getElementById('btnExportCsv');
  const elSearchInput = document.getElementById('searchInput');
  const elFilterPills = document.getElementById('filterPills');
  const elLeadList = document.getElementById('leadList');

  const elEmptyState = document.getElementById('emptyState');
  const elActiveCard = document.getElementById('activeLeadCard');
  const elLeadCounter = document.getElementById('leadCounter');
  const elLeadName = document.getElementById('leadName');
  const elLeadSubtext = document.getElementById('leadSubtext');
  const elLeadCategoryBadge = document.getElementById('leadCategoryBadge');
  const elLeadRatingBadge = document.getElementById('leadRatingBadge');
  const elLeadStatusBadge = document.getElementById('leadStatusBadge');
  const elBtnCallNow = document.getElementById('btnCallNow');
  const elCallBtnText = document.getElementById('callBtnText');
  const elBtnWhatsApp = document.getElementById('btnWhatsApp');
  const elDynamicDetailsGrid = document.getElementById('dynamicDetailsGrid');

  const elStatusSelector = document.getElementById('statusSelector');
  const elRemarksTextarea = document.getElementById('remarksTextarea');
  const elSaveIndicator = document.getElementById('saveIndicator');
  const elBtnSaveOnly = document.getElementById('btnSaveOnly');
  const elBtnSaveAndNext = document.getElementById('btnSaveAndNext');
  const elBtnPrevLead = document.getElementById('btnPrevLead');
  const elBtnNextLead = document.getElementById('btnNextLead');

  // Stats Elements
  const elStatTotal = document.getElementById('statTotal');
  const elStatPending = document.getElementById('statPending');
  const elStatInterested = document.getElementById('statInterested');
  const elStatFollowup = document.getElementById('statFollowup');
  const elStatClosed = document.getElementById('statClosed');

  // Modal Elements
  const elSyncModal = document.getElementById('syncModal');
  const elBtnGoogleSyncModal = document.getElementById('btnGoogleSyncModal');
  const elBtnCloseModal = document.getElementById('btnCloseModal');
  const elWebhookInput = document.getElementById('webhookUrlInput');
  const elBtnSaveWebhook = document.getElementById('btnSaveWebhook');
  const elBtnClearWebhook = document.getElementById('btnClearWebhook');
  const elSyncDot = document.getElementById('syncDot');
  const elToast = document.getElementById('toast');

  // Smart column finder: works for ANY CSV column naming convention!
  function findColumnKey(row, candidates) {
    const keys = Object.keys(row);
    for (const candidate of candidates) {
      const exact = keys.find(k => k.trim().toLowerCase() === candidate.toLowerCase());
      if (exact) return exact;
    }
    for (const candidate of candidates) {
      const partial = keys.find(k => k.trim().toLowerCase().includes(candidate.toLowerCase()));
      if (partial) return partial;
    }
    return null;
  }

  function getLeadField(row, type) {
    if (!row) return '';
    switch (type) {
      case 'name': {
        const key = findColumnKey(row, ['Name', 'Business Name', 'Title', 'Company', 'Lead', 'Full Name', 'Client']);
        return key ? String(row[key] || '').trim() : Object.values(row)[0] || 'Unnamed Lead';
      }
      case 'phone': {
        const key = findColumnKey(row, ['Phone', 'Mobile', 'Contact', 'Phone Number', 'Mobile Number', 'Parent Mobile', 'Tel', 'WhatsApp']);
        return key ? String(row[key] || '').trim() : '';
      }
      case 'category': {
        // Notice in Google Maps scrapers sometimes Address holds specialty ("Dental clinic") and Category holds rating ("4.9")
        const addrKey = findColumnKey(row, ['Address', 'Specialty', 'Category', 'Type', 'Industry', 'Department']);
        const catKey = findColumnKey(row, ['Category', 'Type', 'Specialty']);
        const addrVal = addrKey ? String(row[addrKey] || '').trim() : '';
        const catVal = catKey ? String(row[catKey] || '').trim() : '';
        if (catVal && isNaN(Number(catVal)) && catVal.toLowerCase() !== 'no reviews') return catVal;
        if (addrVal) return addrVal;
        return 'General Lead';
      }
      case 'rating': {
        const key = findColumnKey(row, ['Rating', 'Stars', 'Score']);
        return key ? String(row[key] || '').trim() : '';
      }
      case 'reviews': {
        const key = findColumnKey(row, ['Reviews', 'Review Count', 'Total Reviews']);
        return key ? String(row[key] || '').trim() : '';
      }
      case 'website': {
        const key = findColumnKey(row, ['Website', 'Web', 'URL', 'Site', 'Link']);
        const val = key ? String(row[key] || '').trim() : '';
        if (val.startsWith('https://www.google.com/aclk')) return '';
        return val;
      }
      case 'maps': {
        const key = findColumnKey(row, ['Maps URL', 'Google Maps', 'Map', 'Location URL']);
        return key ? String(row[key] || '').trim() : '';
      }
      default:
        return '';
    }
  }

  function normalizeRows(rawRows) {
    return rawRows
      .filter(row => Object.values(row).some(v => String(v || '').trim() !== ''))
      .map(row => {
        const cleanRow = { ...row };
        // Ensure Status and Remarks columns always exist on every row
        const statusKey = Object.keys(cleanRow).find(k => /^(status|call status|outcome)$/i.test(k.trim())) || 'Status';
        const remarksKey = Object.keys(cleanRow).find(k => /^(remarks?|notes|comment|feedback)$/i.test(k.trim())) || 'Remarks';

        if (!cleanRow[statusKey] || String(cleanRow[statusKey]).trim() === '') {
          cleanRow[statusKey] = 'Pending';
        }
        if (cleanRow[remarksKey] === undefined || cleanRow[remarksKey] === null) {
          cleanRow[remarksKey] = '';
        }

        // Standardize internal access keys while keeping all original columns intact for export
        if (statusKey !== 'Status') {
          cleanRow['Status'] = cleanRow[statusKey];
        }
        if (remarksKey !== 'Remarks') {
          cleanRow['Remarks'] = cleanRow[remarksKey];
        }
        return cleanRow;
      });
  }

  function init() {
    const savedLeads = localStorage.getItem(STORAGE_KEY_LEADS);
    const savedName = localStorage.getItem(STORAGE_KEY_FILENAME);

    if (savedLeads) {
      try {
        leads = JSON.parse(savedLeads);
        currentFileName = savedName || currentFileName;
      } catch (e) {
        leads = normalizeRows(window.DEFAULT_LEADS || []);
      }
    } else {
      leads = normalizeRows(window.DEFAULT_LEADS || []);
    }

    try { campaigns = JSON.parse(localStorage.getItem(V2) || '[]'); } catch (_) { campaigns = []; }
    if (!campaigns.length && leads.length) campaigns.push({id: String(Date.now()), name: currentFileName, file: currentFileName, leads, webhook: webhookUrl});
    if (campaigns.length) { const c = campaigns.find(c => c.id === localStorage.getItem(V2+'_active')) || campaigns[0]; campaignId=c.id; leads=c.leads; currentFileName=c.file; webhookUrl=c.webhook || ''; }
    refreshCampaigns();
    $('dailyTarget').value = localStorage.getItem(V2+'_target') || 100;
    elFileName.textContent = currentFileName;
    updateSyncDot();
    applyFilters();
    bindEvents();
    bindV2();
  }

  function saveToLocalStorage() {
    const c = campaigns.find(c=>c.id===campaignId);
    if(c) { c.leads=leads; c.webhook=webhookUrl; }
    try { localStorage.setItem(V2, JSON.stringify(campaigns)); localStorage.setItem(V2+'_active',campaignId); } catch(e) { showToast('Storage full — export your data now.'); return false; }
    return true;
  }

  function showToast(msg) {
    elToast.textContent = msg;
    elToast.classList.remove('hidden');
    clearTimeout(window._toastTimer);
    window._toastTimer = setTimeout(() => {
      elToast.classList.add('hidden');
    }, 2600);
  }

  function updateStats() {
    const total = leads.length;
    let pending = 0;
    let interested = 0;
    let followup = 0;
    let closed = 0;

    leads.forEach(l => {
      const s = (l.Status || 'Pending').toLowerCase();
      if (s === 'interested') interested++;
      else if (s === 'follow-up') followup++;
      else if (s === 'not interested' || s === 'no answer') closed++;
      else pending++;
    });

    elStatTotal.textContent = total;
    elStatPending.textContent = pending;
    elStatInterested.textContent = interested;
    elStatFollowup.textContent = followup;
    elStatClosed.textContent = closed;
    const today = new Date().toDateString();
    const done = leads.filter(l=>(l._history||[]).some(e=>new Date(e.at).toDateString()===today && e.kind==='Call saved')).length;
    $('dailyProgress').textContent = `${done} / ${$('dailyTarget').value || 100} leads logged today`;
  }

  function applyFilters() {
    const q = searchQuery.toLowerCase().trim();
    filteredIndices = [];
    const duplicates = duplicateKeys();

    leads.forEach((lead, idx) => {
      const status = lead.Status || 'Pending';
      const matchesFilter = currentFilter === 'All' || status.toLowerCase() === currentFilter.toLowerCase();

      if (!matchesFilter) return;
      if(mode==='absent' && !/^(a|absent)$/i.test(String(lead['Attendance Status']||'').trim())) return;
      if(mode==='due' && !(lead._callback && new Date(lead._callback)<=new Date())) return;
      if(mode==='duplicates' && !duplicates.has(phoneKey(lead))) return;

      if (!q) {
        filteredIndices.push(idx);
        return;
      }

      const combinedText = Object.values(lead).join(' ').toLowerCase();
      if (combinedText.includes(q)) {
        filteredIndices.push(idx);
      }
    });

    updateStats();
    renderLeadList();

    if (filteredIndices.length === 0) {
      elEmptyState.classList.remove('hidden');
      elActiveCard.classList.add('hidden');
    } else {
      elEmptyState.classList.add('hidden');
      elActiveCard.classList.remove('hidden');
      if (!filteredIndices.includes(activeLeadIndex)) {
        activeLeadIndex = filteredIndices[0];
      }
      renderActiveLead();
    }
  }

  function getStatusClass(status) {
    const s = (status || 'Pending').toLowerCase();
    if (s === 'interested') return 'status-interested';
    if (s === 'follow-up') return 'status-follow-up';
    if (s === 'not interested') return 'status-not-interested';
    if (s === 'no answer') return 'status-no-answer';
    return 'status-pending';
  }

  function renderLeadList() {
    elLeadList.innerHTML = '';
    const fragment = document.createDocumentFragment();

    filteredIndices.forEach(idx => {
      const lead = leads[idx];
      const name = getLeadField(lead, 'name');
      const phone = getLeadField(lead, 'phone') || 'No phone';
      const category = getLeadField(lead, 'category');
      const status = lead.Status || 'Pending';
      const remark = (lead.Remarks || '').trim();

      const item = document.createElement('div');
      item.className = `lead-item ${idx === activeLeadIndex ? 'active' : ''}`;
      item.dataset.index = idx;

      item.innerHTML = `
        <div class="lead-item-top">
          <span class="lead-item-name">${escapeHtml(name)}</span>
          <span class="badge badge-status ${getStatusClass(status)}">${escapeHtml(status)}</span>
        </div>
        <div class="lead-item-meta">
          <span>${escapeHtml(phone)}</span>
          <span>${escapeHtml(category)}</span>
        </div>
        ${remark ? `<div class="lead-item-remark">📝 ${escapeHtml(remark)}</div>` : ''}
      `;

      item.addEventListener('click', () => {
        flushDraft();
        activeLeadIndex = idx;
        renderLeadList();
        renderActiveLead();
      });

      fragment.appendChild(item);
    });

    elLeadList.appendChild(fragment);
  }

  function formatCleanIndianPhone(rawPhone) {
    const digits = rawPhone.replace(/\D/g, '');
    if (!digits) return '';
    if (digits.length === 10) return '91' + digits;
    if (digits.length === 11 && digits.startsWith('0')) return '91' + digits.slice(1);
    return digits;
  }

  function renderActiveLead() {
    const lead = leads[activeLeadIndex];
    if (!lead) return;

    const posInFiltered = filteredIndices.indexOf(activeLeadIndex) + 1;
    elBtnPrevLead.disabled = posInFiltered <= 1;
    elBtnNextLead.disabled = filteredIndices.length <= 1;
    elLeadCounter.textContent = `Lead ${posInFiltered} of ${filteredIndices.length} (Sheet Row #${activeLeadIndex + 1})`;

    const name = getLeadField(lead, 'name');
    const phone = getLeadField(lead, 'phone');
    const category = getLeadField(lead, 'category');
    const rating = getLeadField(lead, 'rating');
    const reviews = getLeadField(lead, 'reviews');
    const status = lead.Status || 'Pending';

    elLeadName.textContent = name;
    elLeadSubtext.textContent = `Sheet Row #${activeLeadIndex + 1}`;
    elLeadCategoryBadge.textContent = category;

    if (rating && !isNaN(Number(rating))) {
      elLeadRatingBadge.classList.remove('hidden');
      elLeadRatingBadge.textContent = `★ ${rating}${reviews ? ` (${reviews} reviews)` : ''}`;
    } else {
      elLeadRatingBadge.classList.add('hidden');
    }

    elLeadStatusBadge.textContent = status;
    elLeadStatusBadge.className = `badge badge-status ${getStatusClass(status)}`;

    // Call & WhatsApp buttons
    if (phone) {
      const dialNumber = phone.replace(/[^+\d]/g, '');
      elBtnCallNow.href = `tel:${dialNumber}`;
      elCallBtnText.textContent = `Call ${phone}`;
      elBtnCallNow.classList.remove('disabled');

      const waDigits = formatCleanIndianPhone(phone);
      const waMsg = encodeURIComponent(`Hello ${name}, I reached out regarding your online presence and digital growth.`);
      elBtnWhatsApp.href = `https://wa.me/${waDigits}?text=${waMsg}`;
      elBtnWhatsApp.classList.remove('disabled');
    } else {
      elBtnCallNow.href = '#';
      elCallBtnText.textContent = 'No Phone Number';
      elBtnCallNow.classList.add('disabled');
      elBtnWhatsApp.href = '#';
      elBtnWhatsApp.classList.add('disabled');
    }

    // Render all sheet columns dynamically so any CSV structure shows cleanly
    elDynamicDetailsGrid.innerHTML = '';
    const skipKeys = new Set(['Status', 'Remarks', 'Scanned At']);

    Object.entries(lead).forEach(([key, val]) => {
      if (skipKeys.has(key) || key.startsWith('_')) return;
      const strVal = String(val || '').trim();
      if (!strVal) return;
      if (key.toLowerCase() === 'category' && !isNaN(Number(strVal))) return; // Already shown in rating badge

      const box = document.createElement('div');
      box.className = 'detail-box';

      let valueHtml = escapeHtml(strVal);
      if (strVal.startsWith('http://') || strVal.startsWith('https://')) {
        const label = key.toLowerCase().includes('map') ? 'Open Google Maps ↗' : 'Visit Link ↗';
        valueHtml = `<a href="${escapeHtml(strVal)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
      }

      box.innerHTML = `
        <div class="detail-key">${escapeHtml(key)}</div>
        <div class="detail-val">${valueHtml}</div>
      `;
      elDynamicDetailsGrid.appendChild(box);
    });

    // Update Status Selector buttons
    document.querySelectorAll('.status-btn').forEach(btn => {
      btn.classList.toggle('selected', btn.dataset.status.toLowerCase() === status.toLowerCase());
    });

    // Update Remarks textarea
    elRemarksTextarea.value = lead.Remarks || '';
    elSaveIndicator.textContent = 'Saved locally';
    renderV2(lead);
  }

  async function saveCurrentLead(moveNext = false) {
    const lead = leads[activeLeadIndex];
    if (!lead) return;

    const selectedBtn = document.querySelector('.status-btn.selected');
    const newStatus = selectedBtn ? selectedBtn.dataset.status : (lead.Status || 'Pending');
    const newRemarks = elRemarksTextarea.value.trim();

    flushDraft();
    logEvent(lead, 'Call saved', newStatus, newRemarks);
    lead.Status = newStatus;
    lead.Remarks = newRemarks;

    saveToLocalStorage();
    updateStats();
    renderLeadList();
    renderActiveLead();

    elSaveIndicator.textContent = 'Saved ✓';
    showToast(`Updated "${getLeadField(lead, 'name')}" (${newStatus})`);

    // Optional live sync to Google Sheets via Apps Script Webhook
    if (webhookUrl) {
      elSaveIndicator.textContent = 'Syncing to Google Sheet...';
      try {
        await fetch(webhookUrl, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            rowIndex: activeLeadIndex,
            name: getLeadField(lead, 'name'),
            phone: getLeadField(lead, 'phone'),
            status: newStatus,
            remarks: newRemarks
          })
        });
        elSaveIndicator.textContent = 'Sheet request sent (unverified)';
      } catch (err) {
        elSaveIndicator.textContent = 'Saved locally (Sheet offline)';
      }
    }

    if (moveNext) {
      goToNextLead();
    }
  }

  function goToNextLead() {
    flushDraft();
    const pos = filteredIndices.indexOf(activeLeadIndex);
    if (pos !== -1 && pos < filteredIndices.length - 1) {
      activeLeadIndex = filteredIndices[pos + 1];
      renderLeadList();
      renderActiveLead();
    } else if (filteredIndices.length > 0) {
      activeLeadIndex = filteredIndices[0];
      renderLeadList();
      renderActiveLead();
      showToast('Reached end of list — looped back to #1');
    }
  }

  function goToPrevLead() {
    flushDraft();
    const pos = filteredIndices.indexOf(activeLeadIndex);
    if (pos > 0) {
      activeLeadIndex = filteredIndices[pos - 1];
      renderLeadList();
      renderActiveLead();
    }
  }

  function excelRows(workbook) {
    const candidates = [];
    for (const sheetName of workbook.SheetNames) {
      const matrix = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {header: 1, raw: false, defval: '', blankrows: true});
      const norm = v => String(v ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      const names = ['name','studentname','employeename','fullname','businessname','company','client','lead','title'];
      const phones = ['phone','mobile','contact','phonenumber','mobilenumber','whatsapp','tel','number'];
      for (let i = 0; i < Math.min(matrix.length, 100); i++) {
        const keys = matrix[i].map(norm);
        if (!keys.some(k => names.includes(k))) continue;
        const attendance = keys.some(k => ['ecode','intime','outtime','workdur','totdur','attendancestatus'].includes(k));
        const score = (attendance ? 5 : 0) + (keys.some(k => phones.includes(k)) ? 4 : 0) + (keys.includes('remarks') ? 2 : 0);
        candidates.push({sheetName, matrix, i, attendance, score});
      }
    }
    if (!candidates.length) throw new Error('No recognizable Name header found in workbook.');
    candidates.sort((a,b) => b.score - a.score);
    const {matrix, i, attendance} = candidates[0];
    const used = new Set();
    const headers = matrix[i].map((v,j) => {
      let key = String(v ?? '').trim() || `Column ${j+1}`;
      const base = key; let n = 2;
      while (used.has(key)) key = `${base} ${n++}`;
      used.add(key); return key;
    });
    const nameIndex = headers.findIndex(k => /^(name|studentname|employeename|fullname|businessname|company|client|lead|title)$/i.test(k.replace(/[^a-z0-9]/gi,''))); 
    return matrix.slice(i+1).filter(row => {
      const name = String(row[nameIndex] ?? '').trim();
      return name && !/^(total|grand total|name|student name|employee name)(?:\s*[:\d].*)?$/i.test(name);
    }).map(row => {
      const record = Object.fromEntries(headers.map((key,j) => [key, String(row[j] ?? '').trim()]));
      if (attendance) {
        const statusKey = headers.find(k => /^status$/i.test(k));
        const remarksKey = headers.find(k => /^remarks?$/i.test(k));
        if (statusKey) { record['Attendance Status'] = record[statusKey]; delete record[statusKey]; }
        if (remarksKey) {
          record['Attendance Remarks'] = record[remarksKey]; delete record[remarksKey];
          const phone = record['Attendance Remarks'].match(/(?:ph(?:one)?|mobile|mob|contact)\s*[:.\-]?\s*(\+?\d[\d ()-]{8,16}\d)/i);
          const fallback = record['Attendance Remarks'].match(/(?:\+91[ -]?)?[6-9]\d{9}(?!\d)/);
          if ((phone || fallback) && !getLeadField(record,'phone')) record.Phone = (phone ? phone[1] : fallback[0]).trim();
        }
        record.Status = 'Pending'; record.Remarks = '';
      }
      return record;
    });
  }

  async function handleCsvUpload(file) {
    if (!file) return;
    try {
      let rows;
      if (/\.xlsx?$/i.test(file.name)) {
        if (!window.XLSX) throw new Error('Excel reader unavailable. Check internet connection and reload.');
        rows = excelRows(XLSX.read(await file.arrayBuffer(), {type:'array'}));
      } else if (/\.csv$/i.test(file.name)) {
        rows = await new Promise((resolve,reject) => Papa.parse(file, {header:true, skipEmptyLines:'greedy', complete:r => resolve(r.data), error:reject}));
      } else throw new Error('Choose a CSV, XLS or XLSX file.');
      const next = normalizeRows(rows);
      if (!next.length) throw new Error('No lead records found.');
      flushDraft();
      saveToLocalStorage();
      campaignId = String(Date.now()) + Math.random().toString(36).slice(2,6);
      campaigns.push({id:campaignId,name:file.name.replace(/\.[^.]+$/,''),file:file.name,leads:next,webhook:''});
      refreshCampaigns();
      leads = next;
      currentFileName = file.name;
      activeLeadIndex = 0; currentFilter = 'All'; searchQuery = ''; mode='all'; $('viewMode').value='all';
      elSearchInput.value = '';
      document.querySelectorAll('.pill').forEach(p => p.classList.toggle('active', p.dataset.filter === 'All'));
      elFileName.textContent = currentFileName;
      // A new file may not match the old webhook's row mapping.
      webhookUrl = ''; localStorage.removeItem(STORAGE_KEY_WEBHOOK); updateSyncDot();
      saveToLocalStorage(); applyFilters();
      showToast(`Loaded ${leads.length} leads from ${file.name}`);
    } catch (err) { showToast('Import failed: ' + err.message); }
  }

  function exportUpdatedCsv() {
    flushDraft();
    if (!leads.length) return;
    const csvString = Papa.unparse(exportRows(), {escapeFormulae:true});
    const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const baseName = currentFileName.replace(/\.(csv|xlsx?)$/i, '');
    link.href = url;
    link.download = `${baseName}_updated_remarks.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('Exported updated CSV with Remarks!');
  }

  function updateSyncDot() {
    elSyncDot.classList.toggle('connected', Boolean(webhookUrl));
    elWebhookInput.value = webhookUrl;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function bindEvents() {
    // CSV File Upload
    elCsvInput.addEventListener('change', (e) => {
      const file = e.target.files[0];
      handleCsvUpload(file);
      e.target.value = '';
    });

    // Export CSV
    elExportBtn.addEventListener('click', exportUpdatedCsv);

    // Search
    elSearchInput.addEventListener('input', (e) => {
      flushDraft();
      searchQuery = e.target.value;
      applyFilters();
    });

    // Filter Pills
    elFilterPills.addEventListener('click', (e) => {
      const pill = e.target.closest('.pill');
      if (!pill) return;
      document.querySelectorAll('.pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      flushDraft();
      currentFilter = pill.dataset.filter;
      applyFilters();
    });

    // Status Buttons
    elStatusSelector.addEventListener('click', (e) => {
      const btn = e.target.closest('.status-btn');
      if (!btn) return;
      document.querySelectorAll('.status-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      scheduleDraft();
    });

    // Quick Remark Chips
    document.querySelectorAll('.chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const current = elRemarksTextarea.value.trim();
        const addition = chip.dataset.text;
        elRemarksTextarea.value = current ? `${current} | ${addition}` : addition;
        scheduleDraft();
      });
    });

    // Remarks Input typing indicator
    elRemarksTextarea.addEventListener('input', () => {
      scheduleDraft();
    });

    // Save Buttons
    elBtnSaveOnly.addEventListener('click', () => saveCurrentLead(false));
    elBtnSaveAndNext.addEventListener('click', () => saveCurrentLead(true));

    // Prev / Next Navigation
    elBtnPrevLead.addEventListener('click', goToPrevLead);
    elBtnNextLead.addEventListener('click', goToNextLead);

    document.addEventListener('keydown', e => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.target.closest('input, textarea, select, button, [contenteditable]') || !elSyncModal.classList.contains('hidden') || elActiveCard.classList.contains('hidden')) return;
      if (e.key === 'ArrowLeft' && !elBtnPrevLead.disabled) { e.preventDefault(); goToPrevLead(); }
      if (e.key === 'ArrowRight' && !elBtnNextLead.disabled) { e.preventDefault(); goToNextLead(); }
    });

    // Modal controls
    elBtnGoogleSyncModal.addEventListener('click', () => {
      elSyncModal.classList.remove('hidden');
    });
    elBtnCloseModal.addEventListener('click', () => {
      elSyncModal.classList.add('hidden');
    });
    elBtnSaveWebhook.addEventListener('click', () => {
      webhookUrl = elWebhookInput.value.trim();
      localStorage.setItem(STORAGE_KEY_WEBHOOK, webhookUrl);
      saveToLocalStorage();
      updateSyncDot();
      elSyncModal.classList.add('hidden');
      showToast(webhookUrl ? 'Google Sheet Sync connected!' : 'Webhook cleared');
    });
    elBtnClearWebhook.addEventListener('click', () => {
      webhookUrl = '';
      localStorage.removeItem(STORAGE_KEY_WEBHOOK);
      saveToLocalStorage();
      updateSyncDot();
      elSyncModal.classList.add('hidden');
      showToast('Disconnected Google Sheet Sync');
    });
  }


  function phoneKey(l) { const d=getLeadField(l,'phone').replace(/\D/g,''); return d.length>=10 ? d.slice(-10) : ''; }
  function duplicateKeys(){const seen=new Set(), dup=new Set(); for(const l of leads){const k=phoneKey(l); if(!k)continue; if(seen.has(k))dup.add(k); seen.add(k);} return dup;}
  function refreshCampaigns(){ $('campaign').replaceChildren(...campaigns.map(c=>new Option(c.name,c.id))); $('campaign').value=campaignId; }
  function logEvent(l,kind,status,remarks){(l._history ||= []).push({at:new Date().toISOString(),kind,status,remarks});}
  function scheduleDraft(){clearTimeout(draftTimer); elSaveIndicator.textContent='Saving locally…'; draftTimer=setTimeout(()=>{flushDraft(); updateStats(); renderLeadList();},400);}
  function flushDraft(){clearTimeout(draftTimer); const l=leads[activeLeadIndex]; if(!l || elActiveCard.classList.contains('hidden'))return; const status=document.querySelector('.status-btn.selected')?.dataset.status || l.Status; const notes=elRemarksTextarea.value.trim(); if(status!==l.Status || notes!==(l.Remarks||'')){l.Status=status;l.Remarks=notes;logEvent(l,'Draft updated',status,notes); if(saveToLocalStorage())elSaveIndicator.textContent='Auto-saved locally';}}
  function renderV2(l){ $('callback').value=l._callback||''; $('jumpLead').max=filteredIndices.length; $('jumpLead').value=filteredIndices.indexOf(activeLeadIndex)+1; const dup=duplicateKeys().has(phoneKey(l)); $('duplicateNotice').hidden=!dup; $('duplicateNotice').textContent=dup?'Duplicate phone number in this campaign — verify before calling.':''; const hist=$('historyList'); hist.replaceChildren(); for(const e of [...(l._history||[])].reverse()){const div=document.createElement('div');div.className='history-entry';div.textContent=`${new Date(e.at).toLocaleString()} · ${e.kind} · ${e.status||''} — ${e.remarks||''}`;hist.append(div);} if(!hist.children.length)hist.textContent='No activity recorded yet.'; }
  function exportRows(){return leads.map(l=>({...Object.fromEntries(Object.entries(l).filter(([k])=>!k.startsWith('_'))), 'Next Callback':l._callback||'', 'Calling History':(l._history||[]).map(e=>`${e.at} ${e.kind}: ${e.status} ${e.remarks}`).join('\n')}));}
  function bindV2(){
    $('campaign').onchange=()=>{flushDraft();saveToLocalStorage();const c=campaigns.find(c=>c.id===$('campaign').value);if(!c)return;campaignId=c.id;leads=c.leads;currentFileName=c.file;webhookUrl=c.webhook||'';activeLeadIndex=0;currentFilter='All';searchQuery='';elSearchInput.value='';mode='all';$('viewMode').value='all';document.querySelectorAll('.pill').forEach(p=>p.classList.toggle('active',p.dataset.filter==='All'));elFileName.textContent=currentFileName;updateSyncDot();saveToLocalStorage();applyFilters();};
    $('renameCampaign').onclick=()=>{const c=campaigns.find(c=>c.id===campaignId);if(!c)return;const n=prompt('Campaign name',c.name);if(n?.trim()){c.name=n.trim();saveToLocalStorage();refreshCampaigns();}};
    $('viewMode').onchange=()=>{flushDraft();mode=$('viewMode').value;applyFilters();};
    $('dailyTarget').onchange=()=>{localStorage.setItem(V2+'_target',$('dailyTarget').value);updateStats();};
    $('callback').onchange=()=>{flushDraft();const l=leads[activeLeadIndex];if(!l)return;l._callback=$('callback').value;logEvent(l,'Callback changed',l.Status,l._callback);saveToLocalStorage();renderV2(l);};
    $('clearCallback').onclick=()=>{$('callback').value='';$('callback').onchange();};
    $('jumpGo').onclick=()=>{flushDraft();const i=Number($('jumpLead').value)-1;if(Number.isInteger(i)&&filteredIndices[i]!==undefined){activeLeadIndex=filteredIndices[i];renderLeadList();renderActiveLead();}};
    $('exportExcel').onclick=()=>{flushDraft();if(!window.XLSX)return showToast('Excel library unavailable.');if(!leads.length)return;const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(exportRows()),'Leads');XLSX.writeFile(wb,currentFileName.replace(/\.[^.]+$/,'')+'_updated.xlsx');};
    elExportBtn.addEventListener('pointerdown',flushDraft);window.addEventListener('pagehide',flushDraft);
    let install;window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();install=e;$('installApp').hidden=false;});$('installApp').onclick=async()=>{if(install){await install.prompt();install=null;$('installApp').hidden=true;}};
    if('serviceWorker' in navigator && location.protocol!=='file:')navigator.serviceWorker.register('sw.js').catch(()=>{});
    let lastDue='';setInterval(()=>{const due=leads.filter(l=>l._callback&&new Date(l._callback)<=new Date());const key=due.map(l=>l._callback).join('|');if(due.length&&key!==lastDue)showToast(`${due.length} callback(s) due in this campaign`);lastDue=key;},30000);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
