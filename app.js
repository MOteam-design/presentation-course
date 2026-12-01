/* Курс «Презентация, которую досмотрят» — общий плеер курса. */
const COURSE = window.COURSE;
const STORAGE_KEY = 'slide-patrol-course-v1';
const CURATOR_CODE = 'kurator';
const CURATOR_API = () => String(window.CURATOR_API || '').replace(/\/+$/, '');
const CURATOR_ACCESS = () => String(window.CURATOR_ACCESS_CODE || 'kurs');
const state = {
  current: { lesson: 1, section: 'mini', index: 0 },
  start: true,
  curator: false,
  curatorUnlocked: false,
  activeTrainer: null,
  notesTimer: null,
  pendingUpload: null,
  pendingVideo: null,
  remoteTimers: {}
};

function esc(value) {
  return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function findLesson(id) {
  return COURSE.lessons.find(l => Number(l.id) === Number(id));
}
function findMini(lesson, index) {
  return lesson.minis[Number(index)];
}
function clampIndex(lesson, section, index) {
  if (section === 'mini') return Math.max(0, Math.min(Number(index) || 0, lesson.minis.length - 1));
  return 0;
}
function fmtTime(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/* ---------- ученик ---------- */
const STUDENT_KEY = 'slide-patrol-student-v1';
let student = loadStudent();
function loadStudent() {
  try {
    const s = JSON.parse(localStorage.getItem(STUDENT_KEY) || 'null');
    if (s && s.name) return s;
  } catch (e) {}
  return null;
}
function storeStudent(s) {
  student = s;
  try { localStorage.setItem(STUDENT_KEY, JSON.stringify(s)); } catch (e) {}
}
function newStudentId() {
  return 'u-' + Math.random().toString(36).slice(2, 7) + Date.now().toString(36).slice(-4);
}
function ensureStudentGate() {
  if (student || state.curator) return;
  openStudentGate();
}
function openStudentGate() {
  if (document.getElementById('studentGate')) return;
  const el = document.createElement('div');
  el.id = 'studentGate';
  el.className = 'student-gate';
  el.innerHTML = `<div class="student-card" role="dialog" aria-modal="true" aria-labelledby="studentGateTitle">
    <div class="eyebrow">Патруль слайдов · знакомство</div>
    <h1 id="studentGateTitle">Как тебя зовут?</h1>
    <p id="studentGateHint">Имя нужно куратору: он проверяет работы и должен знать, чья это. Номер ученика присвоится автоматически — его увидишь ты и куратор.</p>
    <label class="visually-hidden" for="studentName">Как тебя зовут</label>
    <input id="studentName" maxlength="40" placeholder="Имя" autocomplete="off" aria-describedby="studentGateHint" value="${esc(student ? student.name : '')}">
    <button class="btn primary" data-action="saveStudent">${student ? 'Сохранить имя' : 'Начать курс'} →</button>
    <small>Имя и номер сохранятся в этом браузере. Позже имя можно сменить.</small>
  </div>`;
  document.body.appendChild(el);
  const input = document.getElementById('studentName');
  input.focus();
  input.select();
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); saveStudentProfile(); }
  });
}
function saveStudentProfile() {
  const input = document.getElementById('studentName');
  const name = (input ? input.value : '').trim().replace(/\s+/g, ' ');
  if (name.length < 2) { toast('Напиши имя — хотя бы две буквы.'); if (input) input.focus(); return; }
  const isNew = !student;
  const s = {
    name,
    id: student ? student.id : newStudentId(),
    createdAt: student ? student.createdAt : new Date().toISOString()
  };
  storeStudent(s);
  const gate = document.getElementById('studentGate');
  if (gate) gate.remove();
  render();
  toast(isNew ? `Привет, ${name}!` : 'Имя обновлено.');
}

/* ---------- прогресс ---------- */
let progress = loadProgress();
function blankLesson() {
  return {
    minis: {},
    trainer: { used: 0, attempts: [], passed: false, needsReview: false, reviewed: [], round: 1 },
    homework: { tasks: {}, notes: '', done: false, submission: null, topic: '', topicBatch: 0 }
  };
}
function loadProgress() {
  let p = null;
  try { p = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch (e) {}
  if (!p || !p.lessons) p = { lessons: {}, last: null };
  COURSE.lessons.forEach(l => {
    if (!p.lessons[l.id]) p.lessons[l.id] = blankLesson();
    const rec = p.lessons[l.id];
    rec.minis = rec.minis || {};
    rec.trainer = Object.assign({ used: 0, attempts: [], passed: false, needsReview: false, reviewed: [], round: 1 }, rec.trainer || {});
    rec.trainer.attempts = Array.isArray(rec.trainer.attempts) ? rec.trainer.attempts : [];
    rec.trainer.reviewed = Array.isArray(rec.trainer.reviewed) ? rec.trainer.reviewed : [];
    rec.homework = Object.assign({ tasks: {}, notes: '', done: false, submission: null, topic: '', topicBatch: 0 }, rec.homework || {});
  });
  return p;
}
function saveProgress() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(progress)); } catch (e) {}
}
function lessonRec(id) { return progress.lessons[id]; }
function miniRec(lessonId, miniId) {
  const r = lessonRec(lessonId);
  r.minis[miniId] = r.minis[miniId] || { done: false, time: 0 };
  return r.minis[miniId];
}
function miniDone(lessonId, miniId) { return !!miniRec(lessonId, miniId).done; }
function trainerPassed(lessonId) { return !!lessonRec(lessonId).trainer.passed; }
function homeworkSubmission(lessonId) { return lessonRec(lessonId).homework.submission; }
function homeworkApproved(lessonId) {
  const s = homeworkSubmission(lessonId);
  return !!(s && s.status === 'approved');
}
function homeworkDone(lessonId) {
  const rec = lessonRec(lessonId).homework;
  const lesson = findLesson(lessonId);
  const selfCheck = Number(lessonId) <= 3 || (lesson && lesson.homework.curator === false);
  if (selfCheck) return !!rec.done || homeworkApproved(lessonId);
  return !!rec.done && homeworkApproved(lessonId);
}
function lessonStats(lesson) {
  const r = lessonRec(lesson.id);
  const total = lesson.minis.length + 2;
  let done = 0;
  lesson.minis.forEach(m => { if (r.minis[m.id]?.done) done++; });
  if (r.trainer.passed) done++;
  if (homeworkDone(lesson.id)) done++;
  return { total, done, complete: done === total };
}
function courseStats() {
  let total = 0, done = 0;
  COURSE.lessons.forEach(l => {
    const s = lessonStats(l);
    total += s.total;
    done += s.done;
  });
  return { total, done, percent: total ? Math.round(done / total * 100) : 0 };
}
function thresholdFor(lesson) {
  return Math.ceil((lesson.trainer.quizMax || 10) * 0.7);
}
function allReviewed(lesson) {
  return lesson.minis.every(m => lessonRec(lesson.id).trainer.reviewed.includes(m.id));
}

