import * as pdfjsLib from './vendor/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;

const $ = (id) => document.getElementById(id);
const el = {
  numbers: $('numbers'), file: $('file'), drop: $('drop'), clearAll: $('clearAll'),
  fileList: $('fileList'), analyze: $('analyze'), status: $('status'),
  results: $('results'), tbody: $('tbody'),
  kReq: $('kReq'), kOk: $('kOk'), kDup: $('kDup'), kMiss: $('kMiss'),
  notes: $('notes'), generate: $('generate'), output: $('output'),
  outSummary: $('outSummary'), outList: $('outList'), open: $('openPdf'), download: $('downloadPdf')
};

let files = [];      // { file, key }
let records = [];    // resultado da análise
let analysis = null; // { requested, byNf }
let blobUrl = null;

/* ---------- utilidades ---------- */
const normNum = (s) => String(s).replace(/^0+/, '') || '0';
const fmtSize = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const plural = (n, s, p) => n + ' ' + (n === 1 ? s : p);

function showStatus(type, msg) {
  el.status.className = 'status show ' + type;
  el.status.textContent = msg;
}
function hideStatus() { el.status.className = 'status'; el.status.textContent = ''; }

function requestedNumbers() {
  const found = el.numbers.value.match(/\d+/g) || [];
  const seen = new Set(), out = [];
  for (const raw of found) {
    const key = normNum(raw);
    if (!seen.has(key)) { seen.add(key); out.push({ raw, key }); }
  }
  return out;
}

/* Mesma regra do app.py: procura "Nº", "N°" ou "No" seguido do número da NF (6 a 9 dígitos). */
const PATTERNS = [
  /(?<![A-Za-zÀ-ÿ])N[º°o]\s*\.?\s*0*(\d{6,9})/gi,
  /(?<![A-Za-zÀ-ÿ])N[º°o]\s*[-:]?\s*0*(\d{6,9})/gi
];

function pickInvoiceNumber(text) {
  const counts = new Map(); // preserva a ordem de aparição
  for (const re of PATTERNS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      const n = String(parseInt(m[1], 10));
      counts.set(n, (counts.get(n) || 0) + 1);
    }
  }
  let best = null, bestCount = 0;
  for (const [n, c] of counts) { if (c > bestCount) { best = n; bestCount = c; } }
  return best;
}

async function readInvoice(file) {
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjsLib.getDocument({ data });
  const doc = await task.promise;
  try {
    const pages = doc.numPages;
    let text = '';
    for (let p = 1; p <= Math.min(2, pages); p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      text += tc.items.map((i) => i.str + (i.hasEOL ? '\n' : ' ')).join('') + '\n';
    }
    return { nf: pickInvoiceNumber(text), pages };
  } finally {
    task.destroy();
  }
}

/* ---------- arquivos ---------- */
function resetResults() {
  analysis = null; records = [];
  el.results.classList.remove('show');
  el.output.classList.remove('show');
  el.tbody.textContent = '';
  if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = null; }
}

function addFiles(list) {
  let ignored = 0;
  for (const f of list) {
    const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
    if (!isPdf) { ignored++; continue; }
    const key = f.name + '|' + f.size + '|' + f.lastModified;
    if (!files.some((x) => x.key === key)) files.push({ file: f, key });
  }
  resetResults();
  renderFiles();
  if (ignored) showStatus('error', plural(ignored, 'arquivo ignorado', 'arquivos ignorados') + ': só PDFs são aceitos.');
  else hideStatus();
}

function renderFiles() {
  el.fileList.textContent = '';
  files.forEach((item, idx) => {
    const li = document.createElement('li');
    const name = document.createElement('span'); name.className = 'fname'; name.textContent = item.file.name;
    const size = document.createElement('span'); size.className = 'fsize'; size.textContent = fmtSize(item.file.size);
    const rm = document.createElement('button');
    rm.type = 'button'; rm.className = 'icon-btn small'; rm.setAttribute('aria-label', 'Remover ' + item.file.name);
    rm.innerHTML = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    rm.addEventListener('click', () => { files.splice(idx, 1); resetResults(); renderFiles(); hideStatus(); });
    li.append(name, size, rm);
    el.fileList.appendChild(li);
  });
  el.fileList.parentElement.classList.toggle('has-files', files.length > 0);
  $('fileCount').textContent = files.length ? plural(files.length, 'arquivo carregado', 'arquivos carregados') : 'Nenhum arquivo selecionado';
  el.analyze.disabled = files.length === 0;
  el.clearAll.disabled = files.length === 0;
}

el.file.addEventListener('change', () => { addFiles(Array.from(el.file.files)); el.file.value = ''; });
el.clearAll.addEventListener('click', () => { files = []; resetResults(); renderFiles(); hideStatus(); });
el.numbers.addEventListener('input', () => { if (analysis) { resetResults(); hideStatus(); } });

['dragenter', 'dragover'].forEach((ev) => el.drop.addEventListener(ev, (e) => { e.preventDefault(); el.drop.classList.add('drag'); }));
['dragleave', 'drop'].forEach((ev) => el.drop.addEventListener(ev, (e) => { e.preventDefault(); el.drop.classList.remove('drag'); }));
el.drop.addEventListener('drop', (e) => addFiles(Array.from(e.dataTransfer.files || [])));