/* ---------- навигация ---------- */
function hashFor(loc) {
  return `#/lesson/${loc.lesson}/${loc.section}/${loc.index || 0}`;
}
function parseHash(hash) {
  if (/^#\/start\/?$/.test(String(hash || ''))) return { start: true };
  if (/^#\/curator\/?$/.test(String(hash || ''))) return { curator: true };
  const m = String(hash || '').match(/^#\/lesson\/(\d+)\/(mini|trainer|homework)(?:\/(\d+))?/);
  if (!m) return null;
  return { lesson: Number(m[1]), section: m[2], index: Number(m[3] || 0) };
}
function openStart(push = true) {
  state.start = true;
  state.curator = false;
  state.activeTrainer = null;
  closeMobileMenu();
  if (push && location.hash !== '#/start') history.pushState(null, '', '#/start');
  render();
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
}
function openCurator(push = true) {
  state.start = false;
  state.curator = true;
  state.curatorUnlocked = sessionStorage.getItem('slide-patrol-curator-unlocked') === '1';
  state.activeTrainer = null;
  closeMobileMenu();
  if (push && location.hash !== '#/curator') history.pushState(null, '', '#/curator');
  render();
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
}
function openLocation(loc, push = true) {
  const lesson = findLesson(loc.lesson);
  if (!lesson) return;
  state.start = false;
  state.curator = false;
  state.pendingUpload = null;
  let section = loc.section;
  if (!['mini', 'trainer', 'homework'].includes(section)) section = 'mini';
  let index = clampIndex(lesson, section, loc.index);
  state.current = { lesson: lesson.id, section, index };
  progress.last = state.current;
  saveProgress();
  if (push) {
    const target = hashFor(state.current);
    if (location.hash !== target) history.pushState(null, '', target);
  }
  state.activeTrainer = null;
  closeMobileMenu();
  render();
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
}
function go(lessonId, section, index = 0) {
  openLocation({ lesson: Number(lessonId), section, index: Number(index) }, true);
}
function goToCurrentLesson(section, index = 0) {
  go(state.current.lesson, section, index);
}
function nextLesson() {
  const id = Number(state.current.lesson);
  if (id < 5) go(id + 1, 'mini', 0);
  else go(5, 'homework', 0);
}

/* ---------- отрисовка ---------- */
const navEl = document.getElementById('lessonNav');
const contentEl = document.getElementById('content');
const crumbsEl = document.getElementById('crumbs');
const sidebar = document.getElementById('sidebar');
const backdrop = document.getElementById('backdrop');

function render() {
  ensureStudentGate();
  renderNav();
  if (state.curator) {
    renderTop(null);
    renderCuratorPage();
    renderProgress();
    return;
  }
  if (state.start) {
    renderTop(null);
    renderContentStart();
    renderProgress();
    return;
  }
  const lesson = findLesson(state.current.lesson) || COURSE.lessons[0];
  renderTop(lesson);
  renderContent(lesson);
  renderProgress();
}

function renderNav() {
  const startLink = `<button class="nav-start ${state.start && !state.curator ? 'active' : ''}" data-action="start">
    <span class="nav-start-icon">★</span>
    <span><b>Старт</b><small>Цель курса</small></span>
  </button>`;
  navEl.innerHTML = startLink + COURSE.lessons.map(lesson => {
    const stats = lessonStats(lesson);
    const active = !state.start && !state.curator && lesson.id === state.current.lesson;
    const status = stats.complete ? '✓' : stats.done ? `${stats.done}/${stats.total}` : '';
    const statusCls = stats.complete ? 'done' : stats.done ? 'progress' : '';
    const subs = [
      ...lesson.minis.map((m, i) => {
        const isActive = active && state.current.section === 'mini' && state.current.index === i;
        const done = miniDone(lesson.id, m.id);
        return `<a href="${hashFor({ lesson: lesson.id, section: 'mini', index: i })}"
          data-goto="${lesson.id}/mini/${i}" class="${isActive ? 'active' : ''} ${done ? 'done' : ''}">
          <span class="sdot"></span><span>Мини-лекция ${i + 1}</span></a>`;
      }),
      `<a href="${hashFor({ lesson: lesson.id, section: 'trainer', index: 0 })}" data-goto="${lesson.id}/trainer/0"
        class="${active && state.current.section === 'trainer' ? 'active' : ''} ${trainerPassed(lesson.id) ? 'done' : ''}">
        <span class="sdot"></span><span>Тренажёр</span></a>`,
      `<a href="${hashFor({ lesson: lesson.id, section: 'homework', index: 0 })}" data-goto="${lesson.id}/homework/0"
        class="${active && state.current.section === 'homework' ? 'active' : ''} ${homeworkDone(lesson.id) ? 'done' : ''}">
        <span class="sdot"></span><span>Домашнее задание</span></a>`
    ].join('');
    return `<div class="lesson-group ${active ? 'active open' : ''}" data-lesson="${lesson.id}" style="--lesson-color:${lesson.color}">
      <button class="lesson-head" data-lesson-head="${lesson.id}" aria-expanded="${active}">
        <span class="lesson-num">${lesson.num}</span>
        <span class="lesson-name"><b>${esc(lesson.title)}</b><small>${esc(lesson.subtitle)}</small></span>
        <span class="lesson-state ${statusCls}">${status}</span>
        <span class="lesson-caret" aria-hidden="true"></span>
      </button>
      <div class="subnav">${subs}</div>
    </div>`;
  }).join('');
}

function renderTop(lesson) {
  if (!lesson) {
    crumbsEl.textContent = state.curator ? 'Кабинет куратора' : 'Старт курса · цель и маршрут';
    return;
  }
  const sectionName = state.current.section === 'mini' ? `Мини-лекция ${state.current.index + 1}` :
    state.current.section === 'trainer' ? 'Тренажёр' : 'Домашнее задание';
  crumbsEl.textContent = `Занятие ${lesson.num} · ${lesson.title} · ${sectionName}`;
}

function nextStepLabel() {
  for (const lesson of COURSE.lessons) {
    const r = lessonRec(lesson.id);
    const mini = lesson.minis.find(m => !r.minis[m.id]?.done);
    if (mini) return `занятие ${lesson.num} · мини-лекция «${mini.title}»`;
    if (!r.trainer.passed) return `занятие ${lesson.num} · тренажёр`;
    if (!homeworkDone(lesson.id)) return `занятие ${lesson.num} · домашнее задание`;
  }
  return '';
}
function renderProgress() {
  const stats = courseStats();
  document.getElementById('progressLabel').textContent = stats.percent + '%';
  document.getElementById('topPercent').textContent = stats.percent + '%';
  document.getElementById('progressBar').style.width = stats.percent + '%';
  document.getElementById('topBar').style.width = stats.percent + '%';
  const doneLessons = COURSE.lessons.filter(l => lessonStats(l).complete).length;
  const next = nextStepLabel();
  document.getElementById('progressHint').textContent = doneLessons === COURSE.lessons.length
    ? 'Курс пройден полностью'
    : next ? `Дальше: ${next}` : 'Начни с первого занятия';
}

function renderHero(lesson) {
  const stats = lessonStats(lesson);
  const selfCheck = lesson.id <= 3 || lesson.homework.curator === false;
  const minisLabel = lesson.minis.length === 1 ? '1 мини-лекция' : `${lesson.minis.length} мини-лекции`;
  return `<div class="lesson-hero" style="--lesson-color:${lesson.color}">
    <div class="hero-kicker">Занятие ${lesson.num} · ${esc(lesson.title)}</div>
    <h1>${esc(lesson.title)}</h1>
    <p class="sub">${esc(lesson.subtitle)}</p>
    <div class="hero-meta">
      <span class="chip">${minisLabel}</span>
      <span class="chip ${trainerPassed(lesson.id) ? 'good' : ''}">${trainerPassed(lesson.id) ? 'Тренажёр пройден' : 'Тренажёр'}</span>
      <span class="chip ${homeworkDone(lesson.id) ? 'good' : ''}">${selfCheck ? (homeworkDone(lesson.id) ? 'Самопроверка пройдена' : 'Домашнее задание') : homeworkApproved(lesson.id) ? 'ДЗ проверено' : homeworkSubmission(lesson.id) ? (homeworkSubmission(lesson.id).status === 'revise' ? 'ДЗ на доработке' : 'ДЗ на проверке') : 'Домашнее задание'}</span>
      <span class="chip">${stats.done} из ${stats.total} разделов</span>
    </div>
    <p class="hero-note">${esc(lesson.description)}</p>
  </div>`;
}

function renderContentStart() {
  const stats = courseStats();
  const last = progress.last && findLesson(progress.last.lesson) ? progress.last : null;
  const doneLessons = COURSE.lessons.filter(l => lessonStats(l).complete).length;
  const allDone = doneLessons === COURSE.lessons.length;
  const lastLesson = last ? findLesson(last.lesson) : null;
  const lastSection = last && last.section === 'homework' ? 'домашнее задание' : last && last.section === 'trainer' ? 'тренажёр' : 'мини-лекцию';
  const cta = allDone ? 'Пройти курс ещё раз' : last ? `Продолжить: занятие ${lastLesson.num}` : 'Начать курс';
  const ctaAction = allDone ? 'begin' : last ? 'continue' : 'begin';
  contentEl.innerHTML = `<section class="start-page">
    <div class="start-hero">
      <div class="start-copy">
        <div class="eyebrow">Курс · 5 занятий · 10–15 лет</div>
        <h1>Сделай презентацию,<br><em>которую досмотрят</em></h1>
        <p class="start-lead">К финалу у тебя будет <b>7 слайдов</b> и выступление на <b>3–4 минуты</b>. Такое, что учитель упадёт в обморок от того, как классно ты это сделал. <span>В хорошем смысле.</span></p>
        <div class="start-actions">
          <button class="btn primary" data-action="${ctaAction}">${cta} →</button>
          ${last && !allDone ? '<button class="btn ghost" data-action="begin">Начать с начала</button>' : ''}
        </div>
        ${last ? `<p class="start-return">Ты остановился на: занятие ${lastLesson.num} · ${esc(lastSection)}. Продолжим с этого места.</p>` : ''}
        <p class="start-student">Привет, <b>${esc(student ? student.name : '')}</b>! <button class="link-btn" data-action="renameStudent">сменить имя</button></p>
      </div>
      <div class="start-poster" aria-hidden="true">
        <div class="poster-duo">
          <img class="poster-avatar av-pixel" src="assets/characters/pixel.jpg" alt="">
          <img class="poster-avatar av-sketch" src="assets/characters/sketch.jpg" alt="">
        </div>
        <div class="poster-tile poster-slides"><b>07</b><span>слайдов</span></div>
        <div class="poster-tile poster-time"><b>3–4</b><span>минуты</span></div>
        <div class="poster-spark">✦</div>
      </div>
    </div>

    <div class="start-outcomes">
      <div class="start-outcome"><span class="outcome-num">01</span><h3>7 слайдов</h3><p>Семь слайдов, которые складываются в одну историю.</p></div>
      <div class="start-outcome"><span class="outcome-num">02</span><h3>3–4 минуты</h3><p>Выступление, которое не читают со слайда.</p></div>
      <div class="start-outcome"><span class="outcome-num">03</span><h3>Разбор куратора</h3><p>Что уже хорошо и что улучшить — в семейной группе.</p></div>
    </div>

    <div class="start-steps">
      <h2>Как это будет</h2>
      <div class="start-step"><b>1</b><div><h3>Смотри короткие видео</h3><p>Около минуты: одна мысль, один пример, без воды.</p></div></div>
      <div class="start-step"><b>2</b><div><h3>Тренируйся на плохих слайдах</h3><p>Выбирай лучший вариант и находи ошибки. Ошибка — не страшно: сразу увидишь, как надо.</p></div></div>
      <div class="start-step"><b>3</b><div><h3>Собирай свою презентацию</h3><p>После каждого занятия — один шаг домашки. К финалу — готовая презентация и выступление.</p></div></div>
    </div>
  </section>`;
}

function renderCuratorPage() {
  if (CURATOR_API()) {
    const src = `${CURATOR_API()}/curator?code=${encodeURIComponent(CURATOR_CODE)}`;
    contentEl.innerHTML = `<section class="curator-page curator-remote">
      <div class="curator-page-head">
        <div><div class="eyebrow">Кабинет куратора · локальный сервер</div><h1>Проверка работ</h1>
        <p>Работы приходят сюда с сайта. ИИ-проверка запускается автоматически, решение остаётся за вами.</p></div>
        <a class="btn ghost" href="${esc(src)}" target="_blank" rel="noopener">Открыть в новой вкладке</a>
      </div>
      <iframe class="curator-frame" src="${esc(src)}" title="Кабинет куратора"></iframe>
    </section>`;
    return;
  }
  if (!state.curatorUnlocked) {
    contentEl.innerHTML = `<section class="curator-login">
      <div class="curator-login-mark">К</div>
      <div class="eyebrow">Патруль слайдов · служебный вход</div>
      <h1>Кабинет куратора</h1>
      <p>Здесь лежат работы учеников. Проверь слайд, напиши комментарий и прими работу или верни на доработку.</p>
      <div class="curator-login-row"><label class="visually-hidden" for="curatorCode">Код куратора</label><input id="curatorCode" type="password" placeholder="Код куратора" autocomplete="off"><button class="btn primary" data-action="unlockCurator">Войти</button></div>
      <p class="hint">Код куратора выдан отдельно. Если забыли — смотрите памятку «Куратор — как проверить работу».</p>
    </section>`;
    return;
  }
  const items = COURSE.lessons.map(lesson => ({ lesson, sub: homeworkSubmission(lesson.id) })).filter(x => x.sub);
  const pending = items.filter(x => x.sub.status === 'pending').length;
  const approved = items.filter(x => x.sub.status === 'approved').length;
  contentEl.innerHTML = `<section class="curator-page">
    <div class="curator-page-head">
      <div><div class="eyebrow">Кабинет куратора · проверка работ</div><h1>Что сдали ученики</h1><p>Работы сохраняются в этом браузере. Проверь совпадение с темой занятия и дай развёрнутый комментарий.</p></div>
      <button class="btn ghost" data-action="lockCurator">Выйти</button>
    </div>
    <div class="curator-kpis">
      <div><b>${pending}</b><span>ждут проверки</span></div>
      <div><b>${approved}</b><span>принято</span></div>
      <div><b>${items.length}</b><span>всего работ</span></div>
    </div>
    ${items.length ? `<div class="curator-list">${items.map(({lesson, sub}) => renderCuratorReview(lesson, sub)).join('')}</div>` : `<div class="curator-empty"><b>Пока пусто</b><p>Когда ученик сдаст слайд на странице домашнего задания, работа появится здесь.</p></div>`}
  </section>`;
  attachCuratorPageEvents();
}
function renderCuratorReview(lesson, sub) {
  const st = statusClass(sub.status);
  return `<article class="curator-review ${st}" data-review-lesson="${lesson.id}">
    <div class="curator-review-head">
      <div><span class="curator-review-num">Занятие ${lesson.num}</span><h2>${esc(lesson.title)}</h2><p>${esc(lesson.subtitle)}</p></div>
      <span class="curator-status ${st}">${statusText(sub.status)}</span>
    </div>
    <div class="curator-review-grid">
      <div class="curator-work">
        <div class="curator-file" data-curator-file="${esc(sub.id)}" data-file-type="${esc(sub.fileType)}">
          <span class="submission-file-icon">${sub.fileType === 'application/pdf' ? '📄' : '🖼'}</span>
          <div><b>${esc(sub.fileName)}</b><small>${esc(sub.student)}${sub.studentId ? ` · № ${esc(sub.studentId)}` : ''} · ${fileKind(sub.fileType)} · ${Math.round((sub.fileSize || 0) / 1024)} КБ</small><span class="submission-loading">Загружаем превью…</span></div>
        </div>
        ${sub.note ? `<p class="submission-note">«${esc(sub.note)}»</p>` : ''}
        <div class="curator-rubric">
          <b>На что смотреть</b>
          <ul><li>Тема занятия совпадает с работой.</li><li>Одна мысль на слайде, главное видно сразу.</li><li>Заголовок — утверждение, оформление не спорит.</li><li>Что уже хорошо и что улучшить.</li></ul>
        </div>
        <button class="btn ghost small" data-action="exportSubmission" data-lesson="${lesson.id}">Скачать пакет для проверки</button>
      </div>
      <div class="curator-review-form">
        <label for="curatorFeedback-${lesson.id}">Комментарий ученику</label>
        <textarea id="curatorFeedback-${lesson.id}" class="curator-feedback-input" placeholder="Что хорошо, что улучшить и что сделать дальше...">${esc(sub.feedback || '')}</textarea>
        <div class="curator-form-actions">
          <button class="btn ghost small" data-action="curatorTemplate" data-lesson="${lesson.id}">Шаблон комментария</button>
          <span class="hint">Комментарий увидит ученик.</span>
        </div>
        <div class="curator-review-actions">
          <button class="btn ghost" data-action="curatorRevise" data-lesson="${lesson.id}">На доработку</button>
          <button class="btn primary" data-action="curatorApprove" data-lesson="${lesson.id}">Принять работу</button>
        </div>
      </div>
    </div>
  </article>`;
}
function attachCuratorPageEvents() {
  document.querySelectorAll('[data-curator-file]').forEach(hydrateCuratorFile);
}
async function hydrateCuratorFile(el) {
  const id = el.dataset.curatorFile;
  const type = el.dataset.fileType;
  const loading = el.querySelector('.submission-loading');
  try {
    const payload = await loadCuratorFile(id);
    if (!payload) { if (loading) loading.textContent = 'Файл не найден в этом браузере'; return; }
    if (type === 'application/pdf') {
      if (loading) loading.outerHTML = `<a class="submission-open" href="${payload.dataUrl}" target="_blank" rel="noopener">Открыть PDF</a>`;
    } else {
      const img = document.createElement('img');
      img.src = payload.dataUrl; img.alt = payload.name || 'Работа ученика';
      if (loading) loading.replaceWith(img);
    }
  } catch (e) { if (loading) loading.textContent = 'Превью недоступно'; }
}
function unlockCurator() {
  const input = document.getElementById('curatorCode');
  if ((input && input.value.trim()) === CURATOR_CODE) {
    sessionStorage.setItem('slide-patrol-curator-unlocked', '1');
    state.curatorUnlocked = true;
    render();
    toast('Кабинет куратора открыт');
  } else { toast('Неверный код куратора'); }
}
function lockCurator() {
  sessionStorage.removeItem('slide-patrol-curator-unlocked');
  state.curatorUnlocked = false;
  render();
}
function reviewSubmission(lessonId, status) {
  const lesson = findLesson(lessonId);
  const sub = homeworkSubmission(lessonId);
  if (!sub) return;
  const ta = document.getElementById('curatorFeedback-' + lessonId);
  const feedback = (ta && ta.value || '').trim();
  if (!feedback) { toast('Сначала напиши комментарий ученику.'); return; }
  sub.feedback = feedback;
  sub.status = status;
  sub.reviewedAt = new Date().toISOString();
  saveProgress();
  render();
  toast(status === 'approved' ? `Работа принята: занятие ${lesson.num}` : `Работа возвращена: занятие ${lesson.num}`);
}
function fillCuratorTemplate(lessonId) {
  const ta = document.getElementById('curatorFeedback-' + lessonId);
  if (!ta) return;
  ta.value = 'Что хорошо:\n— \n\nЧто улучшить:\n— \n\nСледующий шаг:\n— ';
  ta.focus();
}
async function exportSubmission(lessonId) {
  const lesson = findLesson(lessonId);
  const sub = homeworkSubmission(lessonId);
  if (!sub) return;
  let file = null;
  try { file = await loadCuratorFile(sub.id); } catch (e) {}
  const pack = { course: COURSE.title, lesson: lesson.num, lessonTitle: lesson.title, submission: sub, file };
  const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `curator-lesson-${lesson.num}-${sub.student || 'student'}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Пакет скачан. Его можно передать куратору.');
}

function renderContent(lesson) {
  let body = '';
  if (state.current.section === 'mini') body = renderMini(lesson, state.current.index);
  else if (state.current.section === 'trainer') body = renderTrainer(lesson);
  else body = renderHomework(lesson);
  contentEl.innerHTML = body;
  if (state.current.section === 'mini') attachVideo(lesson, findMini(lesson, state.current.index));
  if (state.current.section === 'homework') attachHomeworkEvents(lesson);
  if (state.current.section === 'trainer' && state.activeTrainer) attachTrainerFrame();
}

/* ---------- мини-лекция ---------- */
function renderMini(lesson, index) {
  const mini = findMini(lesson, index);
  const rec = miniRec(lesson.id, mini.id);
  const reviewed = lessonRec(lesson.id).trainer.reviewed.includes(mini.id);
  const reviewMode = lessonRec(lesson.id).trainer.needsReview && !reviewed;
  const nextLabel = index < lesson.minis.length - 1 ? 'Следующая мини-лекция' : 'К тренажёру';
  const nextTarget = index < lesson.minis.length - 1 ? `mini/${index + 1}` : 'trainer/0';
  return `<section class="section" data-mini="${mini.id}">
    <div class="section-head">
      <div>
        <div class="eyebrow">Занятие ${lesson.num} · ${esc(lesson.title)} · ${esc(mini.duration)}</div>
        <h2>${esc(mini.title)}</h2>
        <p>${esc(mini.summary)}</p>
        <div class="mini-links">
          <a class="chip" href="${hashFor({ lesson: lesson.id, section: 'trainer', index: 0 })}" data-goto="${lesson.id}/trainer/0">Тренажёр</a>
          <a class="chip" href="${hashFor({ lesson: lesson.id, section: 'homework', index: 0 })}" data-goto="${lesson.id}/homework/0">Домашнее задание</a>
        </div>
      </div>
      <span class="chip ${rec.done ? 'good' : ''}">${rec.done ? 'Изучено' : 'Видео'}</span>
    </div>
    <div class="video-box">
      <video id="lessonVideo" controls preload="metadata" playsinline poster="${esc(mini.poster)}">
        <source src="${esc(mini.video)}" type="video/mp4">
      </video>
    </div>
    <div class="video-caption">
      <span class="resume-badge" id="resumeBadge"></span>
      <span class="hint">${reviewMode ? 'Режим повторения: досмотри мини-лекцию, чтобы открыть следующую попытку.' : 'Смотри видео и отмечай главное. Прогресс сохраняется.'}</span>
    </div>
    ${mini.note ? `<div class="mini-note"><b>Как устроено занятие</b><span>${esc(mini.note)}</span></div>` : ''}
    <div class="points">
      ${mini.points.map((p, i) => `<div class="point"><i>${i + 1}</i><span>${esc(p)}</span></div>`).join('')}
    </div>
    <div class="section-nav">
      <div class="row">
        ${rec.done ? '<span class="section-done"><span class="tick">✓</span> Мини-лекция изучена</span>' : ''}
        ${reviewMode ? '<button class="btn ghost" data-action="markReviewed">Я повторил материал</button>' : ''}
      </div>
      <div class="row">
        ${!rec.done ? '<button class="btn ghost" data-action="markMini">Я посмотрел</button>' : ''}
        <button class="btn primary" data-goto="${lesson.id}/${nextTarget}">${nextLabel} →</button>
      </div>
    </div>
  </section>`;
}

function attachVideo(lesson, mini) {
  const video = document.getElementById('lessonVideo');
  if (!video) return;
  const rec = miniRec(lesson.id, mini.id);
  const badge = document.getElementById('resumeBadge');
  let lastSaved = 0;
  video.addEventListener('loadedmetadata', () => {
    if (!rec.done && rec.time > 3 && rec.time < video.duration - 5) {
      video.currentTime = rec.time;
      if (badge) {
        badge.textContent = `Продолжить с ${fmtTime(rec.time)}`;
        badge.classList.add('show');
      }
    }
  });
  video.addEventListener('timeupdate', () => {
    if (video.currentTime - lastSaved >= 4 || video.paused) {
      lastSaved = video.currentTime;
      const r = miniRec(lesson.id, mini.id);
      r.time = Math.min(video.currentTime, video.duration || video.currentTime);
      saveProgress();
    }
  });
  video.addEventListener('ended', () => {
    const r = miniRec(lesson.id, mini.id);
    r.done = true;
    r.time = video.duration || 0;
    const t = lessonRec(lesson.id).trainer;
    if (t.needsReview && !t.reviewed.includes(mini.id)) {
      t.reviewed.push(mini.id);
      toast('Повторение засчитано. Тренажёр снова доступен, когда пройдены все мини-лекции.');
    } else {
      toast('Мини-лекция изучена');
    }
    saveProgress();
    render();
  });
}

function markMiniDone(lessonId, miniId) {
  const lesson = findLesson(lessonId);
  const r = miniRec(lessonId, miniId);
  r.done = true;
  saveProgress();
  const t = lessonRec(lessonId).trainer;
  if (t.needsReview && !t.reviewed.includes(miniId)) t.reviewed.push(miniId);
  toast(t.needsReview ? 'Повторение засчитано' : 'Мини-лекция изучена');
  render();
}

/* ---------- тренажёр ---------- */
function trainerAttemptsHtml(lesson) {
  const t = lessonRec(lesson.id).trainer;
  if (!t.attempts.length) return '';
  return `<div class="attempts">${t.attempts.map((a, i) => {
    const pass = a.quizScore >= a.threshold;
    return `<span class="attempt-chip ${pass ? 'pass' : 'fail'}">Попытка ${a.attempt}: ${a.quizScore}/${a.quizMax}${pass ? ' ✓' : ''}</span>`;
  }).join('')}</div>`;
}
function reviewListHtml(lesson) {
  const t = lessonRec(lesson.id).trainer;
  return `<div class="review-list">${lesson.minis.map((m) => {
    const done = t.reviewed.includes(m.id);
    return `<div class="review-item ${done ? 'done' : ''}">
      <span class="mark">${done ? '✓' : ''}</span>
      <a href="${hashFor({ lesson: lesson.id, section: 'mini', index: lesson.minis.indexOf(m) })}" data-goto="${lesson.id}/mini/${lesson.minis.indexOf(m)}">${esc(m.title)}</a>
      <span class="hint">${done ? 'повторено' : 'нужно повторить'}</span>
    </div>`;
  }).join('')}</div>`;
}
function lastAttempt(lesson) {
  const t = lessonRec(lesson.id).trainer;
  return t.attempts[t.attempts.length - 1];
}

function renderTrainer(lesson) {
  if (state.activeTrainer && state.activeTrainer.lesson === lesson.id) {
    const t = lessonRec(lesson.id).trainer;
    return `<section class="section">
      <div class="section-head">
        <div><div class="eyebrow">Тренажёр · занятие ${lesson.num}</div><h2>${esc(lesson.trainer.label)}</h2>
        <p>Проходи уровни: принципы → лучший слайд → пять ошибок${lesson.trainer.challenge ? ' → бонус' : ''}.</p></div>
        <span class="chip current">Попытка ${state.activeTrainer.attempt} из 3</span>
      </div>
      <div class="trainer-stage" id="trainerStage">
        <div class="trainer-bar"><span><b>Идёт попытка ${state.activeTrainer.attempt}</b> · не закрывай окно до результата</span>
          <button class="btn small ghost" data-action="cancelTrainer">Выйти</button></div>
        <iframe id="trainerFrame" title="Тренажёр" src="${esc(state.activeTrainer.src)}" scrolling="no"></iframe>
      </div>
    </section>`;
  }

  const t = lessonRec(lesson.id).trainer;
  const threshold = thresholdFor(lesson);
  const max = lesson.trainer.quizMax || 10;
  const last = lastAttempt(lesson);
  const reviewed = allReviewed(lesson);
  const locked = t.used >= 3 && !t.passed;
  const rules = `<div class="rules">
    <h3>Как пройти тренажёр</h3>
    <ul>
      <li>Нужно не меньше <b>${threshold} из ${max}</b> правильных ответов — это 70%.</li>
      <li>Всего <b>3 попытки</b>. После неудачной попытки сначала повтори мини-лекции.</li>
      <li>«Найди пять ошибок» — отдельная практика; зачёт идёт по ${max} вопросам.</li>
    </ul>
  </div>`;
  const challenge = lesson.trainer.challenge || '';
  const roadmap = `<div class="trainer-roadmap ${challenge ? 'four' : ''}">
    <div class="trainer-step"><span class="trainer-step-num">1</span><b>Принципы</b><small>Короткая разминка: что важно помнить.</small></div>
    <div class="trainer-step"><span class="trainer-step-num">2</span><b>${max} примеров</b><small>Выбери лучший слайд из трёх.</small></div>
    <div class="trainer-step"><span class="trainer-step-num">3</span><b>5 ошибок</b><small>Найди, что мешает конкретному слайду.</small></div>
    ${challenge ? `<div class="trainer-step trainer-step-bonus"><span class="trainer-step-num">4</span><b>Бонус</b><small>${esc(challenge)}</small></div>` : ''}
  </div>`;

  if (t.passed) {
    const best = t.attempts.reduce((a, b) => (b.quizScore > a.quizScore ? b : a), t.attempts[0] || {});
    return `<section class="section">
      <div class="section-head">
        <div><div class="eyebrow">Тренажёр · занятие ${lesson.num}</div><h2>${esc(lesson.trainer.label)}</h2>
        <p>Можно возвращаться к тренажёру в любое время.</p></div>
        <span class="chip good">Пройден</span>
      </div>
      <div class="result-card pass">
        <h3>Тренажёр пройден</h3>
        <div class="big-score">${best.quizScore} / ${max}</div>
        <p>Порог ${threshold} / ${max}. Ошибки в «найди пять»: ${best.errorsScore} / 5. Следующий шаг — домашнее задание.</p>
      </div>
      ${trainerAttemptsHtml(lesson)}
      <div class="section-nav"><span class="hint">Можно пройти ещё раз, чтобы закрепить.</span>
        <div class="row"><button class="btn ghost" data-action="repeatPassed">Ещё раз</button>
        <button class="btn primary" data-goto="${lesson.id}/homework/0">К домашнему заданию →</button></div>
      </div>
    </section>`;
  }

  if (locked) {
    return `<section class="section">
      <div class="section-head">
        <div><div class="eyebrow">Тренажёр · занятие ${lesson.num}</div><h2>${esc(lesson.trainer.label)}</h2>
        <p>Три попытки закончились. Чтобы открыть новый круг, повтори все мини-лекции занятия.</p></div>
        <span class="chip">${t.used} / 3</span>
      </div>
      <div class="result-card locked">
        <h3>Попытки закончились</h3>
        <p>${last ? `Последняя попытка: ${last.quizScore} / ${max}.` : ''} Повтори материал — и начни новый круг из трёх попыток.</p>
      </div>
      ${reviewListHtml(lesson)}
      <div class="section-nav"><span class="hint">${reviewed ? 'Материал повторён. Можно начать новый круг.' : 'Повтори все мини-лекции занятия.'}</span>
        <button class="btn primary" data-action="newRound" ${reviewed ? '' : 'disabled'}>Начать новый круг</button>
      </div>
    </section>`;
  }

  const retryBlocked = t.needsReview && !reviewed;
  return `<section class="section">
    <div class="section-head">
      <div><div class="eyebrow">Тренажёр · занятие ${lesson.num}</div><h2>${esc(lesson.trainer.label)}</h2>
      <p>Сначала принципы, потом примеры и пять ошибок${challenge ? ' — и бонусное задание' : ''}.</p></div>
      <span class="chip">${t.used} из 3 попыток</span>
    </div>
    ${roadmap}
    ${rules}
    ${trainerAttemptsHtml(lesson)}
    ${last && t.needsReview ? `<div class="result-card fail">
      <h3>Пока не хватает</h3>
      <div class="big-score">${last.quizScore} / ${max}</div>
      <p>Нужно ${threshold}. Повтори мини-лекции, чтобы открыть следующую попытку.</p>
    </div>${reviewListHtml(lesson)}` : ''}
    <div class="section-nav">
      <span class="hint">${retryBlocked ? 'Сначала повтори все мини-лекции занятия.' : t.used ? `Следующая — попытка ${t.used + 1} из 3.` : 'Начни с повторения принципов.'}</span>
      <div class="row">
        ${t.needsReview ? `<button class="btn ghost" data-action="reviewFirst">Повторить материал</button>` : ''}
        <button class="btn primary" data-action="startTrainer" ${retryBlocked ? 'disabled' : ''}>
          ${t.used ? `Попытка ${t.used + 1} из 3` : 'Начать тренажёр'} →
        </button>
      </div>
    </div>
  </section>`;
}

function startTrainer() {
  const lesson = findLesson(state.current.lesson);
  const t = lessonRec(lesson.id).trainer;
  if (t.used >= 3 && !t.passed) return;
  if (t.needsReview && !allReviewed(lesson)) return;
  const src = `${lesson.trainer.src}${lesson.trainer.src.includes('?') ? '&' : '?'}attempt=${Date.now()}`;
  state.activeTrainer = { lesson: lesson.id, attempt: t.used + 1, src };
  render();
}
function attachTrainerFrame() {
  const iframe = document.getElementById('trainerFrame');
  if (!iframe) return;
  // The frame posts a result when its final screen is reached.
}
function handleTrainerResult(data) {
  const lesson = findLesson(data.lesson);
  if (!lesson || !state.activeTrainer || state.activeTrainer.lesson !== lesson.id) return;
  const t = lessonRec(lesson.id).trainer;
  const quizMax = Number(data.quizMax) || lesson.trainer.quizMax || 10;
  const quizScore = Number(data.quizScore) || 0;
  const threshold = Math.ceil(quizMax * 0.7);
  const pass = quizScore >= threshold;
  const alreadyPassed = !!t.passed;
  t.used += 1;
  t.attempts.push({
    attempt: t.used,
    quizScore,
    quizMax,
    errorsScore: Number(data.errorsScore) || 0,
    errorsMax: Number(data.errorsMax) || 5,
    threshold,
    pass,
    at: new Date().toISOString()
  });
  if (!alreadyPassed) {
    t.passed = pass;
    t.needsReview = !pass && t.used >= 3;
  }
  if (pass) {
    t.passed = true;
    t.needsReview = false;
  }
  t.reviewed = [];
  saveProgress();
  state.activeTrainer = null;
  render();
  if (pass) toast('Тренажёр пройден. Переходи к домашнему заданию.');
  else if (alreadyPassed) toast('Тренажёр уже пройден. Результат сохранён.');
  else toast(t.used >= 3 ? 'Три попытки закончились. Повтори материал.' : 'Пока не хватает. Повтори мини-лекции и попробуй снова.');
}

function cancelTrainer() {
  state.activeTrainer = null;
  render();
}
function newRound() {
  const lesson = findLesson(state.current.lesson);
  const t = lessonRec(lesson.id).trainer;
  t.used = 0;
  t.attempts = [];
  t.needsReview = false;
  t.reviewed = [];
  t.round += 1;
  saveProgress();
  render();
  toast(`Новый круг: 3 попытки.`);
}
function reviewFirst() {
  const lesson = findLesson(state.current.lesson);
  const t = lessonRec(lesson.id).trainer;
  const idx = lesson.minis.findIndex(m => !t.reviewed.includes(m.id));
  go(lesson.id, 'mini', idx < 0 ? 0 : idx);
}

/* ---------- домашнее задание и куратор ---------- */
const CURATOR_DB = 'slide-patrol-curator-files-v1';
function curatorDB() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) { reject(new Error('no indexedDB')); return; }
    const req = indexedDB.open(CURATOR_DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains('files')) req.result.createObjectStore('files');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function saveCuratorFile(id, payload) {
  const db = await curatorDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').put(payload, id);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}
async function loadCuratorFile(id) {
  const db = await curatorDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readonly');
    const req = tx.objectStore('files').get(id);
    req.onsuccess = () => { db.close(); resolve(req.result || null); };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}
async function deleteCuratorFile(id) {
  try {
    const db = await curatorDB();
    await new Promise((resolve) => {
      const tx = db.transaction('files', 'readwrite');
      tx.objectStore('files').delete(id);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); resolve(); };
    });
  } catch (e) {}
}
function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}
function nl2br(value) { return esc(value || '').replace(/\n/g, '<br>'); }
function fileKind(type) {
  const t = String(type || '');
  if (t === 'application/pdf') return 'PDF';
  if (t.includes('presentation') || t.includes('powerpoint')) return 'PPTX';
  if (t.startsWith('video/')) return 'видео';
  return 'изображение';
}
function fileIcon(type) {
  const t = String(type || '');
  if (t.startsWith('video/')) return '🎬';
  if (t.includes('presentation') || t.includes('powerpoint') || t === 'application/pdf') return '📄';
  return '🖼';
}
function statusText(status) {
  return ({
    approved: 'Проверено',
    revise: 'Нужно доработать',
    ready: 'ИИ проверил · ждёт куратора',
    reviewing: 'ИИ проверяет',
    error: 'Ошибка проверки',
    pending: 'Ждёт проверки'
  })[status] || 'Ждёт проверки';
}
function statusClass(status) {
  if (status === 'approved') return 'approved';
  if (status === 'revise') return 'revise';
  if (status === 'ready') return 'ready';
  if (status === 'reviewing') return 'reviewing';
  if (status === 'error') return 'error';
  return 'pending';
}

function renderSubmissionFile(sub) {
  const remote = !!sub.remoteId;
  const url = remote ? `${CURATOR_API()}/files/${encodeURIComponent(sub.remoteId)}` : '';
  const videoUrl = remote && sub.videoName ? `${CURATOR_API()}/files/${encodeURIComponent(sub.remoteId)}/video` : '';
  const isImage = String(sub.fileType || '').startsWith('image/');
  const presentation = remote
    ? `<div class="submission-file">
        <span class="submission-file-icon">${fileIcon(sub.fileType)}</span>
        <div><b>${esc(sub.fileName)}</b><small>${fileKind(sub.fileType)} · ${Math.round((sub.fileSize || 0) / 1024)} КБ · отправлено куратору</small></div>
        ${isImage ? `<img class="submission-thumb" src="${esc(url)}" alt="Работа ученика">` : ''}
        <a class="submission-open" href="${esc(url)}" target="_blank" rel="noopener">Открыть</a>
      </div>`
    : `<div class="submission-file" id="submissionPreview" data-file-id="${esc(sub.id)}" data-file-type="${esc(sub.fileType)}">
        <span class="submission-file-icon">${fileIcon(sub.fileType)}</span>
        <div><b>${esc(sub.fileName)}</b><small>${fileKind(sub.fileType)} · ${Math.round((sub.fileSize || 0) / 1024)} КБ</small></div>
        <span class="submission-loading">Загружаем превью…</span>
      </div>`;
  const video = sub.videoName
    ? `<div class="submission-file submission-file-video">
        <span class="submission-file-icon">🎬</span>
        <div><b>${esc(sub.videoName)}</b><small>видео выступления · ${Math.round((sub.videoSize || 0) / 1024)} КБ</small></div>
        ${remote ? `<video class="submission-video" src="${esc(videoUrl)}" controls preload="metadata"></video>` : `<div id="submissionVideo" data-video-id="${esc(sub.videoId || '')}"><span class="submission-loading">Загружаем видео…</span></div>`}
      </div>`
    : '';
  return presentation + video;
}
function renderCuratorBox(lesson) {
  const h = lessonRec(lesson.id).homework;
  const sub = h.submission;
  const status = sub ? sub.status : 'new';
  const approved = status === 'approved';
  const pending = status === 'pending' || status === 'reviewing' || status === 'ready';
  const revise = status === 'revise';
  const failed = status === 'error';
  const canUpload = !sub || revise || failed;
  const deck = lesson.id >= 4;
  const final = lesson.id === 5;
  const uploadPreview = state.pendingUpload
    ? `<div class="upload-preview">${state.pendingUpload.dataUrl && String(state.pendingUpload.type).startsWith('image/') ? `<img src="${state.pendingUpload.dataUrl}" alt="Выбранный слайд">` : ''}<b>${esc(state.pendingUpload.name)}</b><small>${Math.round(state.pendingUpload.size / 1024)} КБ</small></div>`
    : '';
  const videoPreview = state.pendingVideo
    ? `<div class="upload-preview upload-video-preview"><video src="${state.pendingVideo.dataUrl}" controls preload="metadata"></video><b>${esc(state.pendingVideo.name)}</b><small>${Math.round(state.pendingVideo.size / 1024)} КБ</small></div>`
    : '';
  return `<div class="curator-card ${statusClass(status)}">
    <div class="curator-head">
      <div><span class="curator-badge">Куратор</span><h3>${final ? 'Сдай финальную работу' : 'Сдай презентацию на проверку'}</h3>
      <p>${final ? 'Куратор оценит презентацию и выступление по четырём критериям: мысль и структура, заголовки и текст, визуальные доказательства, подача.' : 'Куратор оценит все 7 слайдов по трём критериям: мысль и структура, заголовки и текст, визуальные доказательства.'}</p></div>
      <span class="curator-status ${statusClass(status)}">${status === 'new' ? 'Не сдано' : statusText(status)}</span>
    </div>
    ${sub ? `<div class="submission-box">
      ${renderSubmissionFile(sub)}
      ${sub.student ? `<p class="submission-meta">Ученик: <b>${esc(sub.student)}</b>${sub.studentId ? ` · № ${esc(sub.studentId)}` : ''}</p>` : ''}
      ${sub.note ? `<p class="submission-note">«${esc(sub.note)}»</p>` : ''}
      ${sub.feedback ? `<div class="curator-feedback"><b>Комментарий куратора</b><p>${nl2br(sub.feedback)}</p></div>` : ''}
      <div class="submission-actions">
        ${pending ? `<button class="btn ghost" data-action="withdrawSubmission">Отозвать</button>` : ''}
        ${revise || failed ? `<button class="btn primary" data-action="replaceSubmission">Исправить и отправить снова</button>` : ''}
        ${approved ? `<span class="submission-check">✓ Работа принята</span>` : ''}
      </div>
    </div>` : ''}
    ${canUpload ? `<div class="upload-box">
      ${revise ? '<p class="upload-hint">Исправь работу и прикрепи новые файлы.</p>' : ''}
      ${final ? '<p class="upload-hint">Нужны оба файла: презентация и видео выступления.</p>' : '<p class="upload-hint">Нужна полная презентация: все 7 слайдов одним файлом.</p>'}
      ${!CURATOR_API() ? '<p class="upload-hint upload-warning">Это публичная версия сайта. Работа сохранится только в этом браузере — куратор увидит её при сдаче через локальный мостик.</p>' : ''}
      <p class="upload-student">Работа уйдёт от имени <b>${esc(student ? student.name : 'Ученик')}</b> · № ${esc(student ? student.id : '—')}</p>
      <label class="upload-zone" for="hwFile">
        <input type="file" id="hwFile" accept="${deck ? '.pptx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation' : 'image/*,.pdf'}" hidden>
        <span class="upload-plus">＋</span>
        <span><b>${deck ? 'Презентация: PPTX или PDF' : 'Выбери фото или PDF'}</b><small>${deck ? 'Все 7 слайдов · до 20 МБ' : 'Слайд, скриншот или готовая работа · до 12 МБ'}</small></span>
      </label>
      <div id="uploadPreview">${uploadPreview}</div>
      ${final ? `<label class="upload-zone upload-zone-video" for="hwVideo">
        <input type="file" id="hwVideo" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm" hidden>
        <span class="upload-plus">▶</span>
        <span><b>Видео выступления</b><small>MP4, MOV или WebM · до 80 МБ</small></span>
      </label>
      <div id="videoPreview">${videoPreview}</div>` : ''}
      <div class="upload-fields">
        <textarea id="hwFileNote" class="curator-note" maxlength="500" placeholder="${deck ? 'Что важно проверить? Например: «Я не уверен, что вывод звучит как действие»' : 'Что важно проверить? Например: «Я не уверен, что заголовок — мысль»'}">${esc(sub && sub.note ? sub.note : '')}</textarea>
      </div>
      <button class="btn primary" data-action="submitHomework">${final ? 'Отправить финальную работу →' : deck ? 'Отправить презентацию →' : 'Отправить куратору →'}</button>
    </div>` : ''}
  </div>`;
}

function topicBatchCount(hw) {
  if (!hw.topicsPerPage) return 1;
  return hw.topics.reduce((m, t) => Math.max(m, t.batch || 0), 0) + 1;
}
function visibleTopics(hw, batch) {
  if (!hw.topicsPerPage) return hw.topics;
  return hw.topics.filter(t => (t.batch || 0) === Number(batch || 0));
}
function renderTopicChoices(lesson) {
  const hw = lesson.homework;
  if (!hw.topics || !hw.topics.length) return '';
  const rec = lessonRec(lesson.id).homework;
  const chosen = rec.topic || '';
  const guide = hw.guide ? `<a class="hw-link" href="${esc(hw.guide)}" download>Как пользоваться шаблонами (Word)</a>` : '';

  if (chosen) {
    const t = hw.topics.find(x => x.id === chosen);
    const isOwn = chosen === 'own';
    if (t || isOwn) {
      const title = isOwn ? hw.ownTopic.title : t.title;
      const subject = isOwn ? 'Своя тема' : t.subject;
      const hook = isOwn ? hw.ownTopic.prompt : t.hook;
      const template = isOwn ? hw.ownTopic.template : t.template;
      const color = isOwn ? '#475569' : t.color;
      return `<div class="topics-block topics-chosen">
        <div class="topics-head">
          <div><div class="eyebrow">Шаг 1 · тема</div><h3>Тема выбрана</h3>
          <p>Осталось скачать пример, собрать информацию и оформить титул. Передумал — нажми «Сменить тему».</p></div>
          <button class="btn small ghost" data-action="changeTopic">Сменить тему</button>
        </div>
        <div class="topics-chosen-grid">
          <article class="topic-card chosen topic-card-single" style="--topic-color:${esc(color)}">
            <div class="topic-top"><span class="topic-subject">${esc(subject)}</span><span class="topic-num">${isOwn ? '+' : '✓'}</span></div>
            <h4>${esc(title)}</h4>
            <p class="topic-hook">${esc(hook)}</p>
            <div class="topic-actions">
              <a class="btn small primary" href="${esc(template)}" download data-topic-template="${lesson.id}">Скачать пример →</a>
            </div>
          </article>
          <aside class="hw-next">
            <div class="eyebrow">Что дальше</div>
            <ol class="hw-next-list">
              <li>Скачай пример темы.</li>
              <li>Собери информацию и продумай структуру.</li>
              <li>Оформи титул и отметь пункты.</li>
            </ol>
            <button class="btn small ghost" data-action="scrollChecklist">К чек-листу ↓</button>
          </aside>
        </div>
      </div>`;
    }
  }

  const batch = Number(rec.topicBatch) || 0;
  const batches = topicBatchCount(hw);
  const left = Math.max(0, batches - 1 - batch);
  const list = visibleTopics(hw, batch);
  const countText = hw.topicsPerPage
    ? `${hw.topics.length} тем в банке, на экране ${list.length}. В каждой есть пример с девочкой и мальчиком. Шаблон готов: останется вписать своё.`
    : 'Шесть тем из школьной программы — или своя. В каждой есть пример с девочкой и мальчиком, чтобы было за что зацепиться. Шаблон уже готов: останется вписать своё.';
  return `<div class="topics-block">
    <div class="topics-head">
      <div><div class="eyebrow">Шаг 1 · тема</div><h3>Выбери тему итоговой презентации</h3>
      <p>${countText}</p></div>
      <div class="topics-tools">
        ${hw.topicsPerPage ? `<button class="btn small ghost" data-action="refreshTopics" ${left ? '' : 'disabled'}>↻ Обновить темы${left ? ` · ещё ${left}` : ' · всё'}</button>` : ''}
        ${guide}
      </div>
    </div>
    <div class="topic-grid">
      ${list.map((t, i) => `<article class="topic-card" style="--topic-color:${esc(t.color)}">
        <div class="topic-top"><span class="topic-subject">${esc(t.subject)}</span><span class="topic-num">${String(i + 1).padStart(2, '0')}</span></div>
        <h4>${esc(t.title)}</h4>
        <p class="topic-hook">${esc(t.hook)}</p>
        <p class="topic-example">${esc(t.example)}</p>
        <div class="topic-actions">
          <button class="btn small primary" data-action="chooseTopic" data-topic-id="${esc(t.id)}">Выбрать</button>
          <a class="topic-download" href="${esc(t.template)}" download data-topic-template="${lesson.id}">↓ Скачать пример</a>
        </div>
      </article>`).join('')}
      ${hw.ownTopic ? `<article class="topic-card topic-own">
        <div class="topic-top"><span class="topic-subject">Своя тема</span><span class="topic-num">+</span></div>
        <h4>${esc(hw.ownTopic.title)}</h4>
        <p class="topic-hook">${esc(hw.ownTopic.prompt)}</p>
        <p class="topic-example">Пустой шаблон с подсказками на каждом слайде — для темы, которую выберешь сам.</p>
        <div class="topic-actions">
          <button class="btn small primary" data-action="chooseTopic" data-topic-id="own">Выбрать</button>
          <a class="topic-download" href="${esc(hw.ownTopic.template)}" download data-topic-template="${lesson.id}">↓ Скачать пустой шаблон</a>
        </div>
      </article>` : ''}
    </div>
  </div>`;
}

function renderHomework(lesson) {
  const h = lessonRec(lesson.id).homework;
  const sub = h.submission;
  const auto = lesson.homework.auto || {};
  if (sub && auto.submit != null) h.tasks[auto.submit] = true;
  const doneCount = lesson.homework.tasks.filter((_, i) => h.tasks[i]).length;
  const all = doneCount === lesson.homework.tasks.length;
  const approved = homeworkApproved(lesson.id);
  const deck = lesson.id >= 4 && lesson.homework.curator !== false;
  const final = lesson.id === 5;
  const canProceed = deck ? all && approved : all;
  const good = deck ? approved : all;
  let nextHint = 'Отметь все пункты, когда закончишь.';
  if (!deck) {
    nextHint = all ? 'Чек-лист заполнен. Можно идти дальше.' : 'Отметь все пункты — и можно идти дальше.';
  } else if (all && !sub) {
    nextHint = final ? 'Осталось сдать презентацию и видео.' : 'Осталось сдать полную презентацию куратору.';
  } else if (sub && ['pending', 'reviewing', 'ready'].includes(sub.status)) {
    nextHint = sub.status === 'ready' ? 'ИИ проверил работу. Ждёт подтверждения куратора.' : 'Работа у куратора. Следующее занятие откроется после проверки.';
  } else if (sub && sub.status === 'revise') {
    nextHint = 'Куратор вернул работу с комментариями — исправь и отправь снова.';
  } else if (sub && sub.status === 'error') {
    nextHint = 'ИИ не смог проверить файл — попробуй другой файл или отправь работу заново.';
  } else if (approved && !all) {
    nextHint = 'Работа проверена. Осталось отметить все пункты домашки.';
  } else if (approved) {
    nextHint = 'Работа проверена. Можно двигаться дальше.';
  }
  return `<section class="section">
    <div class="section-head">
      <div><div class="eyebrow">Домашнее задание · занятие ${lesson.num}</div><h2>${esc(lesson.homework.intro)}</h2>
      <p>Отмечай пункты по мере выполнения.</p></div>
      <span class="chip ${good ? 'good' : ''}">${doneCount} из ${lesson.homework.tasks.length}${sub ? ' · ' + statusText(sub.status) : ''}</span>
    </div>
    ${renderTopicChoices(lesson)}
    <div class="hw-checklist" id="hwChecklist">
      ${lesson.homework.tasks.map((task, i) => `<label class="hw-task ${h.tasks[i] ? 'done' : ''}">
        <input type="checkbox" data-hw="${i}" ${h.tasks[i] ? 'checked' : ''}>
        <span>${esc(task)}</span>
      </label>`).join('')}
    </div>
    ${lesson.homework.rubric ? `<div class="hw-rubric">
      <div class="hw-rubric-head"><div class="eyebrow">${final ? 'Как оценят финал' : 'Как оценят презентацию'}</div><h3>Прозрачные критерии</h3><p>Проверь себя до сдачи: 1 — нужно доработать, 2 — получилось, 3 — получилось отлично.</p></div>
      <div class="hw-rubric-grid">${lesson.homework.rubric.map(r => `<div class="rubric-card"><b>${esc(r.title)}</b><ol>${r.levels.map((l, i) => `<li><span>${i + 1}</span>${esc(l)}</li>`).join('')}</ol></div>`).join('')}</div>
    </div>` : ''}
    ${lesson.homework.designTemplate ? `<a class="hw-link" href="${esc(lesson.homework.designTemplate)}" download data-topic-template="${lesson.id}">Пустой шаблон для своей презентации (PPTX)</a>` : ''}
    ${lesson.homework.template ? `<a class="hw-link" href="${esc(lesson.homework.template)}" download>Справочная информация и подсказка — посмотри ещё раз, если забыл, как делать (Word)</a>` : ''}
    ${deck ? renderCuratorBox(lesson) : `<div class="self-check card"><b>Самопроверка</b><p>${esc(lesson.homework.selfCheckNote || 'На этом занятии куратор не проверяет. Отметь все пункты чек-листа — и можно идти дальше.')}</p></div>`}
    <div class="section-nav">
      <span class="hint">${nextHint}</span>
      <div class="row">
        ${lesson.id < 5 ? `<button class="btn primary" data-action="nextLesson" ${canProceed ? '' : 'disabled'}>Следующее занятие →</button>` : `<button class="btn primary" data-action="final" ${canProceed ? '' : 'disabled'}>Завершить курс →</button>`}
      </div>
    </div>
    ${final && canProceed ? `<div class="final-card">
      <img class="hero" src="assets/logo.svg" alt="">
      <h2>Курс собран</h2>
      <p>Семь слайдов готовы, выступление отрепетировано. Осталось показать презентацию и получить обратную связь.</p>
    </div>` : ''}
  </section>`;
}

function attachHomeworkEvents(lesson) {
  const deck = lesson.id >= 4;
  const final = lesson.id === 5;
  const file = document.getElementById('hwFile');
  if (file) {
    file.addEventListener('change', async () => {
      const f = file.files && file.files[0];
      if (!f) return;
      const limitMb = deck ? 20 : 12;
      if (f.size > limitMb * 1024 * 1024) { toast(`Файл больше ${limitMb} МБ. Сожми файл или сделай PDF поменьше.`); file.value = ''; return; }
      try {
        const dataUrl = await readFileAsDataURL(f);
        let type = f.type || '';
        if (!type) {
          const ext = f.name.split('.').pop().toLowerCase();
          type = ext === 'pptx' ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
            : ext === 'pdf' ? 'application/pdf' : 'image/jpeg';
        }
        state.pendingUpload = { name: f.name, type, size: f.size, dataUrl };
        const box = document.getElementById('uploadPreview');
        if (box) box.innerHTML = `<div class="upload-preview">${String(type).startsWith('image/') ? `<img src="${dataUrl}" alt="Выбранный слайд">` : ''}<b>${esc(f.name)}</b><small>${fileKind(type)} · ${Math.round(f.size / 1024)} КБ</small></div>`;
        toast(final ? 'Презентация выбрана. Теперь добавь видео выступления.' : deck ? 'Презентация выбрана. Можно отправлять куратору.' : 'Файл выбран. Добавь комментарий и отправь куратору.');
      } catch (e) { toast('Не получилось прочитать файл. Попробуй ещё раз.'); }
    });
  }
  const video = document.getElementById('hwVideo');
  if (video) {
    video.addEventListener('change', async () => {
      const f = video.files && video.files[0];
      if (!f) return;
      if (f.size > 80 * 1024 * 1024) { toast('Видео больше 80 МБ. Сожми его до 720p или запиши короче.'); video.value = ''; return; }
      try {
        const dataUrl = await readFileAsDataURL(f);
        let type = f.type || '';
        if (!type) {
          const ext = f.name.split('.').pop().toLowerCase();
          type = ext === 'mov' ? 'video/quicktime' : ext === 'webm' ? 'video/webm' : 'video/mp4';
        }
        state.pendingVideo = { name: f.name, type, size: f.size, dataUrl };
        const box = document.getElementById('videoPreview');
        if (box) box.innerHTML = `<div class="upload-preview upload-video-preview"><video src="${dataUrl}" controls preload="metadata"></video><b>${esc(f.name)}</b><small>${Math.round(f.size / 1024)} КБ</small></div>`;
        toast('Видео выбрано. Можно отправлять.');
      } catch (e) { toast('Не получилось прочитать видео. Попробуй файл поменьше.'); }
    });
  }
  const preview = document.getElementById('submissionPreview');
  if (preview) hydrateSubmissionPreview(preview);
  const videoPreview = document.getElementById('submissionVideo');
  if (videoPreview) hydrateSubmissionVideo(videoPreview);
  const sub = homeworkSubmission(lesson.id);
  if (sub && sub.remoteId && ['pending', 'reviewing', 'ready'].includes(sub.status)) {
    scheduleRemotePoll(lesson.id, 150);
  }
}
function scheduleRemotePoll(lessonId, delay = 4000) {
  clearTimeout(state.remoteTimers[lessonId]);
  state.remoteTimers[lessonId] = setTimeout(() => pollRemoteSubmission(lessonId), delay);
}
async function pollRemoteSubmission(lessonId) {
  const sub = homeworkSubmission(lessonId);
  if (!sub || !sub.remoteId || !CURATOR_API()) return;
  let changed = false;
  try {
    const r = await fetch(`${CURATOR_API()}/api/submission/${encodeURIComponent(sub.remoteId)}?code=${encodeURIComponent(CURATOR_ACCESS())}`);
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || 'API error');
    const item = data.item || {};
    const old = sub.status;
    sub.status = item.status || sub.status;
    sub.feedback = item.feedback || '';
    sub.aiVerdict = item.ai_verdict || '';
    sub.reviewedAt = item.updated_at || sub.reviewedAt;
    changed = old !== sub.status;
    saveProgress();
    if (changed) {
      if (sub.status === 'ready') toast('ИИ проверил работу. Ждёт подтверждения куратора.');
      else if (sub.status === 'approved') toast('Куратор принял работу.');
      else if (sub.status === 'revise') toast('Куратор вернул работу с комментарием.');
    }
  } catch (e) {
    if (state.current.lesson === lessonId && state.current.section === 'homework') {
      // тихо повторяем: локальный куратор мог быть выключен
    }
  }
  if (changed && state.current.lesson === lessonId && state.current.section === 'homework') {
    render();
  } else if (['pending', 'reviewing', 'ready'].includes(sub.status)) {
    scheduleRemotePoll(lessonId, 5000);
  }
}
async function deleteRemoteSubmission(sub) {
  if (!sub || !sub.remoteId || !CURATOR_API()) return;
  try {
    await fetch(`${CURATOR_API()}/api/submission/${encodeURIComponent(sub.remoteId)}?code=${encodeURIComponent(CURATOR_ACCESS())}`, { method: 'DELETE' });
  } catch (e) {}
}
async function hydrateSubmissionPreview(el) {
  const id = el.dataset.fileId;
  try {
    const payload = await loadCuratorFile(id);
    if (!payload) { const l = el.querySelector('.submission-loading'); if (l) l.textContent = 'Файл не найден в этом браузере'; return; }
    if (!String(payload.type || '').startsWith('image/')) {
      const label = fileKind(payload.type);
      el.querySelector('.submission-loading').outerHTML = `<a class="submission-open" href="${payload.dataUrl}" download="${esc(payload.name || 'work')}" rel="noopener">Скачать ${label}</a>`;
    } else {
      const img = document.createElement('img');
      img.src = payload.dataUrl; img.alt = payload.name || 'Работа ученика';
      el.querySelector('.submission-loading').replaceWith(img);
    }
  } catch (e) {
    const l = el.querySelector('.submission-loading'); if (l) l.textContent = 'Превью недоступно';
  }
}
async function hydrateSubmissionVideo(el) {
  const id = el.dataset.videoId;
  if (!id) return;
  try {
    const payload = await loadCuratorFile(id);
    if (!payload) { const l = el.querySelector('.submission-loading'); if (l) l.textContent = 'Видео не найдено в этом браузере'; return; }
    const v = document.createElement('video');
    v.src = payload.dataUrl; v.controls = true; v.preload = 'metadata'; v.className = 'submission-video';
    el.replaceChildren(v);
  } catch (e) {
    const l = el.querySelector('.submission-loading'); if (l) l.textContent = 'Видео недоступно';
  }
}
async function submitHomework() {
  const lesson = findLesson(state.current.lesson);
  const h = lessonRec(lesson.id).homework;
  const deck = lesson.id >= 4;
  const final = lesson.id === 5;
  if (!state.pendingUpload) { toast(deck ? 'Сначала выбери презентацию: PPTX или PDF.' : 'Сначала выбери файл со слайдом.'); return; }
  if (final && !state.pendingVideo) { toast('Добавь видео выступления — без него финал не принять.'); return; }
  const studentName = student ? student.name : 'Ученик';
  const studentId = student ? student.id : '';
  const note = (document.getElementById('hwFileNote')?.value || '').trim();
  const upload = state.pendingUpload;
  const video = final ? state.pendingVideo : null;
  if (CURATOR_API()) {
    try {
      const r = await fetch(`${CURATOR_API()}/api/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          access_code: CURATOR_ACCESS(),
          student: studentName,
          student_id: studentId,
          lesson_id: lesson.id,
          lesson_title: lesson.title,
          note,
          file_name: upload.name,
          file_type: upload.type,
          file_data: upload.dataUrl,
          video_name: video ? video.name : '',
          video_type: video ? video.type : '',
          video_data: video ? video.dataUrl : ''
        })
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Не удалось отправить работу');
      h.submission = {
        id: data.id, remoteId: data.id, remote: true,
        student: studentName, studentId, fileName: upload.name,
        fileType: upload.type, fileSize: upload.size,
        videoName: video ? video.name : '', videoType: video ? video.type : '', videoSize: video ? video.size : 0,
        note, status: data.status || 'pending', feedback: '', submittedAt: new Date().toISOString(), reviewedAt: null
      };
      state.pendingUpload = null;
      state.pendingVideo = null;
      markAutoTask(lesson.id, 'submit');
      saveProgress();
      render();
      toast(final ? 'Финальная работа отправлена. Куратор проверит презентацию и видео по рубрике.' : deck ? 'Презентация отправлена. Куратор проверит все 7 слайдов по рубрике.' : 'Работа отправлена куратору. ИИ проверит её автоматически.');
      scheduleRemotePoll(lesson.id, 800);
      return;
    } catch (e) {
      toast('Локальный куратор не ответил. Проверь, что он запущен.');
      return;
    }
  }
  const id = `hw-${lesson.id}-${Date.now()}`;
  try {
    await saveCuratorFile(id, upload);
    if (video) await saveCuratorFile(id + '-video', video);
  } catch (e) {
    toast(final ? 'Не удалось сохранить видео в браузере. Запусти локального куратора или сожми видео.' : 'Не удалось сохранить файл в браузере. Попробуй файл поменьше.');
    return;
  }
  h.submission = {
    id, student: studentName, studentId, fileName: upload.name,
    fileType: upload.type, fileSize: upload.size,
    videoId: video ? id + '-video' : '', videoName: video ? video.name : '', videoType: video ? video.type : '', videoSize: video ? video.size : 0,
    note, status: 'pending', feedback: '', submittedAt: new Date().toISOString(), reviewedAt: null
  };
  state.pendingUpload = null;
  state.pendingVideo = null;
  markAutoTask(lesson.id, 'submit');
  saveProgress();
  render();
  toast(final ? 'Финальная работа сохранена. Куратор проверит презентацию и видео по рубрике.' : deck ? 'Презентация сохранена. Куратор проверит все 7 слайдов по рубрике.' : 'Работа отправлена куратору. Следующее занятие откроется после проверки.');
}
async function withdrawSubmission() {
  const lesson = findLesson(state.current.lesson);
  const h = lessonRec(lesson.id).homework;
  const sub = h.submission;
  if (sub?.remoteId) await deleteRemoteSubmission(sub);
  if (sub) { deleteCuratorFile(sub.id); if (sub.videoId) deleteCuratorFile(sub.videoId); }
  h.submission = null;
  state.pendingUpload = null;
  state.pendingVideo = null;
  saveProgress();
  render();
  toast('Работа отозвана. Можно сдать новую.');
}
async function replaceSubmission() {
  const lesson = findLesson(state.current.lesson);
  const h = lessonRec(lesson.id).homework;
  const sub = h.submission;
  if (sub?.remoteId) await deleteRemoteSubmission(sub);
  if (sub) { deleteCuratorFile(sub.id); if (sub.videoId) deleteCuratorFile(sub.videoId); }
  h.submission = null;
  state.pendingUpload = null;
  state.pendingVideo = null;
  saveProgress();
  render();
}
function markAutoTask(lessonId, role) {
  const lesson = findLesson(lessonId);
  if (!lesson) return false;
  const h = lessonRec(lessonId).homework;
  const auto = lesson.homework.auto || {};
  const i = auto[role];
  if (i == null || h.tasks[i]) return false;
  h.tasks[i] = true;
  h.done = lesson.homework.tasks.every((_, k) => !!h.tasks[k]);
  saveProgress();
  return true;
}
function toggleHomework(lessonId, index, checked) {
  const lesson = findLesson(lessonId);
  const h = lessonRec(lessonId).homework;
  h.tasks[index] = checked;
  h.done = lesson.homework.tasks.every((_, i) => !!h.tasks[i]);
  saveProgress();
  render();
  if (h.done) toast('Домашнее задание отмечено выполненным');
}

/* ---------- события ---------- */
document.addEventListener('click', (e) => {
  const tplEl = e.target.closest('[data-topic-template]');
  if (tplEl && markAutoTask(Number(tplEl.dataset.topicTemplate), 'template')) {
    toast('Шаблон скачан — пункт чек-листа отмечен.');
    const lessonId = Number(tplEl.dataset.topicTemplate);
    setTimeout(() => {
      if (state.current.lesson === lessonId && state.current.section === 'homework') render();
    }, 150);
  }
  const goEl = e.target.closest('[data-goto]');
  if (goEl) {
    e.preventDefault();
    const [lesson, section, index] = goEl.dataset.goto.split('/');
    go(lesson, section, index || 0);
    return;
  }
  const head = e.target.closest('[data-lesson-head]');
  if (head) {
    const id = Number(head.dataset.lessonHead);
    if (state.start || state.curator || id !== state.current.lesson) {
      go(id, 'mini', 0);
    } else {
      head.closest('.lesson-group').classList.toggle('open');
    }
    return;
  }
  const actionEl = e.target.closest('[data-action]');
  if (!actionEl) return;
  const a = actionEl.dataset.action;
  if (a === 'saveStudent') saveStudentProfile();
  else if (a === 'renameStudent') openStudentGate();
  else if (a === 'start') {
    e.preventDefault();
    openStart(true);
  }
  else if (a === 'chooseTopic') {
    const lesson = findLesson(state.current.lesson);
    const hw = lessonRec(lesson.id).homework;
    hw.topic = actionEl.dataset.topicId || '';
    if (hw.topic) markAutoTask(lesson.id, 'theme');
    hw.done = lesson.homework.tasks.every((_, i) => !!hw.tasks[i]);
    saveProgress();
    render();
    toast('Тема выбрана. Скачай шаблон — и оформляй два слайда.');
  }
  else if (a === 'refreshTopics') {
    const lesson = findLesson(state.current.lesson);
    const hw = lessonRec(lesson.id).homework;
    const max = topicBatchCount(lesson.homework) - 1;
    hw.topicBatch = Math.min((Number(hw.topicBatch) || 0) + 1, max);
    saveProgress();
    render();
    toast(hw.topicBatch >= max ? 'Показаны все темы из банка.' : 'Новая подборка тем.');
  }
  else if (a === 'changeTopic') {
    const hw = lessonRec(state.current.lesson).homework;
    hw.topic = '';
    saveProgress();
    render();
    toast('Выбери другую тему из подборки.');
  }
  else if (a === 'scrollChecklist') {
    const el = document.getElementById('hwChecklist');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  else if (a === 'begin') openLocation({ lesson: 1, section: 'mini', index: 0 }, true);
  else if (a === 'continue') {
    const last = progress.last && findLesson(progress.last.lesson) ? progress.last : null;
    if (last) openLocation(last, true);
    else openLocation({ lesson: 1, section: 'mini', index: 0 }, true);
  }
  else if (a === 'submitHomework') submitHomework();
  else if (a === 'withdrawSubmission') withdrawSubmission();
  else if (a === 'replaceSubmission') replaceSubmission();
  else if (a === 'openCurator') openCurator(true);
  else if (a === 'unlockCurator') unlockCurator();
  else if (a === 'lockCurator') lockCurator();
  else if (a === 'curatorApprove') reviewSubmission(Number(actionEl.dataset.lesson), 'approved');
  else if (a === 'curatorRevise') reviewSubmission(Number(actionEl.dataset.lesson), 'revise');
  else if (a === 'curatorTemplate') fillCuratorTemplate(Number(actionEl.dataset.lesson));
  else if (a === 'exportSubmission') exportSubmission(Number(actionEl.dataset.lesson));
  else if (a === 'startTrainer') startTrainer();
  else if (a === 'newRound') newRound();
  else if (a === 'reviewFirst') reviewFirst();
  else if (a === 'repeatPassed') startTrainer();
  else if (a === 'nextLesson') nextLesson();
  else if (a === 'final') toast('Курс завершён. Покажи презентацию и выступление.');
  else if (a === 'markMini') markMiniDone(state.current.lesson, state.current.section === 'mini' ? findMini(findLesson(state.current.lesson), state.current.index).id : '');
  else if (a === 'markReviewed') markMiniDone(state.current.lesson, findMini(findLesson(state.current.lesson), state.current.index).id);
});

document.addEventListener('change', (e) => {
  const cb = e.target.closest('input[data-hw]');
  if (!cb) return;
  toggleHomework(state.current.lesson, Number(cb.dataset.hw), cb.checked);
});

window.addEventListener('message', (e) => {
  const iframe = document.getElementById('trainerFrame');
  if (!iframe || e.source !== iframe.contentWindow) return;
  const data = e.data || {};
  if (data.type === 'trainer-resize') {
    const height = Math.max(420, Math.min(4000, Number(data.height) || 0));
    iframe.style.height = height + 'px';
  }
  if (data.type === 'trainer-result') handleTrainerResult(data);
});

window.addEventListener('popstate', () => {
  const loc = parseHash(location.hash);
  if (!loc) return;
  if (loc.start) openStart(false);
  else if (loc.curator) openCurator(false);
  else openLocation(loc, false);
});

/* ---------- мобильное меню ---------- */
function openMobileMenu() {
  sidebar.classList.add('open');
  backdrop.classList.add('show');
}
function closeMobileMenu() {
  sidebar.classList.remove('open');
  backdrop.classList.remove('show');
}
document.getElementById('menuBtn').addEventListener('click', openMobileMenu);
backdrop.addEventListener('click', closeMobileMenu);

/* ---------- toast ---------- */
let toastTimer = null;
function toast(text) {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

/* ---------- старт ---------- */
(function init() {
  const fromHash = parseHash(location.hash);
  if (fromHash && fromHash.start) { openStart(false); return; }
  if (fromHash && fromHash.curator) { openCurator(false); return; }
  if (fromHash) { openLocation(fromHash, false); return; }
  const last = progress.last;
  if (last && findLesson(last.lesson)) openLocation(last, false);
  else openStart(false);
})();