/* ---------- análise ---------- */
function badge(kind, text) {
  const s = document.createElement('span'); s.className = 'badge ' + kind; s.textContent = text; return s;
}
function addRow(nf, name, pages, kind, label) {
  const tr = document.createElement('tr');
  const cells = [nf, name, pages];
  cells.forEach((v, i) => {
    const td = document.createElement('td'); td.textContent = v;
    if (i === 0) td.className = 'nfcell';
    tr.appendChild(td);
  });
  const td = document.createElement('td'); td.appendChild(badge(kind, label)); tr.appendChild(td);
  el.tbody.appendChild(tr);
}

el.analyze.addEventListener('click', async () => {
  const requested = requestedNumbers();
  if (!files.length) return showStatus('error', 'Adicione os PDFs antes de analisar.');
  if (!requested.length) return showStatus('error', 'Informe pelo menos um número de nota fiscal.');

  resetResults();
  el.analyze.disabled = true;
  records = [];
  const errors = [];
  for (let i = 0; i < files.length; i++) {
    showStatus('info', `Lendo arquivos… ${i + 1} de ${files.length}`);
    const f = files[i].file;
    try {
      const { nf, pages } = await readInvoice(f);
      records.push({ file: f, name: f.name, nf, pages });
    } catch (err) {
      errors.push(f.name + ': ' + (err && err.message ? err.message : err));
    }
  }
  el.analyze.disabled = false;

  const byNf = new Map();
  for (const r of records) if (r.nf) { if (!byNf.has(r.nf)) byNf.set(r.nf, []); byNf.get(r.nf).push(r); }
  analysis = { requested, byNf };

  let ok = 0, dup = 0, miss = 0;
  for (const { raw, key } of requested) {
    const m = byNf.get(key) || [];
    if (m.length === 1) { ok++; addRow(raw, m[0].name, m[0].pages, 'ok', 'Encontrada'); }
    else if (m.length > 1) { dup++; m.forEach((r) => addRow(raw, r.name, r.pages, 'warn', 'Duplicidade: conferir')); }
    else { miss++; addRow(raw, '—', '—', 'miss', 'Não encontrada'); }
  }
  el.kReq.textContent = requested.length; el.kOk.textContent = ok; el.kDup.textContent = dup; el.kMiss.textContent = miss;

  const unreadable = records.filter((r) => !r.nf).map((r) => r.name);
  const notes = [];
  if (unreadable.length) notes.push('Sem número de NF identificado (PDF escaneado ou fora do padrão): ' + unreadable.join(', ') + '.');
  if (errors.length) notes.push('Não foi possível ler: ' + errors.join(' | ') + '.');
  el.notes.textContent = notes.join(' ');
  el.notes.hidden = notes.length === 0;

  el.generate.disabled = ok === 0;
  el.results.classList.add('show');
  if (ok === 0) showStatus('error', 'Nenhuma nota foi localizada de forma única nos arquivos enviados.');
  else if (dup || miss || errors.length || unreadable.length) showStatus('info', 'Análise concluída com pontos de atenção. Confira a tabela antes de gerar o PDF.');
  else showStatus('success', 'Análise concluída: todas as notas foram encontradas.');
});

/* ---------- geração do PDF único ---------- */
el.generate.addEventListener('click', async () => {
  if (!analysis) return;
  const toMerge = [], dups = [], missing = [];
  for (const { raw, key } of analysis.requested) {
    const m = analysis.byNf.get(key) || [];
    if (m.length === 1) toMerge.push({ raw, rec: m[0] });
    else if (m.length > 1) dups.push(raw);
    else missing.push(raw);
  }
  if (!toMerge.length) return showStatus('error', 'Nenhuma nota foi localizada de forma única.');

  el.generate.disabled = true;
  showStatus('info', 'Gerando o PDF único…');
  try {
    const out = await PDFLib.PDFDocument.create();
    let totalPages = 0;
    for (const { rec } of toMerge) {
      const src = await PDFLib.PDFDocument.load(await rec.file.arrayBuffer(), { ignoreEncryption: true });
      const pages = await out.copyPages(src, src.getPageIndices());
      pages.forEach((p) => out.addPage(p));
      totalPages += pages.length;
    }
    const bytes = await out.save();
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    blobUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));

    const d = new Date(), p2 = (n) => String(n).padStart(2, '0');
    const fileName = `Notas_selecionadas_${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.pdf`;

    el.open.href = blobUrl;
    el.download.href = blobUrl; el.download.download = fileName;
    el.outSummary.textContent = `PDF único com ${plural(toMerge.length, 'nota', 'notas')} e ${plural(totalPages, 'página', 'páginas')}, na ordem informada.`;
    el.outList.textContent = '';
    toMerge.forEach(({ raw, rec }) => {
      const li = document.createElement('li');
      li.textContent = `NF ${raw}: ${rec.name} (${plural(rec.pages, 'página', 'páginas')})`;
      el.outList.appendChild(li);
    });
    const warn = [];
    if (dups.length) warn.push('Ficaram de fora por terem mais de um PDF: ' + dups.join(', ') + '.');
    if (missing.length) warn.push('Não encontradas e ignoradas: ' + missing.join(', ') + '.');
    $('outWarn').textContent = warn.join(' ');
    $('outWarn').hidden = warn.length === 0;

    el.output.classList.add('show');
    hideStatus();
    el.output.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (err) {
    showStatus('error', 'Não foi possível criar o PDF: ' + (err && err.message ? err.message : err));
  } finally {
    el.generate.disabled = false;
  }
});

renderFiles();
