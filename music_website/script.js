// Справочник жанров
// Откуда сайт берёт музыку.
// Пусто — файлы лежат рядом с сайтом (обычный случай).
// Задано — файлы забираются из GitHub напрямую.
// Зачем: папка tracks исключена из публикации Pages, поэтому mp3 больше
// не занимают лимит сайта (1 ГБ), но остаются в репозитории и доступны
// по прямой ссылке. GitHub отдаёт их с заголовком CORS, поэтому бас-буст,
// эквалайзер и усиление продолжают работать.
// Пути в tracks.json при этом не меняются — они по-прежнему указывают
// в репозиторий, поэтому панель владельца, удаление и переименование
// продолжают работать.
const MUSIC_BASE_URL = "https://raw.githubusercontent.com/vlad5-vlad5/453/main/music_website";

const GENRES = {
  chanson: { label: "Шансон", icon: "🎸", folder: "tracks/chanson" },
  // Ключ жанра остаётся "disco": к нему привязаны пути файлов, а значит
  // лайки, комментарии и избранное. Меняется только подпись на сайте.
  disco: { label: "ЕвроДиско", icon: "★", folder: "tracks/disco" },
  discodacha: { label: "ДискоДача", icon: "☀", folder: "tracks/discodacha" },
  deephouse: { label: "ДипХаус", icon: "⚡", folder: "tracks/deephouse" },
  ruspop: { label: "Русская Поп-музыка", icon: "🎤", folder: "tracks/ruspop" },
  // Ключ жанра и папка остаются "other": к ним привязаны пути файлов, лайки
  // и избранное. Переименована только подпись на сайте — как у disco.
  other: { label: "Релакс", icon: "🌿", folder: "tracks/other" },
  // Музыка наших гостей: раздел наполняет владелец — гости присылают песни,
  // владелец загружает их через «Добавить трек». Отдельный ключ нужен, чтобы
  // лайки, комментарии и избранное работали так же, как в обычных жанрах.
  guests: { label: "Музыка наших гостей", icon: "🎁", folder: "tracks/guests" },
};

// Настройки репозитория GitHub для автообнаружения песен на GitHub Pages
const GITHUB_OWNER = "vlad5-vlad5";
const GITHUB_REPO = "453";
const GITHUB_BRANCH = "main";
const AUDIO_EXT_RE = /\.(mp3|wav|ogg|flac|m4a|aac|opus|webm)$/i;
const IMAGE_EXT_RE = /\.(jpg|jpeg|png|webp|svg|gif)$/i;

// Резервный список треков (если не удалось загрузить tracks.json и /api/tracks)
const FALLBACK_TRACKS = [];

// Общая база Firebase Realtime Database: лайки и комментарии видны всем друзьям
// на GitHub Pages. Правила доступа открывают только ветку /social.
const FIREBASE_DB_URL = "https://moya-novaya-muzyka-default-rtdb.europe-west1.firebasedatabase.app";

const LS_FAVORITES = "soundwave_favorites_v1";
const LS_PLAYLISTS = "soundwave_playlists_v1";
const LS_LIKES_MAP = "soundwave_likes_map_v1";
const LS_COMMENTS_MAP = "soundwave_comments_map_v1";
const LS_USERNAME = "soundwave_username_v1";
const LS_CLIENT_ID = "soundwave_client_id_v1";
const LS_EQ = "soundwave_eq_v1";
const LS_DEFAULT_EQ_APPLIED = "soundwave_default_eq_v1";

const EQ_PRESETS = {
  flat: { bassBoost: false, surround: false, bass: 0, mid: 0, treble: 0 },
  bass: { bassBoost: true, surround: false, bass: 7, mid: 0, treble: 2 },
  surround: { bassBoost: false, surround: true, bass: 3, mid: 1, treble: 3 },
  club: { bassBoost: true, surround: true, bass: 6.5, mid: -1, treble: 4 },
  vocal: { bassBoost: false, surround: false, bass: 2, mid: 3.5, treble: 2.5 },
};

// Записи в коллекции сведены тихо: средний RMS −18.4 дБ, пик −2.1 дБ,
// тогда как современная музыка живёт около −10…−12 дБ по RMS. Из-за этого
// приложение звучит тише стримингов, которые нормализуют громкость сами.
// Поднимаем уровень — это возвращает привычную громкость. Пики ниже ловит
// лимитер, который стоит ПОСЛЕ усиления, поэтому клиппинга нет.
//
// Владелец попросил добавить громкости — было 6 дБ, стало 8 дБ.
// +2 дБ по амплитуде это ×1.26, на слух — заметно громче по всем песням
// сразу, без разницы, какая запись тише или громче соседней.
//
// Почему не больше: пик записей −2.1 дБ, после усиления на 8 дБ уходит
// на +5.9 дБ. Лимитер с порогом −1 дБ возвращает пики к −1 дБ, и запас
// на транзиенты остаётся. Если поднять усиление ещё, лимитер начнёт
// работать постоянно и «дышать» — звук станет плоским, а не громким.
//
// Порог лимитера специально НЕ трогаем. Если поднять и его вместе с
// усилением, пики уйдут выше 0 дБ и встроенный выход браузера срежет
// их жёстко — с резкими щелчками. Пусть лимитер делает свою работу.
const MASTER_BOOST_DB = 8;
const MASTER_BOOST = Math.pow(10, MASTER_BOOST_DB / 20); // ≈ 2.51

// Версия сборки: берём из ?v= у собственного тега script. Это единственный
// способ узнать, какой именно файл реально загрузил браузер: service worker
// может отдать старую оболочку из кэша, и тогда release.json совпадает,
// а код на экране — прошлогодний.
const BUILD_TAG = (() => {
  try {
    const me = document.currentScript || Array.from(document.scripts).find((s) => /script\.js/.test(s.src));
    const v = me && me.src ? new URL(me.src, window.location.href).searchParams.get("v") : null;
    return v || "dev";
  } catch {
    return "dev";
  }
})();

const IS_ADMIN = new URLSearchParams(window.location.search).get("admin") === "1";

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

function getOrCreateClientId() {
  let id = localStorage.getItem(LS_CLIENT_ID);
  if (!id) {
    id = `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      localStorage.setItem(LS_CLIENT_ID, id);
    } catch {
      // ignore
    }
  }
  return id;
}

const CLIENT_ID = getOrCreateClientId();

// Состояние приложения
const state = {
  serverMode: false,
  tracks: [...FALLBACK_TRACKS],
  // tiles: true — открыт экран с плитками жанров (главная по умолчанию).
  // tiles: false — открыт список песен выбранного жанра (genre).
  // "all" в genre — список всех песен (широкая плитка «Все песни»).
  // Выбор НЕ запоминается между заходами: при каждой загрузке снова плитки.
  tiles: true,
  genre: "all",
  search: "", // поиск убран из интерфейса, поле оставлено для совместимости
  currentTrackId: null,
  isPlaying: false,
  isShuffle: false,
  isRepeat: false,
  favorites: new Set(loadJSON(LS_FAVORITES, [])),
  likeCounts: loadJSON(LS_LIKES_MAP, {}), // { trackId: number }
  commentsMap: loadJSON(LS_COMMENTS_MAP, {}), // { trackId: [{ id, author, text, createdAt, clientId }] }
  selectedFiles: [],
  selectedCoverFile: null,
  activeCommentsTrackId: null,
  coverTargetTrackId: null,
  eq: {
    bassBoost: false,
    surround: false,
    bass: 0,
    mid: 0,
    treble: 0,
    preset: "flat",
    ...loadJSON(LS_EQ, {}),
  },
};

// Что слышит человек, который зашёл впервые.
// «Оригинальный» — ровный звук без подкраски: на колонках, в наушниках и
// тем более на сабвуфере низ и так честный, а заранее раздутый бас-буст
// на большой аппаратуре захлёбывается и хрипит. Кто хочет сочности —
// включит «Диско / ДипХаус» сам в настройках звука. Как только гость
// выбрал режим, наш больше не применяется — выбор человека важнее.
const DEFAULT_EQ_PRESET = "flat";

let defaultEqAppliedThisVisit = false;

function applyDefaultEqForNewcomer() {
  if (loadJSON(LS_EQ, null)) return false; // настройки уже есть — не трогаем
  try {
    if (localStorage.getItem(LS_DEFAULT_EQ_APPLIED) === "1") return false;
  } catch {
    // приватный режим — флага нет, применим в этот раз
  }
  const preset = EQ_PRESETS[DEFAULT_EQ_PRESET];
  if (!preset) return false;

  state.eq = { ...preset, preset: DEFAULT_EQ_PRESET };
  saveJSON(LS_EQ, state.eq);
  try {
    localStorage.setItem(LS_DEFAULT_EQ_APPLIED, "1");
  } catch {
    // приватный режим
  }
  defaultEqAppliedThisVisit = true;
  return true;
}

// DOM-элементы
const audio = document.getElementById("audioPlayer");
const modeBadge = document.getElementById("modeBadge");
const headerEl = document.querySelector(".header");
const tracksGrid = document.getElementById("tracksGrid");
const genreTiles = document.getElementById("genreTiles");
const backToGenresBtn = document.getElementById("backToGenresBtn");
const genreListHead = document.getElementById("genreListHead");
const genreListTitle = document.getElementById("genreListTitle");
const genreCollapseBtn = document.getElementById("genreCollapseBtn");
const emptyState = document.getElementById("emptyState");
const emptyTitle = document.getElementById("emptyTitle");
const emptyDesc = document.getElementById("emptyDesc");
// Кнопка-переключатель жанров и выпадающее меню убраны: выбор идёт плитками,
// поэтому из элементов осталась только подсказка «Выбери свой жанр».
const genreHint = document.getElementById("genreHint");
const resetFiltersBtn = document.getElementById("resetFiltersBtn");
const rescanBtn = document.getElementById("rescanBtn");
const shareBtn = document.getElementById("shareBtn");

// Плеер
const playerCover = document.getElementById("playerCover");
const playerTitle = document.getElementById("playerTitle");
const playerArtist = document.getElementById("playerArtist");
const playerLikeBtn = document.getElementById("playerLikeBtn");
const playerCommentBtn = document.getElementById("playerCommentBtn");
const playPauseBtn = document.getElementById("playPauseBtn");
const prevBtn = document.getElementById("prevBtn");
const nextBtn = document.getElementById("nextBtn");
const shuffleBtn = document.getElementById("shuffleBtn");
const repeatBtn = document.getElementById("repeatBtn");
const progressBar = document.getElementById("progressBar");
const currentTimeEl = document.getElementById("currentTime");
const durationTimeEl = document.getElementById("durationTime");
const volumeBar = document.getElementById("volumeBar");
const muteBtn = document.getElementById("muteBtn");
const visualizerCanvas = document.getElementById("visualizer");

// Модалка загрузки
const uploadModal = document.getElementById("uploadModal");
const openUploadBtn = document.getElementById("openUploadBtn");
const closeUploadBtn = document.getElementById("closeUploadBtn");
const cancelUploadBtn = document.getElementById("cancelUploadBtn");
const uploadForm = document.getElementById("uploadForm");
const dropzone = document.getElementById("dropzone");
const fileInput = document.getElementById("fileInput");
const dropzoneText = document.getElementById("dropzoneText");
const uploadGenre = document.getElementById("uploadGenre");
const uploadTitle = document.getElementById("uploadTitle");
const uploadArtist = document.getElementById("uploadArtist");
const coverInput = document.getElementById("coverInput");
const coverPreviewRow = document.getElementById("coverPreviewRow");
const coverPreviewImg = document.getElementById("coverPreviewImg");
const coverPreviewName = document.getElementById("coverPreviewName");
const clearCoverBtn = document.getElementById("clearCoverBtn");
const submitUploadBtn = document.getElementById("submitUploadBtn");
const publicUploadNotice = document.getElementById("publicUploadNotice");
const githubUploadLink = document.getElementById("githubUploadLink");

// Модалка комментариев
const commentsModal = document.getElementById("commentsModal");
const closeCommentsBtn = document.getElementById("closeCommentsBtn");
const commentsTrackCover = document.getElementById("commentsTrackCover");
const commentsModalTitle = document.getElementById("commentsModalTitle");
const commentsTrackArtist = document.getElementById("commentsTrackArtist");
const commentsLikeBtn = document.getElementById("commentsLikeBtn");
const commentsLikeCount = document.getElementById("commentsLikeCount");
const commentsList = document.getElementById("commentsList");
const commentForm = document.getElementById("commentForm");
const commentAuthorInput = document.getElementById("commentAuthorInput");
const commentTextInput = document.getElementById("commentTextInput");
const commentSubmitBtn = document.getElementById("commentSubmitBtn");

// Удаление трека (только владельцу)
const renameTrackModal = document.getElementById("renameTrackModal");
const renameTrackCurrent = document.getElementById("renameTrackCurrent");
const renameTitleInput = document.getElementById("renameTitleInput");
const renameArtistInput = document.getElementById("renameArtistInput");
const renameProgress = document.getElementById("renameProgress");
const renameTrackForm = document.getElementById("renameTrackForm");
const confirmRenameTrackBtn = document.getElementById("confirmRenameTrackBtn");
const deleteTrackModal = document.getElementById("deleteTrackModal");
const deleteTrackName = document.getElementById("deleteTrackName");
const deleteProgress = document.getElementById("deleteProgress");
const confirmDeleteTrackBtn = document.getElementById("confirmDeleteTrackBtn");
const cancelDeleteTrackBtn = document.getElementById("cancelDeleteTrackBtn");
const cancelDeleteTrackBtn2 = document.getElementById("cancelDeleteTrackBtn2");

// Панель владельца (статистика лайков и комментариев)
const ownerStatsBtn = document.getElementById("ownerStatsBtn");
const ownerPanel = document.getElementById("ownerPanel");
const closeOwnerPanelBtn = document.getElementById("closeOwnerPanelBtn");
const ownerList = document.getElementById("ownerList");
const ownerSyncStatus = document.getElementById("ownerSyncStatus");
const ownerSyncNamesBtn = document.getElementById("ownerSyncNamesBtn");
const ownerSyncNamesHint = document.getElementById("ownerSyncNamesHint");
const ownerRebuildIndexBtn = document.getElementById("ownerRebuildIndexBtn");
const ownerRebuildIndexHint = document.getElementById("ownerRebuildIndexHint");
const ownerRefreshBtn = document.getElementById("ownerRefreshBtn");
const ownerTracksCount = document.getElementById("ownerTracksCount");
const ownerLikesCount = document.getElementById("ownerLikesCount");
const ownerCommentsCount = document.getElementById("ownerCommentsCount");
const ownerLikedTracksCount = document.getElementById("ownerLikedTracksCount");
const ownerTokenInput = document.getElementById("ownerTokenInput");
const ownerTokenSaveBtn = document.getElementById("ownerTokenSaveBtn");
const ownerTokenClearBtn = document.getElementById("ownerTokenClearBtn");
const ownerTokenHint = document.getElementById("ownerTokenHint");
const ownerTokenCheckBtn = document.getElementById("ownerTokenCheckBtn");
const ownerTokenStatus = document.getElementById("ownerTokenStatus");

// Модалка настроек звука (Бас-буст / 3D / Эквалайзер)
const openEqBtn = document.getElementById("openEqBtn");
const eqModal = document.getElementById("eqModal");
const closeEqBtn = document.getElementById("closeEqBtn");
const doneEqBtn = document.getElementById("doneEqBtn");
const resetEqBtn = document.getElementById("resetEqBtn");
const bassBoostToggle = document.getElementById("bassBoostToggle");
const surroundToggle = document.getElementById("surroundToggle");
const eqPresetsEl = document.getElementById("eqPresets");
const eqBassSlider = document.getElementById("eqBassSlider");
const eqMidSlider = document.getElementById("eqMidSlider");
const eqTrebleSlider = document.getElementById("eqTrebleSlider");
const eqVolumeSlider = document.getElementById("eqVolumeSlider");
const eqIosNote = document.getElementById("eqIosNote");
const eqBassVal = document.getElementById("eqBassVal");
const eqMidVal = document.getElementById("eqMidVal");
const eqTrebleVal = document.getElementById("eqTrebleVal");
const eqVolumeVal = document.getElementById("eqVolumeVal");

const changeCoverInput = document.getElementById("changeCoverInput");
const toastContainer = document.getElementById("toastContainer");

// Уведомления
// Сообщения бывают двух сортов: подтверждение («Выпущено 2026-12-15»)
// и предупреждение («Сборка не закончилась», «Не удалось…»). Вторые
// подсвечиваем, чтобы не проскочили как успех.
function isToastWarning(message) {
  return /не удалось|не подошёл|не принял|не закончил|подождите|нужен токен|нечего|ошибк|не получилось|проверьте/i.test(
    String(message || "")
  );
}

// Панель владельца открыта прямо сейчас?
// Смотрим на DOM, а не на переменную ownerPanelOpen: showToast объявлен
// выше неё, и обращение к ещё не инициализированному let упало бы.
function isOwnerPanelVisible() {
  const panel = document.getElementById("ownerPanel");
  return Boolean(panel && !panel.classList.contains("hidden"));
}

function showToast(message) {
  // Пока открыта панель владельца, результат показываем ВНУТРИ окна.
  //
  // Раньше тост всплывал в правом нижнем углу поверх всего — и на скриншоте
  // владельца «Готов к выпуску» лёг ровно на кнопку «Выпустить обновление»,
  // закрыв её собой. А это как раз тот ответ, который нужно прочитать:
  // «Выпущено 2026-12-15» или «Сборка ещё не закончилась».
  //
  // В панели тост живёт в потоке — ничего не перекрывает и не исчезает
  // через 2.6 секунды, так что успеть прочитать можно всегда.
  if (isOwnerPanelVisible()) {
    showOwnerToast(message);
    return;
  }

  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = message;
  toastContainer.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transition = "opacity 0.25s ease";
    setTimeout(() => el.remove(), 260);
  }, 2600);
}

// Полоска результата в самой панели. Держится, пока её не сменят
// следующим сообщением или не закроют панель.
function showOwnerToast(message) {
  const el = document.getElementById("ownerToast");
  if (!el) return;
  const warn = isToastWarning(message);
  el.textContent = message;
  el.classList.remove("hidden", "is-warn", "is-ok");
  el.classList.add(warn ? "is-warn" : "is-ok");
}

function clearOwnerToast() {
  const el = document.getElementById("ownerToast");
  if (!el) return;
  el.textContent = "";
  el.classList.add("hidden");
  el.classList.remove("is-warn", "is-ok");
}

// --- Аудиодвижок: Бас-буст, Объёмный звук 3D, 3-полосный эквалайзер и лимитер ---
let audioEngine = null;
let vizRunning = false;

// Выбранная громкость (0…1). Храним отдельно от audio.volume: когда звук идёт
// через Web Audio, уровень задаёт мастер-гейн, а элемент всегда стоит на 100%.
let appVolume = 1;

function isEqActive() {
  const { bassBoost, surround, bass, mid, treble } = state.eq;
  return Boolean(bassBoost || surround || bass !== 0 || mid !== 0 || treble !== 0);
}

function createStudioImpulse(ctx, durationSec = 0.42) {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * durationSec);
  const preDelay = Math.floor(rate * 0.012);
  const impulse = ctx.createBuffer(2, length, rate);

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = preDelay; i < length; i++) {
      const progress = (i - preDelay) / (length - preDelay);
      const decay = Math.pow(1 - progress, 3.2);
      const noise = Math.random() * 2 - 1;
      // Мягкий ФНЧ для тёплого студийного объёма без металлического звона
      lp = lp * 0.72 + noise * 0.28;
      data[i] = lp * decay * 0.55;
    }
  }
  return impulse;
}

function ensureAudioEngine() {
  if (audioEngine) {
    if (audioEngine.ctx.state === "suspended") {
      audioEngine.ctx.resume().catch(() => {});
    }
    return audioEngine;
  }

  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    const source = ctx.createMediaElementSource(audio);

    // 1. Отдельный фильтр для Бас-буста (68 Гц)
    const subBassBoost = ctx.createBiquadFilter();
    subBassBoost.type = "lowshelf";
    subBassBoost.frequency.value = 68;
    subBassBoost.gain.value = 0;

    // 2. 3-полосный музыкальный эквалайзер
    const bassFilter = ctx.createBiquadFilter();
    bassFilter.type = "lowshelf";
    bassFilter.frequency.value = 90;
    bassFilter.gain.value = 0;

    const midFilter = ctx.createBiquadFilter();
    midFilter.type = "peaking";
    midFilter.frequency.value = 1200;
    midFilter.Q.value = 1.0;
    midFilter.gain.value = 0;

    const trebleFilter = ctx.createBiquadFilter();
    trebleFilter.type = "highshelf";
    trebleFilter.frequency.value = 6500;
    trebleFilter.gain.value = 0;

    // 3. Прямой (сухой) сигнал
    const dryGain = ctx.createGain();
    dryGain.gain.value = 1.0;

    // 4. Объёмный звук 3D: расширение стереобазы (M/S) + студийное пространство
    const splitter = ctx.createChannelSplitter(2);
    const merger = ctx.createChannelMerger(2);
    const invRToL = ctx.createGain();
    const invLToR = ctx.createGain();
    invRToL.gain.value = -0.38;
    invLToR.gain.value = -0.38;

    const surroundWidthGain = ctx.createGain();
    surroundWidthGain.gain.value = 0;

    const convolver = ctx.createConvolver();
    convolver.buffer = createStudioImpulse(ctx, 0.42);
    const surroundReverbGain = ctx.createGain();
    surroundReverbGain.gain.value = 0;

    // 5. Подъём уровня: записи сведены тихо, поэтому поднимаем сигнал
    //    ДО лимитера — так лимитер успевает поймать пики и клиппинга нет
    const preGain = ctx.createGain();
    preGain.gain.value = MASTER_BOOST;

    // 6. Мягкий лимитер: держит усиленные пики, чтобы не было хрипа
    const compressor = ctx.createDynamicsCompressor();
    // Порог с учётом подъёма: усиленные пики доходят до +6 дБ, ловим их
    // мягким коленом, чтобы не было ни хрипа, ни провалов громкости
    compressor.threshold.value = -1;
    compressor.knee.value = 6;
    compressor.ratio.value = 20;
    compressor.attack.value = 0.002;
    compressor.release.value = 0.25;

    // 7. Мастер-громкость. На iPhone/iPad Safari не применяет audio.volume:
    // значение записывается, но на звук не влияет. GainNode в Web Audio
    // работает везде, поэтому общий уровень держим здесь, а audio.volume
    // остаётся резервным путём, если Web Audio недоступен.
    const masterGain = ctx.createGain();
    masterGain.gain.value = audio.muted ? 0 : appVolume;
    // Уровень теперь задаёт гейн. Громкость самого элемента ставим на 100%,
    // иначе она применится дважды и звук станет тише, чем выбран на ползунке.
    audio.volume = 1;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.45;
    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    const timeDataArray = new Uint8Array(analyser.fftSize);

    // Отдельный «быстрый» анализатор для сценического светового движка:
    // меньше сглаживания и выше разрешение — атаки барабанов ловятся чётко
    const beatAnalyser = ctx.createAnalyser();
    beatAnalyser.fftSize = 512;
    beatAnalyser.smoothingTimeConstant = 0.35;
    const beatData = new Uint8Array(beatAnalyser.frequencyBinCount);

    // Коммутация цепочки
    source.connect(subBassBoost);
    subBassBoost.connect(bassFilter);
    bassFilter.connect(midFilter);
    midFilter.connect(trebleFilter);

    // Сухой путь
    trebleFilter.connect(dryGain);
    dryGain.connect(preGain);

    // Стерео-расширение (L - 0.38*R, R - 0.38*L)
    trebleFilter.connect(splitter);
    splitter.connect(merger, 0, 0);
    splitter.connect(invRToL, 1);
    invRToL.connect(merger, 0, 0);

    splitter.connect(merger, 1, 1);
    splitter.connect(invLToR, 0);
    invLToR.connect(merger, 0, 1);

    merger.connect(surroundWidthGain);
    surroundWidthGain.connect(preGain);

    // Мягкий объёмный ревербератор
    trebleFilter.connect(convolver);
    convolver.connect(surroundReverbGain);
    surroundReverbGain.connect(preGain);

    preGain.connect(compressor);

    // Выход: лимитер → анализатор (для цветомузыки) → мастер-громкость → колонки
    compressor.connect(analyser);
    analyser.connect(masterGain);
    masterGain.connect(ctx.destination);
    // Параллельная ветка только для анализа ударов (в колонки не идёт)
    compressor.connect(beatAnalyser);

    audioEngine = {
      ctx,
      subBassBoost,
      bassFilter,
      midFilter,
      trebleFilter,
      dryGain,
      surroundWidthGain,
      surroundReverbGain,
      analyser,
      dataArray,
      timeDataArray,
      beatAnalyser,
      beatData,
      preGain,
      compressor,
      masterGain,
    };

    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return audioEngine;
  } catch (err) {
    console.warn("Эквалайзер недоступен, используется стандартное воспроизведение:", err);
    return null;
  }
}

// Анализатор спектра нужен постоянно для цветомузыки, даже когда эквалайзер выключен.
// Цепочка при этом полностью прозрачна: Bass Boost / EQ / 3D стоят в нуле, сухой сигнал = 1.0,
// поэтому звук звучит ровно так же, как через нативный <audio>.
function ensureSpectrumAnalyser() {
  if (!audioEngine) {
    ensureAudioEngine();
  }
  if (!audioEngine) return null;

  // Движок мог появиться уже после того, как человек выставил громкость:
  // подхватываем текущий уровень, иначе мастер-гейн стартует со 100%
  applyMasterVolume(appVolume);

  if (audioEngine.ctx.state === "suspended") {
    audioEngine.ctx.resume().catch(() => {});
  }

  // Пока эквалайзер не включён — гарантируем нейтральные усиления (звук не тронут)
  if (!isEqActive()) {
    const now = audioEngine.ctx.currentTime;
    audioEngine.subBassBoost.gain.setTargetAtTime(0, now, 0.02);
    audioEngine.bassFilter.gain.setTargetAtTime(0, now, 0.02);
    audioEngine.midFilter.gain.setTargetAtTime(0, now, 0.02);
    audioEngine.trebleFilter.gain.setTargetAtTime(0, now, 0.02);
    audioEngine.dryGain.gain.setTargetAtTime(1.0, now, 0.02);
    audioEngine.surroundWidthGain.gain.setTargetAtTime(0, now, 0.02);
    audioEngine.surroundReverbGain.gain.setTargetAtTime(0, now, 0.02);
    // Лимитер остаётся в работе даже без эквалайзера: сигнал уже поднят
    // на MASTER_BOOST_DB, и пики надо удерживать, иначе будет клиппинг
    if (audioEngine.compressor) {
      audioEngine.compressor.threshold.setTargetAtTime(-1, now, 0.02);
      audioEngine.compressor.ratio.setTargetAtTime(20, now, 0.02);
      audioEngine.compressor.knee.setTargetAtTime(6, now, 0.02);
    }
  }
  return audioEngine;
}

function applyEqSettings(initIfNeeded = false) {
  const { bassBoost, surround, bass, mid, treble } = state.eq;
  const active = isEqActive();

  if (active && (initIfNeeded || audioEngine)) {
    ensureAudioEngine();
  }

  if (audioEngine) {
    const now = audioEngine.ctx.currentTime;
    audioEngine.subBassBoost.gain.setTargetAtTime(bassBoost ? 6.5 : 0, now, 0.03);
    audioEngine.bassFilter.gain.setTargetAtTime(Number(bass) || 0, now, 0.03);
    audioEngine.midFilter.gain.setTargetAtTime(Number(mid) || 0, now, 0.03);
    audioEngine.trebleFilter.gain.setTargetAtTime(Number(treble) || 0, now, 0.03);

    audioEngine.dryGain.gain.setTargetAtTime(surround ? 0.88 : 1.0, now, 0.04);
    audioEngine.surroundWidthGain.gain.setTargetAtTime(surround ? 0.32 : 0, now, 0.04);
    audioEngine.surroundReverbGain.gain.setTargetAtTime(surround ? 0.24 : 0, now, 0.04);

    // Лимитер держим включённым всегда: сигнал поднят на MASTER_BOOST_DB,
    // и без ограничения пики ушли бы в клиппинг
    if (audioEngine.compressor) {
      audioEngine.compressor.threshold.setTargetAtTime(-1, now, 0.03);
      audioEngine.compressor.knee.setTargetAtTime(6, now, 0.03);
      audioEngine.compressor.ratio.setTargetAtTime(20, now, 0.03);
    }
  }

  saveJSON(LS_EQ, state.eq);
  syncEqUI();
}

function formatDb(v) {
  const num = Number(v) || 0;
  return `${num > 0 ? "+" : ""}${num} дБ`;
}

function syncEqUI() {
  const { bassBoost, surround, bass, mid, treble, preset } = state.eq;
  const active = isEqActive();

  if (openEqBtn) {
    openEqBtn.classList.toggle("active", active);
  }
  if (bassBoostToggle) {
    bassBoostToggle.classList.toggle("active", Boolean(bassBoost));
    bassBoostToggle.setAttribute("aria-pressed", String(Boolean(bassBoost)));
  }
  if (surroundToggle) {
    surroundToggle.classList.toggle("active", Boolean(surround));
    surroundToggle.setAttribute("aria-pressed", String(Boolean(surround)));
  }
  if (eqBassSlider) {
    eqBassSlider.value = String(bass);
    eqBassVal.textContent = formatDb(bass);
  }
  if (eqMidSlider) {
    eqMidSlider.value = String(mid);
    eqMidVal.textContent = formatDb(mid);
  }
  if (eqTrebleSlider) {
    eqTrebleSlider.value = String(treble);
    eqTrebleVal.textContent = formatDb(treble);
  }
  if (eqPresetsEl) {
    eqPresetsEl.querySelectorAll(".eq-preset-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-preset") === preset);
    });
  }
  if (eqVolumeSlider && eqVolumeVal) {
    const vol = audio.muted ? 0 : appVolume;
    eqVolumeSlider.value = String(vol);
    eqVolumeVal.textContent = `${Math.round(vol * 100)}%`;
  }
}

// Индикация плеера: Цветомузыка (неподвижные разноцветные лампочки) + Ползунки + классический Winamp
const LS_VIZ_MODE = "my_new_music_viz_mode_v4";
const VIZ_MODES = ["bulbs", "faders", "winamp", "osc"];
const BULB_COUNT = 8;
const FADER_BANDS = 10;
const SPECTRUM_BANDS = 16;

// Палитра 8 неподвижных разноцветных лампочек цветомузыки (от баса к высоким)
const BULB_PALETTE = [
  [255, 42, 66],   // красная (глубокий бас)
  [255, 132, 24],  // оранжевая (верхний бас)
  [255, 224, 28],  // жёлтая (нижняя середина)
  [56, 255, 98],   // ярко-зелёная (ритм / середина)
  [0, 240, 214],   // бирюзовая (вокал)
  [42, 162, 255],  // голубая (верхняя середина)
  [108, 102, 255], // сине-индиго (высокие)
  [232, 60, 255],  // фиолетово-розовая (тарелки)
];

// Точная классическая 16-цветная палитра Winamp (снизу вверх: ярко-зелёный -> жёлтый -> оранжевый -> красный)
const WINAMP_SPECTRUM_COLORS = [
  "#188408",
  "#1ca010",
  "#24bc16",
  "#2ed61d",
  "#47e214",
  "#7be80e",
  "#b4ee0a",
  "#e2f208",
  "#f7e408",
  "#f7c608",
  "#f7a408",
  "#f78208",
  "#f25e08",
  "#eb3b08",
  "#e21b08",
  "#d60000",
];

// Классические оттенки осциллографа Winamp (центр -> пик)
const WINAMP_OSC_COLORS = ["#31ef24", "#7bff68", "#c4ffba", "#ffffff"];

const savedVizMode = localStorage.getItem(LS_VIZ_MODE);
const vizState = {
  mode: VIZ_MODES.includes(savedVizMode) ? savedVizMode : "bulbs",
  levels: new Float32Array(SPECTRUM_BANDS),
  peaks: new Float32Array(SPECTRUM_BANDS),
  peakHold: new Float32Array(SPECTRUM_BANDS),
  peakVel: new Float32Array(SPECTRUM_BANDS),
  faderLevels: new Float32Array(FADER_BANDS),
  faderFlash: new Float32Array(FADER_BANDS),
  faderArmed: new Uint8Array(FADER_BANDS).fill(1),
  faderLastFlash: new Float32Array(FADER_BANDS),
  faderPeak: new Float32Array(FADER_BANDS).fill(0.35),
  faderPrevLevel: new Float32Array(FADER_BANDS),
  faderHighSince: new Float32Array(FADER_BANDS),
  faderCeilHold: new Float32Array(FADER_BANDS),
  lastFaderTime: 0,
  bulbFlash: new Float32Array(BULB_COUNT),
  bulbGlow: new Float32Array(BULB_COUNT),
  lastBulbTime: 0,
  lastFrameTime: 0,
};

// ============================================================================
// Адаптивное качество графики: слабые телефоны не должны тормозить
// Уровень 2 — полное качество, 1 — облегчённое, 0 — минимальное (только при просадке)
// ============================================================================
const LS_VIZ_QUALITY = "soundwave_viz_quality_v2";

const IS_MOBILE =
  /Android|iPhone|iPad|iPod|Mobile|Opera Mini|IEMobile/i.test(navigator.userAgent) ||
  (navigator.maxTouchPoints > 1 && window.matchMedia("(max-width: 1024px)").matches);

function initialVizQuality() {
  if (IS_MOBILE) return 1;
  // Слабый десктоп: мало ядер или немного памяти
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 8;
  if (cores <= 4 || mem <= 4) return 1;
  return 2;
}

let vizQuality = (() => {
  const saved = Number(localStorage.getItem(LS_VIZ_QUALITY));
  if (saved === 0 || saved === 1 || saved === 2) return Math.min(saved, initialVizQuality());
  return initialVizQuality();
})();

function saveVizQuality() {
  try {
    localStorage.setItem(LS_VIZ_QUALITY, String(vizQuality));
  } catch {
    // ignore
  }
}

// Авто-просадка: если FPS стабильно ниже 32, снижаем качество на ступень
const perfMonitor = { frames: 0, acc: 0, lastDrop: 0 };

function trackPerformance(dt) {
  perfMonitor.frames++;
  perfMonitor.acc += dt;
  if (perfMonitor.acc < 1.6) return;

  const fps = perfMonitor.frames / perfMonitor.acc;
  perfMonitor.frames = 0;
  perfMonitor.acc = 0;

  if (fps < 32 && vizQuality > 0) {
    const now = performance.now();
    if (now - perfMonitor.lastDrop > 5000) {
      perfMonitor.lastDrop = now;
      vizQuality -= 1;
      saveVizQuality();
    }
  }
}

const spectrumWrapEl = document.getElementById("spectrumWrap");
spectrumWrapEl?.addEventListener("click", () => {
  const idx = VIZ_MODES.indexOf(vizState.mode);
  vizState.mode = VIZ_MODES[(idx + 1) % VIZ_MODES.length];
  try {
    localStorage.setItem(LS_VIZ_MODE, vizState.mode);
  } catch {
    // ignore
  }
  const labels = {
    bulbs: "Индикатор: Цветомузыка (лампочки)",
    faders: "Индикатор: Ползунки",
    winamp: "Индикатор: Winamp Спектр",
    osc: "Индикатор: Winamp Осциллограф",
  };
  showToast(labels[vizState.mode] || "Индикатор");
});

// Логарифмическое распределение полос по бинам FFT (от глубокого баса 60 Гц к высоким 14 кГц)
function buildLogBandRanges(binCount, bands) {
  const ranges = [];
  const minBin = 1;
  const maxBin = Math.max(minBin + bands, Math.min(binCount - 1, 96));
  for (let i = 0; i < bands; i++) {
    const start = Math.floor(minBin * Math.pow(maxBin / minBin, i / bands));
    const end = Math.max(
      start + 1,
      Math.floor(minBin * Math.pow(maxBin / minBin, (i + 1) / bands))
    );
    ranges.push([start, Math.min(binCount, end)]);
  }
  return ranges;
}

const LOG_BAND_RANGES = buildLogBandRanges(128, SPECTRUM_BANDS);
const FADER_LOG_RANGES = buildLogBandRanges(128, FADER_BANDS);

// ============================================================================
// Сценический световой движок («как у артиста на сцене»)
// Лампочки больше не привязаны к полосам эквалайзера: движок ловит удары
// барабанов и раскладывает их в концертные световые паттерны, сменяющиеся
// каждый такт (4 удара бочки).
// ============================================================================

// Диапазоны бинов быстрого анализатора (fftSize 512, бин ≈ 86–94 Гц):
// 0–2 ≈ 0–260 Гц, 2–6 ≈ 170–560 Гц, 8–40 ≈ 0.7–3.7 кГц, 55–175 ≈ 4.7–15 кГц
const STAGE_BANDS = [
  [0, 3],     // 0: бочка (kick) — самый низ
  [3, 7],     // 1: низкий бас / томы
  [8, 40],    // 2: снейр, хлопки, вокал
  [55, 175],  // 3: хэт, тарелки
];

// Концертные световые схемы, сменяющиеся каждый такт
const STAGE_PATTERNS = ["all", "sweep", "odd-even", "wave"];

const stageState = {
  prevLevel: new Float32Array(4),
  fluxAvg: new Float32Array(4),
  lastHit: new Float32Array(4),
  lastBulb: new Float32Array(BULB_COUNT),
  kickCount: 0,
  hatCount: 0,
  pattern: 0,
  beatInterval: 0.55, // оценка периода бочки (109 BPM по умолчанию)
  nextBeat: 0,        // момент следующей восьмой доли такта
  clockStep: 0,       // номер восьмой доли
  lastKick: 0,
  detectedKicks: 0,
  syntheticKicks: 0,
  energy: 0,
};

const STAGE_COOLDOWN = [0.09, 0.09, 0.085, 0.07];

// Детектор атаки по спектральному потоку: важна не громкость, а ПРИРОСТ энергии
// относительно предыдущего кадра. Именно так ловят удар барабана — и не «привыкают»
// к плотному басовитому мастерингу, из-за которого старый детектор молчал.
function stageFlux(bandIndex, level, dt, t) {
  const i = bandIndex;
  const prev = stageState.prevLevel[i];
  const rise = Math.max(0, level - prev);
  stageState.prevLevel[i] = level;

  const mean = stageState.fluxAvg[i];
  stageState.fluxAvg[i] = mean + (rise - mean) * Math.min(1, dt * 2.2);

  // Адаптивный порог: заметно выше «обычного» шума, но не выше самой атаки
  const threshold = Math.max(0.014, mean * 1.25 + 0.008);
  if (rise > threshold && t - stageState.lastHit[i] > STAGE_COOLDOWN[i]) {
    stageState.lastHit[i] = t;
    return Math.min(1, 0.45 + level * 0.65);
  }
  return 0;
}

function stageBandLevel(range) {
  const bins = audioEngine.beatData;
  let peak = 0;
  let sum = 0;
  let count = 0;
  for (let b = range[0]; b < range[1]; b++) {
    const val = bins[b] || 0;
    if (val > peak) peak = val;
    sum += val;
    count++;
  }
  const avg = count ? sum / count : 0;
  // Лёгкая компрессия динамики: тихие удары тоже добивают до видимого уровня
  const raw = (peak * 0.7 + avg * 0.3) / 255;
  return Math.min(1, Math.pow(raw, 0.72) * 1.05);
}

// Зажечь лампочку короткой фотовспышкой (force — даже если только что горела)
function stageFireBulb(index, strength, t, force = false) {
  if (index < 0 || index >= BULB_COUNT) return;
  if (!force && t - stageState.lastBulb[index] < 0.055) return;
  stageState.lastBulb[index] = t;
  vizState.bulbFlash[index] = Math.max(vizState.bulbFlash[index], Math.min(1, strength));
  vizState.bulbGlow[index] = 1;
}

// Раскладка удара бочки по концертному паттерну.
// Паттерн меняется раз в такт (8 восьмых), а не на каждый удар — так шоу
// выглядит осмысленно, как у настоящего световика.
function stageKick(t, power) {
  const step = stageState.kickCount++;
  const bar = Math.floor(stageState.clockStep / 8);
  const pattern = STAGE_PATTERNS[bar % STAGE_PATTERNS.length];
  stageState.pattern = pattern;
  stageState.barIndex = bar;
  const strength = 1;
  const head = (step * 2) % BULB_COUNT;

  if (pattern === "all") {
    for (let i = 0; i < BULB_COUNT; i++) stageFireBulb(i, 1, t, true);
  } else if (pattern === "sweep") {
    stageFireBulb(head, 1, t, true);
    stageFireBulb((head + 1) % BULB_COUNT, 1, t, true);
  } else if (pattern === "odd-even") {
    const parity = step % 2;
    for (let i = parity; i < BULB_COUNT; i += 2) stageFireBulb(i, 1, t, true);
  } else {
    stageFireBulb(head, 1, t, true);
    stageFireBulb((head + 3) % BULB_COUNT, 1, t);
    stageFireBulb((head + 5) % BULB_COUNT, 1, t);
  }

  // Первые две лампочки всегда отмечают саму бочку — как низкие стробоскопы на сцене
  stageFireBulb(0, 1, t, true);
  if (pattern !== "sweep") stageFireBulb(1, 1, t);
}

function stageSnare(t, power) {
  const strength = 1;
  const bar = (stageState.barIndex || 0) % STAGE_PATTERNS.length;
  if (bar === 1) {
    // в «перебежке» снейр бьёт по краям
    stageFireBulb(0, strength, t);
    stageFireBulb(BULB_COUNT - 1, strength, t);
  } else if (bar === 2) {
    stageFireBulb(2, strength, t);
    stageFireBulb(5, strength, t);
  } else {
    stageFireBulb(3, strength, t);
    stageFireBulb(4, strength, t, true);
  }
}

function stageHat(t, power) {
  const idx = stageState.hatCount++ % BULB_COUNT;
  stageFireBulb(idx, 1, t);
}

// Часы сцены: каждый тик — восьмая доля такта 4/4 (сильная доля = бочка).
// Движок никогда не «замолкает»: даже если детектор что-то пропустил,
// лампочки продолжают бить в такт, а пойманные удары лишь поджигают свет ярче.
function stageClockTick(t, power) {
  const step = stageState.clockStep++;
  stageState.lastClockTick = t;
  const beatInBar = step % 8;
  // Классическая сетка 4/4: бочка на 1 и 3, снейр на 2 и 4, хэт на слабых долях
  if (beatInBar === 0 || beatInBar === 4) {
    stageState.syntheticKicks++;
    stageKick(t, Math.max(0.62, power));
  } else if (beatInBar === 2 || beatInBar === 6) {
    stageSnare(t, Math.max(0.58, power * 0.9));
  } else {
    stageHat(t, Math.max(0.5, power * 0.8));
  }
}

// Полный проход сценического движка за кадр
function updateStageEngine(dt, t, playing, useFft) {
  if (!playing) {
    stageState.kickCount = 0;
    stageState.hatCount = 0;
    stageState.clockStep = 0;
    stageState.nextBeat = 0;
    stageState.energy = 0;
    stageState.detectedKicks = 0;
    stageState.syntheticKicks = 0;
    stageState.beatInterval = 0.55;
    for (let i = 0; i < 4; i++) {
      stageState.prevLevel[i] = 0;
      stageState.fluxAvg[i] = 0;
      stageState.lastHit[i] = 0;
    }
    stageState.lastKick = 0;
    return;
  }

  // Всегда идёт тактовый ход сцены (восьмые доли).
  // Темп подстраивается под пойманную бочку, но не может «встать».
  const eighth = Math.max(0.185, Math.min(0.42, stageState.beatInterval / 2));
  if (!stageState.nextBeat) {
    stageState.nextBeat = t + eighth;
  }
  let guard = 0;
  while (t >= stageState.nextBeat && guard++ < 4) {
    stageClockTick(stageState.nextBeat, 0.7);
    stageState.nextBeat += eighth;
  }

  if (!useFft) return;

  const kickPower = stageFlux(0, stageBandLevel(STAGE_BANDS[0]), dt, t);
  const bassPower = stageFlux(1, stageBandLevel(STAGE_BANDS[1]), dt, t);
  const snarePower = stageFlux(2, stageBandLevel(STAGE_BANDS[2]), dt, t);
  const hatPower = stageFlux(3, stageBandLevel(STAGE_BANDS[3]), dt, t);

  stageState.energy =
    stageState.energy * 0.9 + ((audioEngine.beatData[0] || 0) / 255) * 0.1;

  if (kickPower) {
    // Живая бочка: уточняем темп и поджигаем свет поверх тактового хода
    if (
      stageState.lastKick &&
      t - stageState.lastKick > 0.22 &&
      t - stageState.lastKick < 1.4
    ) {
      const period = t - stageState.lastKick;
      stageState.beatInterval += (period - stageState.beatInterval) * 0.22;
      stageState.nextBeat = t + Math.max(0.185, Math.min(0.42, stageState.beatInterval / 2));
    }
    stageState.lastKick = t;
    stageState.detectedKicks++;
    // Не дублируем свет, если тактовый ход только что ударил по этому же удару
    const recentClock = t - (stageState.lastClockTick || 0) < 0.07;
    if (!recentClock) stageKick(t, kickPower);
  } else if (bassPower && bassPower > 0.3) {
    // Сильные басовые ноты без бочки тоже подсвечивают низ
    stageFireBulb(0, 0.7, t);
    stageFireBulb(1, 0.58, t);
  }

  if (snarePower) stageSnare(t, snarePower);
  if (hatPower) stageHat(t, hatPower);
}

function drawBulbsVisualizer(ctx, width, height, playing, t) {
  // Тёмный матовый корпус панели цветомузыки
  ctx.fillStyle = "#0b0e13";
  ctx.fillRect(0, 0, width, height);

  const dt = vizState.lastBulbTime
    ? Math.min(0.05, Math.max(0.004, t - vizState.lastBulbTime))
    : 0.016;
  vizState.lastBulbTime = t;

  // Короткая резкая вспышка как на фотоаппарате (~70–90 мс) + очень короткое послесвечение,
  // после которого лампа гаснет в полную темноту
  const flashDecay = Math.exp(-dt * 34);
  const glowDecay = Math.exp(-dt * 17);

  let useFft = false;
  if (playing && audioEngine?.beatAnalyser) {
    audioEngine.beatAnalyser.getByteFrequencyData(audioEngine.beatData);
    for (let k = 0; k < 60; k++) {
      if ((audioEngine.beatData[k] || 0) > 2) {
        useFft = true;
        break;
      }
    }
  }

  // Страховка: если браузер «усыпил» аудиоконтекст, возвращаем его к жизни,
  // чтобы звук и цветомузыка не пропадали после свёрнутой вкладки или блокировки экрана
  if (playing && audioEngine && audioEngine.ctx.state !== "running") {
    audioEngine.ctx.resume().catch(() => {});
  }

  // Сценический движок сам зажигает лампочки по ударам барабанов и паттернам
  updateStageEngine(dt, t, playing, useFft);

  const slotW = width / BULB_COUNT;
  const cy = height / 2;
  // Миниатюрные лампочки (в 4 раза меньше прежних) с ярким ореолом вспышки
  const r = Math.max(1.8, Math.min(slotW * 0.09, height * 0.085));

  for (let i = 0; i < BULB_COUNT; i++) {
    // Чуть выше порог обнуления — лампа гарантированно уходит в абсолютно тёмное состояние
    vizState.bulbFlash[i] *= flashDecay;
    vizState.bulbGlow[i] *= glowDecay;
    if (vizState.bulbFlash[i] < 0.06) vizState.bulbFlash[i] = 0;
    if (vizState.bulbGlow[i] < 0.05) vizState.bulbGlow[i] = 0;

    const flash = vizState.bulbFlash[i];
    const glow = vizState.bulbGlow[i];
    const [cr, cg, cb] = BULB_PALETTE[i];
    const cx = i * slotW + slotW / 2;

    // Кривая яркости: в покое лампа полностью потушена, при ударе — ослепительная вспышка.
    // flash^0.62 вытягивает середину вверх, поэтому вспышка «щёлкает» ярко, а не вязнет в полутонах.
    // Максимально «выкрученная» кривая: почти любой удар выходит на 85–100% яркости
    const punch = Math.pow(flash, 0.32);
    const afterglow = glow * 0.6;

    // 1. Мощный цветной ореол вспышки — аддитивное свечение, как настоящий прожектор
    if (punch > 0.01 || afterglow > 0.01) {
      const haloR = r * (1.7 + punch * 4.2 + afterglow * 1.1);
      const haloGrad = ctx.createRadialGradient(cx, cy, r * 0.12, cx, cy, haloR);
      haloGrad.addColorStop(0, `rgba(255, 255, 255, ${Math.min(1, 0.35 + punch * 0.9)})`);
      haloGrad.addColorStop(0.22, `rgba(255, 255, 255, ${Math.min(1, punch * 0.85)})`);
      haloGrad.addColorStop(0.42, `rgba(${cr}, ${cg}, ${cb}, ${Math.min(1, punch * 0.95 + afterglow * 0.45)})`);
      haloGrad.addColorStop(0.72, `rgba(${cr}, ${cg}, ${cb}, ${Math.min(0.7, punch * 0.55 + afterglow * 0.25)})`);
      haloGrad.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, haloR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 2. Тонкий тёмный ободок цоколя (неподвижное гнездо лампочки, виден всегда)
    ctx.beginPath();
    ctx.arc(cx, cy, r + 0.7, 0, Math.PI * 2);
    ctx.fillStyle = "#12161d";
    ctx.fill();
    ctx.lineWidth = 0.6;
    ctx.strokeStyle = punch > 0.12
      ? `rgba(${cr}, ${cg}, ${cb}, ${Math.min(1, 0.5 + punch * 0.5)})`
      : "rgba(255, 255, 255, 0.10)";
    ctx.stroke();

    // 3. Стеклянная линза: в покое — почти чёрное стекло, при вспышке — раскалённая до белого
    ctx.save();
    if (punch > 0.02 || afterglow > 0.02) {
      // Размытие теней — самая дорогая операция 2D-канваса: на телефонах не используем вовсе
      if (vizQuality >= 2) {
        ctx.shadowColor = punch > 0.3
          ? `rgba(255, 255, 255, ${Math.min(1, 0.7 + punch * 0.3)})`
          : `rgba(${cr}, ${cg}, ${cb}, ${Math.min(1, 0.5 + afterglow * 0.5)})`;
        ctx.shadowBlur = 3 + punch * 26 + afterglow * 5;
      }
      // Вспышка светится аддитивно — свет складывается и выглядит по-настоящему ярко
      ctx.globalCompositeOperation = "lighter";
    }

    const bodyGrad = ctx.createRadialGradient(
      cx - r * 0.24,
      cy - r * 0.24,
      r * 0.06,
      cx,
      cy,
      r
    );
    // В покое — приглушённое ЦВЕТНОЕ стекло, при ударе — чистое белое каление на полной яркости
    const coreMix = Math.min(1, Math.pow(punch, 0.55));
    const rr = Math.round(cr * 0.34 + (255 - cr * 0.34) * coreMix);
    const rg = Math.round(cg * 0.34 + (255 - cg * 0.34) * coreMix);
    const rb = Math.round(cb * 0.34 + (255 - cb * 0.34) * coreMix);
    // В покое лампа погашена, при вспышке сразу выходит на 100%
    const centerAlpha = Math.min(1, 0.09 + punch * 1.6 + afterglow * 0.35);
    const midAlpha = Math.min(1, 0.055 + punch * 1.5 + afterglow * 0.4);
    const rimAlpha = Math.min(1, 0.035 + punch * 1.1 + afterglow * 0.25);

    bodyGrad.addColorStop(0, `rgba(${rr}, ${rg}, ${rb}, ${centerAlpha})`);
    bodyGrad.addColorStop(0.55, `rgba(${cr}, ${cg}, ${cb}, ${midAlpha})`);
    bodyGrad.addColorStop(1, `rgba(${Math.round(cr * 0.35)}, ${Math.round(cg * 0.35)}, ${Math.round(cb * 0.35)}, ${rimAlpha})`);

    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Белое раскалённое ядро по центру — «пересвет» как у настоящей фотовспышки
    if (punch > 0.08) {
      const coreR = r * (0.32 + punch * 0.4);
      const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR);
      coreGrad.addColorStop(0, `rgba(255, 255, 255, ${Math.min(1, punch * 1.2)})`);
      coreGrad.addColorStop(0.55, `rgba(255, 255, 255, ${Math.min(0.9, punch * 0.8)})`);
      coreGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 4. Стеклянный блик сверху-слева (проявляется только на вспышке)
    if (punch > 0.05) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, 0.2 + punch * 0.8)})`;
      ctx.beginPath();
      ctx.arc(cx - r * 0.32, cy - r * 0.32, Math.max(0.55, r * 0.26), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 5. Короткий резкий 4-лучевой блик фотовспышки (тоже аддитивно — лучи «прожигают» кадр)
    if (punch > 0.15 && vizQuality === 0) {
      // Экономный вариант: простой крест без градиентов
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, punch * 0.9)})`;
      const rayH0 = r * (1.6 + punch * 3.2);
      const rayV0 = r * (1.3 + punch * 2.8);
      ctx.fillRect(cx - rayH0, cy - 0.5, rayH0 * 2, 1);
      ctx.fillRect(cx - 0.5, cy - rayV0, 1, rayV0 * 2);
      ctx.restore();
    } else if (punch > 0.15) {
      const rayH = r * (1.8 + punch * 4.2);
      const rayV = r * (1.5 + punch * 3.6);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const hGrad = ctx.createLinearGradient(cx - rayH, cy, cx + rayH, cy);
      hGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
      hGrad.addColorStop(0.5, `rgba(255, 255, 255, ${Math.min(1, punch * 1.35)})`);
      hGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = hGrad;
      ctx.fillRect(cx - rayH, cy - 0.75, rayH * 2, 1.5);

      const vGrad = ctx.createLinearGradient(cx, cy - rayV, cx, cy + rayV);
      vGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
      vGrad.addColorStop(0.5, `rgba(255, 255, 255, ${Math.min(1, punch * 1.25)})`);
      vGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = vGrad;
      ctx.fillRect(cx - 0.75, cy - rayV, 1.5, rayV * 2);
      ctx.restore();
    }
  }
}

function fillPillRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, rad);
  } else {
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
  }
  ctx.fill();
}

function drawFaderVisualizer(ctx, width, height, playing, t) {
  // Глубокий тёмно-графитовый фон, как на референсе
  ctx.fillStyle = "#0d1114";
  ctx.fillRect(0, 0, width, height);

  const dt = vizState.lastFaderTime
    ? Math.min(0.05, Math.max(0.004, t - vizState.lastFaderTime))
    : 0.016;
  vizState.lastFaderTime = t;

  if (!playing) {
    for (let i = 0; i < FADER_BANDS; i++) {
      vizState.faderPeak[i] = 0.3;
      vizState.faderHighSince[i] = 0;
      vizState.faderCeilHold[i] = 0;
    }
  }
  // Мгновенное затухание фотовспышки (~80–100 мс, не зависит от герцовки экрана)
  const flashDecay = Math.exp(-dt * 30);

  const bands = FADER_BANDS;
  const slotW = width / bands;
  const trackW = Math.max(3, Math.min(4.2, slotW * 0.22));
  const knobW = Math.max(8, Math.min(12, slotW * 0.62));
  const knobH = Math.max(4, Math.min(5.2, height * 0.145));
  const padTop = 3;
  const padBottom = 2;
  const trackH = Math.max(10, height - padTop - padBottom);

  let useFft = false;
  if (playing && audioEngine?.analyser) {
    audioEngine.analyser.getByteFrequencyData(audioEngine.dataArray);
    for (let k = 1; k < 48; k++) {
      if (audioEngine.dataArray[k] > 2) {
        useFft = true;
        break;
      }
    }
  }

  // Тонкие вертикальные разделители между 10 каналами
  ctx.fillStyle = "rgba(255, 255, 255, 0.05)";
  for (let i = 1; i < bands; i++) {
    ctx.fillRect(Math.round(i * slotW), 0, 1, height);
  }

  for (let i = 0; i < bands; i++) {
    let target = 0.06;
    if (playing) {
      if (useFft) {
        const [start, end] = FADER_LOG_RANGES[i];
        let peakBin = 0;
        let sumBin = 0;
        let count = 0;
        for (let b = start; b < end; b++) {
          const val = audioEngine.dataArray[b] || 0;
          if (val > peakBin) peakBin = val;
          sumBin += val;
          count++;
        }
        const avg = count ? sumBin / count : 0;
        const raw = (peakBin * 0.62 + avg * 0.38) / 255;
        const tilt = 0.94 + (i / bands) * 0.38;
        const boosted = Math.min(1, raw * tilt);

        // Опорный уровень («средняя громкость» полосы) с МЕДЛЕННЫМ догоном: 1.6 с.
        // Так он отслеживает общую громкость трека, но не подстраивается под каждый удар —
        // поэтому динамика не стирается даже на очень энергичной музыке.
        const peakRef = vizState.faderPeak[i];
        const follow = Math.min(1, dt * 0.62);
        vizState.faderPeak[i] = Math.max(0.08, peakRef + (boosted - peakRef) * follow);

        // ВАЖНО: не делим на опорный уровень (это и было причиной «ползунки залипли вверху»).
        // Считаем ОТКЛОНЕНИЕ от среднего — оно сохраняет движение на любой громкости.
        const ref = Math.max(0.08, vizState.faderPeak[i]);
        const dev = (boosted - ref) / ref;

        // Низкая чувствительность: качание вокруг 52% с мягким ограничением краёв
        target = Math.min(0.9, Math.max(0.05, 0.52 + dev * 0.9));
      } else {
        const kick = Math.pow(0.5 + 0.5 * Math.sin(t * 7.6), 1.7) * Math.max(0, 1 - i / 3.8);
        const mid = Math.pow(0.5 + 0.5 * Math.sin(t * 3.9 + i * 0.72), 1.4) * 0.85;
        const wave = (0.5 + 0.5 * Math.sin(t * 2.6 - i * 0.92) * Math.cos(t * 1.8 + i * 0.44)) * 0.8;
        const high = (0.5 + 0.5 * Math.sin(t * 9.8 + i * 1.85)) * 0.55 * (i / bands);
        target = Math.min(0.9, Math.max(0.05, 0.24 + (kick * 0.85 + mid * 0.7 + wave * 0.62 + high) * 0.62));
      }
    }

    // Успокоение: если полоса держится у потолка дольше 1.2 с, плавно опускаем её
    // рабочий потолок — ползунок не может «застрять» наверху даже на самом энергичном треке
    const ceil = vizState.faderCeilHold[i];
    if (target > 0.72) {
      vizState.faderCeilHold[i] = Math.min(0.26, ceil + dt * 0.2);
    } else {
      vizState.faderCeilHold[i] = Math.max(0, ceil - dt * 0.4);
    }
    target = Math.max(0.05, target - vizState.faderCeilHold[i]);

    // Живая физика моторизованного фейдера: подъём чуть мягче, спуск заметно быстрее,
    // поэтому после каждого удара ползунок реально опускается, а не липнет наверху
    const prev = vizState.faderLevels[i];
    const next = target > prev
      ? prev + (target - prev) * 0.6
      : prev + (target - prev) * 0.42;
    vizState.faderLevels[i] = next;

    const level = Math.max(0, Math.min(1, next));

    // Короткая резкая вспышка как на фотоаппарате: срабатывает однократно при ударе о верхний пик
    vizState.faderFlash[i] *= flashDecay;
    if (vizState.faderFlash[i] < 0.02) vizState.faderFlash[i] = 0;

    // Вспышка ловит РЕЗКИЙ РЫВОК вверх (удар), а не факт «стоять у потолка».
    // Плюс страховка: если ползунок держится наверху дольше 0,4 с, готовность
    // восстанавливается сама — вспышки не могут заклинить на громком треке.
    const prevLevel = vizState.faderPrevLevel[i];
    const jump = level - prevLevel;
    vizState.faderPrevLevel[i] = level;

    if (!playing || level < 0.42) {
      vizState.faderArmed[i] = 1;
      vizState.faderHighSince[i] = 0;
    } else if (level >= 0.55) {
      if (vizState.faderHighSince[i] === 0) vizState.faderHighSince[i] = t;
      if (t - vizState.faderHighSince[i] > 0.4) vizState.faderArmed[i] = 1;
    } else {
      vizState.faderHighSince[i] = 0;
    }

    if (
      playing &&
      ((jump > 0.085 && level > 0.44) || (level >= 0.85 && vizState.faderArmed[i])) &&
      t - vizState.faderLastFlash[i] > 0.16
    ) {
      vizState.faderFlash[i] = 1.0;
      vizState.faderLastFlash[i] = t;
      vizState.faderArmed[i] = 0;
      vizState.faderHighSince[i] = t;
    }
    const flash = vizState.faderFlash[i];

    const cx = i * slotW + slotW / 2;
    const trackX = cx - trackW / 2;

    // 1. Тёмно-серая вертикальная направляющая (прорезь)
    ctx.fillStyle = "#363c42";
    fillPillRect(ctx, trackX, padTop, trackW, trackH, trackW / 2);

    // 2. Положение зелёной капсулы и высота белой полосы
    const usableTravel = Math.max(4, trackH - knobH);
    const knobY = padTop + usableTravel * (1 - level);
    const whiteTop = knobY + knobH * 0.5;
    const whiteH = Math.max(trackW, padTop + trackH - whiteTop);

    // 3. Ярко-белый скруглённый столбик снизу до ползунка
    ctx.fillStyle = "#ffffff";
    fillPillRect(ctx, trackX, whiteTop, trackW, whiteH, trackW / 2);

    // 4. Плавное свечение при подъёме + короткий ослепительный ореол фотовспышки
    const knobX = cx - knobW / 2;
    const knobCenterY = knobY + knobH / 2;
    if (level > 0.48 && flash < 0.1) {
      const climbGlow = Math.min(0.45, (level - 0.48) * 0.85);
      const climbR = knobW * 0.9;
      const climbGrad = ctx.createRadialGradient(cx, knobCenterY, 0.5, cx, knobCenterY, climbR);
      climbGrad.addColorStop(0, `rgba(110, 255, 130, ${climbGlow})`);
      climbGrad.addColorStop(1, "rgba(71, 248, 104, 0)");
      ctx.fillStyle = climbGrad;
      ctx.beginPath();
      ctx.arc(cx, knobCenterY, climbR, 0, Math.PI * 2);
      ctx.fill();
    }

    if (flash > 0.03) {
      const flashR = knobW * (1.15 + flash * 1.1);
      const flashGrad = ctx.createRadialGradient(cx, knobCenterY, 0.5, cx, knobCenterY, flashR);
      flashGrad.addColorStop(0, `rgba(255, 255, 255, ${Math.min(1, flash * 1.05)})`);
      flashGrad.addColorStop(0.32, `rgba(215, 255, 222, ${flash * 0.85})`);
      flashGrad.addColorStop(0.65, `rgba(80, 255, 115, ${flash * 0.42})`);
      flashGrad.addColorStop(1, "rgba(80, 255, 115, 0)");
      ctx.fillStyle = flashGrad;
      ctx.beginPath();
      ctx.arc(cx, knobCenterY, flashR, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. Зелёная овальная капсула-ползунок: чем выше, тем ярче; на вспышке — белое ослепление
    const hue = Math.round(136 - level * 14);
    const sat = Math.round(56 + level * 44);
    const light = Math.min(99, Math.round(31 + level * 29 + flash * 45));

    ctx.save();
    if (flash > 0.05) {
      ctx.shadowColor = `rgba(255, 255, 255, ${Math.min(1, 0.7 + flash * 0.3)})`;
      ctx.shadowBlur = 8 + flash * 18;
    } else if (level > 0.35) {
      ctx.shadowColor = `rgba(71, 245, 98, ${0.28 + level * 0.52})`;
      ctx.shadowBlur = 2 + level * 7;
    }
    ctx.fillStyle = flash > 0.55 ? "#ffffff" : `hsl(${hue}, ${sat}%, ${light}%)`;
    fillPillRect(ctx, knobX, knobY, knobW, knobH, knobH / 2);

    // Верхний блик на капсуле
    ctx.shadowBlur = 0;
    ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, 0.16 + level * 0.24 + flash * 0.6)})`;
    fillPillRect(ctx, knobX + 1.2, knobY + 0.7, Math.max(2, knobW - 2.4), Math.max(1, knobH * 0.34), knobH / 2);

    // Резкий крестообразный блик фотовспышки (длится доли секунды)
    if (flash > 0.14) {
      const rayH = knobW * (1.05 + flash * 0.85);
      const rayV = knobH * (1.2 + flash * 1.6);
      const hGrad = ctx.createLinearGradient(cx - rayH, knobCenterY, cx + rayH, knobCenterY);
      hGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
      hGrad.addColorStop(0.5, `rgba(255, 255, 255, ${Math.min(1, flash * 1.1)})`);
      hGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = hGrad;
      ctx.fillRect(cx - rayH, knobCenterY - 0.75, rayH * 2, 1.5);

      const vGrad = ctx.createLinearGradient(cx, knobCenterY - rayV, cx, knobCenterY + rayV);
      vGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
      vGrad.addColorStop(0.5, `rgba(255, 255, 255, ${Math.min(1, flash * 1.0)})`);
      vGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = vGrad;
      ctx.fillRect(cx - 0.75, knobCenterY - rayV, 1.5, rayV * 2);
    }
    ctx.restore();
  }
}

function initVisualizer() {
  if (vizRunning) return;
  vizRunning = true;
  drawVisualizer();
}

function drawWinampGrid(ctx, width, height) {
  // Классический чёрный экранчик Winamp с фирменной пиксельной сеткой
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = "#181a28";
  for (let y = 2; y < height; y += 4) {
    for (let x = 2; x < width; x += 4) {
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

function getWinampBarColor(rowRatio, mode) {
  if (mode === "neon") {
    if (rowRatio >= 0.82) return "#fb7185";
    if (rowRatio >= 0.56) return "#a855f7";
    return "#22d3ee";
  }
  const idx = Math.max(
    0,
    Math.min(WINAMP_SPECTRUM_COLORS.length - 1, Math.floor(rowRatio * WINAMP_SPECTRUM_COLORS.length))
  );
  return WINAMP_SPECTRUM_COLORS[idx];
}

function drawWinampOscilloscope(ctx, width, height, playing, t) {
  let hasRealWave = false;
  let waveData = null;

  if (playing && audioEngine?.analyser && audioEngine.timeDataArray) {
    audioEngine.analyser.getByteTimeDomainData(audioEngine.timeDataArray);
    waveData = audioEngine.timeDataArray;
    for (let i = 0; i < waveData.length; i++) {
      if (Math.abs(waveData[i] - 128) > 2) {
        hasRealWave = true;
        break;
      }
    }
  }

  const midY = Math.floor(height / 2);
  const steps = Math.max(36, Math.floor(width / 2));

  // Центральная тонкая линия покоя
  if (!playing) {
    ctx.fillStyle = "#22a81c";
    ctx.fillRect(0, midY, width, 1);
    return;
  }

  let prevY = midY;
  for (let i = 0; i < steps; i++) {
    let sample = 0;
    if (hasRealWave && waveData) {
      const idx = Math.floor((i / steps) * waveData.length);
      sample = (waveData[idx] - 128) / 128;
      sample = Math.max(-1, Math.min(1, sample * 1.45));
    } else {
      const p = i / steps;
      const env = Math.sin(p * Math.PI);
      sample =
        (Math.sin(t * 14 + p * 18) * 0.45 +
          Math.sin(t * 27 - p * 31) * 0.3 +
          Math.cos(t * 9 + p * 8) * 0.25) *
        env;
    }

    const x = Math.round((i / (steps - 1)) * (width - 2));
    const y = Math.round(midY + sample * (height * 0.44));
    const amp = Math.min(1, Math.abs(sample) * 1.25);
    const colorIdx = Math.min(
      WINAMP_OSC_COLORS.length - 1,
      Math.floor(amp * WINAMP_OSC_COLORS.length)
    );
    ctx.fillStyle = WINAMP_OSC_COLORS[colorIdx];

    // Классический пиксельный штрих Winamp без размытия
    const topY = Math.min(prevY, y);
    const spanH = Math.max(2, Math.abs(y - prevY) + 1);
    ctx.fillRect(x, topY, 2, spanH);
    prevY = y;
  }
}

function drawVisualizer() {
  requestAnimationFrame(drawVisualizer);
  if (document.hidden || !visualizerCanvas) return;

  const rect = visualizerCanvas.getBoundingClientRect();
  if (rect.width < 20 || rect.height < 10) return;

  // DPR ограничен по уровню качества: на телефоне рисуем в 1.5x, а не в 3x
  const dprCap = vizQuality >= 2 ? 2 : vizQuality === 1 ? 1.5 : 1;
  const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
  const targetW = Math.round(rect.width * dpr);
  const targetH = Math.round(rect.height * dpr);
  if (visualizerCanvas.width !== targetW || visualizerCanvas.height !== targetH) {
    visualizerCanvas.width = targetW;
    visualizerCanvas.height = targetH;
  }

  const ctx = visualizerCanvas.getContext("2d");
  if (!ctx) return;

  const width = rect.width;
  const height = rect.height;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const playing = state.isPlaying && !audio.paused;
  const t = performance.now() / 1000;

  // Авто-мониторинг FPS и ограничение частоты кадров на слабых устройствах
  if (vizState.lastFrameTime) {
    const frameDt = Math.min(0.2, t - vizState.lastFrameTime);
    trackPerformance(frameDt);
    if (vizQuality <= 1) {
      const minGap = vizQuality === 0 ? 1 / 30 : 1 / 45;
      if (frameDt < minGap) return;
    }
  }
  vizState.lastFrameTime = t;

  // Режим 1 (по умолчанию): Цветомузыка — 8 неподвижных разноцветных лампочек с короткими фотовспышками
  if (vizState.mode === "bulbs") {
    drawBulbsVisualizer(ctx, width, height, playing, t);
    return;
  }

  // Режим 2: Ползунки — белые столбики с ярко-зелёными овальными капсулами
  if (vizState.mode === "faders") {
    drawFaderVisualizer(ctx, width, height, playing, t);
    return;
  }

  drawWinampGrid(ctx, width, height);

  // Режим 3: Классический осциллограф Winamp
  if (vizState.mode === "osc") {
    drawWinampOscilloscope(ctx, width, height, playing, t);
    return;
  }

  // Режим 1 и 3: Классический спектр Winamp (тонкие чёткие столбики + падающие серые пики)
  const bands = SPECTRUM_BANDS;
  const padX = 2;
  const usableW = Math.max(20, width - padX * 2);
  const slotWidth = usableW / bands;
  const barWidth = Math.max(2, Math.min(3.5, Math.floor(slotWidth * 0.48)));
  const rows = Math.max(12, Math.floor(height / 2.2));
  const rowStep = height / rows;

  let useFft = false;
  if (playing && audioEngine?.analyser) {
    audioEngine.analyser.getByteFrequencyData(audioEngine.dataArray);
    for (let k = 1; k < 48; k++) {
      if (audioEngine.dataArray[k] > 2) {
        useFft = true;
        break;
      }
    }
  }

  for (let i = 0; i < bands; i++) {
    let target = 0;
    if (playing) {
      if (useFft) {
        const [start, end] = LOG_BAND_RANGES[i];
        let peakBin = 0;
        let sumBin = 0;
        let count = 0;
        for (let b = start; b < end; b++) {
          const val = audioEngine.dataArray[b] || 0;
          if (val > peakBin) peakBin = val;
          sumBin += val;
          count++;
        }
        const avg = count ? sumBin / count : 0;
        const raw = (peakBin * 0.62 + avg * 0.38) / 255;
        const tilt = 0.94 + (i / bands) * 0.38;
        target = Math.min(1, Math.pow(raw * tilt, 1.05));
      } else {
        const kick = Math.pow(0.5 + 0.5 * Math.sin(t * 7.8), 3.0) * Math.max(0, 1 - i / 5);
        const snare = Math.pow(0.5 + 0.5 * Math.sin(t * 3.9 + 1.5), 4) * Math.exp(-Math.pow((i - 7) / 3.4, 2));
        const melody = (0.45 + 0.45 * Math.sin(t * 2.7 + i * 0.55) * Math.cos(t * 1.4 - i * 0.3)) * 0.66;
        const sparkle = (0.5 + 0.5 * Math.sin(t * 11.5 + i * 1.9)) * 0.34 * (i / bands);
        target = Math.min(0.98, Math.max(0.08, kick * 0.85 + snare * 0.66 + melody * 0.52 + sparkle));
      }
    }

    // Фирменная живая динамика Winamp: мгновенный рывок вверх, характерный линейный спад вниз
    const prev = vizState.levels[i];
    const next = target > prev
      ? target
      : Math.max(0, prev - 0.042);
    vizState.levels[i] = next < 0.01 ? 0 : next;

    // Фирменная физика падающей серой точки Peak Hold из Winamp
    if (vizState.levels[i] >= vizState.peaks[i]) {
      vizState.peaks[i] = vizState.levels[i];
      vizState.peakHold[i] = 14;
      vizState.peakVel[i] = 0;
    } else if (vizState.peakHold[i] > 0) {
      vizState.peakHold[i] -= 1;
    } else {
      vizState.peakVel[i] += 0.0018;
      vizState.peaks[i] = Math.max(0, vizState.peaks[i] - vizState.peakVel[i]);
    }

    const x = Math.round(padX + i * slotWidth + (slotWidth - barWidth) / 2);
    const activeRows = Math.round(vizState.levels[i] * rows);

    // Отрисовка столбика по строкам классической палитрой Winamp (1px зазор между пиксельными полосками)
    for (let r = 0; r < activeRows; r++) {
      const y = Math.round(height - (r + 1) * rowStep);
      const segH = Math.max(1, Math.round(rowStep - 0.7));
      const ratio = r / Math.max(1, rows - 1);
      ctx.fillStyle = getWinampBarColor(ratio, vizState.mode);
      ctx.fillRect(x, y, barWidth, segH);
    }

    // Фирменная светло-серая падающая риска Winamp над каждым столбиком
    if (vizState.peaks[i] > 0.03) {
      const peakRow = Math.min(rows - 1, Math.floor(vizState.peaks[i] * rows));
      const py = Math.round(height - (peakRow + 1) * rowStep);
      ctx.fillStyle = vizState.mode === "neon" ? "#f8fafc" : "#b8bec8";
      ctx.fillRect(x, py, barWidth, Math.max(1.5, Math.round(rowStep * 0.8)));
    }
  }
}

// Безопасное кодирование путей к аудио и обложкам (кириллица, пробелы, запятые, скобки)
// Кодирование одного сегмента пути.
//
// encodeURIComponent превращает запятую в %2C, но в пути запятая — это
// разрешённый символ (sub-delim) по RFC 3986. GitHub отдаёт файлы по сырой
// запятой, а запрос с %2C в пути заканчивается 404: play() отклоняется,
// и гость видит «Не удалось воспроизвести файл».
//
// Ломались ровно треки с запятой в названии: «Гуляй, душа», «Louie, Louie»,
// «Отпусти меня, осень». У deephouse, ruspop, «Релакса» и «Музыки гостей»
// запятых в именах нет — поэтому там очередь шла без сбоев.
//
// Всё остальное оставляем как было: скобки, пробелы и кириллица прекрасно
// работают закодированными (Шоколадный зайчик с [ ] играет). Меняем только
// запятую — минимальная правка с предсказуемым результатом.
function encodePathSegment(segment) {
  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    // Сегмент уже с «битым» процентом — кодируем как есть
    decoded = segment;
  }
  return encodeURIComponent(decoded).replace(/%2C/gi, ",");
}

function encodeTrackUrl(url) {
  if (!url) return "";
  if (/^(https?:|blob:|data:)/i.test(url)) return url;
  const encoded = url.split("/").map(encodePathSegment).join("/");
  // Музыка во внешнем хранилище: подставляем базу только для файлов
  // из папки tracks. Обложки, иконки и прочее остаются рядом с сайтом.
  if (MUSIC_BASE_URL && encoded.startsWith("tracks/")) {
    return `${MUSIC_BASE_URL.replace(/\/+$/, "")}/${encoded}`;
  }
  return encoded;
}

// Адрес файла для скачивания. Отличается от encodeTrackUrl тем, что
// всегда ведёт на исходный файл: если музыка вынесена наружу — на адрес
// в хранилище, а не на копию внутри сайта (её там может не быть).
function trackFileUrl(track) {
  const raw = String((track && (track.src || track.id)) || "");
  if (!raw) return "";
  if (/^(https?:|blob:|data:)/i.test(raw)) return raw;
  return encodeTrackUrl(raw);
}

// Утилиты
function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function cleanFileTitle(filename) {
  return filename
    .replace(/\.[^/.]+$/, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/[_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isTrackInAnyPlaylist(trackId) {
  return state.playlists.some((pl) => pl.trackIds.includes(trackId));
}

function parseTrackFilename(filename) {
  const cleanedStem = cleanFileTitle(filename) || filename.replace(/\.[^/.]+$/, "");
  if (cleanedStem.includes(" - ")) {
    const [artist, ...rest] = cleanedStem.split(" - ");
    return {
      artist: artist.trim() || "Моя коллекция",
      title: rest.join(" - ").trim() || cleanedStem,
    };
  }
  return {
    artist: "Моя коллекция",
    title: cleanedStem ? cleanedStem.charAt(0).toUpperCase() + cleanedStem.slice(1) : filename,
  };
}

// Дополнительная проверка новых файлов напрямую из папок на GitHub (чтобы новые песни появлялись сразу)
async function mergeNewTracksFromGitHub() {
  const genreKeys = Object.keys(GENRES);
  const existingIds = new Set(state.tracks.map((t) => t.id));
  let added = 0;

  // Новые песни встают в КОНЕЦ своего жанра: считаем максимальный order
  // каждого жанра и раздаём найденным файлам следующие номера. Так свежая
  // заливка появляется внизу списка — как и при пересборке tracks.json.
  const maxOrder = new Map();
  for (const t of state.tracks) {
    const value = Number(t.order);
    if (!Number.isFinite(value)) continue;
    if (!maxOrder.has(t.genre) || value > maxOrder.get(t.genre)) maxOrder.set(t.genre, value);
  }

  await Promise.all(
    genreKeys.map(async (genre) => {
      try {
        const apiUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/music_website/tracks/${genre}?ref=${GITHUB_BRANCH}`;
        const res = await fetch(apiUrl, { headers: { Accept: "application/vnd.github.v3+json" } });
        if (!res.ok) return;
        const items = await res.json();
        if (!Array.isArray(items)) return;

        const coverByStem = new Map();
        for (const item of items) {
          if (item.type === "file" && IMAGE_EXT_RE.test(item.name)) {
            const stem = item.name.replace(/\.[^/.]+$/, "").toLowerCase();
            coverByStem.set(stem, item.download_url || `tracks/${genre}/${encodePathSegment(item.name)}`);
          }
        }

        for (const item of items) {
          if (item.type !== "file" || !AUDIO_EXT_RE.test(item.name)) continue;
          const relId = `tracks/${genre}/${item.name}`;
          if (existingIds.has(relId)) continue;

          const { artist, title } = parseTrackFilename(item.name);
          const stem = item.name.replace(/\.[^/.]+$/, "").toLowerCase();
          const nextOrder = (maxOrder.get(genre) ?? -1) + 1;
          maxOrder.set(genre, nextOrder);
          state.tracks.push({
            id: relId,
            title,
            artist,
            genre,
            src: `tracks/${genre}/${encodePathSegment(item.name)}`,
            fallbackSrc: item.download_url || null,
            cover: coverByStem.get(stem) || null,
            duration: "--:--",
            order: nextOrder,
          });
          existingIds.add(relId);
          added++;
        }
      } catch {
        // Тихий пропуск, если API недоступен или достигнут лимит
      }
    })
  );

  if (added > 0) {
    // Названия из metadata.json и для только что найденных файлов
    try {
      await applyMetadataOverrides(state.tracks);
    } catch {
      // не критично
    }
    applyTrackOrder();
    renderAll();
  }
}

function encodeFirebaseKey(trackId) {
  return trackId.replace(/[.#$/[\]]/g, "_");
}

function getLikeCount(trackId) {
  const stored = Number(state.likeCounts[trackId] || 0);
  const minForSelf = state.favorites.has(trackId) ? 1 : 0;
  return Math.max(stored, minForSelf);
}

function getTrackComments(trackId) {
  const arr = state.commentsMap[trackId];
  return Array.isArray(arr) ? arr : [];
}

function syncOwnerControls() {
  const showOwner = state.serverMode || IS_ADMIN;
  openUploadBtn.classList.toggle("hidden", !showOwner);
  // Панель владельца доступна только владельцу (server.py или ?admin=1)
  ownerStatsBtn?.classList.toggle("hidden", !showOwner);
}

async function loadSocialData() {
  if (state.serverMode) {
    try {
      const res = await fetch("/api/social", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        state.likeCounts = data.likes || {};
        state.commentsMap = data.comments || {};
        saveJSON(LS_LIKES_MAP, state.likeCounts);
        saveJSON(LS_COMMENTS_MAP, state.commentsMap);
        renderTracks();
        if (state.activeCommentsTrackId) renderCommentsModal();
      }
    } catch {
      // Используем локальные данные
    }
    return;
  }

  if (!getFirebaseBase()) return;

  try {
    const data = await fetchFirebaseSocial();
    if (!data) return;
    applyFirebaseSocial(data, true);
  } catch {
    // Тихий fallback на localStorage
  }
}

function getFirebaseBase() {
  return (FIREBASE_DB_URL || "").replace(/\/+$/, "");
}

// Читаем общие лайки и комментарии из Firebase
async function fetchFirebaseSocial() {
  const fbBase = getFirebaseBase();
  if (!fbBase) return null;
  const res = await fetch(`${fbBase}/social.json?t=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) return null;
  const data = await res.json();
  return data && typeof data === "object" ? data : {};
}

// Счётчик лайков: теперь это СПИСОК тех, кто лайкнул (лайки не теряются при совпадении)
function countLikeList(raw) {
  if (raw == null) return 0;
  if (typeof raw === "number") return Math.max(0, Math.round(raw));
  if (Array.isArray(raw)) return raw.filter(Boolean).length;
  if (typeof raw === "object") return Object.keys(raw).length;
  return 0;
}

function hasOwnLike(raw) {
  if (!raw) return false;
  if (Array.isArray(raw)) return raw.includes(CLIENT_ID);
  if (typeof raw === "object") return Object.prototype.hasOwnProperty.call(raw, CLIENT_ID);
  return false;
}

// Применяем данные из Firebase к локальному состоянию и перерисовываем интерфейс
function applyFirebaseSocial(data, rerender) {
  const likes = {};
  const comments = {};
  let myLikesChanged = false;

  for (const track of state.tracks) {
    const key = encodeFirebaseKey(track.id);

    const rawLikes = data.likes ? data.likes[key] : null;
    likes[track.id] = countLikeList(rawLikes);
    const mine = hasOwnLike(rawLikes);
    if (mine && !state.favorites.has(track.id)) {
      state.favorites.add(track.id);
      myLikesChanged = true;
    } else if (!mine && rawLikes != null && state.favorites.has(track.id)) {
      state.favorites.delete(track.id);
      myLikesChanged = true;
    }

    if (data.comments && data.comments[key]) {
      const rawObj = data.comments[key];
      const list = Array.isArray(rawObj) ? rawObj.filter(Boolean) : Object.values(rawObj);
      comments[track.id] = list
        .filter((c) => c && typeof c === "object")
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    }
  }

  state.likeCounts = likes;
  state.commentsMap = comments;
  saveJSON(LS_LIKES_MAP, state.likeCounts);
  saveJSON(LS_COMMENTS_MAP, state.commentsMap);
  if (myLikesChanged) persistFavorites();

  if (rerender) {
    renderAll();
    if (state.activeCommentsTrackId) renderCommentsModal();
  }
}

// Тихая синхронизация каждые 20 секунд: новые лайки и комментарии друзей
// появляются без перезагрузки страницы
let socialSyncTimer = null;

function startSocialSync() {
  if (!getFirebaseBase() || state.serverMode) return;
  if (socialSyncTimer) return;

  const tick = async () => {
    if (document.hidden) return;
    try {
      const data = await fetchFirebaseSocial();
      if (data) applyFirebaseSocial(data, true);
      // Если панель владельца открыта — обновляем и её
      if (typeof ownerPanelOpen !== "undefined" && ownerPanelOpen) renderOwnerPanel();
    } catch {
      // сеть недоступна — просто ждём следующего раза
    }
  };

  socialSyncTimer = setInterval(tick, 20000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) tick();
  });
}


// ============================================================================
// Панель владельца: статистика лайков и комментариев по каждому треку
// Открывается только по ссылке с ?admin=1 (или на локальном server.py)
// ============================================================================

let ownerPanelOpen = false;
let ownerActiveTab = "likes";
let ownerSocialCache = null;

function formatOwnerDate(ts) {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleString("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function renderOwnerStats() {
  const tracks = state.tracks;
  let totalLikes = 0;
  let totalComments = 0;
  let likedTracks = 0;

  for (const track of tracks) {
    const likes = getLikeCount(track.id);
    const comments = getTrackComments(track.id).length;
    totalLikes += likes;
    totalComments += comments;
    if (likes > 0) likedTracks += 1;
  }

  if (ownerTracksCount) ownerTracksCount.textContent = String(tracks.length);
  if (ownerLikesCount) ownerLikesCount.textContent = String(totalLikes);
  if (ownerCommentsCount) ownerCommentsCount.textContent = String(totalComments);
  if (ownerLikedTracksCount) ownerLikedTracksCount.textContent = String(likedTracks);
}

function ownerTrackRow(track) {
  const cover = track.cover
    ? `<img src="${escapeHtml(track.cover)}" alt="" loading="lazy" />`
    : "♪";
  const genre = GENRES[track.genre]?.label || "Релакс";
  return `
    <div class="owner-row-cover">${cover}</div>
    <div class="owner-row-body">
      <div class="owner-row-title">${escapeHtml(track.title)}</div>
      <div class="owner-row-sub">${escapeHtml(track.artist || "Неизвестный исполнитель")} · ${escapeHtml(genre)}</div>
    </div>
  `;
}

function renderOwnerPanel() {
  renderOwnerStats();
  if (!ownerList) return;

  const tracks = state.tracks;

  if (!tracks.length) {
    ownerList.innerHTML = `<div class="owner-empty">Треки пока не загружены.</div>`;
    return;
  }

  if (ownerActiveTab === "likes") {
    const rows = tracks
      .map((track) => ({ track, likes: getLikeCount(track.id) }))
      .sort((a, b) => b.likes - a.likes || a.track.title.localeCompare(b.track.title, "ru"));

    const active = rows.filter((r) => r.likes > 0);

    if (!active.length) {
      ownerList.innerHTML = `<div class="owner-empty">Лайков пока нет. Как только друг нажмёт ♥, трек появится здесь.</div>`;
      return;
    }

    ownerList.innerHTML = active
      .map(
        ({ track, likes }) => `
        <div class="owner-row">
          ${ownerTrackRow(track)}
          <div class="owner-row-badges">
            <span class="owner-badge is-likes">♥ ${likes}</span>
          </div>
        </div>`
      )
      .join("");
    return;
  }

  // Вкладка «Комментарии»: последние комментарии по всем трекам
  const feed = [];
  for (const track of tracks) {
    for (const comment of getTrackComments(track.id)) {
      feed.push({ track, comment });
    }
  }
  feed.sort((a, b) => (b.comment.createdAt || 0) - (a.comment.createdAt || 0));

  if (!feed.length) {
    ownerList.innerHTML = `<div class="owner-empty">Комментариев пока нет.</div>`;
    return;
  }

  ownerList.innerHTML = feed
    .slice(0, 100)
    .map(
      ({ track, comment }) => `
      <div class="owner-row">
        ${ownerTrackRow(track)}
        <div class="owner-row-body">
          <div class="owner-row-title">${escapeHtml(comment.author || "Гость")}</div>
          <div class="owner-row-sub">${escapeHtml(track.title)} · ${escapeHtml(formatOwnerDate(comment.createdAt))}</div>
          <div class="owner-comment-text">${escapeHtml(comment.text || "")}</div>
        </div>
      </div>`
    )
    .join("");
}

function setOwnerSyncStatus(text, kind = "") {
  if (!ownerSyncStatus) return;
  ownerSyncStatus.textContent = text;
  ownerSyncStatus.classList.toggle("is-warn", kind === "warn");
  ownerSyncStatus.classList.toggle("is-ok", kind === "ok");
}

async function refreshOwnerPanel() {
  setOwnerSyncStatus("Обновляем данные из общей базы…");
  syncOwnerVersion();
  renderOwnerPanel();

  if (state.serverMode) {
    await loadSocialData();
    renderOwnerPanel();
    setOwnerSyncStatus("Данные с локального сервера обновлены.", "ok");
    return;
  }

  if (!getFirebaseBase()) {
    setOwnerSyncStatus(
      "Общая база не подключена — видны только лайки и комментарии этого браузера.",
      "warn"
    );
    return;
  }

  try {
    const data = await fetchFirebaseSocial();
    if (!data) throw new Error("no data");
    ownerSocialCache = data;
    applyFirebaseSocial(data, false);
    renderOwnerPanel();
    setOwnerSyncStatus(`Данные из общей базы обновлены · ${new Date().toLocaleTimeString("ru-RU")}`, "ok");
  } catch {
    setOwnerSyncStatus(
      "Не удалось связаться с общей базой. Проверьте подключение к интернету и правила Firebase.",
      "warn"
    );
    renderOwnerPanel();
  }
}

function openOwnerPanel() {
  if (!ownerPanel) return;
  ownerPanelOpen = true;
  ownerPanel.classList.remove("hidden");
  // Прошлый результат мог остаться с прошлого раза — не путаем с новым
  clearOwnerToast();
  renderOwnerPanel();
  refreshOwnerPanel();
  // Заодно узнаём, сколько накопилось с последнего выпуска — это видно
  // на плашке внизу и на кнопке выпуска
  refreshPendingCommits();
}

function closeOwnerPanel() {
  if (!ownerPanel) return;
  ownerPanelOpen = false;
  ownerPanel.classList.add("hidden");
  // Полоска результата живёт только внутри панели — снаружи ей не место
  clearOwnerToast();
}

ownerStatsBtn?.addEventListener("click", openOwnerPanel);
closeOwnerPanelBtn?.addEventListener("click", closeOwnerPanel);
ownerPanel?.addEventListener("click", (e) => {
  if (e.target === ownerPanel) closeOwnerPanel();
});
ownerRefreshBtn?.addEventListener("click", () => refreshOwnerPanel());
ownerSyncNamesBtn?.addEventListener("click", () => syncAllNames());
ownerRebuildIndexBtn?.addEventListener("click", () => rebuildIndexFromPanel());

// Кнопки выпуска обновления: одна в панели владельца, вторая на плашке
document.getElementById("ownerReleaseBtn")?.addEventListener("click", () => publishRelease());
document.getElementById("releaseDebugBtn")?.addEventListener("click", () => publishRelease());

document.querySelectorAll(".owner-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    ownerActiveTab = tab.dataset.ownerTab === "comments" ? "comments" : "likes";
    document.querySelectorAll(".owner-tab").forEach((t) => {
      const active = t === tab;
      t.classList.toggle("active", active);
      t.setAttribute("aria-selected", String(active));
    });
    renderOwnerPanel();
  });
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && ownerPanelOpen) closeOwnerPanel();
});


// ============================================================================
// Удаление трека владельцем
// Локальный server.py — удаляет файл с диска.
// GitHub Pages — удаляет .mp3, обложку и запись в tracks.json через GitHub API
// с личным токеном, который хранится только в этом браузере (localStorage).
// ============================================================================

const LS_GH_TOKEN = "soundwave_gh_token_v1";

let pendingDeleteTrackId = null;
let deletingInFlight = false;

function getGithubToken() {
  try {
    return localStorage.getItem(LS_GH_TOKEN) || "";
  } catch {
    return "";
  }
}

function setGithubToken(token) {
  try {
    if (token) localStorage.setItem(LS_GH_TOKEN, token);
    else localStorage.removeItem(LS_GH_TOKEN);
  } catch {
    // приватный режим — токен проживёт только до перезагрузки
  }
}

function syncOwnerTokenUI() {
  const token = getGithubToken();
  if (ownerTokenStatus && !token) ownerTokenStatus.textContent = "";
  if (ownerTokenInput) {
    ownerTokenInput.value = token ? "•".repeat(Math.min(24, token.length)) : "";
  }
  document.querySelector(".owner-token")?.classList.toggle("is-saved", Boolean(token));
  if (ownerTokenHint) {
    ownerTokenHint.innerHTML = token
      ? "Токен сохранён в этом браузере — кнопки удаления работают. Чтобы стереть, нажмите «Забыть»."
      : `Токен нужен только для удаления песен на GitHub Pages. Создать:
         <a href="https://github.com/settings/tokens/new?scopes=repo&description=НейроДоза" target="_blank" rel="noopener">Settings → Developer settings → Tokens (classic)</a>,
         галочка <code>repo</code>. Токен не сохраняется в коде сайта.`;
  }
}

ownerTokenSaveBtn?.addEventListener("click", () => {
  const raw = ownerTokenInput?.value.trim() || "";
  // Если в поле маскировка, значит токен уже сохранён — не перезаписываем
  if (raw && !raw.startsWith("•")) {
    setGithubToken(raw);
    showToast("Токен GitHub сохранён");
  } else if (!raw) {
    showToast("Вставьте токен в поле");
    return;
  }
  syncOwnerTokenUI();
});

ownerTokenClearBtn?.addEventListener("click", () => {
  setGithubToken("");
  syncOwnerTokenUI();
  if (ownerTokenStatus) ownerTokenStatus.textContent = "";
  showToast("Токен удалён из браузера");
});

// Проверка токена: показывает, может ли он читать и удалять файлы в репозитории
function setTokenStatus(text, kind) {
  if (!ownerTokenStatus) return;
  ownerTokenStatus.textContent = text;
  ownerTokenStatus.dataset.state = kind || "";
}

ownerTokenCheckBtn?.addEventListener("click", async () => {
  const token = getGithubToken();
  if (!token) {
    setTokenStatus("Сначала вставьте токен и нажмите «Сохранить».", "error");
    return;
  }

  const originalLabel = ownerTokenCheckBtn.textContent;
  ownerTokenCheckBtn.disabled = true;
  ownerTokenCheckBtn.textContent = "Проверяем…";
  setTokenStatus("Соединяемся с GitHub…", "pending");

  try {
    const userRes = await fetch(`${GH_API}/user`, { headers: ghHeaders(), cache: "no-store" });
    if (userRes.status === 401) {
      setTokenStatus("Токен недействителен: истёк или скопирован с ошибкой. Создайте новый.", "error");
      return;
    }
    if (!userRes.ok) {
      setTokenStatus(`GitHub ответил ошибкой ${userRes.status}. Попробуйте позже.`, "error");
      return;
    }
    const user = await userRes.json();

    // Проверяем доступ именно к этому репозиторию
    const repoRes = await fetch(
      `${GH_API}/repos/${GITHUB_OWNER}/${GITHUB_REPO}`,
      { headers: ghHeaders(), cache: "no-store" }
    );
    if (repoRes.status === 404) {
      setTokenStatus("Токен не видит репозиторий — проверьте, что у него есть право «repo».", "error");
      return;
    }
    if (!repoRes.ok) {
      setTokenStatus(`Нет доступа к репозиторию (${repoRes.status}).`, "error");
      return;
    }
    const repo = await repoRes.json();

    const canWrite = Boolean(repo.permissions?.push || repo.permissions?.admin);
    if (!canWrite) {
      setTokenStatus(
        "Токен читает репозиторий, но удалять файлы не может. Нужен доступ с записью (Contents: Read and write).",
        "error"
      );
      return;
    }

    setTokenStatus(`Всё в порядке. Токен действует: ${user.login}. Удаление песен работает.`, "ok");
    showToast("Токен работает — можно удалять песни");
  } catch (err) {
    setTokenStatus(`Не удалось проверить токен: ${err?.message || "нет связи с GitHub"}.`, "error");
  } finally {
    ownerTokenCheckBtn.disabled = false;
    ownerTokenCheckBtn.textContent = originalLabel;
  }
});

// ============================================================================
// Переименование песни владельцем
// Название и исполнитель пишутся в tracks/metadata.json — аудиофайл при этом
// не переименовывается. Значит не ломаются ссылки на песню, её лайки,
// комментарии и избранное: они привязаны к пути файла, а он остаётся прежним.
// На GitHub Pages — через GitHub API, на локальном сервере — через /api/rename.
// ============================================================================

const METADATA_PATH = "music_website/tracks/metadata.json";
const RELEASE_PATH = "music_website/release.json";

let pendingRenameTrackId = null;
let renamingInFlight = false;

function setRenameProgress(text, kind) {
  if (!renameProgress) return;
  renameProgress.textContent = text || "";
  renameProgress.classList.toggle("is-error", kind === "error");
  renameProgress.classList.toggle("is-ok", kind === "ok");
}

function openRenameTrackModal(trackId) {
  const track = state.tracks.find((t) => t.id === trackId);
  if (!track || !renameTrackModal) return;

  pendingRenameTrackId = trackId;
  if (renameTrackCurrent) {
    renameTrackCurrent.textContent = `Сейчас: «${track.title}» — ${track.artist || "без исполнителя"}`;
  }
  if (renameTitleInput) renameTitleInput.value = track.title || "";
  if (renameArtistInput) {
    // «Моя коллекция» и «Неизвестный исполнитель» — служебные подписи, а не имя
    const artist = track.artist || "";
    const isService = /^(Моя коллекция|Неизвестный исполнитель)$/i.test(artist.trim());
    renameArtistInput.value = isService ? "" : artist;
  }

  setRenameProgress("");
  renameTrackModal.classList.remove("hidden");
  if (renameTitleInput) {
    renameTitleInput.focus();
    renameTitleInput.select();
  }
}

function closeRenameTrackModal() {
  if (renamingInFlight) return;
  renameTrackModal?.classList.add("hidden");
  pendingRenameTrackId = null;
  setRenameProgress("");
}

// Читает metadata.json из репозитория: { json, sha } либо пустой объект
async function ghReadMetadata() {
  const info = await ghGetFile(METADATA_PATH);
  if (!info || !info.content) return { json: {}, sha: info?.sha || null };
  try {
    const parsed = JSON.parse(decodeGithubContent(info.content));
    return { json: parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}, sha: info.sha };
  } catch {
    return { json: {}, sha: info.sha };
  }
}

// Записывает metadata.json. Возвращает true при успехе.
async function ghWriteMetadata(json, sha, message) {
  const content = encodeGithubContent(JSON.stringify(json, null, 2) + "\n");
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(ghContentsUrl(METADATA_PATH), {
      method: "PUT",
      headers: { ...ghHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        content,
        branch: GITHUB_BRANCH,
        ...(sha ? { sha } : {}),
      }),
    });
    if (res.ok) return true;

    // 409 — файл успели изменить. Перечитываем sha и пробуем ещё раз.
    if (res.status === 409) {
      const fresh = await ghGetFile(METADATA_PATH);
      sha = fresh?.sha || null;
      continue;
    }
    const err = new Error(`GitHub ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return false;
}

// Ищет в metadata.json ключ для трека: точный путь, а если его нет —
// существующий ключ с тем же именем файла (на случай иной формы юникода).
function findMetadataKey(meta, track) {
  const candidates = [track.src, track.id].filter(Boolean).map((v) => repoPathForWrite(v));
  for (const c of candidates) {
    if (c && Object.prototype.hasOwnProperty.call(meta, c)) return c;
  }
  const wanted = candidates
    .filter(Boolean)
    .map((c) => c.normalize("NFC").toLowerCase());
  for (const key of Object.keys(meta)) {
    if (wanted.includes(key.normalize("NFC").toLowerCase())) return key;
  }
  return candidates.find(Boolean) || "";
}

// ============================================================================
// Порядок песен внутри жанра
// ============================================================================
// Порядок задаёт владелец: тянет карточку за ручку или жмёт «выше/ниже».
// Он пишется в tracks/tracks.json как поле order у каждого трека и поэтому
// общий для всех: телефон, компьютер и друзья видят одинаковый список.
// В браузере порядок тоже запоминается — на случай, если сохранить в
// репозиторий не удалось (нет токена, лимит GitHub).
//
// Важно: без поля order список остаётся как раньше — по tracks.json и
// по алфавиту из build_tracks_index.py. То есть старый порядок не меняется.

const LS_TRACK_ORDER = "neurodoza_track_order";

function loadLocalOrder() {
  const value = loadJSON(LS_TRACK_ORDER, {});
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function saveLocalOrder(map) {
  saveJSON(LS_TRACK_ORDER, map);
}

// Путь трека в виде ключа: без префикса music_website/ и в одном регистре
function orderKey(value) {
  return String(value || "")
    .replace(/\\/g, "/")
    .replace(/^music_website\//i, "")
    .trim()
    .normalize("NFC")
    .toLowerCase();
}

// Упорядоченный список треков одного жанра
function orderedGenreList(genre) {
  return state.tracks.filter((t) => t.genre === genre);
}

// Применяет сохранённый порядок к общему списку: треки с order встают
// на свои места, остальные — следом в прежнем порядке.
function applyTrackOrder() {
  const local = loadLocalOrder();
  const withOrder = [];
  const withoutOrder = [];

  for (const track of state.tracks) {
    const fromIndex = Number.isFinite(Number(track.order)) ? Number(track.order) : null;
    const localOrder = local[orderKey(track.id)];
    const value = fromIndex != null ? fromIndex : Number.isFinite(localOrder) ? localOrder : null;
    if (value == null) {
      withoutOrder.push(track);
    } else {
      withOrder.push({ track, order: value });
    }
  }

  if (withOrder.length === 0) return;

  // Внутри жанра — по order, при равенстве сохраняем исходный порядок
  withOrder.sort((a, b) => a.order - b.order);
  const byGenre = new Map();
  for (const item of withOrder) {
    const list = byGenre.get(item.track.genre) || [];
    list.push(item.track);
    byGenre.set(item.track.genre, list);
  }
  for (const track of withoutOrder) {
    const list = byGenre.get(track.genre) || [];
    list.push(track);
    byGenre.set(track.genre, list);
  }

  // Собираем итог: порядок жанров сохраняем таким, как он был в списке
  const genreSequence = [];
  for (const track of state.tracks) {
    if (!genreSequence.includes(track.genre)) genreSequence.push(track.genre);
  }
  const result = [];
  for (const genre of genreSequence) {
    result.push(...(byGenre.get(genre) || []));
  }
  if (result.length === state.tracks.length) state.tracks = result;
}

// На локальном сервере /api/tracks собирает список заново и не отдаёт order,
// поэтому читаем его из tracks.json напрямую и раздаём трекам по пути.
async function mergeOrderFromIndex() {
  try {
    const res = await fetch(`tracks/tracks.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    if (!Array.isArray(data.tracks)) return;
    const orderByPath = new Map();
    for (const entry of data.tracks) {
      if (Number.isFinite(Number(entry.order))) {
        orderByPath.set(orderKey(entry.id || entry.src), Number(entry.order));
      }
    }
    if (orderByPath.size === 0) return;
    for (const track of state.tracks) {
      const value = orderByPath.get(orderKey(track.id));
      if (value != null) track.order = value;
    }
  } catch {
    // без порядка тоже работаем — останется алфавит
  }
}

// Переставляет трек на новое место внутри его жанра.
// Возвращает список жанра в новом порядке или null, если двигать некуда.
function moveTrackWithinGenre(trackId, targetIndex) {
  const track = state.tracks.find((t) => t.id === trackId);
  if (!track) return null;

  const genreList = orderedGenreList(track.genre);
  const from = genreList.findIndex((t) => t.id === trackId);
  if (from === -1) return null;

  const to = Math.max(0, Math.min(genreList.length - 1, targetIndex));
  if (to === from) return null;

  genreList.splice(from, 1);
  genreList.splice(to, 0, track);

  // Расставляем order подряд: 0, 1, 2… — так значения остаются простыми
  // и переживают пересборку tracks.json
  genreList.forEach((t, index) => {
    t.order = index;
  });

  // Переносим новый порядок в общий список
  const others = state.tracks.filter((t) => t.genre !== track.genre);
  const genreSequence = [];
  for (const t of state.tracks) {
    if (!genreSequence.includes(t.genre)) genreSequence.push(t.genre);
  }
  const rebuilt = [];
  for (const g of genreSequence) {
    if (g === track.genre) rebuilt.push(...genreList);
    else rebuilt.push(...others.filter((t) => t.genre === g));
  }
  if (rebuilt.length === state.tracks.length) state.tracks = rebuilt;

  return genreList;
}

// Сохраняет порядок жанра: сразу в браузере, затем — в tracks.json на GitHub
async function persistGenreOrder(genreList, genre) {
  const local = loadLocalOrder();
  genreList.forEach((t, index) => {
    local[orderKey(t.id)] = index;
  });
  saveLocalOrder(local);

  if (state.serverMode) {
    // Локальный сервер: order живёт только в браузере, файлы не трогаем
    return { savedHere: true, savedEverywhere: false };
  }

  if (!getGithubToken()) {
    return { savedHere: true, savedEverywhere: false, reason: "NO_TOKEN" };
  }

  const ok = await ghWriteGenreOrder(genre, genreList);
  return { savedHere: true, savedEverywhere: ok, reason: ok ? null : "GITHUB" };
}

// Записывает order в tracks/tracks.json для одного жанра
async function ghWriteGenreOrder(genre, genreList) {
  const orderById = new Map(genreList.map((t, index) => [orderKey(t.id), index]));

  for (let attempt = 0; attempt < 2; attempt++) {
    const info = await ghGetFile(TRACKS_INDEX_PATH);
    if (!info || !info.content) return false;

    let json;
    try {
      json = JSON.parse(decodeGithubContent(info.content));
    } catch {
      return false;
    }
    if (!Array.isArray(json.tracks)) return false;

    let changed = false;
    for (const entry of json.tracks) {
      const key = orderKey(entry.id || entry.src);
      if (!orderById.has(key)) continue;
      const value = orderById.get(key);
      if (entry.order !== value) {
        entry.order = value;
        changed = true;
      }
    }
    // Порядок в самом файле тоже переставляем: вставляем песни жанра
    // на место первой из них, чтобы соседние жанры не перемешались
    const genreEntries = json.tracks.filter((e) => e.genre === genre);
    if (genreEntries.length > 0) {
      const firstIndex = json.tracks.findIndex((e) => e.genre === genre);
      const rest = json.tracks.filter((e) => e.genre !== genre);
      genreEntries.sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999));
      // Сколько записей других жанров было до первой песни этого жанра
      const before = json.tracks.slice(0, firstIndex).filter((e) => e.genre !== genre).length;
      json.tracks = [...rest.slice(0, before), ...genreEntries, ...rest.slice(before)];
      changed = true;
    }
    if (!changed) return true;

    const content = encodeGithubContent(JSON.stringify({ tracks: json.tracks }, null, 2) + "\n");
    const res = await fetch(ghContentsUrl(TRACKS_INDEX_PATH), {
      method: "PUT",
      headers: { ...ghHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({
        message: `Reorder tracks in ${genre}`,
        content,
        sha: info.sha,
        branch: GITHUB_BRANCH,
      }),
    });
    if (res.ok) return true;
    if (res.status === 409 && attempt === 0) continue;
    return false;
  }
  return false;
}

// --- Названия из metadata.json ---
// tracks.json может отставать: раньше переименование писало только
// в metadata.json, и новые названия не доезжали до других устройств.

// Кэш соответствия «путь трека → название из metadata.json».
// Живёт до перезагрузки страницы: файл меняем только мы сами, а читать его
// заново на каждый автоперескан незачем.
let metadataOverridesCache = null;

// Ключ без префикса music_website/ и без зависимости от формы юникода
function metadataKey(value) {
  const key = trackPathKey(String(value || ""));
  return key.normalize ? key.normalize("NFC") : key;
}

async function loadMetadataOverrides(force = false) {
  if (metadataOverridesCache && !force) return metadataOverridesCache;
  try {
    // На GitHub Pages файл публичный — читаем напрямую, без токена
    const res = await fetch(`tracks/metadata.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return null;
    const parsed = await res.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const map = new Map();
    for (const [path, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry !== "object") continue;
      map.set(metadataKey(path), entry);
    }
    metadataOverridesCache = map;
    return map;
  } catch {
    // сети нет — работаем на данных tracks.json
    return null;
  }
}

// Применяет одно название/исполнителя к треку. Возвращает true, если что-то
// поменялось. Используется и при загрузке списка, и после автоскана папок.
function applyMetadataEntryToTrack(track, entry) {
  if (!track || !entry) return false;
  let touched = false;
  if (entry.title && entry.title !== track.title) {
    track.title = entry.title;
    touched = true;
  }
  if (entry.artist && entry.artist !== track.artist) {
    track.artist = entry.artist;
    touched = true;
  }
  if (entry.cover && !track.cover) {
    track.cover = entry.cover;
    touched = true;
  }
  return touched;
}

// Применяет названия и исполнителей из metadata.json к уже загруженному списку.
// Нужно потому, что tracks.json мог отстать: раньше переименование писало
// только в metadata.json, и новые названия не доезжали до других устройств.
// Возвращает количество исправленных записей.
async function applyMetadataOverrides(tracks, force = false) {
  if (!Array.isArray(tracks) || tracks.length === 0) return 0;
  const byKey = await loadMetadataOverrides(force);
  if (!byKey || byKey.size === 0) return 0;

  let fixed = 0;
  for (const track of tracks) {
    const entry = byKey.get(metadataKey(track.src || track.id)) || byKey.get(metadataKey(track.id));
    if (applyMetadataEntryToTrack(track, entry)) fixed++;
  }
  return fixed;
}

async function renameTrackEverywhere(track, title, artist) {
  if (state.serverMode) {
    const res = await fetch("/api/rename", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trackId: track.id || track.src, title, artist }),
    });
    if (!res.ok) {
      const msg = await res.json().catch(() => ({}));
      throw new Error(msg.error || "Не удалось сохранить название на сервере");
    }
    metadataOverridesCache = null;
    return { indexUpdated: true };
  }

  if (!getGithubToken()) {
    const err = new Error("Нужен токен GitHub — введите его в панели владельца.");
    err.code = "NO_TOKEN";
    throw err;
  }

  setRenameProgress("Читаем список названий…");
  const { json, sha } = await ghReadMetadata();
  const key = findMetadataKey(json, track);
  if (!key) throw new Error("Не удалось определить путь трека в репозитории.");

  const entry = { ...(json[key] || {}) };
  entry.title = title;
  if (artist) entry.artist = artist;
  else delete entry.artist;
  json[key] = entry;

  setRenameProgress("Сохраняем на GitHub…");
  const ok = await ghWriteMetadata(json, sha, `Rename "${track.title}" to "${title}"`);
  if (!ok) throw new Error("GitHub не принял изменение. Попробуйте ещё раз.");

  // Метку кэша сбрасываем: metadata.json только что изменился
  metadataOverridesCache = null;

  // Второй шаг: то же название — в общий список, иначе его увидят только
  // на этом устройстве (телефон и друзья читают tracks.json).
  setRenameProgress("Обновляем название для всех…");
  try {
    const indexUpdated = await ghUpdateTrackInIndex(track, title, artist);
    return { indexUpdated };
  } catch (err) {
    // Название уже в metadata.json — не откатываем, но честно сообщаем
    // вызывающему коду, что общий список не обновился.
    return { indexUpdated: false, error: err };
  }
}

// --- GitHub API: получить/удалить файл по пути в репозитории ---
const GH_API = "https://api.github.com";

function ghHeaders() {
  return {
    Accept: "application/vnd.github.v3+json",
    Authorization: `Bearer ${getGithubToken()}`,
  };
}

// Путь к файлу в репозитории. Часть треков приходит из автоскана GitHub уже
// закодированной (%D0%91...), часть — обычным текстом. Поэтому сначала
// раскодируем путь, а затем кодируем ровно один раз: иначе получается двойное
// кодирование (%2525) и GitHub отвечает 404 — файл «не удаляется».
function normalizeRepoPath(path) {
  let s = String(path || "").replace(/\\/g, "/").replace(/^\.?\//, "");
  for (let i = 0; i < 3; i++) {
    if (!/%[0-9A-Fa-f]{2}/.test(s)) break;
    try {
      const decoded = decodeURIComponent(s);
      if (decoded === s) break;
      s = decoded;
    } catch {
      break;
    }
  }
  return s;
}

// Полный путь внутри репозитория: music_website/tracks/<жанр>/<файл>
function repoPathForWrite(value) {
  const raw = String(value || "");
  if (!raw || /^https?:/i.test(raw) || /^data:|^blob:/i.test(raw)) return "";
  const rel = normalizeRepoPath(raw);
  if (!rel) return "";
  return rel.startsWith("music_website/") ? rel : `music_website/${rel}`;
}

function encodeRepoPath(path) {
  return normalizeRepoPath(path)
    .split("/")
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/");
}

function ghContentsUrl(path) {
  return `${GH_API}/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${encodeRepoPath(path)}`;
}

// Список файлов в папке репозитория (null — если получить не удалось)
async function ghListDir(dirPath) {
  const res = await fetch(`${ghContentsUrl(dirPath)}?ref=${GITHUB_BRANCH}`, {
    headers: ghHeaders(),
    cache: "no-store",
  });
  if (res.status === 401 || res.status === 403) {
    const err = new Error(`GitHub ${res.status}`);
    err.status = res.status;
    throw err;
  }
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  return Array.isArray(data) ? data : null;
}

async function ghGetFile(path) {
  const res = await fetch(`${ghContentsUrl(path)}?ref=${GITHUB_BRANCH}`, {
    headers: ghHeaders(),
    cache: "no-store",
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const err = new Error(`GitHub ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

// Ищем файл в папке по имени без учёта регистра и формы юникода (NFC/NFD).
// Так удаление работает даже если имя на GitHub записано чуть иначе.
async function ghResolveFile(path) {
  const normalized = normalizeRepoPath(path);
  const parts = normalized.split("/").filter(Boolean);
  const name = parts.pop() || "";
  const dirPath = parts.join("/");

  let direct = null;
  try {
    direct = await ghGetFile(normalized);
  } catch (err) {
    // Плохой токен или нет прав — сообщаем сразу, не маскируем под «файла нет»
    if (err?.status === 401 || err?.status === 403) throw err;
    direct = null;
  }
  if (direct && direct.sha) {
    return { path: normalized, sha: direct.sha, name, certain: true };
  }

  const listing = await ghListDir(dirPath);
  if (!listing) {
    return { path: normalized, sha: null, name, certain: false };
  }

  const target = name.normalize("NFC").toLowerCase();
  const hit = listing.find(
    (item) =>
      item.type === "file" &&
      String(item.name).normalize("NFC").toLowerCase() === target
  );
  if (hit) {
    return { path: `${dirPath}/${hit.name}`, sha: hit.sha, name: hit.name, certain: true };
  }
  return { path: normalized, sha: null, name, certain: true };
}

// Возвращает { deleted, certain }: certain=false — не смогли проверить наличие файла
async function ghDeleteFile(path, message) {
  const resolved = await ghResolveFile(path);
  if (!resolved.sha) {
    return { deleted: false, certain: resolved.certain, path: resolved.path };
  }

  const res = await fetch(ghContentsUrl(resolved.path), {
    method: "DELETE",
    headers: { ...ghHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify({ message, sha: resolved.sha, branch: GITHUB_BRANCH }),
  });

  if (res.ok) {
    return { deleted: true, certain: true, path: resolved.path };
  }
  if (res.status === 404) {
    // Файл исчез между чтением и удалением — считаем удалённым
    return { deleted: true, certain: true, path: resolved.path };
  }
  const err = new Error(`Не удалось удалить ${path} (${res.status})`);
  err.status = res.status;
  throw err;
}

const TRACKS_INDEX_PATH = "music_website/tracks/tracks.json";

// Ключ для сравнения записей: без префикса music_website/, раскодированный, в нижнем регистре
function trackPathKey(value) {
  const key = normalizeRepoPath(value)
    .replace(/^music_website\//, "")
    .trim()
    .toLowerCase();
  return key.normalize ? key.normalize("NFC") : key;
}

// Обновляет название и исполнителя в tracks/tracks.json.
// Без этого переименование видел только тот браузер, где его сделали:
// сайт берёт названия именно из tracks.json, а metadata.json он не читает.
async function ghUpdateTrackInIndex(track, title, artist) {
  const targets = new Set(
    [track.id, track.src, track.fallbackSrc]
      .filter(Boolean)
      .map((v) => trackPathKey(v))
  );

  for (let attempt = 0; attempt < 2; attempt++) {
    const info = await ghGetFile(TRACKS_INDEX_PATH);
    if (!info || !info.content) return false;

    let json;
    try {
      json = JSON.parse(decodeGithubContent(info.content));
    } catch {
      return false;
    }
    if (!Array.isArray(json.tracks)) return false;

    let changed = false;
    for (const entry of json.tracks) {
      const keys = [entry.id, entry.src].filter(Boolean).map((v) => trackPathKey(v));
      if (!keys.some((k) => targets.has(k))) continue;
      entry.title = title;
      if (artist) entry.artist = artist;
      changed = true;
    }
    // Записи может не быть (трек пришёл автосканом папки) — тогда создаём её
    if (!changed) {
      const relSrc = normalizeRepoPath(track.src || track.id);
      if (!relSrc) return false;
      json.tracks.push({
        id: relSrc,
        title,
        artist: artist || track.artist || "Моя коллекция",
        genre: track.genre || "other",
        src: relSrc,
        cover: track.cover || null,
        duration: track.duration || "--:--",
      });
      changed = true;
    }

    const content = encodeGithubContent(JSON.stringify({ tracks: json.tracks }, null, 2) + "\n");
    const res = await fetch(ghContentsUrl(TRACKS_INDEX_PATH), {
      method: "PUT",
      headers: { ...ghHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({
        message: `Rename "${track.title}" to "${title}" in tracks index`,
        content,
        sha: info.sha,
        branch: GITHUB_BRANCH,
      }),
    });

    if (res.ok) return true;
    // 409 — файл успели изменить. Перечитываем sha и пробуем ещё раз.
    if (res.status === 409 && attempt === 0) continue;
    return false;
  }
  return false;
}

function decodeGithubContent(content) {
  const binary = atob(String(content).replace(/\s/g, ""));
  try {
    return decodeURIComponent(escape(binary));
  } catch {
    return binary;
  }
}

function encodeGithubContent(text) {
  return btoa(unescape(encodeURIComponent(text)));
}

async function ghDeleteTrackFromIndex(track) {
  const targets = new Set(
    [track.id, track.src, track.fallbackSrc]
      .filter(Boolean)
      .map((v) => trackPathKey(v))
  );

  for (let attempt = 0; attempt < 2; attempt++) {
    const info = await ghGetFile(TRACKS_INDEX_PATH);
    if (!info || !info.content) return false;

    let json;
    try {
      json = JSON.parse(decodeGithubContent(info.content));
    } catch {
      return false;
    }
    if (!Array.isArray(json.tracks)) return false;

    const before = json.tracks.length;
    json.tracks = json.tracks.filter((t) => {
      const keys = [t.id, t.src].filter(Boolean).map((v) => trackPathKey(v));
      return !keys.some((k) => targets.has(k));
    });
    if (json.tracks.length === before) return false;

    const content = encodeGithubContent(JSON.stringify({ tracks: json.tracks }, null, 2) + "\n");

    const res = await fetch(ghContentsUrl(TRACKS_INDEX_PATH), {
      method: "PUT",
      headers: { ...ghHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({
        message: `Remove "${track.title}" from tracks index`,
        content,
        sha: info.sha,
        branch: GITHUB_BRANCH,
      }),
    });

    if (res.ok) return true;
    // 409 — файл успели изменить. Перечитываем sha и пробуем ещё раз.
    if (res.status === 409 && attempt === 0) continue;
    return false;
  }
  return false;
}

// --- Массовая сверка названий: metadata.json → tracks.json ---
// Нужна, если раньше переименования писались только в metadata.json и список
// tracks.json отстал. Один коммит — и все устройства видят новые названия.
async function ghSyncAllNamesFromMetadata() {
  const [indexInfo, metaInfo] = await Promise.all([
    ghGetFile(TRACKS_INDEX_PATH),
    ghGetFile(METADATA_PATH),
  ]);
  if (!metaInfo || !metaInfo.content) {
    return { updated: 0, created: 0, changed: false };
  }
  if (!indexInfo || !indexInfo.content) {
    const err = new Error("Не удалось прочитать tracks.json");
    err.status = 404;
    throw err;
  }

  const meta = JSON.parse(decodeGithubContent(metaInfo.content));
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) {
    return { updated: 0, created: 0, changed: false };
  }

  const byKey = new Map();
  // Оригинальные ключи metadata.json нужны, чтобы создавать записи
  // с настоящим путём файла: регистр букв важен для GitHub Pages.
  const metaItems = [];
  for (const [path, entry] of Object.entries(meta)) {
    if (!entry || typeof entry !== "object") continue;
    const key = metadataKey(path);
    byKey.set(key, entry);
    metaItems.push({ key, path, entry });
  }

  let json;
  try {
    json = JSON.parse(decodeGithubContent(indexInfo.content));
  } catch {
    throw new Error("tracks.json повреждён — синхронизация отменена.");
  }
  if (!Array.isArray(json.tracks)) {
    throw new Error("tracks.json в неожиданном формате — синхронизация отменена.");
  }

  let updated = 0;
  const seen = new Set();
  for (const entry of json.tracks) {
    if (!entry || typeof entry !== "object") continue;
    const key = metadataKey(entry.src || entry.id);
    const metaEntry = byKey.get(key) || byKey.get(metadataKey(entry.id));
    if (!metaEntry) continue;
    seen.add(key);
    let touched = false;
    if (metaEntry.title && metaEntry.title !== entry.title) {
      entry.title = metaEntry.title;
      touched = true;
    }
    if (metaEntry.artist && metaEntry.artist !== entry.artist) {
      entry.artist = metaEntry.artist;
      touched = true;
    }
    if (metaEntry.cover && !entry.cover) {
      entry.cover = metaEntry.cover;
      touched = true;
    }
    if (touched) updated++;
  }

  // Треки, которых в списке ещё нет (например, недавно добавленный гость),
  // но название для них уже задано в metadata.json.
  let created = 0;
  const missing = metaItems.filter(({ key, path, entry }) => {
    if (seen.has(key) || !entry.title) return false;
    const rel = normalizeRepoPath(path).replace(/^music_website\//, "");
    return Boolean(rel) && AUDIO_EXT_RE.test(rel);
  });
  await Promise.all(
    missing.map(async ({ path, entry }) => {
      const rel = normalizeRepoPath(path).replace(/^music_website\//, "");
      // Добавляем только реально существующий файл: иначе в списке появится
      // «мёртвая» песня, которая не загрузится.
      let exists = false;
      try {
        const info = await ghGetFile(`music_website/${rel}`);
        exists = Boolean(info && info.sha);
      } catch {
        exists = false;
      }
      if (!exists) return;
      const genreMatch = /^tracks\/([^/]+)\//.exec(rel);
      json.tracks.push({
        id: rel,
        title: entry.title,
        artist: entry.artist || "Моя коллекция",
        genre: genreMatch && GENRES[genreMatch[1]] ? genreMatch[1] : "other",
        src: rel,
        cover: entry.cover || null,
        duration: entry.duration || "--:--",
      });
      created++;
    })
  );

  if (updated === 0 && created === 0) {
    return { updated: 0, created: 0, changed: false };
  }

  const content = encodeGithubContent(JSON.stringify({ tracks: json.tracks }, null, 2) + "\n");
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(ghContentsUrl(TRACKS_INDEX_PATH), {
      method: "PUT",
      headers: { ...ghHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({
        message: `Sync track titles from metadata (${updated} updated, ${created} added)`,
        content,
        sha: indexInfo.sha,
        branch: GITHUB_BRANCH,
      }),
    });
    if (res.ok) return { updated, created, changed: true };
    // 409 — файл успели изменить: перечитываем sha и пробуем ещё раз
    if (res.status === 409 && attempt === 0) {
      const fresh = await ghGetFile(TRACKS_INDEX_PATH);
      if (fresh?.sha) {
        indexInfo.sha = fresh.sha;
        continue;
      }
    }
    const err = new Error(`GitHub ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return { updated, created, changed: false };
}

function setSyncNamesHint(text, kind = "") {
  if (!ownerSyncNamesHint) return;
  ownerSyncNamesHint.textContent = text;
  ownerSyncNamesHint.classList.toggle("is-warn", kind === "warn");
  ownerSyncNamesHint.classList.toggle("is-ok", kind === "ok");
}

const SYNC_NAMES_DEFAULT_HINT =
  "Если песня переименована на компьютере, а на телефоне старое название — нажмите сюда.";

// Кнопка «Применить названия» в панели владельца
async function syncAllNames() {
  if (!ownerSyncNamesBtn) return;
  if (ownerSyncNamesBtn.disabled) return;

  // Локальный сервер сам подставляет метаданные при сканировании папок
  if (state.serverMode) {
    setSyncNamesHint("Локальный сервер подставляет новые названия сам — обновляем список…");
    await loadTracksFromServer(true);
    setSyncNamesHint("Названия обновлены из metadata.json.", "ok");
    return;
  }

  if (!getGithubToken()) {
    setSyncNamesHint(
      "Нужен токен GitHub: вставьте его ниже в поле токена и нажмите «Сохранить».",
      "warn"
    );
    return;
  }

  ownerSyncNamesBtn.disabled = true;
  const label = ownerSyncNamesBtn.textContent;
  ownerSyncNamesBtn.textContent = "Применяем…";
  setSyncNamesHint("Читаем названия из metadata.json…");

  try {
    const result = await ghSyncAllNamesFromMetadata();

    // Перечитываем metadata.json заново и применяем к тому, что на экране
    await applyMetadataOverrides(state.tracks, true);
    renderAll();

    if (!result.changed) {
      setSyncNamesHint("Все названия уже совпадают — менять нечего.", "ok");
    } else {
      const parts = [];
      if (result.updated > 0) parts.push(`исправлено ${result.updated}`);
      if (result.created > 0) parts.push(`добавлено ${result.created}`);
      setSyncNamesHint(
        `Готово: ${parts.join(", ")}. Новые названия увидят все устройства через минуту.`,
        "ok"
      );
      showToast("Названия применены для всех устройств");
    }
  } catch (err) {
    if (err?.status === 401 || err?.status === 403) {
      setSyncNamesHint(
        "GitHub не принял токен или у него нет прав на запись. Проверьте токен ниже.",
        "warn"
      );
    } else {
      setSyncNamesHint(
        `Не удалось применить названия (${err?.status || "сеть"}). Попробуйте ещё раз.`,
        "warn"
      );
    }
  } finally {
    ownerSyncNamesBtn.disabled = false;
    ownerSyncNamesBtn.textContent = label;
  }
}

// --- Пересборка списка песен: папки жанров → tracks.json --------------------
//
// Зачем: песни заливаются прямо в папки tracks/<жанр>/ (кнопка «Загрузить в …
// для всех друзей» ведёт на страницу загрузки GitHub), а индекс tracks.json
// после этого никто не обновляет. Сайт читает список из индекса — новые файлы
// на нём не появляются. Так и накопилось 28 песен, которых сайт не видел:
// на диске 119, в индексе 91, а жанр «ДипХаус» был пуст целиком.
//
// Раньше индекс собирали вручную скриптом music_website/build_tracks_index.py.
// Эта функция делает то же самое из браузера: читает папки жанров через
// GitHub API, сверяет с tracks.json и дописывает недостающие записи.
//
// Порядок песен владельца сохраняется: старые записи не трогаем вовсе
// (остаются на своих местах), новые дописываются в конец своего жанра.

const REBUILD_AUDIO_EXT = /\.(mp3|wav|ogg|flac|m4a|aac|opus|webm)$/i;
const REBUILD_IMAGE_EXT = /\.(jpg|jpeg|png|webp|svg|gif)$/i;

function setRebuildIndexHint(text, kind = "") {
  if (!ownerRebuildIndexHint) return;
  ownerRebuildIndexHint.textContent = text;
  ownerRebuildIndexHint.classList.toggle("is-warn", kind === "warn");
  ownerRebuildIndexHint.classList.toggle("is-ok", kind === "ok");
}

const REBUILD_DEFAULT_HINT =
  "Если на компьютере песен больше, чем на телефоне — нажмите сюда.";

// Название из имени файла — повторяет parse_name() из build_tracks_index.py,
// иначе пересборка из браузера и пересборка скриптом давали бы разные названия.
function rebuildCleanText(text) {
  return String(text || "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/_+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function rebuildParseName(stem) {
  const cleaned = rebuildCleanText(stem) || String(stem || "");
  if (cleaned.includes(" - ")) {
    const idx = cleaned.indexOf(" - ");
    const artist = cleaned.slice(0, idx).trim();
    const title = cleaned.slice(idx + 3).trim();
    return {
      artist: artist || "Неизвестный исполнитель",
      title: title || cleaned,
    };
  }
  return {
    artist: "Моя коллекция",
    title: cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : String(stem || ""),
  };
}

// Собирает полный список песен из папок жанров, как это делает Python-скрипт.
// Возвращает { tracks, folderCounts } — второй нужен для отчёта владельцу.
async function rebuildScanFolders() {
  const genreKeys = Object.keys(GENRES);
  const folderCounts = {};

  const listings = await Promise.all(
    genreKeys.map(async (genre) => {
      const items = await ghListDir(`music_website/tracks/${genre}`);
      return { genre, items };
    })
  );

  const scanned = [];
  for (const { genre, items } of listings) {
    if (!items) {
      // Папку прочитать не удалось — это не «пусто», это ошибка.
      // Молча считать её пустой нельзя: иначе пересборка решит, что
      // треки жанра исчезли, и выкинет их из списка.
      const err = new Error(`Не удалось прочитать папку ${genre}`);
      err.code = "LISTING_FAILED";
      throw err;
    }

    // Обложки ищем по имени файла без расширения — как в Python-скрипте
    const coverByStem = new Map();
    for (const item of items) {
      if (item.type !== "file" || !REBUILD_IMAGE_EXT.test(item.name)) continue;
      const stem = item.name.replace(/\.[^/.]+$/, "").toLowerCase();
      coverByStem.set(stem, `tracks/${genre}/${item.name}`);
    }

    const audioFiles = items
      .filter((item) => item.type === "file" && REBUILD_AUDIO_EXT.test(item.name))
      .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase(), "ru"));

    folderCounts[genre] = audioFiles.length;

    for (const item of audioFiles) {
      const stem = item.name.replace(/\.[^/.]+$/, "");
      const { artist, title } = rebuildParseName(stem);
      scanned.push({
        id: `tracks/${genre}/${item.name}`,
        title,
        artist,
        genre,
        src: `tracks/${genre}/${item.name}`,
        cover: coverByStem.get(stem.toLowerCase()) || null,
        duration: "--:--",
      });
    }
  }

  return { tracks: scanned, folderCounts };
}

// Дописывает в tracks.json то, чего в нём нет. Существующие записи не меняются.
async function rebuildTracksIndex() {
  const indexInfo = await ghGetFile(TRACKS_INDEX_PATH);
  if (!indexInfo || !indexInfo.content) {
    const err = new Error("Не удалось прочитать tracks.json");
    err.code = "INDEX_UNREADABLE";
    throw err;
  }

  let index;
  try {
    index = JSON.parse(decodeGithubContent(indexInfo.content));
  } catch {
    const err = new Error("tracks.json повреждён — пересборка отменена");
    err.code = "INDEX_BROKEN";
    throw err;
  }
  if (!index || !Array.isArray(index.tracks)) {
    const err = new Error("tracks.json в неожиданном формате — пересборка отменена");
    err.code = "INDEX_BROKEN";
    throw err;
  }

  const { tracks: scanned, folderCounts } = await rebuildScanFolders();

  // Сверяем по нормализованному пути: registro и форма юникода могут отличаться
  const known = new Set();
  for (const entry of index.tracks) {
    const key = metadataKey(entry?.src || entry?.id || "");
    if (key) known.add(key);
  }

  const fresh = scanned.filter((track) => !known.has(metadataKey(track.src)));

  // Метаданные главнее имени файла — как в Python-скрипте
  try {
    const byKey = await loadMetadataOverrides(true);
    if (byKey && byKey.size) {
      for (const track of fresh) {
        applyMetadataEntryToTrack(
          track,
          byKey.get(metadataKey(track.src)) || byKey.get(metadataKey(track.id))
        );
      }
    }
  } catch {
    // не критично: названия останутся из имени файла
  }

  // Новые записи уходят в конец своего жанра, старые не двигаются
  const maxOrder = new Map();
  for (const entry of index.tracks) {
    const genre = entry?.genre;
    if (!genre) continue;
    const value = Number(entry.order);
    if (!Number.isFinite(value)) continue;
    if (!maxOrder.has(genre) || value > maxOrder.get(genre)) maxOrder.set(genre, value);
  }
  for (const track of fresh) {
    const next = (maxOrder.get(track.genre) ?? -1) + 1;
    track.order = next;
    maxOrder.set(track.genre, next);
  }

  const folderTotal = Object.values(folderCounts).reduce((a, b) => a + b, 0);

  if (fresh.length === 0) {
    return {
      added: 0,
      total: index.tracks.length,
      folderTotal,
      folderCounts,
      changed: false,
    };
  }

  const nextTracks = index.tracks.concat(fresh);
  const content = encodeGithubContent(JSON.stringify({ tracks: nextTracks }, null, 2) + "\n");

  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(ghContentsUrl(TRACKS_INDEX_PATH), {
      method: "PUT",
      headers: { ...ghHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({
        message: `Rebuild tracks index: ${fresh.length} new track(s)`,
        content,
        sha: indexInfo.sha,
        branch: GITHUB_BRANCH,
      }),
    });
    if (res.ok) {
      return {
        added: fresh.length,
        total: nextTracks.length,
        folderTotal,
        folderCounts,
        changed: true,
        addedTracks: fresh,
      };
    }
    // 409 — файл успели изменить: перечитываем sha и пробуем ещё раз
    if (res.status === 409 && attempt === 0) {
      const freshInfo = await ghGetFile(TRACKS_INDEX_PATH);
      if (freshInfo?.sha) {
        indexInfo.sha = freshInfo.sha;
        continue;
      }
    }
    const err = new Error(`GitHub ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return { added: 0, total: index.tracks.length, folderTotal, folderCounts, changed: false };
}

// Кнопка «Пересобрать список» в панели владельца
async function rebuildIndexFromPanel() {
  if (!ownerRebuildIndexBtn) return;
  if (ownerRebuildIndexBtn.disabled) return;

  // На локальном сервере папки сканируются при каждом запросе — пересборка не нужна
  if (state.serverMode) {
    setRebuildIndexHint("Локальный сервер сканирует папки сам — обновляем список…");
    await loadTracksFromServer(true);
    setRebuildIndexHint("Список обновлён с локального сервера.", "ok");
    return;
  }

  if (!getGithubToken()) {
    setRebuildIndexHint(
      "Нужен токен GitHub: вставьте его ниже в поле токена и нажмите «Сохранить».",
      "warn"
    );
    return;
  }

  ownerRebuildIndexBtn.disabled = true;
  const label = ownerRebuildIndexBtn.textContent;
  ownerRebuildIndexBtn.textContent = "Собираем…";
  setRebuildIndexHint("Читаем папки жанров на GitHub…");

  try {
    const result = await rebuildTracksIndex();

    // Перечитываем индекс с сайта и сразу показываем то, что получилось
    try {
      const res = await fetch(`tracks/tracks.json?t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.tracks)) {
          state.tracks = data.tracks;
          await applyMetadataOverrides(state.tracks, true);
          applyTrackOrder();
          renderAll();
        }
      }
    } catch {
      // не критично: список обновится при следующей загрузке страницы
    }

    if (!result.changed) {
      setRebuildIndexHint(
        `Всё уже в списке: ${result.total} треков, столько же в папках.`,
        "ok"
      );
      showToast("Список актуален — добавлять нечего");
    } else {
      // Показываем по жанрам, откуда пришли новые песни
      const parts = [];
      for (const [genre, count] of Object.entries(result.folderCounts || {})) {
        const label = GENRES[genre]?.label || genre;
        parts.push(`${label}: ${count}`);
      }
      const totalText = `${result.folderTotal} в папках`;
      setRebuildIndexHint(
        `Готово: добавлено ${result.added}, теперь в списке ${result.total} (${totalText}).`,
        "ok"
      );
      showToast(`Список пересобран · добавлено ${result.added}`);
    }
  } catch (err) {
    const code = err?.code;
    if (err?.status === 401 || err?.status === 403) {
      setRebuildIndexHint(
        "GitHub не принял токен или у него нет прав на запись. Проверьте токен ниже.",
        "warn"
      );
    } else if (code === "LISTING_FAILED") {
      setRebuildIndexHint(
        `${err.message}. Проверьте интернет и попробуйте ещё раз — список не изменён.`,
        "warn"
      );
    } else if (code === "INDEX_BROKEN" || code === "INDEX_UNREADABLE") {
      setRebuildIndexHint(`${err.message}.`, "warn");
    } else {
      setRebuildIndexHint(
        `Не удалось пересобрать список (${err?.status || "сеть"}). Попробуйте ещё раз.`,
        "warn"
      );
    }
  } finally {
    ownerRebuildIndexBtn.disabled = false;
    ownerRebuildIndexBtn.textContent = label;
  }
}

// --- Обработчики окна переименования ---
document.getElementById("closeRenameTrackBtn")?.addEventListener("click", closeRenameTrackModal);
document.getElementById("cancelRenameTrackBtn")?.addEventListener("click", closeRenameTrackModal);
renameTrackModal?.addEventListener("click", (e) => {
  if (e.target === renameTrackModal) closeRenameTrackModal();
});

renameTrackForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (renamingInFlight) return;

  const track = state.tracks.find((t) => t.id === pendingRenameTrackId);
  if (!track) return;

  const title = (renameTitleInput?.value || "").trim();
  const artist = (renameArtistInput?.value || "").trim();

  if (!title) {
    setRenameProgress("Введите название песни.", "error");
    renameTitleInput?.focus();
    return;
  }

  const oldTitle = track.title;
  const oldArtist = track.artist;
  if (title === oldTitle && artist === (oldArtist || "")) {
    setRenameProgress("Название не изменилось.", "error");
    return;
  }

  if (!state.serverMode && !getGithubToken()) {
    setRenameProgress("Сначала вставьте токен GitHub в панели владельца и нажмите «Сохранить».", "error");
    return;
  }

  renamingInFlight = true;
  if (confirmRenameTrackBtn) confirmRenameTrackBtn.disabled = true;
  setRenameProgress("Сохраняем…");

  try {
    const result = await renameTrackEverywhere(track, title, artist);
    const indexUpdated = result?.indexUpdated !== false;

    // Обновляем и список на странице, и открытый плеер
    track.title = title;
    if (artist) track.artist = artist;
    else if (oldArtist) track.artist = oldArtist;
    renderTracks();
    updatePlayerUI();
    if (state.currentTrackId === track.id) {
      document.title = `${title} — НейроДоза`;
    }

    if (indexUpdated) {
      setRenameProgress("Готово — название сохранено для всех устройств.", "ok");
      showToast(`Переименовано: «${title}»`);
    } else {
      setRenameProgress(
        "Название сохранено здесь. Чтобы его увидели телефон и друзья, нажмите «Применить названия» в панели владельца.",
        "ok"
      );
      showToast("Название сохранено — нужна кнопка «Применить названия»");
    }
    setTimeout(() => closeRenameTrackModal(), indexUpdated ? 900 : 2600);
  } catch (err) {
    console.error(err);
    setRenameProgress(err?.message || "Не удалось переименовать песню.", "error");
  } finally {
    renamingInFlight = false;
    if (confirmRenameTrackBtn) confirmRenameTrackBtn.disabled = false;
  }
});

function setDeleteProgress(text) {
  if (deleteProgress) deleteProgress.textContent = text || "";
}

// Скачивание песни владельцем.
//
// Почему через fetch + blob, а не просто <a href download>:
// атрибут download браузер игнорирует, если сервер отдаёт файл с другим
// именем/типом или с заголовком Content-Disposition. На GitHub Pages
// поведение зависит от типа файла, и .m4a, например, открывается
// в новой вкладке вместо сохранения. Через blob имя и расширение
// задаём мы сами, и сохраняется ровно тот байтовый поток, что лежит
// в репозитории — без обработки звука (бас-буст, 3D, подъём громкости
// живут только в Web Audio и в файл не попадают).
//
// Имя собираем из исполнителя и названия: владельцу нужен
// «Моя коллекция — Билет военный.mp3», а не «Билет военный
// [sunodownloaderpro].mp3» — служебные приписки в имени файла мешают.
function downloadTrack(trackId) {
  const track = state.tracks.find((t) => t.id === trackId);
  if (!track) return;

  // Путь к файлу. src — прямой путь внутри сайта, id совпадает с ним
  // у большинства записей; repoPathForWrite отсекает внешние ссылки
  // (http, data:, blob:), которые скачивать бессмысленно.
  const src = String(track.src || track.id || "");
  if (!src) {
    showToast("Эту песню нельзя скачать — файл не найден");
    return;
  }
  // Ссылку на файл строим до проверки: если музыка вынесена из сайта,
  // trackFileUrl вернёт адрес в хранилище, и скачивание продолжит работать.
  const fileUrl = trackFileUrl(track);
  if (!fileUrl) {
    showToast("Эту песню нельзя скачать — файл не найден");
    return;
  }

  // Расширение берём из исходного файла: .mp3, .m4a, .wav — что есть.
  const extMatch = src.match(/\.(mp3|m4a|aac|ogg|opus|wav|flac)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : "mp3";

  // Имя: «Исполнитель — Название». Убираем символы, которые ломают
  // сохранение в Windows и macOS: \ / : * ? " < > |
  const safe = (value) =>
    String(value || "")
      .replace(/[\\/:*?"<>|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const artist = safe(track.artist);
  const title = safe(track.title) || "Песня";
  const base = artist && artist !== "Моя коллекция" ? `${artist} — ${title}` : title;
  const filename = `${base}.${ext}`;

  showToast("Готовим файл…");

  fetch(fileUrl, { cache: "no-store" })
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.blob();
    })
    .then((blob) => {
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      // Ссылку добавляем в документ: в Firefox клик по отсоединённому
      // элементу не запускает сохранение
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Освобождаем память не сразу: Safari может не успеть начать
      // сохранение, если отозвать URL в том же кадре
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast(`Скачивается: ${filename}`);
    })
    .catch(() => {
      showToast("Не удалось скачать файл — проверьте связь");
    });
}

function openDeleteTrackModal(trackId) {
  const track = state.tracks.find((t) => t.id === trackId);
  if (!track || !deleteTrackModal) return;

  pendingDeleteTrackId = trackId;
  if (deleteTrackName) deleteTrackName.textContent = `${track.title} — ${track.artist || "без исполнителя"}`;
  setDeleteProgress("");
  deleteTrackModal.classList.remove("hidden");
  confirmDeleteTrackBtn.disabled = false;
  syncOwnerTokenUI();

  // Предупреждаем, если удалять на GitHub нечем
  if (!state.serverMode && !getGithubToken()) {
    setDeleteProgress("Нужен токен GitHub — введите его в панели владельца (кнопка с диаграммой в шапке).");
  }
}

function closeDeleteTrackModal() {
  pendingDeleteTrackId = null;
  if (deletingInFlight) return;
  deleteTrackModal?.classList.add("hidden");
  setDeleteProgress("");
}

cancelDeleteTrackBtn?.addEventListener("click", closeDeleteTrackModal);
cancelDeleteTrackBtn2?.addEventListener("click", closeDeleteTrackModal);
deleteTrackModal?.addEventListener("click", (e) => {
  if (e.target === deleteTrackModal) closeDeleteTrackModal();
});

async function deleteTrackEverywhere(track) {
  if (state.serverMode) {
    // Локальный сервер: просим удалить файл с диска
    const res = await fetch("/api/delete-track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trackId: track.id }),
    });
    if (!res.ok) {
      const msg = await res.json().catch(() => ({}));
      throw new Error(msg.error || "Не удалось удалить файл на сервере");
    }
    return;
  }

  if (!getGithubToken()) {
    const err = new Error("Нет токена GitHub — введите его в панели владельца.");
    err.code = "NO_TOKEN";
    throw err;
  }

  const relSrc = repoPathForWrite(track.src || track.id);

  setDeleteProgress("Удаляем файл песни…");
  const fileResult = await ghDeleteFile(relSrc, `Delete track "${track.title}"`);

  if (!fileResult.deleted && fileResult.certain) {
    setDeleteProgress("Файла на GitHub уже нет — чистим список…");
  }

  // Обложка: удаляем только локальный файл внутри папки треков
  const coverRel = repoPathForWrite(track.cover);
  if (coverRel && /^music_website\/tracks\//.test(coverRel)) {
    try {
      setDeleteProgress("Удаляем обложку…");
      await ghDeleteFile(coverRel, `Delete cover for "${track.title}"`);
    } catch {
      // обложка могла быть внешней или уже удалённой — это не критично
    }
  }

  setDeleteProgress("Убираем песню из общего списка…");
  try {
    await ghDeleteTrackFromIndex(track);
  } catch {
    // запись могла уже отсутствовать (треки автоскана в tracks.json не попадают)
  }

  // Финальная проверка: файл должен исчезнуть из папки жанра
  if (fileResult.certain) {
    setDeleteProgress("Проверяем результат…");
    const check = await ghResolveFile(relSrc);
    if (check.sha) {
      const err = new Error("Файл остался на GitHub — удаление не применилось.");
      err.code = "STILL_THERE";
      throw err;
    }
  } else {
    // Проверить не смогли (сеть/лимит API) — не врём пользователю про «Готово»
    const err = new Error("Не удалось проверить результат удаления.");
    err.code = "UNVERIFIED";
    throw err;
  }
}

confirmDeleteTrackBtn?.addEventListener("click", async () => {
  if (deletingInFlight) return;
  const track = state.tracks.find((t) => t.id === pendingDeleteTrackId);
  if (!track) return;

  if (!state.serverMode && !getGithubToken()) {
    setDeleteProgress("Сначала вставьте токен GitHub в панели владельца и нажмите «Сохранить».");
    return;
  }

  const confirmed = window.confirm(
    `Удалить «${track.title}»?\n\nФайл будет удалён безвозвратно (восстановить можно только в истории GitHub).`
  );
  if (!confirmed) return;

  deletingInFlight = true;
  confirmDeleteTrackBtn.disabled = true;
  setDeleteProgress("Удаляем…");

  try {
    await deleteTrackEverywhere(track);

    // Останавливаем воспроизведение, если удаляли текущий трек
    if (state.currentTrackId === track.id) {
      try {
        audio.pause();
      } catch {
        // ignore
      }
      state.currentTrackId = null;
      state.isPlaying = false;
      audio.removeAttribute("src");
    }

    state.tracks = state.tracks.filter((t) => t.id !== track.id);
    state.favorites.delete(track.id);
    persistFavorites();
    renderAll();
    updatePlayerUI?.();

    setDeleteProgress("Готово! Песня удалена.");
    showToast(`«${track.title}» удалена`);
    deletingInFlight = false;
    setTimeout(() => {
      deleteTrackModal?.classList.add("hidden");
      setDeleteProgress("");
    }, 900);
  } catch (err) {
    deletingInFlight = false;
    confirmDeleteTrackBtn.disabled = false;

    const status = err?.status;
    if (err?.code === "NO_TOKEN") {
      setDeleteProgress("Нужен токен GitHub — вставьте его в панели владельца.");
    } else if (err?.code === "STILL_THERE") {
      setDeleteProgress(
        "GitHub принял запрос, но файл всё ещё на месте. Обновите страницу (Ctrl+F5) и проверьте, что токен с правом «repo» и создан вами."
      );
    } else if (err?.code === "UNVERIFIED") {
      setDeleteProgress(
        "Команда на удаление отправлена, но проверить результат не удалось (сеть или лимит GitHub). Обновите страницу через минуту."
      );
    } else if (status === 401) {
      setDeleteProgress("Токен не принят: он истёк или скопирован с ошибкой. Создайте новый с правом «repo».");
    } else if (status === 403) {
      setDeleteProgress("У токена нет права удалять файлы. Нужен доступ «repo» (Contents: Read and write).");
    } else if (status === 404) {
      setDeleteProgress("Файл не найден в GitHub — возможно, он уже удалён. Обновите страницу.");
    } else if (status === 409) {
      setDeleteProgress("Файл только что изменился на GitHub. Нажмите «Удалить» ещё раз.");
    } else {
      setDeleteProgress(`Ошибка: ${err?.message || "не удалось удалить"}`);
    }
    showToast("Не удалось удалить песню");
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && pendingDeleteTrackId) closeDeleteTrackModal();
});

syncOwnerTokenUI();

// Загрузка треков: сначала локальный сервер /api/tracks, затем tracks/tracks.json + GitHub
async function loadTracksFromServer(notify = false) {
  rescanBtn.classList.add("is-spinning");
  try {
    const res = await fetch("/api/tracks", { cache: "no-store" });
    if (!res.ok) throw new Error("API unavailable");
    const data = await res.json();
    if (Array.isArray(data.tracks)) {
      state.serverMode = true;
      state.tracks = data.tracks;
      await mergeOrderFromIndex();
      applyTrackOrder();
      modeBadge.textContent = "Заряди свой мозг музыкой";
      rescanBtn.classList.remove("hidden");
      syncRescanBtn();
      syncOwnerControls();
      await loadSocialData();
      if (notify) {
        showToast(`Список обновлён · треков: ${data.tracks.length}`);
      }
      renderAll();
      return;
    }
  } catch {
    state.serverMode = false;
    modeBadge.textContent = "Заряди свой мозг музыкой";
    rescanBtn.classList.remove("hidden");
    syncRescanBtn();
    syncOwnerControls();

    // Пробуем загрузить автоматически сгенерированный tracks/tracks.json
    try {
      const idxRes = await fetch(`tracks/tracks.json?t=${Date.now()}`, { cache: "no-store" });
      if (idxRes.ok) {
        const idxData = await idxRes.json();
        if (Array.isArray(idxData.tracks)) {
          state.tracks = idxData.tracks;
        }
      }
    } catch {
      // Оставляем FALLBACK_TRACKS
    }

    // Названия из metadata.json главнее: переименование пишет именно туда.
    // Так исправляются и записи, где tracks.json отстал.
    try {
      const fixed = await applyMetadataOverrides(state.tracks);
      if (fixed > 0) {
        console.info(`[НейроДоза] Названия обновлены из metadata.json: ${fixed}`);
      }
    } catch {
      // не критично: показываем названия из tracks.json
    }

    // Порядок песен, заданный владельцем, важнее алфавита из файла
    applyTrackOrder();

    renderAll();

    // Диагностика: если жанр пуст, а в indexes его нет — предупреждаем в консоли,
    // чтобы такие рассинхроны было видно сразу, а не по жалобам друзей.
    const emptyGenres = Object.keys(GENRES).filter(
      (g) => !state.tracks.some((t) => t.genre === g)
    );
    if (emptyGenres.length > 0) {
      console.info(
        "[НейроДоза] Жанры без треков:",
        emptyGenres.join(", "),
        "— проверьте, что tracks.json пересобран (build_tracks_index.py) и запушен"
      );
    }

    await mergeNewTracksFromGitHub();
    await loadSocialData();

    // Повторная проверка после автоскана: если GitHub API не сработал
    // (лимит запросов, мобильный оператор), жанр так и останется пустым
    const stillEmpty = Object.keys(GENRES).filter(
      (g) => !state.tracks.some((t) => t.genre === g)
    );
    if (stillEmpty.length > 0) {
      console.warn(
        "[НейроДоза] Песни этих жанров не загрузились (tracks.json устарел, GitHub API недоступен):",
        stillEmpty.join(", ")
      );
    }

    if (notify) {
      showToast(`Список обновлён · треков: ${state.tracks.length}`);
    }
    return;
  } finally {
    setTimeout(() => rescanBtn.classList.remove("is-spinning"), 350);
  }
  renderAll();
}

shareBtn?.addEventListener("click", async () => {
  const url = window.location.href;
  try {
    if (navigator.share) {
      await navigator.share({ title: document.title, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    showToast("Ссылка скопирована — отправьте её друзьям!");
  } catch {
    showToast("Скопируйте ссылку из адресной строки браузера");
  }
});

// Кнопка «На весь экран»
const fullscreenBtn = document.getElementById("fullscreenBtn");

function isFullscreenActive() {
  return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
}

function syncFullscreenBtn() {
  if (!fullscreenBtn) return;
  const active = isFullscreenActive();
  fullscreenBtn.classList.toggle("active", active);
  fullscreenBtn.title = active ? "Выйти из полноэкранного режима" : "На весь экран";
  fullscreenBtn.setAttribute(
    "aria-label",
    active ? "Выйти из полноэкранного режима" : "Развернуть на весь экран"
  );
  fullscreenBtn.querySelector(".icon-fs-enter")?.classList.toggle("hidden", active);
  fullscreenBtn.querySelector(".icon-fs-exit")?.classList.toggle("hidden", !active);
}

fullscreenBtn?.addEventListener("click", async () => {
  try {
    if (isFullscreenActive()) {
      const exitFn = document.exitFullscreen || document.webkitExitFullscreen;
      if (exitFn) await exitFn.call(document);
    } else {
      const el = document.documentElement;
      const reqFn = el.requestFullscreen || el.webkitRequestFullscreen;
      if (reqFn) {
        await reqFn.call(el);
      } else {
        showToast("На iPhone: нажмите «Поделиться» → «На экран Домой» для полного экрана");
      }
    }
  } catch {
    showToast("На iPhone: нажмите «Поделиться» → «На экран Домой» для полного экрана");
  } finally {
    syncFullscreenBtn();
  }
});

document.addEventListener("fullscreenchange", syncFullscreenBtn);
document.addEventListener("webkitfullscreenchange", syncFullscreenBtn);
syncFullscreenBtn();

// Сохранение лайков, комментариев и плейлистов
function persistFavorites() {
  saveJSON(LS_FAVORITES, Array.from(state.favorites));
}

function persistPlaylists() {
  saveJSON(LS_PLAYLISTS, state.playlists);
}

async function toggleFavorite(trackId) {
  if (!trackId) return;
  const alreadyLiked = state.favorites.has(trackId);
  const prevCount = getLikeCount(trackId);
  const delta = alreadyLiked ? -1 : 1;

  if (alreadyLiked) {
    state.favorites.delete(trackId);
    showToast("Лайк убран");
  } else {
    state.favorites.add(trackId);
    showToast("Понравилось ♥");
  }

  const nextCount = Math.max(0, prevCount + delta);
  state.likeCounts[trackId] = nextCount;
  persistFavorites();
  saveJSON(LS_LIKES_MAP, state.likeCounts);
  updatePlayerUI();
  renderAll();
  if (state.activeCommentsTrackId === trackId) renderCommentsModal();

  if (state.serverMode) {
    try {
      const res = await fetch("/api/like", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trackId, delta }),
      });
      if (res.ok) {
        const data = await res.json();
        state.likeCounts[trackId] = data.likes;
        saveJSON(LS_LIKES_MAP, state.likeCounts);
        renderTracks();
        if (state.activeCommentsTrackId === trackId) renderCommentsModal();
      }
    } catch {
      // Локальное состояние уже обновлено
    }
  } else if (getFirebaseBase()) {
    // Ставим/снимаем СВОЙ лайк в общем списке — чужие лайки при этом не затираются
    const fbBase = getFirebaseBase();
    const key = encodeFirebaseKey(trackId);
    const path = `${fbBase}/social/likes/${key}/${CLIENT_ID}.json`;
    try {
      await fetch(path, {
        method: alreadyLiked ? "DELETE" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: alreadyLiked ? undefined : JSON.stringify(Date.now()),
      });
      const data = await fetchFirebaseSocial();
      if (data) applyFirebaseSocial(data, true);
    } catch {
      // локальное состояние уже обновлено
    }
  }
}

// Фильтрация треков
function getFilteredTracks() {
  const q = state.search.trim().toLowerCase();

  return state.tracks.filter((track) => {
    if (state.genre === "favorites" && !state.favorites.has(track.id)) {
      return false;
    }
    // "all" — все песни, отдельный жанр — только совпадающие
    if (state.genre !== "favorites" && state.genre !== "all" && track.genre !== state.genre) {
      return false;
    }
    if (!q) return true;
    const genreName = (GENRES[track.genre]?.label || "").toLowerCase();
    return (
      track.title.toLowerCase().includes(q) ||
      track.artist.toLowerCase().includes(q) ||
      genreName.includes(q)
    );
  });
}

// Понятные названия для заголовка открытого списка (включая «Все песни»)
const GENRE_VIEW_LABELS = {
  all: "Все песни",
  favorites: "Избранное",
};

function genreViewLabel(key) {
  return GENRE_VIEW_LABELS[key] || GENRES[key]?.label || "Все песни";
}

// ============================================================================
// Экран жанров (плитки на главной) и список песен выбранного жанра
// "all" — открыт экран плиток. Иначе — список песен жанра или избранного.
// ============================================================================

const GENRE_TILE_ORDER = ["chanson", "disco", "discodacha", "deephouse", "ruspop", "other"];
// «Музыка наших гостей» показывается отдельной широкой плиткой под сеткой
const GUEST_GENRE = "guests";

function isTilesMode() {
  return state.tiles;
}

// Сколько песен в каждом жанре — для подписи на плитке
function genreCounts() {
  const counts = { all: state.tracks.length, favorites: 0 };
  for (const key of GENRE_TILE_ORDER) counts[key] = 0;
  counts[GUEST_GENRE] = 0;
  for (const t of state.tracks) {
    if (counts[t.genre] !== undefined) counts[t.genre]++;
  }
  const ids = new Set(state.tracks.map((t) => t.id));
  counts.favorites = Array.from(state.favorites).filter((id) => ids.has(id)).length;
  return counts;
}

function pluralSongs(n) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return "песня";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "песни";
  return "песен";
}

// Подпись последней отрисовки плиток: если ничего не изменилось, DOM не трогаем.
// Так плитки не мигают, когда обновляются лайки или комментарии.
let genreTilesSignature = "";

function renderGenreTiles() {
  if (!genreTiles) return;
  const counts = genreCounts();

  const signature =
    GENRE_TILE_ORDER.map((k) => counts[k]).join("|") +
    "|" + counts.all + "|" + counts.favorites + "|" + counts[GUEST_GENRE];
  if (signature === genreTilesSignature && genreTiles.childElementCount > 0) return;
  genreTilesSignature = signature;

  const wide = [
    { key: "all", label: "Все песни", icon: "♫", cls: "tile-all", count: counts.all },
    { key: "favorites", label: "Избранное", icon: "♥", cls: "tile-favorites", count: counts.favorites },
  ];

  const wideHtml = wide
    .map(
      (item) => `
        <button type="button" class="genre-tile genre-tile-wide ${item.cls}" data-tile-genre="${item.key}">
          <span class="genre-tile-icon" aria-hidden="true">${item.icon}</span>
          <span class="genre-tile-label">${escapeHtml(item.label)}</span>
          <span class="genre-tile-count">${item.count}</span>
        </button>`
    )
    .join("");

  const tilesHtml = GENRE_TILE_ORDER.map((key) => {
    const info = GENRES[key];
    if (!info) return "";
    const n = counts[key] || 0;
    return `
      <button type="button" class="genre-tile tile-${key}" data-tile-genre="${key}" aria-label="${escapeHtml(info.label)}: ${n} ${pluralSongs(n)}">
        <span class="genre-tile-dot dot-${key}" aria-hidden="true"></span>
        <span class="genre-tile-label">${escapeHtml(info.label)}</span>
        <span class="genre-tile-foot">
          <span class="genre-tile-count">${n}</span>
          <span class="genre-tile-unit">${pluralSongs(n)}</span>
        </span>
      </button>`;
  }).join("");

  const guestCount = counts[GUEST_GENRE] || 0;
  const guestsHtml = `
    <button type="button" class="genre-tile genre-tile-guests" data-tile-genre="${GUEST_GENRE}"
      aria-label="${escapeHtml(GENRES[GUEST_GENRE].label)}: ${guestCount} ${pluralSongs(guestCount)}">
      <span class="genre-tile-guests-icon" aria-hidden="true">${GENRES[GUEST_GENRE].icon}</span>
      <span class="genre-tile-guests-body">
        <span class="genre-tile-label">${escapeHtml(GENRES[GUEST_GENRE].label)}</span>
        <span class="genre-tile-guests-note">Песни, которые прислали друзья</span>
      </span>
      <span class="genre-tile-guests-count">
        <span class="genre-tile-count">${guestCount}</span>
        <span class="genre-tile-unit">${pluralSongs(guestCount)}</span>
      </span>
    </button>`;

  genreTiles.innerHTML = `
    <div class="genre-tiles-wide">${wideHtml}</div>
    <div class="genre-tiles-grid">${tilesHtml}</div>
    ${guestsHtml}
  `;
}

// Показывает либо плитки жанров, либо список песен выбранного жанра
function syncGenreView() {
  const tiles = isTilesMode();

  genreTiles?.classList.toggle("hidden", !tiles);
  tracksGrid?.classList.toggle("hidden", tiles);
  backToGenresBtn?.classList.toggle("hidden", tiles);
  genreListHead?.classList.toggle("hidden", tiles);

  if (tiles) {
    emptyState?.classList.add("hidden");
    return;
  }

  if (genreListTitle) {
    const label = genreViewLabel(state.genre);
    const n = getFilteredTracks().length;
    genreListTitle.textContent = `${label} · ${n} ${pluralSongs(n)}`;
  }
}

// Возврат к плиткам. Вызывается кнопкой, заголовком «свернуть»
// и системной кнопкой «Назад» на телефоне.
function backToGenres(options) {
  if (isTilesMode()) return;
  state.tiles = true;
  state.genre = "all";
  state.search = "";
  renderAll();
  if (options?.scroll !== false) {
    const top = genreTiles?.getBoundingClientRect().top ?? 0;
    if (top < 0) {
      window.scrollTo({ top: window.scrollY + top - 90, behavior: "smooth" });
    }
  }
  // Запись истории больше не «открытая» — системная «Назад» снова
  // ведёт себя как обычно, без лишнего шага.
  try {
    history.replaceState({ neuroGenre: "tiles" }, "", location.href);
  } catch {
    // не критично
  }
}

function openGenre(genre) {
  if (!genre) return;
  // Широкая плитка «Все песни» открывает список всех песен
  if (!isTilesMode() && genre === state.genre) return;
  state.tiles = false;
  state.genre = genre;
  state.search = "";
  renderAll();
  // К началу списка: заголовок жанра и кнопка возврата должны быть видны
  const top = genreListHead?.getBoundingClientRect().top ?? 0;
  if (top < 0 || top > window.innerHeight * 0.6) {
    window.scrollTo({ top: window.scrollY + top - 90, behavior: "smooth" });
  }
}

// Синхронизация с историей браузера: системная кнопка «Назад» на телефоне
// возвращает к плиткам, а не выкидывает с сайта.
function pushGenreHistory() {
  try {
    if (!history.state || history.state.neuroGenre !== "open") {
      history.pushState({ neuroGenre: "open" }, "", location.href);
    }
  } catch {
    // старые браузеры — просто пропускаем
  }
}

window.addEventListener("popstate", () => {
  if (isTilesMode()) return;
  backToGenres({ scroll: false });
  try {
    history.replaceState({ neuroGenre: "tiles" }, "", location.href);
  } catch {
    // не критично
  }
});

// Реальная высота шапки: на телефоне она складывается в две строки и выше,
// чем запасное значение из CSS. Липкая кнопка должна вставать точно под ней.
function syncHeaderHeight() {
  if (!headerEl || !document.documentElement) return;
  const h = headerEl.getBoundingClientRect().height;
  if (h > 20) {
    document.documentElement.style.setProperty("--header-h", `${Math.round(h)}px`);
  }
}

syncHeaderHeight();
// Шапка «прыгает» при перестройке кнопок (владелец/гость) — следим за ней
if (typeof ResizeObserver === "function" && headerEl) {
  new ResizeObserver(syncHeaderHeight).observe(headerEl);
}
window.addEventListener("resize", syncHeaderHeight, { passive: true });
window.addEventListener("orientationchange", () => setTimeout(syncHeaderHeight, 120));
document.fonts?.ready?.then(syncHeaderHeight).catch(() => {});

// --- Обработчики экрана жанров ---
genreTiles?.addEventListener("click", (e) => {
  const tile = e.target.closest("[data-tile-genre]");
  if (!tile) return;
  const genre = tile.getAttribute("data-tile-genre");
  if (!genre) return;
  pushGenreHistory();
  openGenre(genre);
});

backToGenresBtn?.addEventListener("click", () => backToGenres());
genreCollapseBtn?.addEventListener("click", () => backToGenres());

// Отрисовка списка треков
function renderTracks() {
  if (isTilesMode()) {
    // На главной вместо песен — плитки жанров, пустое состояние не нужно
    tracksGrid.innerHTML = "";
    emptyState?.classList.add("hidden");
    syncGenreView();
    return;
  }
  const list = getFilteredTracks();

  if (list.length === 0) {
    tracksGrid.innerHTML = "";
    emptyState.classList.remove("hidden");
    if (state.genre === "favorites") {
      emptyTitle.textContent = "В избранном пока нет треков";
      emptyDesc.textContent = "Нажмите на сердечко ♥ на любой карточке, чтобы добавить трек в избранное.";
    } else if (state.genre === GUEST_GENRE) {
      emptyTitle.textContent = "Здесь пока тихо";
      emptyDesc.textContent =
        "Сюда попадают песни, которые присылают друзья. Пришлите свою — и она появится в этом разделе.";
    } else {
      emptyTitle.textContent = "Пока нет треков";
      emptyDesc.textContent = "Выберите другой жанр или загляните позже — музыка скоро появится.";
    }
    return;
  }

  emptyState.classList.add("hidden");
  syncGenreView();

  // Позиция внутри своего жанра: по ней понимаем, доступны ли кнопки
  // «выше» и «ниже» — на самой верхней и самой нижней они не нужны
  const genrePositions = new Map();
  for (const track of list) {
    const pos = genrePositions.get(track.genre) || { index: 0, total: 0 };
    pos.total += 1;
    genrePositions.set(track.genre, pos);
  }
  const genreIndexById = new Map();
  for (const track of list) {
    const pos = genrePositions.get(track.genre);
    genreIndexById.set(track.id, pos.index);
    pos.index += 1;
  }

  tracksGrid.innerHTML = list
    .map((track) => {
      const genreInfo = GENRES[track.genre] || { label: track.genre, icon: "♪" };
      const position = genreIndexById.get(track.id) || 0;
      const genreTotal = genrePositions.get(track.genre)?.total || 1;
      const isFirst = position === 0;
      const isLast = position === genreTotal - 1;
      const isCurrent = track.id === state.currentTrackId;
      const isPlayingCurrent = isCurrent && state.isPlaying;
      const isLiked = state.favorites.has(track.id);
      const likeCount = getLikeCount(track.id);
      const commentCount = getTrackComments(track.id).length;
      const showOwner = state.serverMode || IS_ADMIN;

      const cardClass = [
        "track-card",
        isCurrent ? "is-playing" : "",
        isCurrent && !state.isPlaying ? "is-paused" : "",
      ]
        .filter(Boolean)
        .join(" ");

      const coverHtml = track.cover
        ? `<img class="cover-img" src="${escapeHtml(encodeTrackUrl(track.cover))}" alt="Обложка ${escapeHtml(track.title)}" loading="lazy" />`
        : `<span class="cover-symbol" aria-hidden="true">${genreInfo.icon}</span>`;

      const coverEditHtml = showOwner
        ? `<div class="cover-top-actions">
              <button
                type="button"
                class="cover-mini-btn"
                data-action="cover"
                data-id="${escapeHtml(track.id)}"
                title="Изменить обложку"
                aria-label="Изменить обложку для ${escapeHtml(track.title)}"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                  <circle cx="8.5" cy="8.5" r="1.5" />
                  <polyline points="21 15 16 10 5 21" />
                </svg>
              </button>
            </div>`
        : "";

      // Кнопки порядка: только владельцу и только в списке одного жанра.
      // В «Все песни» и «Избранном» порядок не двигаем — там своя логика.
      const canReorder = showOwner && state.genre !== "all" && state.genre !== "favorites";
      const orderButtonsHtml = canReorder
        ? `<div class="track-order-btns">
              <button
                type="button"
                class="track-order-btn"
                data-action="move-up"
                data-id="${escapeHtml(track.id)}"
                title="Поднять выше"
                aria-label="Поднять ${escapeHtml(track.title)} выше"
                ${isFirst ? "disabled" : ""}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="18 15 12 9 6 15" />
                </svg>
              </button>
              <button
                type="button"
                class="track-order-btn"
                data-action="move-down"
                data-id="${escapeHtml(track.id)}"
                title="Опустить ниже"
                aria-label="Опустить ${escapeHtml(track.title)} ниже"
                ${isLast ? "disabled" : ""}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>
            </div>`
        : "";

      const dragHandleHtml = canReorder
        ? `<button
              type="button"
              class="track-drag-handle"
              data-action="drag"
              data-id="${escapeHtml(track.id)}"
              title="Перетащить, чтобы изменить порядок"
              aria-label="Перетащить ${escapeHtml(track.title)}"
            >
              <svg viewBox="0 0 24 24" fill="currentColor">
                <circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/>
                <circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/>
                <circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/>
              </svg>
            </button>`
        : "";

      const renameTrackHtml = showOwner
        ? `<button
              type="button"
              class="track-rename-btn"
              data-action="rename"
              data-id="${escapeHtml(track.id)}"
              title="Переименовать песню"
              aria-label="Переименовать ${escapeHtml(track.title)}"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
            </button>`
        : "";

      const deleteTrackHtml = showOwner
        ? `<button
              type="button"
              class="track-delete-btn"
              data-action="delete"
              data-id="${escapeHtml(track.id)}"
              title="Удалить песню"
              aria-label="Удалить ${escapeHtml(track.title)}"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="3 6 5 6 21 6" />
                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                <path d="M10 11v6M14 11v6" />
                <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
              </svg>
            </button>`
        : "";

      // Скачивание — только владельцу и только на компьютере.
      //
      // На телефоне скачивание ведёт себя непредсказуемо: Chrome открывает
      // файл в новой вкладке вместо сохранения, а место в панели над плеером
      // там занято кнопками порядка. На компьютере это обычное действие:
      // забрать исходник себе.
      //
      // Кнопка стоит в нижней строке рядом с длительностью, а не в углу
      // обложки: в углу уже три кнопки (порядок, переименовать, удалить),
      // и четвёртая налезла бы на обложку.
      const downloadTrackHtml = showOwner && !IS_MOBILE
        ? `<button
              type="button"
              class="card-action-btn track-download-btn"
              data-action="download"
              data-id="${escapeHtml(track.id)}"
              title="Скачать песню"
              aria-label="Скачать ${escapeHtml(track.title)}"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 3v11" />
                <polyline points="7.5 9.5 12 14 16.5 9.5" />
                <path d="M4.5 18.5h15" />
              </svg>
            </button>`
        : "";

      return `
        <article class="${cardClass}" data-id="${escapeHtml(track.id)}"${
          canReorder ? ' draggable="false"' : ""
        }>
          ${orderButtonsHtml}
          ${dragHandleHtml}
          ${renameTrackHtml}
          ${deleteTrackHtml}
          <div class="track-cover cover-${escapeHtml(track.genre)}" data-action="toggle" data-id="${escapeHtml(track.id)}">
            ${coverHtml}
            <span class="track-genre-badge">${escapeHtml(genreInfo.label)}</span>
            ${coverEditHtml}

            <div class="eq-bars" aria-hidden="true">
              <span></span><span></span><span></span><span></span>
            </div>

            <button
              type="button"
              class="cover-play-overlay"
              data-action="toggle"
              data-id="${escapeHtml(track.id)}"
              aria-label="${isPlayingCurrent ? "Пауза" : "Воспроизвести"} ${escapeHtml(track.title)}"
            >
              ${
                isPlayingCurrent
                  ? `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`
                  : `<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="7 4 20 12 7 20 7 4"/></svg>`
              }
            </button>
          </div>

          <div class="track-head-row" data-action="toggle" data-id="${escapeHtml(track.id)}">
            <div class="track-info">
              <h3 class="track-title" title="${escapeHtml(track.title)}">${escapeHtml(track.title)}</h3>
              <p class="track-artist" title="${escapeHtml(track.artist)}">${escapeHtml(track.artist)}${
                track.genre === GUEST_GENRE
                  ? '<span class="guest-badge" title="Песню прислал гость">гость</span>'
                  : ""
              }</p>
            </div>
          </div>

          <div class="card-social-bar">
            <button
              type="button"
              class="social-pill like-pill ${isLiked ? "liked" : ""}"
              data-action="like"
              data-id="${escapeHtml(track.id)}"
              title="${isLiked ? "Убрать лайк" : "Поставить лайк"}"
              aria-label="${isLiked ? "Убрать лайк" : "Поставить лайк"}"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
              </svg>
              <span>${likeCount}</span>
            </button>

            <button
              type="button"
              class="social-pill comment-pill ${commentCount > 0 ? "has-comments" : ""}"
              data-action="comments"
              data-id="${escapeHtml(track.id)}"
              title="Комментарии к треку"
              aria-label="Открыть комментарии (${commentCount})"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
              </svg>
              <span>${commentCount}</span>
            </button>
          </div>

          <div class="track-footer">
            <span class="track-duration">${escapeHtml(track.duration || "--:--")}</span>
            ${downloadTrackHtml}
          </div>
        </article>
      `;
    })
    .join("");
}

function syncBackgroundMood() {
  const playingTrack = state.isPlaying
    ? state.tracks.find((t) => t.id === state.currentTrackId)
    : null;
  const theme = playingTrack ? playingTrack.genre : state.genre;
  if (theme) {
    document.body.dataset.theme = theme;
  } else {
    delete document.body.dataset.theme;
  }
  document.body.classList.toggle("music-playing", Boolean(state.isPlaying));
}

function renderAll() {
  renderGenreTiles();
  syncGenreView();
  renderTracks();
  syncBackgroundMood();
}

// Обновление нижнего плеера
function updatePlayerUI() {
  const track = state.tracks.find((t) => t.id === state.currentTrackId);
  const iconPlay = playPauseBtn.querySelector(".icon-play");
  const iconPause = playPauseBtn.querySelector(".icon-pause");

  iconPlay.classList.toggle("hidden", state.isPlaying);
  iconPause.classList.toggle("hidden", !state.isPlaying);
  syncBackgroundMood();

  if (!track) {
    playerLikeBtn.classList.remove("liked");
    return;
  }

  const genreInfo = GENRES[track.genre] || { label: track.genre, icon: "♪" };
  playerTitle.textContent = track.title;
  playerArtist.textContent = `${track.artist} · ${genreInfo.label}`;
  playerCover.className = `player-cover cover-${track.genre}`;
  playerCover.innerHTML = track.cover
    ? `<img src="${escapeHtml(encodeTrackUrl(track.cover))}" alt="" />`
    : `<span>${genreInfo.icon}</span>`;

  playerLikeBtn.classList.toggle("liked", state.favorites.has(track.id));
}

// Быстрое обновление только активной карточки без перерисовки всего списка (убирает тормоза при переключении)
const ICON_PLAY_SVG = `<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="7 4 20 12 7 20 7 4"/></svg>`;
const ICON_PAUSE_SVG = `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`;

function syncPlayingCardUI() {
  const cards = tracksGrid.querySelectorAll(".track-card");
  cards.forEach((card) => {
    const id = card.getAttribute("data-id");
    const isCurrent = id === state.currentTrackId;
    const isPlayingCurrent = isCurrent && state.isPlaying;
    const isPausedCurrent = isCurrent && !state.isPlaying;

    card.classList.toggle("is-playing", isPlayingCurrent);
    card.classList.toggle("is-paused", isPausedCurrent);

    const playBtn = card.querySelector(".cover-play-overlay");
    if (playBtn) {
      const wantPause = isPlayingCurrent;
      if (playBtn.dataset.iconState !== (wantPause ? "pause" : "play")) {
        playBtn.dataset.iconState = wantPause ? "pause" : "play";
        playBtn.innerHTML = wantPause ? ICON_PAUSE_SVG : ICON_PLAY_SVG;
      }
    }

    if (isCurrent) {
      const track = state.tracks.find((t) => t.id === id);
      const durEl = card.querySelector(".track-duration");
      if (track && durEl && track.duration && durEl.textContent !== track.duration) {
        durEl.textContent = track.duration;
      }
    }
  });
}

// Фоновая предзагрузка следующей песни для мгновенного автопереключения без пауз
let preloadAudio = null;
let preloadedTrackId = null;

function getNextTrackInQueue(direction = 1) {
  const list = getFilteredTracks();
  const pool = list.length > 0 ? list : state.tracks;
  if (pool.length === 0) return null;

  if (state.isShuffle && pool.length > 1) {
    const others = pool.filter((t) => t.id !== state.currentTrackId);
    return others[Math.floor(Math.random() * others.length)] || pool[0];
  }

  const idx = pool.findIndex((t) => t.id === state.currentTrackId);
  const nextIdx = idx === -1 ? 0 : (idx + direction + pool.length) % pool.length;
  return pool[nextIdx] || null;
}

function preloadNextTrack() {
  if (state.isRepeat || state.isShuffle) return;
  const next = getNextTrackInQueue(1);
  if (!next || next.id === state.currentTrackId || next.id === preloadedTrackId) return;
  preloadedTrackId = next.id;

  try {
    if (!preloadAudio) {
      preloadAudio = new Audio();
      preloadAudio.crossOrigin = "anonymous";
      preloadAudio.preload = "auto";
      preloadAudio.muted = true;
    }
    preloadAudio.src = encodeTrackUrl(next.src);
    preloadAudio.load();
  } catch {
    // ignore
  }
}

// Интеграция с MediaSession (кнопки на экране блокировки + стабильное автопереключение в фоне на телефоне)
function updateMediaSession(track) {
  if (!("mediaSession" in navigator) || !track) return;
  try {
    const genreInfo = GENRES[track.genre] || { label: track.genre };
    const artwork = track.cover
      ? [{ src: new URL(encodeTrackUrl(track.cover), window.location.href).href, sizes: "512x512" }]
      : [];
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: `${track.artist} · ${genreInfo.label}`,
      album: "НейроДоза",
      artwork,
    });
    navigator.mediaSession.playbackState = state.isPlaying ? "playing" : "paused";
  } catch {
    // ignore
  }
}

// Позиция трека в медиасессии. Android показывает её на экране блокировки
// и в шторке; без неё система считает сессию «немой» и охотнее усыпляет
// вкладку вместе с ней. Вызываем на timeupdate, но редко: слишком частые
// обновления сами стоят ресурсов.
let lastPositionStateAt = 0;
function updateMediaSessionPosition(force = false) {
  if (!("mediaSession" in navigator) || !navigator.mediaSession.setPositionState) return;
  const now = Date.now();
  if (!force && now - lastPositionStateAt < 1000) return;
  lastPositionStateAt = now;
  try {
    const dur = Number(audio.duration);
    const pos = Number(audio.currentTime);
    if (!Number.isFinite(dur) || dur <= 0) return;
    navigator.mediaSession.setPositionState({
      duration: dur,
      position: Math.min(Math.max(pos, 0), dur),
      playbackRate: audio.playbackRate || 1,
    });
  } catch {
    // ignore: некоторые браузеры бросают на некорректных значениях
  }
}

function initMediaSessionHandlers() {
  if (!("mediaSession" in navigator)) return;
  const bind = (action, fn) => {
    try {
      navigator.mediaSession.setActionHandler(action, fn);
    } catch {
      // ignore unsupported action
    }
  };
  bind("play", () => {
    if (state.currentTrackId) playTrack(state.currentTrackId);
  });
  bind("pause", () => {
    audio.pause();
  });
  bind("previoustrack", () => stepTrack(-1));
  bind("nexttrack", () => stepTrack(1));
  bind("seekto", (details) => {
    if (details?.seekTime != null && Number.isFinite(audio.duration)) {
      audio.currentTime = Math.max(0, Math.min(audio.duration, details.seekTime));
    }
  });
}

// Воспроизведение (чистый нативный <audio> по умолчанию, AudioContext — только при включённом EQ/Бас/3D)
let playSeq = 0;

// Идёт переход к следующему треку: предыдущий уже кончился, а новый ещё
// не зазвучал (play() ждёт загрузки файла). Обновление страницы в этот
// момент рвёт очередь — поэтому canApplyUpdateSilently смотрит и сюда.
let trackHandoffUntil = 0;
const TRACK_HANDOFF_MS = 15000;

function beginTrackHandoff() {
  trackHandoffUntil = Date.now() + TRACK_HANDOFF_MS;
}

function endTrackHandoff() {
  trackHandoffUntil = 0;
}

function isTrackHandoff() {
  return trackHandoffUntil !== 0 && Date.now() < trackHandoffUntil;
}

function playTrack(trackId) {
  const track = state.tracks.find((t) => t.id === trackId);
  if (!track) return;

  const seq = ++playSeq;
  initVisualizer();

  // Анализатор подключаем всегда (это не меняет звук, пока эквалайзер выключен)
  ensureSpectrumAnalyser();
  // Один раз за визит применяем режим по умолчанию к самому движку:
  // сразу после загрузки страницы аудио-контекста ещё нет, создавать его
  // без жеста пользователя нельзя — браузер заблокирует звук.
  if (defaultEqAppliedThisVisit) {
    defaultEqAppliedThisVisit = false;
    applyEqSettings(true);
  } else if (isEqActive()) {
    applyEqSettings(true);
  }

  const isSwitching = state.currentTrackId !== trackId;
  if (isSwitching) {
    state.currentTrackId = trackId;
    audio.dataset.fallbackUsed = "0";
    audio.src = encodeTrackUrl(track.src);
    audio.currentTime = 0;
    progressBar.value = "0";
    progressBar.style.background = "";
    currentTimeEl.textContent = "0:00";
    durationTimeEl.textContent = track.duration && track.duration !== "--:--" ? track.duration : "0:00";
    updatePlayerUI();
    syncPlayingCardUI();
  }

  const startPlayback = () => {
    const playPromise = audio.play();
    if (!playPromise) return;
    playPromise
      .then(() => {
        if (seq !== playSeq) return;
        endTrackHandoff();
        state.isPlaying = true;
        updatePlayerUI();
        syncPlayingCardUI();
        updateMediaSession(track);
        // Запускаем тихую предзагрузку следующей песни через 1.5 сек
        setTimeout(() => {
          if (seq === playSeq && state.isPlaying) preloadNextTrack();
        }, 1500);
      })
      .catch((err) => {
        if (seq !== playSeq) return;
        if (err && err.name === "AbortError") return;
        // Файл не пошёл по любой причине — снимаем пометку перехода,
        // иначе она 15 секунд запрещала бы обновление без нужды.
        endTrackHandoff();
        // Если основной файл ещё не опубликован на GitHub Pages, пробуем запасную ссылку raw.githubusercontent.com
        if (track.fallbackSrc && audio.dataset.fallbackUsed !== "1") {
          audio.dataset.fallbackUsed = "1";
          audio.src = track.fallbackSrc;
          audio
            .play()
            .then(() => {
              if (seq !== playSeq) return;
              endTrackHandoff();
              state.isPlaying = true;
              updatePlayerUI();
              syncPlayingCardUI();
              updateMediaSession(track);
            })
            .catch((err2) => {
              if (seq !== playSeq || err2?.name === "AbortError") return;
              console.error("Ошибка воспроизведения:", err2);
              showToast("Не удалось воспроизвести файл");
            });
          return;
        }
        console.error("Ошибка воспроизведения:", err);
        // NotAllowedError — браузер запретил звук без действия пользователя.
        // Типично после автоперезагрузки на заблокированном экране.
        // Не пугаем гостя ошибкой, а готовим запуск по первому касанию.
        if (err && err.name === "NotAllowedError") {
          endTrackHandoff();
          armResumeOnFirstGesture(track.id);
          return;
        }
        showToast("Не удалось воспроизвести файл");
      });
  };

  startPlayback();
}

function toggleTrack(trackId) {
  if (state.currentTrackId === trackId) {
    if (state.isPlaying) {
      audio.pause();
      state.isPlaying = false;
      updatePlayerUI();
      syncPlayingCardUI();
    } else {
      playTrack(trackId);
    }
  } else {
    playTrack(trackId);
  }
}

function stepTrack(direction) {
  const next = getNextTrackInQueue(direction);
  if (next) playTrack(next.id);
}

// --- События фильтров и карточек ---
// Подсказка «Выбери свой жанр» видна всегда. Кнопка-переключатель жанров
// и выпадающее меню убраны — жанр выбирается плитками на главной.

// Старый ключ хранил отметку «подсказку уже видели». Такой отметки больше нет,
// но у тех, кто заходил на сайт раньше, она осталась в браузере — стираем.
const LS_GENRE_HINT_SEEN_LEGACY = "neurodvizh_genre_hint_seen_v1";

function restoreGenreHint() {
  try {
    localStorage.removeItem(LS_GENRE_HINT_SEEN_LEGACY);
  } catch {
    // приватный режим — доступа к хранилищу нет, и это не мешает
  }
  if (genreHint) genreHint.classList.remove("is-hidden");
}

restoreGenreHint();

resetFiltersBtn.addEventListener("click", () => {
  backToGenres();
});

// Клик по кнопке в шапке.
//
// Вариант (а), выбранный владельцем: если на телефоне выпуск скачан —
// обновляем приложение, место в треке сохранится (applyUpdateNow сам его
// запишет). Если обновления нет или мы на компьютере — перечитываем треки,
// чтобы кнопка не была «мёртвой», и честно говорим, что версия последняя.
rescanBtn.addEventListener("click", async () => {
  const role = IS_MOBILE && availableRelease ? "update" : "tracks";

  if (role === "update") {
    // Гасим мигание сразу: гость нажал, дальше либо перезагрузка,
    // либо тост о том, что обновление отложено (играет другая вкладка).
    rescanBtn.classList.remove("is-blinking");
    applyUpdateNow();
    return;
  }

  await loadTracksFromServer(true);
  // Если ждали обновления, но нажали на компьютере — объясняем, почему
  // ничего не перезагрузилось, вместо молчания.
  if (availableRelease && !IS_MOBILE) {
    showToast("Обновление применится само на паузе");
  }
});

tracksGrid.addEventListener("click", (e) => {
  const actionEl = e.target.closest("[data-action]");
  if (!actionEl) return;

  const action = actionEl.getAttribute("data-action");
  const id = actionEl.getAttribute("data-id");
  if (!id) return;

  if (action === "like") {
    e.stopPropagation();
    toggleFavorite(id);
  } else if (action === "comments") {
    e.stopPropagation();
    openCommentsModal(id);
  } else if (action === "cover") {
    e.stopPropagation();
    state.coverTargetTrackId = id;
    changeCoverInput.value = "";
    changeCoverInput.click();
  } else if (action === "rename") {
    e.stopPropagation();
    openRenameTrackModal(id);
  } else if (action === "download") {
    e.stopPropagation();
    downloadTrack(id);
  } else if (action === "delete") {
    e.stopPropagation();
    openDeleteTrackModal(id);
  } else if (action === "toggle") {
    toggleTrack(id);
  } else if (action === "move-up") {
    e.stopPropagation();
    shiftTrackOrder(id, -1);
  } else if (action === "move-down") {
    e.stopPropagation();
    shiftTrackOrder(id, 1);
  }
});

// Сдвиг песни на одну позицию и сохранение нового порядка
async function shiftTrackOrder(trackId, delta) {
  const track = state.tracks.find((t) => t.id === trackId);
  if (!track) return;

  const genreList = orderedGenreList(track.genre);
  const from = genreList.findIndex((t) => t.id === trackId);
  if (from === -1) return;

  const moved = moveTrackWithinGenre(trackId, from + delta);
  if (!moved) return;

  renderTracks();
  await saveOrderAndReport(moved, track.genre);
}

// Показываем, где именно сохранился порядок: у всех или только здесь
async function saveOrderAndReport(genreList, genre) {
  tracksGrid.classList.add("is-saving");
  try {
    const result = await persistGenreOrder(genreList, genre);
    if (result.savedEverywhere) {
      showToast("Порядок сохранён — его увидят все");
    } else if (result.reason === "NO_TOKEN") {
      showToast("Порядок сохранён на этом устройстве. Для всех — вставьте токен GitHub в панели владельца");
    } else {
      showToast("Порядок сохранён на этом устройстве — повторите позже, когда GitHub ответит");
    }
  } catch (err) {
    console.error(err);
    showToast("Порядок сохранён на этом устройстве");
  } finally {
    tracksGrid.classList.remove("is-saving");
  }
}

// --- Перетаскивание карточки за ручку ---
// Работает и мышью, и пальцем: держим указатель на ручке, карточка следует
// за ним, при отпускании встаёт на новое место.
let dragState = null;

tracksGrid.addEventListener("pointerdown", (e) => {
  // Перетаскивание — только мышью на компьютере. Пальцем тащить карточку
  // неудобно: список уезжает под рукой, а прокрутка страницы сбивается.
  // На телефоне порядок меняют кнопками «выше/ниже».
  if (e.pointerType && e.pointerType !== "mouse") return;

  const handle = e.target.closest(".track-drag-handle");
  if (!handle) return;
  const card = handle.closest(".track-card");
  if (!card) return;

  e.preventDefault();
  const id = handle.getAttribute("data-id");
  if (!id) return;

  dragState = {
    id,
    pointerId: e.pointerId,
    startY: e.clientY,
    moved: false,
    targetIndex: -1,
    cards: [...tracksGrid.querySelectorAll(".track-card")],
  };
  card.classList.add("is-dragging");
  try {
    handle.setPointerCapture(e.pointerId);
  } catch {
    // старые браузеры — обойдёмся без захвата
  }
});

tracksGrid.addEventListener("pointermove", (e) => {
  if (!dragState || e.pointerId !== dragState.pointerId) return;
  // Небольшой порог: лёгкое дрожание пальца не должно считаться переносом
  if (!dragState.moved && Math.abs(e.clientY - dragState.startY) < 6) return;
  dragState.moved = true;

  const draggedCard = tracksGrid.querySelector(".track-card.is-dragging");
  if (!draggedCard) return;

  // Ищем карточку под указателем и запоминаем, куда встанет
  for (const card of dragState.cards) {
    if (card === draggedCard) continue;
    const rect = card.getBoundingClientRect();
    const inside = e.clientY >= rect.top && e.clientY <= rect.bottom;
    card.classList.toggle("is-drop-target", inside);
    if (inside) {
      const list = dragState.cards;
      dragState.targetIndex = list.indexOf(card);
    }
  }
});

async function finishDrag(e) {
  if (!dragState || (e && e.pointerId !== dragState.pointerId)) return;
  const stateRef = dragState;
  dragState = null;

  const draggedCard = tracksGrid.querySelector(".track-card.is-dragging");
  tracksGrid.querySelectorAll(".track-card.is-drop-target").forEach((c) =>
    c.classList.remove("is-drop-target")
  );
  if (!draggedCard) return;

  // Куда отпустили: если указатель между карточками — берём ближайшую
  let target = stateRef.targetIndex;
  if (target < 0) {
    const cards = [...tracksGrid.querySelectorAll(".track-card")];
    const y = e ? e.clientY : 0;
    let best = null;
    for (const card of cards) {
      if (card === draggedCard) continue;
      const rect = card.getBoundingClientRect();
      const dist = Math.abs(y - (rect.top + rect.height / 2));
      if (!best || dist < best.dist) best = { dist, card };
    }
    if (best) target = cards.indexOf(best.card);
  }

  draggedCard.classList.remove("is-dragging");

  if (!stateRef.moved || target < 0) return;

  const track = state.tracks.find((t) => t.id === stateRef.id);
  if (!track) return;

  // Переводим позицию в списке карточек в индекс внутри жанра:
  // если открыт один жанр — это одно и то же, но так надёжнее
  const cards = [...tracksGrid.querySelectorAll(".track-card")];
  const targetCard = cards[target];
  const targetId = targetCard && targetCard.getAttribute("data-id");
  const genreList = orderedGenreList(track.genre);
  const toIndex = genreList.findIndex((t) => t.id === targetId);
  if (toIndex === -1) return;

  const moved = moveTrackWithinGenre(stateRef.id, toIndex);
  if (!moved) return;

  renderTracks();
  await saveOrderAndReport(moved, track.genre);
}

tracksGrid.addEventListener("pointerup", finishDrag);
tracksGrid.addEventListener("pointercancel", finishDrag);

// Смена обложки любого трека
changeCoverInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  const trackId = state.coverTargetTrackId;
  if (!file || !trackId) return;

  const track = state.tracks.find((t) => t.id === trackId);
  if (!track) return;

  try {
    const dataUrl = await fileToDataUrl(file);
    if (state.serverMode && !track.src.startsWith("blob:")) {
      const res = await fetch("/api/cover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          trackId: track.id,
          coverFilename: file.name,
          coverBase64: dataUrl,
        }),
      });
      if (!res.ok) throw new Error("Не удалось сохранить обложку");
      const json = await res.json();
      track.cover = `${json.cover}?v=${Date.now()}`;
      showToast("Обложка сохранена в папке tracks/");
    } else {
      track.cover = dataUrl;
      showToast("Обложка обновлена");
    }
    updatePlayerUI();
    renderTracks();
  } catch (err) {
    console.error(err);
    showToast("Ошибка при обновлении обложки");
  } finally {
    state.coverTargetTrackId = null;
  }
});

// --- Комментарии к треку ---
function formatCommentDate(ts) {
  if (!ts) return "";
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 60) return "только что";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} мин назад`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} ч назад`;
  return new Date(ts).toLocaleString("ru-RU", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function renderCommentsModal() {
  const trackId = state.activeCommentsTrackId;
  if (!trackId) return;
  const track = state.tracks.find((t) => t.id === trackId);
  if (!track) return;

  const genreInfo = GENRES[track.genre] || { label: track.genre, icon: "♪" };
  commentsModalTitle.textContent = track.title;
  commentsTrackArtist.textContent = `${track.artist} · ${genreInfo.label}`;
  commentsTrackCover.className = `comments-track-cover cover-${track.genre}`;
  commentsTrackCover.innerHTML = track.cover
    ? `<img src="${escapeHtml(track.cover)}" alt="" />`
    : `<span>${genreInfo.icon}</span>`;

  const liked = state.favorites.has(trackId);
  commentsLikeBtn.classList.toggle("liked", liked);
  commentsLikeCount.textContent = String(getLikeCount(trackId));

  const items = getTrackComments(trackId);
  if (items.length === 0) {
    commentsList.innerHTML = `<div class="comments-empty">Пока нет комментариев — станьте первым!</div>`;
    return;
  }

  commentsList.innerHTML = items
    .map((c) => {
      const initial = (c.author || "Г").trim().charAt(0).toUpperCase() || "Г";
      const canDelete = !c.clientId || c.clientId === CLIENT_ID;
      return `
        <div class="comment-item" data-comment-id="${escapeHtml(c.id)}">
          <div class="comment-avatar" aria-hidden="true">${escapeHtml(initial)}</div>
          <div class="comment-body">
            <div class="comment-meta-row">
              <span class="comment-author">${escapeHtml(c.author || "Гость")}</span>
              <div class="comment-right-meta">
                <span class="comment-date">${escapeHtml(formatCommentDate(c.createdAt))}</span>
                ${
                  canDelete
                    ? `<button type="button" class="comment-delete-btn" data-delete-comment="${escapeHtml(c.id)}" title="Удалить комментарий">Удалить</button>`
                    : ""
                }
              </div>
            </div>
            <p class="comment-text">${escapeHtml(c.text)}</p>
          </div>
        </div>
      `;
    })
    .join("");
}

function openCommentsModal(trackId) {
  state.activeCommentsTrackId = trackId;
  const savedName = localStorage.getItem(LS_USERNAME) || "";
  if (savedName && !commentAuthorInput.value.trim()) {
    commentAuthorInput.value = savedName;
  }
  commentTextInput.value = "";
  renderCommentsModal();
  commentsModal.classList.remove("hidden");
  setTimeout(() => {
    (commentAuthorInput.value.trim() ? commentTextInput : commentAuthorInput).focus();
  }, 40);
}

function closeCommentsModal() {
  commentsModal.classList.add("hidden");
  state.activeCommentsTrackId = null;
}

closeCommentsBtn.addEventListener("click", closeCommentsModal);
commentsModal.addEventListener("click", (e) => {
  if (e.target === commentsModal) closeCommentsModal();
});

commentsLikeBtn.addEventListener("click", () => {
  if (state.activeCommentsTrackId) toggleFavorite(state.activeCommentsTrackId);
});

commentsList.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-delete-comment]");
  if (!btn || !state.activeCommentsTrackId) return;
  const commentId = btn.getAttribute("data-delete-comment");
  const trackId = state.activeCommentsTrackId;

  state.commentsMap[trackId] = getTrackComments(trackId).filter((c) => c.id !== commentId);
  saveJSON(LS_COMMENTS_MAP, state.commentsMap);
  renderCommentsModal();
  renderTracks();
  showToast("Комментарий удалён");

  if (state.serverMode) {
    try {
      await fetch("/api/comments/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trackId, commentId, clientId: CLIENT_ID }),
      });
    } catch {
      // ignore
    }
  } else if (getFirebaseBase()) {
    const fbBase = getFirebaseBase();
    const key = encodeFirebaseKey(trackId);
    try {
      await fetch(`${fbBase}/social/comments/${key}/${encodeURIComponent(commentId)}.json`, {
        method: "DELETE",
      });
    } catch {
      // ignore
    }
  }
});

commentForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const trackId = state.activeCommentsTrackId;
  if (!trackId) return;

  const author = commentAuthorInput.value.trim() || "Гость";
  const text = commentTextInput.value.trim();
  if (!text) return;

  try {
    localStorage.setItem(LS_USERNAME, author);
  } catch {
    // ignore
  }

  let newComment = {
    id: `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    author,
    text,
    createdAt: Date.now(),
    clientId: CLIENT_ID,
  };

  commentSubmitBtn.disabled = true;

  if (state.serverMode) {
    try {
      const res = await fetch("/api/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trackId, author, text, clientId: CLIENT_ID }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.comment) newComment = data.comment;
      }
    } catch {
      // Сохраняем локально
    }
  } else if (getFirebaseBase()) {
    const fbBase = getFirebaseBase();
    const key = encodeFirebaseKey(trackId);
    try {
      await fetch(`${fbBase}/social/comments/${key}/${encodeURIComponent(newComment.id)}.json`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newComment),
      });
    } catch {
      // ignore
    }
  }

  const list = getTrackComments(trackId);
  state.commentsMap[trackId] = [newComment, ...list];
  saveJSON(LS_COMMENTS_MAP, state.commentsMap);

  commentTextInput.value = "";
  commentSubmitBtn.disabled = false;
  renderCommentsModal();
  renderTracks();
  showToast("Комментарий добавлен");

  // Подтягиваем свежий список из общей базы, чтобы комментарий точно сохранился
  if (!state.serverMode && getFirebaseBase()) {
    try {
      const data = await fetchFirebaseSocial();
      if (data) applyFirebaseSocial(data, true);
    } catch {
      // локальная копия уже показана
    }
  }
});

// --- Кнопки плеера ---
playerLikeBtn.addEventListener("click", () => {
  if (state.currentTrackId) toggleFavorite(state.currentTrackId);
});

playerCommentBtn.addEventListener("click", () => {
  if (state.currentTrackId) openCommentsModal(state.currentTrackId);
  else showToast("Сначала выберите трек");
});

playPauseBtn.addEventListener("click", () => {
  if (!state.currentTrackId) {
    const list = getFilteredTracks();
    const first = list[0] || state.tracks[0];
    if (first) playTrack(first.id);
    return;
  }
  toggleTrack(state.currentTrackId);
});

prevBtn.addEventListener("click", () => stepTrack(-1));
nextBtn.addEventListener("click", () => stepTrack(1));

shuffleBtn.addEventListener("click", () => {
  state.isShuffle = !state.isShuffle;
  shuffleBtn.classList.toggle("active", state.isShuffle);
});

repeatBtn.addEventListener("click", () => {
  state.isRepeat = !state.isRepeat;
  repeatBtn.classList.toggle("active", state.isRepeat);
});

// Пока звуковой движок не создан, громкость задаёт сам элемент.
// После создания движка уровень полностью переходит к мастер-гейну.
appVolume = Math.max(0, Math.min(1, Number(volumeBar.value) || 1));
audio.volume = appVolume;

audio.addEventListener("loadedmetadata", () => {
  durationTimeEl.textContent = formatTime(audio.duration);
  const track = state.tracks.find((t) => t.id === state.currentTrackId);
  if (track && Number.isFinite(audio.duration)) {
    track.duration = formatTime(audio.duration);
    syncPlayingCardUI();
  }
});

audio.addEventListener("play", () => {
  state.isPlaying = true;
  // Анализатор для цветомузыки подключаем всегда (звук при выключенном EQ не меняется)
  ensureSpectrumAnalyser();
  updatePlayerUI();
  syncPlayingCardUI();
  const track = state.tracks.find((t) => t.id === state.currentTrackId);
  if (track) updateMediaSession(track);
});

audio.addEventListener("pause", () => {
  if (!audio.ended) {
    state.isPlaying = false;
    updatePlayerUI();
    syncPlayingCardUI();
    if ("mediaSession" in navigator) {
      try {
        navigator.mediaSession.playbackState = "paused";
      } catch {
        // ignore
      }
    }
  }
});

audio.addEventListener("timeupdate", () => {
  updateMediaSessionPosition();
  if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
  const percent = (audio.currentTime / audio.duration) * 100;
  progressBar.value = String(percent);
  progressBar.style.background = `linear-gradient(90deg, #7c5cff ${percent}%, rgba(255,255,255,0.14) ${percent}%)`;
  currentTimeEl.textContent = formatTime(audio.currentTime);
});

audio.addEventListener("ended", () => {
  if (audioEngine?.ctx?.state === "suspended") {
    audioEngine.ctx.resume().catch(() => {});
  }
  if (state.isRepeat) {
    audio.currentTime = 0;
    audio.play().catch(() => {});
  } else {
    // Очередь продолжается: помечаем переход, чтобы проверка обновления
    // не перезагрузила страницу, пока следующий файл ещё качается.
    if (getNextTrackInQueue(1)) beginTrackHandoff();
    stepTrack(1);
  }
});

audio.addEventListener("error", () => {
  const track = state.tracks.find((t) => t.id === state.currentTrackId);
  if (track?.fallbackSrc && audio.dataset.fallbackUsed !== "1") {
    audio.dataset.fallbackUsed = "1";
    audio.src = track.fallbackSrc;
    audio.play().catch(() => {});
  }
});

progressBar.addEventListener("input", () => {
  if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
  audio.currentTime = (Number(progressBar.value) / 100) * audio.duration;
});

function syncVolumeIcons() {
  const muted = audio.muted || appVolume === 0;
  muteBtn.querySelector(".icon-vol").classList.toggle("hidden", muted);
  muteBtn.querySelector(".icon-mute").classList.toggle("hidden", !muted);
}

// iOS/iPadOS (все браузеры там на WebKit) не применяют audio.volume:
// свойство принимает значение, но громкость задают только кнопки устройства.
// Поэтому уровень звука ведёт мастер-гейн Web Audio, а audio.volume служит
// резервом для случая, когда Web Audio недоступен.
const IS_IOS =
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function applyMasterVolume(clamped) {
  const engine = audioEngine;
  if (!engine?.masterGain) {
    // Web Audio недоступен — работает обычная громкость элемента
    audio.volume = clamped;
    return;
  }
  // Звук идёт через граф: громкость задаёт только гейн, элемент — на 100%
  audio.volume = 1;
  engine.masterGain.gain.setTargetAtTime(
    audio.muted ? 0 : clamped,
    engine.ctx.currentTime,
    0.02
  );
}

function setAppVolume(val) {
  const clamped = Math.max(0, Math.min(1, Number(val)));
  appVolume = clamped;
  audio.muted = clamped === 0;
  applyMasterVolume(clamped);
  volumeBar.value = String(clamped);
  if (eqVolumeSlider && eqVolumeVal) {
    eqVolumeSlider.value = String(clamped);
    eqVolumeVal.textContent = `${Math.round(clamped * 100)}%`;
  }
  syncVolumeIcons();
}

volumeBar.addEventListener("input", () => setAppVolume(volumeBar.value));

muteBtn.addEventListener("click", () => {
  audio.muted = !audio.muted;
  // Гейн и muted работают на всех платформах — держим их в одном состоянии
  applyMasterVolume(audio.muted ? 0 : appVolume);
  syncVolumeIcons();
  syncEqUI();
});

// --- Модалка настроек звука (Бас-буст, Объёмный звук 3D, Эквалайзер) ---
function openEqModal() {
  syncEqUI();
  // Подсказка про громкость устройства нужна только на iPhone/iPad
  eqIosNote?.classList.toggle("hidden", !IS_IOS);
  eqModal.classList.remove("hidden");
}

function closeEqModal() {
  eqModal.classList.add("hidden");
}

openEqBtn?.addEventListener("click", openEqModal);
closeEqBtn?.addEventListener("click", closeEqModal);
doneEqBtn?.addEventListener("click", closeEqModal);
eqModal?.addEventListener("click", (e) => {
  if (e.target === eqModal) closeEqModal();
});

bassBoostToggle?.addEventListener("click", () => {
  state.eq.bassBoost = !state.eq.bassBoost;
  state.eq.preset = "custom";
  applyEqSettings(true);
  showToast(state.eq.bassBoost ? "Бас-буст включён" : "Бас-буст выключен");
});

surroundToggle?.addEventListener("click", () => {
  state.eq.surround = !state.eq.surround;
  state.eq.preset = "custom";
  applyEqSettings(true);
  showToast(state.eq.surround ? "Объёмный звук 3D включён" : "Объёмный звук 3D выключен");
});

eqPresetsEl?.addEventListener("click", (e) => {
  const btn = e.target.closest(".eq-preset-btn");
  if (!btn) return;
  const key = btn.getAttribute("data-preset");
  const preset = EQ_PRESETS[key];
  if (!preset) return;

  state.eq = { ...preset, preset: key };
  applyEqSettings(key !== "flat");
  showToast(`Режим звука: ${btn.textContent.trim()}`);
});

eqBassSlider?.addEventListener("input", () => {
  state.eq.bass = Number(eqBassSlider.value);
  state.eq.preset = "custom";
  applyEqSettings(true);
});

eqMidSlider?.addEventListener("input", () => {
  state.eq.mid = Number(eqMidSlider.value);
  state.eq.preset = "custom";
  applyEqSettings(true);
});

eqTrebleSlider?.addEventListener("input", () => {
  state.eq.treble = Number(eqTrebleSlider.value);
  state.eq.preset = "custom";
  applyEqSettings(true);
});

eqVolumeSlider?.addEventListener("input", () => setAppVolume(eqVolumeSlider.value));

resetEqBtn?.addEventListener("click", () => {
  state.eq = { ...EQ_PRESETS.flat, preset: "flat" };
  setAppVolume(1);
  applyEqSettings(false);
  showToast("Настройки звука сброшены");
});

// Новый гость слышит ровный «Оригинал» — без автоподкраски баса
if (applyDefaultEqForNewcomer()) {
  showToast("Звук — «Оригинальный». Прибавить баса можно в настройках звука");
}

syncEqUI();

// Горячие клавиши
document.addEventListener("keydown", (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

  if (e.code === "Space") {
    e.preventDefault();
    playPauseBtn.click();
  } else if (e.code === "ArrowRight" && Number.isFinite(audio.duration)) {
    audio.currentTime = Math.min(audio.duration, audio.currentTime + 5);
  } else if (e.code === "ArrowLeft" && Number.isFinite(audio.duration)) {
    audio.currentTime = Math.max(0, audio.currentTime - 5);
  }
});

// --- Модальное окно загрузки трека и обложки ---
function syncGithubUploadLink() {
  if (!githubUploadLink) return;
  const genre = uploadGenre.value || "chanson";
  githubUploadLink.href = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/upload/${GITHUB_BRANCH}/music_website/tracks/${genre}`;
  const label = GENRES[genre]?.label || genre;
  githubUploadLink.textContent = `Загрузить в «${label}» для всех друзей`;
}

function openUploadModal() {
  uploadModal.classList.remove("hidden");
  // В списке жанров ящика загрузки есть все разделы, включая гостевой
  if (GENRES[state.genre]) {
    uploadGenre.value = state.genre;
  }
  syncGithubUploadLink();
  if (publicUploadNotice) {
    publicUploadNotice.classList.toggle("hidden", state.serverMode);
  }
}

uploadGenre.addEventListener("change", syncGithubUploadLink);

function clearCoverSelection() {
  state.selectedCoverFile = null;
  coverInput.value = "";
  coverPreviewRow.classList.add("hidden");
  coverPreviewImg.removeAttribute("src");
}

function closeUploadModal() {
  uploadModal.classList.add("hidden");
  state.selectedFiles = [];
  fileInput.value = "";
  uploadTitle.value = "";
  uploadArtist.value = "";
  clearCoverSelection();
  dropzoneText.innerHTML = 'Перетащите аудиофайлы сюда или <span>выберите на устройстве</span>';
  submitUploadBtn.disabled = true;
  submitUploadBtn.textContent = "Загрузить";
}

function handleSelectedFiles(fileList) {
  const files = Array.from(fileList).filter(
    (f) => f.type.startsWith("audio/") || /\.(mp3|wav|ogg|flac|m4a|aac|opus)$/i.test(f.name)
  );
  if (files.length === 0) return;

  state.selectedFiles = files;
  dropzoneText.innerHTML =
    files.length === 1
      ? `Выбран файл: <strong>${escapeHtml(files[0].name)}</strong>`
      : `Выбрано файлов: <strong>${files.length}</strong>`;
  if (files.length === 1 && !uploadTitle.value.trim()) {
    uploadTitle.value = cleanFileTitle(files[0].name);
  }
  submitUploadBtn.disabled = false;
}

openUploadBtn.addEventListener("click", openUploadModal);
closeUploadBtn.addEventListener("click", closeUploadModal);
cancelUploadBtn.addEventListener("click", closeUploadModal);
uploadModal.addEventListener("click", (e) => {
  if (e.target === uploadModal) closeUploadModal();
});

fileInput.addEventListener("change", (e) => handleSelectedFiles(e.target.files));

dropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropzone.classList.add("drag-over");
});

dropzone.addEventListener("dragleave", () => dropzone.classList.remove("drag-over"));

dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropzone.classList.remove("drag-over");
  handleSelectedFiles(e.dataTransfer.files);
});

coverInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) {
    clearCoverSelection();
    return;
  }
  state.selectedCoverFile = file;
  coverPreviewImg.src = await fileToDataUrl(file);
  coverPreviewName.textContent = file.name;
  coverPreviewRow.classList.remove("hidden");
});

clearCoverBtn.addEventListener("click", clearCoverSelection);

uploadForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (state.selectedFiles.length === 0) return;

  const genre = uploadGenre.value;
  const customArtist = uploadArtist.value.trim();
  const customTitle = state.selectedFiles.length === 1 ? uploadTitle.value.trim() : "";

  submitUploadBtn.disabled = true;
  submitUploadBtn.textContent = "Загрузка...";

  let coverDataUrl = null;
  let coverFilename = null;
  if (state.selectedCoverFile) {
    coverDataUrl = await fileToDataUrl(state.selectedCoverFile);
    coverFilename = state.selectedCoverFile.name;
  }

  let firstAddedId = null;

  try {
    if (state.serverMode) {
      for (const file of state.selectedFiles) {
        const audioBase64 = await fileToDataUrl(file);
        const res = await fetch("/api/upload", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            genre,
            title: customTitle || cleanFileTitle(file.name),
            artist: customArtist,
            filename: file.name,
            audioBase64,
            coverFilename,
            coverBase64: coverDataUrl,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Ошибка загрузки");
        if (!firstAddedId && data.track) firstAddedId = data.track.id;
      }
      await loadTracksFromServer(false);
      showToast(`Сохранено в tracks/${genre}/`);
    } else {
      state.selectedFiles.forEach((file, idx) => {
        const id = `local-${Date.now()}-${idx}`;
        if (!firstAddedId) firstAddedId = id;
        const objectUrl = URL.createObjectURL(file);
        const track = {
          id,
          title: customTitle || cleanFileTitle(file.name) || file.name,
          artist: customArtist || "Локальный трек",
          genre,
          src: objectUrl,
          cover: coverDataUrl,
          duration: "--:--",
        };
        state.tracks.unshift(track);
        const probe = new Audio(objectUrl);
        probe.addEventListener("loadedmetadata", () => {
          track.duration = formatTime(probe.duration);
          renderTracks();
        });
      });
      renderAll();
      showToast("Трек добавлен в плеер");
    }

    closeUploadModal();
    if (firstAddedId) playTrack(firstAddedId);
  } catch (err) {
    console.error(err);
    showToast(err.message || "Не удалось загрузить файл");
    submitUploadBtn.disabled = false;
    submitUploadBtn.textContent = "Загрузить";
  }
});

// Живой падающий снег поверх чёрно-белого фона (без тумана)
function initSnowfall() {
  const canvas = document.getElementById("snowCanvas");
  if (!canvas) return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  let width = 0;
  let height = 0;
  let flakes = [];
  let windTime = 0;

  function resize() {
    // На телефонах снег рисуем в пониженном разрешении и меньшим числом частиц —
    // полноэкранный канвас самый прожорливый по пикселям
    const snowDprCap = vizQuality >= 2 ? 2 : vizQuality === 1 ? 1.25 : 1;
    const dpr = Math.min(window.devicePixelRatio || 1, snowDprCap);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const narrow = width < 700;
    const targetCount =
      vizQuality >= 2 ? (narrow ? 52 : 95) : vizQuality === 1 ? (narrow ? 32 : 60) : narrow ? 18 : 34;
    while (flakes.length < targetCount) flakes.push(spawnFlake(true));
    if (flakes.length > targetCount) flakes.length = targetCount;
  }

  function spawnFlake(randomY = false) {
    // 3 слоя глубины: дальний мелкий, средний, ближний крупный
    const depth = Math.random();
    const isCrystal = depth > 0.84;
    const radius = isCrystal
      ? 3.2 + Math.random() * 2.4
      : 1.0 + depth * 2.4;

    return {
      x: Math.random() * (width || window.innerWidth),
      y: randomY ? Math.random() * (height || window.innerHeight) : -14 - Math.random() * 24,
      r: radius,
      vy: 0.45 + depth * 1.35,
      swayAmp: 0.25 + depth * 0.75,
      swayFreq: 0.008 + Math.random() * 0.016,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.35 + depth * 0.55,
      crystal: isCrystal,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.018,
    };
  }

  function drawCrystal(x, y, r, angle, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
    ctx.lineWidth = 1;
    ctx.lineCap = "round";

    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(-r, 0);
      ctx.lineTo(r, 0);
      ctx.stroke();

      // Маленькие веточки на концах лучей
      const b = r * 0.58;
      const tip = r * 0.3;
      ctx.beginPath();
      ctx.moveTo(b, 0);
      ctx.lineTo(b + tip * 0.7, -tip * 0.7);
      ctx.moveTo(b, 0);
      ctx.lineTo(b + tip * 0.7, tip * 0.7);
      ctx.moveTo(-b, 0);
      ctx.lineTo(-b - tip * 0.7, -tip * 0.7);
      ctx.moveTo(-b, 0);
      ctx.lineTo(-b - tip * 0.7, tip * 0.7);
      ctx.stroke();

      ctx.rotate(Math.PI / 3);
    }
    ctx.restore();
  }

  resize();
  window.addEventListener("resize", resize);

  let lastFrame = 0;
  function tick(now) {
    requestAnimationFrame(tick);
    if (document.hidden) return;
    const minInterval = width < 700 ? 32 : 22;
    if (now - lastFrame < minInterval) return;
    const dt = Math.min(2.2, (now - lastFrame) / 16.67 || 1);
    lastFrame = now;

    ctx.clearRect(0, 0, width, height);
    windTime += 0.004 * dt;
    const breeze = Math.sin(windTime) * 0.35;
    const speedBoost = (state.isPlaying ? 1.15 : 1) * dt;

    for (const f of flakes) {
      f.phase += f.swayFreq * speedBoost;
      f.y += f.vy * speedBoost;
      f.x += (breeze + Math.sin(f.phase) * f.swayAmp) * speedBoost;
      if (f.crystal) f.angle += f.spin * dt;

      if (f.y > height + 16) {
        Object.assign(f, spawnFlake(false));
      } else if (f.x < -16) {
        f.x = width + 14;
      } else if (f.x > width + 16) {
        f.x = -14;
      }

      if (f.crystal) {
        drawCrystal(f.x, f.y, f.r, f.angle, f.alpha);
      } else {
        ctx.fillStyle = `rgba(255, 255, 255, ${f.alpha})`;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  requestAnimationFrame(tick);
}


// ============================================================================
// Логотип: отряхивается и брызгает искрами по нажатию
// Зачем: эмблема в шапке — самое заметное место, и по ней интуитивно хочется
// кликнуть. В ответ она отряхивается, как мокрая собака: несколько быстрых
// затухающих качков, и с её кромок срываются искры в палитре самой эмблемы
// (жёлтый, лайм, фиолетовый).
//
// Почему это читается как «стряхнула с себя воду»: искра отрывается от кромки
// и летит туда, куда в этот момент движется сама кромка. Скорость точки на
// вращающемся теле — это v = ω × r, то есть строго по касательной. Поэтому
// плашка качнулась вправо — с левого края брызнуло вверх, с правого вниз,
// и наоборот. Ровно так летят капли с мокрой собаки.
//
// Технически: угол плашки и скорость искр считаются одной и той же формулой
// (затухающая синусоида), поэтому картинка и брызги не могут разъехаться.
// Холст на всё окно живёт только на время эффекта и потом удаляется.
// ============================================================================

const LOGO_SHAKE_MS = 780;                         // сколько длится отряхивание
const LOGO_SHAKE_AMPLITUDE = (30 * Math.PI) / 180; // первый размах, радианы
const LOGO_SHAKE_HZ = 5.4;                         // качков в секунду
const LOGO_SHAKE_TAU = 0.23;                       // с: за сколько качки затухают

let logoSparkLayer = null; // холст с искрами, пока идёт эффект

const LOGO_SPARK_COLORS = [
  { r: 255, g: 235, b: 59 },  // жёлтый волны
  { r: 234, g: 255, b: 106 }, // лайм
  { r: 168, g: 85, b: 247 },  // фиолет нейросети
  { r: 196, g: 181, b: 253 }, // светлый фиолет
  { r: 255, g: 255, b: 255 }, // белые блики
];

function prefersReducedMotion() {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

// Часы эффекта. requestAnimationFrame и performance.now() идут от одного
// счётчика, поэтому время начала отряхивания можно сравнивать с меткой кадра
function logoNow() {
  try {
    return performance.now();
  } catch {
    return Date.now();
  }
}

// Угол и угловая скорость плашки через t секунд после начала отряхивания.
// Одна формула на двоих: по углу поворачивается картинка, по угловой скорости
// считается, с какой силой и в какую сторону срываются искры
function logoShakeAt(t) {
  const w = 2 * Math.PI * LOGO_SHAKE_HZ;
  const decay = Math.exp(-t / LOGO_SHAKE_TAU);
  const phase = w * t;
  const angle = LOGO_SHAKE_AMPLITUDE * Math.sin(phase) * decay;
  const omega = LOGO_SHAKE_AMPLITUDE * decay * (w * Math.cos(phase) - Math.sin(phase) / LOGO_SHAKE_TAU);
  return { angle, omega };
}

// Закрываем слой: возвращаем плашку в исходное положение, гасим анимацию,
// снимаем холст и освобождаем память
function disposeLogoSparkLayer(layer) {
  if (!layer) return;
  if (layer.frame) cancelAnimationFrame(layer.frame);
  if (layer.puffTimer) clearTimeout(layer.puffTimer);
  if (layer.shake) {
    // Иначе плашка застынет под углом, если эффект прервать на середине
    layer.shake.el.style.transform = "";
    layer.shake.el.classList.remove("is-shaking");
    layer.shake = null;
  }
  layer.canvas.remove();
  layer.flakes.length = 0;
  if (logoSparkLayer === layer) logoSparkLayer = null;
}

// Сколько искр выпустить в секунду на пике качка: на слабых устройствах и при
// «уменьшить движение» эффект должен быть дешевле, но всё равно заметным
function logoSparkBudget() {
  if (prefersReducedMotion()) return 12;
  if (vizQuality <= 0) return 22;
  if (vizQuality === 1) return 36;
  return 52;
}

// Искра родилась на кромке плашки в точке (x, y) с вектором скорости (vx, vy).
// rx, ry — где именно на плашке она оторвалась, относительно центра
function makeLogoSpark(color, x, y, vx, vy, rx, ry) {
  return {
    x,
    y,
    vx,
    vy,
    rx,
    ry,
    // life — сколько секунд искра живёт; размер и яркость убывают вместе с ним
    life: 0.22 + Math.random() * 0.3,
    age: 0,
    size: 1.0 + Math.random() * 1.6,
    color,
    // Часть искр — «звёздочки» с крестиком, остальные — круглые капли
    starred: Math.random() < 0.16,
    spin: Math.random() * Math.PI,
  };
}

function startLogoSparkLayer() {
  const canvas = document.createElement("canvas");
  canvas.className = "logo-sparks";
  canvas.setAttribute("aria-hidden", "true");
  // Гарантия на уровне элемента, а не только CSS: холст не должен ловить
  // клики, даже если стили почему-то не загрузились
  canvas.style.pointerEvents = "none";
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  // Холст начинаем от верхней кромки экрана: если страница прокручена,
  // искры всё равно полетят от логотипа, а не повиснут под шапкой
  const top = Math.max(0, Math.round(window.scrollY));
  const layer = {
    canvas,
    ctx,
    dpr: Math.min(window.devicePixelRatio || 1, 2),
    top,
    flakes: [],
    frame: 0,
    last: 0,
    glow: 0,   // свечение самой плашки, гаснет вместе с последними искрами
    shake: null,
  };

  ctx.setTransform(layer.dpr, 0, 0, layer.dpr, 0, 0);
  canvas.width = Math.max(1, Math.floor(window.innerWidth * layer.dpr));
  canvas.height = Math.max(1, Math.floor(window.innerHeight * layer.dpr));
  canvas.style.width = `${window.innerWidth}px`;
  canvas.style.height = `${window.innerHeight}px`;
  canvas.style.top = `${top}px`;
  document.body.appendChild(canvas);

  return layer;
}

// Брызги: за кадр отрываем столько искр, сколько «набралось» по текущей
// угловой скорости. Накопитель нужен, чтобы на 120-герцовом экране поток был
// тем же, что на 60-герцовом
function emitShakeSparks(layer, shake, omega, dt) {
  const speed = Math.abs(omega);
  // Плашка почти остановилась — брызгать уже нечем
  if (speed < 0.9) return;

  const power = Math.min(1, speed / shake.peak);
  shake.budget += shake.rate * Math.pow(power, 1.35) * dt;
  const count = Math.min(10, Math.floor(shake.budget));
  if (count <= 0) return;
  shake.budget -= count;

  const { hw, hh, origin } = shake;
  for (let i = 0; i < count; i++) {
    // Точка отрыва — где-то на кромке плашки, включая углы: с углов капли
    // летят быстрее всего, там радиус больше
    const side = Math.floor(Math.random() * 4);
    const along = Math.random() * 2 - 1;
    let dx;
    let dy;
    if (side === 0) {
      dx = -hw;
      dy = along * hh;
    } else if (side === 1) {
      dx = hw;
      dy = along * hh;
    } else if (side === 2) {
      dx = along * hw;
      dy = -hh;
    } else {
      dx = along * hw;
      dy = hh;
    }

    // Плашка повёрнута на angle — значит и точка на ней повёрнута вместе с ней.
    // Без этого искры вылетали бы из углов, которых на наклонённой плашке нет
    const cos = Math.cos(shake.angle);
    const sin = Math.sin(shake.angle);
    const rx = dx * cos - dy * sin;
    const ry = dx * sin + dy * cos;
    dx = rx;
    dy = ry;

    // v = ω × r: скорость точки вращающегося тела, направлена по касательной —
    // то есть туда, куда в этот момент идёт кромка
    let vx = -omega * dy;
    let vy = omega * dx;

    // Чуть наружу: настоящие капли отрываются не строго по касательной,
    // иначе брызги липли бы к плашке и летели вдоль неё
    const radius = Math.hypot(dx, dy) || 1;
    const outward = Math.hypot(vx, vy) * 0.5;
    vx += (dx / radius) * outward;
    vy += (dy / radius) * outward;

    // Капля срывается со скоростью самой кромки; небольшой разброс оставляем,
    // чтобы сноп не выглядел механическим. Коэффициент держим около единицы:
    // если сделать искру медленной, она не оторвётся, а сразу просядет вниз
    // под гравитацией и полетит вдоль плашки вместо того, чтобы брызнуть
    const jitter = 1.15 + Math.random() * 0.45;
    vx *= jitter;
    vy *= jitter;

    const color = LOGO_SPARK_COLORS[Math.floor(Math.random() * LOGO_SPARK_COLORS.length)];
    layer.flakes.push(
      makeLogoSpark(color, origin.x + dx, origin.y + dy, vx, vy, dx, dy)
    );
  }
}

function runLogoSparkFrame(layer, timestamp) {
  if (logoSparkLayer !== layer) return;
  const { ctx, dpr } = layer;
  if (!layer.last) layer.last = timestamp;
  // Ограничиваем шаг, чтобы после сворачивания вкладки искры не «телепортировались»
  const dt = Math.min((timestamp - layer.last) / 1000, 0.05);
  layer.last = timestamp;

  const width = layer.canvas.width / dpr;
  const height = layer.canvas.height / dpr;
  ctx.clearRect(0, 0, width, height);

  // --- Отряхивание ---------------------------------------------------------
  const shake = layer.shake;
  if (shake) {
    const t = (timestamp - shake.startedAt) / 1000;
    if (t < LOGO_SHAKE_MS / 1000) {
      const { angle, omega } = logoShakeAt(t);
      shake.el.style.transform = `rotate(${((angle * 180) / Math.PI).toFixed(2)}deg)`;
      shake.angle = angle;
      emitShakeSparks(layer, shake, omega, dt);
      // Чем резче качок, тем ярче светится плашка
      const power = Math.min(1, Math.abs(omega) / shake.peak);
      layer.glow = Math.max(layer.glow, 0.25 + 0.75 * power);
    } else {
      // Отряхивание закончилось: возвращаем плашку ровно в исходное положение
      shake.el.style.transform = "";
      shake.el.classList.remove("is-shaking");
      layer.shake = null;
    }
  }

  // Свечение вокруг плашки
  if (layer.glow > 0) {
    if (!layer.shake) layer.glow = Math.max(0, layer.glow - dt * 2.4);
    const gx = shake ? shake.origin.x : layer.glowX || 0;
    const gy = shake ? shake.origin.y : layer.glowY || 0;
    if (layer.shake) {
      layer.glowX = gx;
      layer.glowY = gy;
    }
    const radius = 46 + (1 - layer.glow) * 26;
    const gradient = ctx.createRadialGradient(gx, gy, 0, gx, gy, radius);
    gradient.addColorStop(0, `rgba(255, 248, 190, ${0.34 * layer.glow})`);
    gradient.addColorStop(0.45, `rgba(196, 181, 253, ${0.2 * layer.glow})`);
    gradient.addColorStop(1, "rgba(124, 92, 255, 0)");
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(gx, gy, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  // --- Искры ---------------------------------------------------------------
  // Гравитация тянет вниз, трение тормозит, жизнь тает. Трение считаем через
  // dt, иначе на 120 Гц искры тормозили бы вдвое быстрее, чем на 60
  const gravity = 460;
  const drag = Math.pow(0.968, dt * 60);
  for (let i = layer.flakes.length - 1; i >= 0; i--) {
    const f = layer.flakes[i];
    f.age += dt;
    if (f.age >= f.life) {
      layer.flakes.splice(i, 1);
      continue;
    }
    f.vy += gravity * dt;
    f.vx *= drag;
    f.vy *= drag;
    f.x += f.vx * dt;
    f.y += f.vy * dt;

    const left = 1 - f.age / f.life;
    const alpha = Math.max(0, left * left);
    const size = Math.max(0.35, f.size * (0.45 + left * 0.8));
    const { r, g, b } = f.color;

    // Мягкий ореол — искра светится, а не выглядит точкой
    const halo = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, size * 2.5);
    halo.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${0.22 * alpha})`);
    halo.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(f.x, f.y, size * 2.5, 0, Math.PI * 2);
    ctx.fill();

    // Ядро искры
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha})`;
    ctx.beginPath();
    ctx.arc(f.x, f.y, size, 0, Math.PI * 2);
    ctx.fill();

    // Звёздочка: короткие лучики крестом
    if (f.starred) {
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(f.spin + f.age * 2.4);
      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha * 0.85})`;
      ctx.lineWidth = Math.max(0.4, size * 0.42);
      ctx.beginPath();
      ctx.moveTo(-size * 3.1, 0);
      ctx.lineTo(size * 3.1, 0);
      ctx.moveTo(0, -size * 3.1);
      ctx.lineTo(0, size * 3.1);
      ctx.stroke();
      ctx.restore();
    }

    // Догоняющий шлейф — капля «летит», а не висит
    if (size > 0.85 && f.age < f.life * 0.55) {
      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha * 0.34})`;
      ctx.lineWidth = size * 0.6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(f.x, f.y);
      ctx.lineTo(f.x - f.vx * 0.03, f.y - f.vy * 0.03);
      ctx.stroke();
    }
  }

  // Эффект закончен, когда плашка встала и догорели последние искры
  if (!layer.shake && layer.flakes.length === 0 && layer.glow <= 0) {
    disposeLogoSparkLayer(layer);
    return;
  }
  layer.frame = requestAnimationFrame((t) => runLogoSparkFrame(layer, t));
}

// Подготовка слоя: пересчёт позиции логотипа, общий для отряхивания и вспышки
function prepareLogoLayer(logoEl, rect) {
  if (!logoEl.isConnected) return null;

  // Плашка ещё не разложена (скрыта, display:none, шрифты не догрузились):
  // rect нулевой, и брызги полетели бы из левого верхнего угла экрана.
  // Лучше тихо ничего не делать, чем показать эффект не там
  if (!rect || rect.width < 4 || rect.height < 4) return null;

  const viewportTop = window.scrollY || 0;
  const centerY = rect.top + rect.height / 2;
  // Плашка уехала за экран (страница прокручена вниз) — холст не нужен
  if (centerY < -30 || centerY > (window.innerHeight || 0) + 30) {
    disposeLogoSparkLayer(logoSparkLayer);
    return null;
  }

  // Переиспользуем слой, если предыдущий ещё жив — повторный клик не плодит
  // холсты, а просто добавляет искр
  let layer = logoSparkLayer;
  if (!layer) {
    layer = startLogoSparkLayer();
    if (!layer) return null;
    logoSparkLayer = layer;
  }

  // Пересчитываем от текущей прокрутки: слой мог остаться от прошлого клика,
  // а страницу между нажатиями успели прокрутить
  layer.top = Math.max(0, Math.round(viewportTop));
  layer.canvas.style.top = `${layer.top}px`;
  return layer;
}

// «Уменьшить движение»: плашка не трясётся, но искры всё равно вылетают —
// ровным снопом во все стороны, чтобы нажатие не осталось без ответа
function puffLogo(logoEl, rect) {
  const layer = prepareLogoLayer(logoEl, rect);
  if (!layer) return;

  // Вспышка плашки: в CSS для is-shaking при «уменьшить движение» остаётся
  // только logoPressGlow, без качков
  logoEl.classList.add("is-shaking");
  clearTimeout(layer.puffTimer);
  layer.puffTimer = window.setTimeout(() => {
    logoEl.classList.remove("is-shaking");
  }, 520);

  const origin = {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2 - layer.top,
  };
  layer.glowX = origin.x;
  layer.glowY = origin.y;
  layer.glow = 0.85;

  const count = logoSparkBudget();
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
    const force = 90 + Math.random() * 130;
    const color = LOGO_SPARK_COLORS[Math.floor(Math.random() * LOGO_SPARK_COLORS.length)];
    layer.flakes.push(
      makeLogoSpark(
        color,
        origin.x,
        origin.y,
        Math.cos(angle) * force,
        Math.sin(angle) * force,
        0,
        0
      )
    );
  }

  if (layer.frame) cancelAnimationFrame(layer.frame);
  layer.last = 0;
  layer.frame = requestAnimationFrame((t) => runLogoSparkFrame(layer, t));
}

// Основной вход: нажали на логотип
function shakeLogo(logoEl) {
  const rect = logoEl.getBoundingClientRect();

  if (prefersReducedMotion()) {
    puffLogo(logoEl, rect);
    return;
  }

  const layer = prepareLogoLayer(logoEl, rect);
  if (!layer) return;

  const origin = {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2 - layer.top,
  };

  // Повторное нажатие запускает отряхивание заново, не дожидаясь конца:
  // плашка «передумывает» и начинает новый качок с полной амплитуды
  layer.shake = {
    el: logoEl,
    startedAt: logoNow(),
    origin,
    hw: rect.width / 2,
    hh: rect.height / 2,
    peak: Math.abs(logoShakeAt(0).omega),
    rate: logoSparkBudget() * 22,
    budget: 0,
    angle: 0, // текущий угол плашки — точка отрыва лежит на повёрнутой кромке
  };
  logoEl.classList.add("is-shaking");

  // Всегда ставим свежий кадр: старый отменяем. Так повторный клик не может
  // оставить слой без анимации, если предыдущий кадр не выполнился
  if (layer.frame) cancelAnimationFrame(layer.frame);
  layer.last = 0;
  layer.frame = requestAnimationFrame((t) => runLogoSparkFrame(layer, t));
}

function initLogoBurst() {
  const logoEl = document.getElementById("brandLogo");
  if (!logoEl) return;

  logoEl.addEventListener("click", () => shakeLogo(logoEl));

  // Холст разложен по размеру окна: поменяли размер — закрываем слой, чтобы
  // искры не поехали по неправильным координатам
  window.addEventListener("resize", () => {
    if (logoSparkLayer) disposeLogoSparkLayer(logoSparkLayer);
  });
}

// ============================================================================
// Установка как приложение и обновление установленной версии
// Зачем: на iPhone установленное приложение открывает сохранённую копию
// страницы и само не подтягивает новый код. Service worker даёт контроль
// над кэшем: оболочка кэшируется, а новая версия ставится при запуске.
// ============================================================================

// Установлено ли приложение (ярлык на домашнем экране)
const IS_STANDALONE = () => {
  try {
    return (
      window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches ||
      window.navigator.standalone === true
    );
  } catch {
    return false;
  }
};

// --- Отложенное обновление: не рвём музыку тем, кто слушает прямо сейчас ---
//
// Как было: новый service worker вызывал skipWaiting() сразу после установки,
// у открытых страниц менялся контроллер, и обработчик controllerchange делал
// location.reload(). У гостя посреди песни всё обрывалось.
//
// Как стало: новая версия спокойно ждёт в состоянии «waiting». Страница
// переключается на неё только в безопасный момент:
//   • музыка не играет (пауза, конец трека, трек не выбран);
//   • страница не активна (гость свернул приложение);
//   • гость сам нажал «Обновить».
// Перед перезагрузкой сохраняем открытый жанр и текущий трек, чтобы ничего
// не потерялось.

const LS_UPDATE_RESTORE = "soundwave_update_restore_v1";

let swRegistration = null;
let updateReloading = false;

// --- Ручной выпуск обновлений (release.json) ---
// Гости видят ту версию, номер которой стоит в release.json. Пока владелец
// его не поднял, залитый код лежит на сайте, но никому не показывается.
let currentRelease = null;      // версия, которую гость видит сейчас
let availableRelease = null;    // скачана и ждёт выпуска
let lastCheckedRelease = null;  // что видели на сайте при последней проверке

// Можно ли прямо сейчас незаметно перезагрузить приложение
function canApplyUpdateSilently() {
  const playing = Boolean(state.isPlaying) && !audio.paused && !audio.ended;
  if (playing) return false;

  // Трек только что доиграл, а очередь продолжается — перезагружаться нельзя.
  //
  // Между событием «ended» и реальным стартом следующей песни есть окно:
  // play() асинхронный, файл качается из сети. В этот момент audio.paused
  // уже true, а isPlaying ещё true, поэтому простая проверка «играет ли
  // звук» говорит «можно обновляться». Перезагрузка вклинивается в запуск:
  // следующая песня не звучит, а после восстановления включается пауза.
  if (isTrackHandoff()) return false;
  if (audio.ended && !state.isRepeat && getNextTrackInQueue(1)) return false;

  return true;
}

// Плашка «вышло обновление». Держим её на экране, пока версию не применят:
// раньше это был тост на 2.6 секунды, его почти никто не успевал заметить,
// и гость не понимал, почему обновиться «само» не получается.
let updateNoticeEl = null;

// Мягкий двойной сигнал «динь-динь» — как уведомление в мессенджере.
// Синтез на лету: файл не нужен, весит ноль байт. Два тона вверх
// (880 → 1175 Гц), у каждого плавные вход и выход, чтобы не было щелчков.
// Громкость ниже музыки: сигнал на уровне песни звучит резко и пугает.
let updateChimePlayed = false;
let chimeCtx = null;

function playUpdateChime() {
  if (updateChimePlayed) return;
  updateChimePlayed = true;

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;

  try {
    // Отдельный контекст: основной движок создаётся лениво и при
    // выключенном эквалайзере его может не быть вовсе
    if (!chimeCtx) chimeCtx = new AudioCtx();
    const ctx = chimeCtx;
    if (ctx.state === "suspended") ctx.resume().catch(() => {});

    // Не громче четверти уровня приложения: гость слушает музыку,
    // а не ждёт громкого уведомления
    const peak = Math.max(0.06, Math.min(0.35, appVolume * 0.35));
    const now = ctx.currentTime + 0.02;

    const tones = [
      { freq: 880, start: 0, dur: 0.13 },
      { freq: 1175, start: 0.22, dur: 0.16 },
    ];

    tones.forEach(({ freq, start, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;

      const t0 = now + start;
      const t1 = t0 + dur;
      // Плавное нарастание и затухание — без резких краёв
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.015);
      gain.gain.setValueAtTime(peak, t1 - 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0001, t1);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t1 + 0.02);
    });
  } catch {
    // Звук не сыграет — совсем не страшно, баннер всё равно покажем
  }
}

// Сигнал должен сработать один раз за сессию и только когда гость
// может его услышать: на скрытой вкладке страница заморожена, звук
// всё равно не выйдет. Ждём, пока экран включат.
function chimeWhenVisible() {
  if (updateChimePlayed) return;
  if (document.hidden) return;
  // Звук и баннер — неразрывная пара. Сигнал без баннера только путает:
  // гость слышит «динь-динь», ищет глазами, что случилось, и ничего
  // не находит. Раньше вызывалось безусловно при включении экрана.
  if (!updateNoticeEl) return;
  if (!availableRelease) return;
  playUpdateChime();
}

function showUpdateNotice() {
  if (updateNoticeEl) return;
  const el = document.createElement("div");
  el.className = "update-notice";
  el.innerHTML =
    '<div class="update-notice-body">' +
      '<strong class="update-notice-title">Обновите, пожалуйста, приложение</strong>' +
      '<span class="update-notice-text">Чтобы получить новую НейроДозу для зарядки музыкой</span>' +
    '</div>' +
    '<button type="button" class="update-notice-btn">Обновить</button>';
  el.querySelector(".update-notice-btn").addEventListener("click", () => {
    // Гость сам попросил — применяем сразу, сохранив место в треке
    applyUpdateNow();
  });
  document.body.appendChild(el);
  updateNoticeEl = el;
  chimeWhenVisible();
}

function hideUpdateNotice() {
  if (!updateNoticeEl) return;
  updateNoticeEl.remove();
  updateNoticeEl = null;
}

function setUpdateToastApplied() {
  // Показываем, что работа началась, и убираем плашку — перезагрузка следом
  hideUpdateNotice();
  showToast("Обновляем приложение…");
}

// Кнопка «Обновить» в шапке: видна только когда новая версия уже ждёт.
// Гость может применить обновление сам, не дожидаясь паузы.
// Кнопка в шапке (#rescanBtn) делает две вещи в зависимости от ситуации.
//
// На телефоне, когда выпуск уже скачан, — обновляет приложение: экран
// маленький, плашку внизу гость может не заметить, а тут кнопка на виду
// и мигает, пока не нажмут.
// В остальных случаях — перечитывает список треков, как раньше.
//
// Подпись меняем только тогда, когда роль действительно сменилась: иначе
// на каждом emitUpdateUi (а он зовётся часто) дёргали бы DOM зря.
let rescanBtnRole = null;

// Две иконки: круговая стрелка для «обновить треки» и стрелка вниз в лоток
// для «обновить приложение». Формы разные не для красоты: гость должен
// с одного взгляда понимать, что кнопка сейчас делает.
const ICON_RESCAN =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M21 12a9 9 0 1 1-2.64-6.36" />' +
  '<polyline points="21 3 21 9 15 9" />' +
  "</svg>";

const ICON_UPDATE_APP =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M12 3v11" />' +
  '<polyline points="7.5 9.5 12 14 16.5 9.5" />' +
  '<path d="M4.5 18.5h15" />' +
  "</svg>";

function syncRescanBtn() {
  if (!rescanBtn) return;
  const role = IS_MOBILE && availableRelease ? "update" : "tracks";

  // Мигание: включаем, пока выпуск ждёт нажатия. На компьютере не мигаем —
  // там своя логика, и лишнее движение в шапке раздражает.
  const shouldBlink = role === "update";
  rescanBtn.classList.toggle("is-blinking", shouldBlink);

  if (role === rescanBtnRole) return;
  rescanBtnRole = role;

  if (role === "update") {
    rescanBtn.title = "Обновить приложение";
    rescanBtn.setAttribute("aria-label", "Обновить приложение");
    rescanBtn.innerHTML = ICON_UPDATE_APP;
  } else {
    rescanBtn.title = "Обновить список треков";
    rescanBtn.setAttribute("aria-label", "Обновить список треков");
    rescanBtn.innerHTML = ICON_RESCAN;
  }
}

function emitUpdateUi() {
  // Кнопку в шапке не прячем и не создаём заново — у неё теперь другая
  // роль: на телефоне она обновляет приложение, когда выпуск скачан.
  // Достаточно перечитать подпись и включить/выключить мигание.
  syncRescanBtn();

  // Плашка висит, пока версия ждёт — независимо от того, играет музыка
  // или стоит на паузе. Раньше она показывалась только при играющей
  // музыке и тут же убиралась при первом же обновлении интерфейса:
  // гость слышал сигнал, но ничего не видел.
  // Держим её вне блока с кнопкой: на компьютере кнопки нет, а плашка
  // нужна — иначе гость не узнает, что версия ждёт перезагрузки.
  if (availableRelease) showUpdateNotice();
  else hideUpdateNotice();

  // Подсказка владельцу: залито на сайт, но ещё не выпущено
  emitReleaseDebug();
}

// --- Кнопка «Выпустить обновление» ---
// Поднимает номер в release.json на следующий по порядку. Гости получат
// новую версию в безопасный момент: сами, на паузе или в конце трека.
// Перед выпуском проверяем, что новый код уже собран и лежит на сайте:
// иначе гости подхватят новый номер, а кода по нему ещё нет.

let releasePublishing = false;

// Следующий номер: если сейчас «2026-12-26» → «2026-12-27», если
// «2026-12-31» → «2027-01-01». Нечисловой номер заменяем на сегодняшний.
function nextReleaseNumber(current) {
  const text = String(current || "").trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }
  // Считаем в полдень UTC: так переход через полночь и часовые пояса
  // не может сдвинуть дату на день назад
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  date.setUTCDate(date.getUTCDate() + 1);
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

// Что сейчас в release.json на GitHub
async function ghReadRelease() {
  const info = await ghGetFile(RELEASE_PATH);
  if (!info || !info.content) return null;
  let json;
  try {
    json = JSON.parse(decodeGithubContent(info.content));
  } catch {
    return null;
  }
  return { release: json && json.release ? String(json.release) : null, sha: info.sha };
}

// Записывает новый номер. При конфликте (409) перечитывает sha и пробует ещё раз.
async function ghWriteRelease(nextRelease, sha) {
  const body = JSON.stringify({ release: nextRelease }, null, 2) + "\n";
  const content = encodeGithubContent(body);
  let currentSha = sha;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(ghContentsUrl(RELEASE_PATH), {
      method: "PUT",
      headers: { ...ghHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({
        message: `Release ${nextRelease}`,
        content,
        branch: GITHUB_BRANCH,
        ...(currentSha ? { sha: currentSha } : {}),
      }),
    });
    if (res.ok) return true;
    if (res.status === 409 && attempt === 0) {
      const fresh = await ghReadRelease();
      currentSha = fresh?.sha || null;
      continue;
    }
    const err = new Error(`GitHub ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return false;
}

// --- Что накопилось с последнего выпуска ---
// Днём владелец пушит сколько угодно раз, а выпускает вечером один раз.
// Чтобы вечером было видно смысл нажимать, считаем коммиты, которые
// появились в репозитории после выпуска.

let pendingCommits = null; // null — ещё не считали

// Когда был выпуск: ищем коммит, который поднял номер в release.json
async function ghFindReleaseCommit() {
  try {
    const res = await fetch(
      `${GH_API}/repos/${GITHUB_OWNER}/${GITHUB_REPO}/commits?path=${encodeURIComponent(RELEASE_PATH)}&per_page=1`,
      { headers: ghHeaders(), cache: "no-store" }
    );
    if (!res.ok) return null;
    const list = await res.json().catch(() => null);
    const commit = Array.isArray(list) && list[0];
    return commit && commit.commit && commit.commit.committer
      ? commit.commit.committer.date
      : null;
  } catch {
    return null;
  }
}

// Сколько коммитов появилось после выпуска (без учёта самого выпуска)
async function ghCountPendingCommits() {
  if (!getGithubToken()) return null;
  const since = await ghFindReleaseCommit();
  if (!since) return null;
  try {
    const res = await fetch(
      `${GH_API}/repos/${GITHUB_OWNER}/${GITHUB_REPO}/commits?since=${encodeURIComponent(since)}&per_page=100`,
      { headers: ghHeaders(), cache: "no-store" }
    );
    if (!res.ok) return null;
    const list = await res.json().catch(() => null);
    if (!Array.isArray(list)) return null;
    // Сам коммит выпуска тоже попадает в выборку — вычитаем его
    return Math.max(0, list.length - 1);
  } catch {
    return null;
  }
}

async function refreshPendingCommits() {
  pendingCommits = await ghCountPendingCommits();
  updateReleasePanel();
  return pendingCommits;
}

// --- Проверка, что Pages собрал последний коммит -------------------------
//
// Раньше здесь был fetch(`index.html?t=...`, {cache:"no-store"}) и сравнение
// меток ?v= с репозиторием. Это было сломано по двум причинам, и вместе они
// давали вечное «подождите минуту»:
//
//   1. fetch перехватывает service worker: cacheFirst() ищет в Cache Storage
//      с ignoreSearch: true, поэтому index.html?t=123 совпадает с закэшированным
//      index.html. Флаг no-store относится к HTTP-кэшу, а не к Cache API, —
//      service worker его игнорирует и отдаёт старую оболочку.
//   2. Кэш обновляется только после применения нового выпуска, а выпуск
//      блокируется этой же проверкой. Замкнутый круг: выйти можно было
//      только ручной правкой release.json на GitHub.
//
// Теперь спрашиваем сам GitHub и сравниваем SHA сборки Pages с головой main.
// api.github.com — чужой домен, service worker его не перехватывает вовсе
// (в fetch-обработчике есть ранний выход по url.origin), так что проверка
// видит реальное состояние, а не то, что лежит в кэше устройства.

// Последняя сборка Pages: { commit, status } или null, если недоступно
async function getPagesBuildState() {
  try {
    const res = await fetch(
      `${GH_API}/repos/${GITHUB_OWNER}/${GITHUB_REPO}/pages/builds/latest`,
      { headers: ghHeaders(), cache: "no-store" }
    );
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data || !data.commit || !data.status) return null;
    return { commit: String(data.commit), status: String(data.status) };
  } catch {
    return null;
  }
}

// Голова ветки main: SHA последнего коммита
async function getMainHeadSha() {
  try {
    const res = await fetch(
      `${GH_API}/repos/${GITHUB_OWNER}/${GITHUB_REPO}/commits/main`,
      { headers: ghHeaders(), cache: "no-store" }
    );
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    const sha = Array.isArray(data) ? data[0] && data[0].sha : data && data.sha;
    return sha ? String(sha) : null;
  } catch {
    return null;
  }
}

// Прочитать index.html напрямую из сети, мимо service worker.
//
// Параметр fresh — не украшение: sw.js по нему пропускает запрос в сеть
// (см. обработчик fetch). Без него cacheFirst с ignoreSearch: true отдаёт
// закэшированную оболочку, и проверка сравнивает вчерашний файл сам с собой.
async function fetchIndexHtmlFresh() {
  try {
    const url = new URL("index.html", window.location.href);
    url.searchParams.set("fresh", String(Date.now()));
    const res = await fetch(url.href, { cache: "no-store", credentials: "same-origin" });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

// Собрал ли Pages последний коммит main.
//
// Два независимых признака, и достаточно любого:
//
//   1. GitHub API: SHA последней сборки Pages совпадает с головой main.
//      Это прямое доказательство, что на сайте лежит актуальный код.
//      api.github.com — чужой домен, service worker его не перехватывает.
//
//   2. Метки ?v= в index.html, прочитанном с параметром fresh (мимо кэша),
//      совпадают с метками в репозитории. Резерв, если Pages API закрыт
//      или у токена нет прав на него.
//
// Возвращает false только когда это точно известно. Если проверить нечем
// совсем — true: одна сетевая ошибка не должна запирать кнопку выпуска
// навсегда, как это было раньше.
async function isDeploymentFresh() {
  const [build, head] = await Promise.all([getPagesBuildState(), getMainHeadSha()]);

  if (build && head) {
    if (build.status !== "built") return false;
    // Сборка от другого коммита — значит последний ещё в очереди
    if (build.commit === head) return true;
    // API говорит «отстаёт» — проверяем вторым способом, прежде чем запереть
  }

  // Резервная проверка по меткам версий
  const deployedHtml = await fetchIndexHtmlFresh();
  if (!deployedHtml) return true;

  const deployed = new Set();
  for (const m of deployedHtml.matchAll(/(?:script\.js|style\.css)\?v=([\w.]+)/g)) deployed.add(m[1]);
  if (deployed.size === 0) return true;

  try {
    const res = await fetch(ghContentsUrl("music_website/index.html"), {
      headers: ghHeaders(),
      cache: "no-store",
    });
    if (!res.ok) return true;
    const info = await res.json().catch(() => null);
    if (!info || !info.content) return true;
    const repoHtml = decodeGithubContent(info.content);
    for (const m of repoHtml.matchAll(/(?:script\.js|style\.css)\?v=([\w.]+)/g)) {
      if (!deployed.has(m[1])) return false;
    }
    return true;
  } catch {
    return true;
  }
}

function setReleaseButtonState(text, kind) {
  for (const id of ["ownerReleaseBtn", "releaseDebugBtn"]) {
    const btn = document.getElementById(id);
    if (!btn) continue;
    btn.disabled = releasePublishing;
    if (kind === "busy") btn.dataset.busy = "1";
    else delete btn.dataset.busy;
    if (text) btn.textContent = text;
  }
}

// Основное действие кнопки
async function publishRelease() {
  if (releasePublishing) return;

  if (!getGithubToken()) {
    showToast("Нужен токен GitHub — введите его в панели владельца");
    return;
  }

  releasePublishing = true;
  setReleaseButtonState("Проверяем сборку…", "busy");
  try {
    const fresh = await isDeploymentFresh();
    if (!fresh) {
      showToast("Сборка на сайте ещё не закончилась — подождите минуту и нажмите снова");
      return;
    }

    const info = await ghReadRelease();
    if (!info || info.release === null) {
      showToast("Не удалось прочитать release.json");
      return;
    }

    // Проверяем, есть ли вообще что выпускать: если за день ничего
    // не пушили, номер поднимать незачем — гости скачали бы то же самое
    const count = await refreshPendingCommits();
    if (count === 0) {
      showToast("С прошлого выпуска нового кода нет — выпускать нечего");
      return;
    }

    const next = nextReleaseNumber(info.release);
    if (next === info.release) {
      showToast("Номер не изменился — выпускать нечего");
      return;
    }

    setReleaseButtonState("Выпускаем…", "busy");
    const ok = await ghWriteRelease(next, info.sha);
    if (!ok) {
      showToast("GitHub не принял изменение — попробуйте ещё раз");
      return;
    }

    lastCheckedRelease = next;
    pendingCommits = 0;
    emitReleaseDebug();
    showToast(`Выпущено «${next}» — гости получат обновление на паузе`);
  } catch (err) {
    if (err && (err.status === 401 || err.status === 403)) {
      showToast("Токен не подошёл или нет прав на запись в репозиторий");
    } else {
      showToast("Не удалось выпустить обновление");
    }
  } finally {
    releasePublishing = false;
    setReleaseButtonState(null, "idle");
    updateReleasePanel();
  }
}

// Панель выпуска внизу: видна владельцу всегда, чтобы номер был под рукой
// Строка «Версия · сборка» в панели владельца.
//
// Сборку показываем не для красоты: цифра в release.json может совпадать,
// а файлы приходить из старого кэша service worker. Без метки сборки
// такое не отличить — и владелец снова будет гадать, доехала ли правка.
function syncOwnerVersion() {
  const el = document.getElementById("ownerVersion");
  if (!el) return;
  const version = currentRelease || "—";
  el.textContent = `Версия «${version}» · сборка ${BUILD_TAG}`;
}

function updateReleasePanel() {
  const row = document.getElementById("releaseDebugRow");
  const text = document.getElementById("releaseDebugText");
  const btn = document.getElementById("releaseDebugBtn");
  if (!row || !text || !btn) return;

  const showOwner = IS_ADMIN || state.serverMode;
  if (!showOwner) {
    row.classList.add("hidden");
    return;
  }

  const shown = currentRelease || "—";
  const deployed = lastCheckedRelease || shown;
  const waiting = Boolean(availableRelease);

  // Что накопилось с последнего выпуска: владелец видит, есть ли смысл жать
  let pending = "";
  if (pendingCommits === null) pending = "";
  else if (pendingCommits === 0) pending = " С прошлого выпуска нового кода нет.";
  else {
    const word = pendingCommits === 1 ? "изменение" : pendingCommits < 5 ? "изменения" : "изменений";
    pending = ` Накопилось ${pendingCommits} ${word}.`;
  }

  // Рамка висит, только когда есть что делать: накопился код, который
  // ещё не выпущен, или выпуск уже скачан и ждёт применения.
  // Раньше она показывалась владельцу всегда — «Выпуск «2026-12-07»» висело
  // на экране сутками и закрывало карточки жанров. Подсказка, которая
  // горит постоянно, перестаёт быть подсказкой.
  // pendingCommits === null значит «не посчитали»: нет токена или GitHub
  // не ответил. В этом случае рамку НЕ показываем. Владелец просил убрать
  // её с экрана — а кнопка выпуска есть в панели владельца, так что
  // из-за сетевой ошибки он ничего не теряет. Висит она только тогда,
  // когда точно есть что выпускать или выпуск уже ждёт применения.
  const visible = waiting || pendingCommits > 0;
  row.classList.toggle("hidden", !visible);
  if (!visible) return;

  btn.classList.remove("hidden");

  if (waiting) {
    text.textContent = `Готов к выпуску: на сайте «${deployed}», у вас «${shown}».${pending}`;
  } else {
    text.textContent = `Выпуск «${shown}».${pending}`;
  }

  // Если за день ничего не менялось, выпускать нечего — кнопка это скажет
  const nothingNew = pendingCommits === 0;
  btn.disabled = releasePublishing || nothingNew;
  if (releasePublishing) btn.textContent = "Выпускаем…";
  else if (nothingNew) btn.textContent = "Нового кода нет";
  else btn.textContent = `Выпустить ${nextReleaseNumber(deployed)}`;
}

// Владелец (?admin=1) видит, что задеплоено, а что показывает он сам.
// Гостям эта плашка не нужна и не показывается.
function emitReleaseDebug() {
  const row = document.getElementById("releaseDebugRow");
  const text = document.getElementById("releaseDebugText");
  if (!row || !text) return;

  const showOwner = IS_ADMIN || state.serverMode;
  const mismatch =
    Boolean(lastCheckedRelease) &&
    Boolean(currentRelease) &&
    lastCheckedRelease !== currentRelease;

  if (!showOwner) {
    row.classList.add("hidden");
    return;
  }

  // Плашка теперь не только подсказка, но и панель выпуска: владелец видит
  // номер и может выпустить новый прямо отсюда. Отдельная строка про
  // расхождение остаётся: она объясняет, почему у него старый код.
  if (mismatch && availableRelease) {
    text.textContent = `На сайте выпуск «${lastCheckedRelease}», у вас «${currentRelease}» — скачан и готов к применению.`;
  } else if (mismatch) {
    text.textContent = `На сайте выпуск «${lastCheckedRelease}», у вас «${currentRelease}» — выкачиваем…`;
  }
  // Совпадение версий больше не пишем в рамку: рамка теперь появляется
  // только когда есть что выпускать. Диагностика «версия · сборка»
  // переехала в панель владельца (?admin=1) — там она под рукой и
  // не висит поверх карточек жанров.
  updateReleasePanel();
  syncOwnerVersion();
}

// Просим service worker переключиться на новый релиз и перезагружаемся
function askServiceWorkerToApply() {
  const sw = navigator.serviceWorker;
  if (!sw) return Promise.resolve(false);

  const target = sw.controller || sw.active;
  if (!target) return Promise.resolve(false);

  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      resolve(ok);
    };
    const onMessage = (event) => {
      const data = event.data;
      if (data && typeof data === "object" && data.type === "RELEASE_APPLIED") {
        sw.removeEventListener("message", onMessage);
        // Выпуск отложен: в другой вкладке играет музыка. Перезагружаться
        // нельзя — версия не переключилась, и мы потеряли бы место в треке.
        if (data.waitingForPlayback) finish(false);
        else finish(true);
      }
    };
    sw.addEventListener("message", onMessage);
    try {
      target.postMessage({ type: "APPLY_RELEASE" });
    } catch {
      finish(false);
    }
    // Если SW не ответил — не висим, попробуем просто перезагрузиться
    setTimeout(() => {
      sw.removeEventListener("message", onMessage);
      finish(false);
    }, 2500);
  });
}

// Перезагружаемся в новую версию, сохранив, где гость находился
function applyUpdateNow() {
  if (updateReloading) return;
  if (!availableRelease) return;
  updateReloading = true;

  // Сохраняем место, только если гость действительно что-то слушал.
  // Иначе — например, при обновлении сразу после запуска — не затираем
  // точку восстановления, оставшуюся от прошлой сессии: иначе гость
  // потеряет место в треке, ради сохранения которого всё и затевалось.
  if (state.currentTrackId) {
    try {
      // Правило простое: если трек доиграл до конца или очередь
      // продолжается — после перезагрузки надо играть СЛЕДУЮЩИЙ,
      // а не возвращать тот же на последнюю секунду.
      const dur = Number(audio.duration);
      const pos = Number(audio.currentTime) || 0;
      const finished = audio.ended || (Number.isFinite(dur) && dur > 0 && pos >= dur - 1);
      const hasNext = !state.isRepeat && Boolean(getNextTrackInQueue(1));

      localStorage.setItem(
        LS_UPDATE_RESTORE,
        JSON.stringify({
          trackId: state.currentTrackId,
          trackTime: pos,
          genre: state.tiles ? null : state.genre,
          at: Date.now(),
          // continueNext — после перезагрузки начать следующий трек
          continueNext: finished && hasNext,
        })
      );
    } catch {
      // приватный режим — просто перезагрузимся
    }
  }

  askServiceWorkerToApply().then((applied) => {
    if (!applied) {
      // В другой вкладке играет музыка — выпуск ждёт. Возвращаем всё как было,
      // чтобы применить обновление позже, в безопасный момент.
      updateReloading = false;
      try {
        localStorage.removeItem(LS_UPDATE_RESTORE);
      } catch {
        // не критично
      }
      return;
    }
    setUpdateToastApplied();
    // Небольшая пауза, чтобы SW успел записать маркер версии
    setTimeout(() => location.reload(), 250);
  });
}

// Самовосстановление, когда обновление застряло.
//
// Бывает так: на сайте уже новый выпуск, service worker его даже скачал,
// но применить не может — например, старый service worker не отвечает на
// APPLY_RELEASE или кэш контролируется другой вкладкой. Гость неделями
// видит старый код, а приложение уверяет, что всё свежее.
//
// Лечим жёстко: если версия на сайте отличается от нашей больше RECOVER_AFTER
// и за это время применить её так и не удалось — перезагружаемся в новую
// версию сами. Место в треке сохраняется тем же путём, что и при обычном
// обновлении, музыка не рвётся: проверяем только на паузе.
const RECOVER_AFTER = 30 * 60 * 1000; // полчаса — уже точно не «просто медленно»
let stuckSince = null;

function recoverStuckUpdate() {
  if (!lastCheckedRelease) return;
  if (!currentRelease) return;
  if (lastCheckedRelease === currentRelease) {
    stuckSince = null;
    return;
  }
  // Музыка играет — не трогаем, дождёмся паузы
  if (!canApplyUpdateSilently()) return;
  if (!stuckSince) {
    stuckSince = Date.now();
    return;
  }
  if (Date.now() - stuckSince < RECOVER_AFTER) return;

  // На сайте новее, а применить не вышло за полчаса — перезагружаемся.
  // Кэш оболочки обновится при следующем запуске уже по свежему sw.js.
  try {
    localStorage.setItem(
      LS_UPDATE_RESTORE,
      JSON.stringify({
        trackId: state.currentTrackId || null,
        trackTime: Number(audio.currentTime) || 0,
        genre: state.tiles ? null : state.genre,
        at: Date.now(),
      })
    );
  } catch {
    // приватный режим — просто перезагрузимся
  }
  stuckSince = null;
  showToast("Обновляем приложение до последней версии…");
  setTimeout(() => location.reload(), 400);
}

// Автоматическое применение в безопасный момент.
//
// Когда можно перезагрузиться без потерь: музыка не играет. Раньше здесь
// стоял ещё запрет на случай «трек вообще не выбран», из-за чего гость,
// открывший приложение и ничего не включивший, обновления не получал
// никогда — версия ждала внутри до первого play и паузы.
//
// Для гостя, который просто открыл приложение, перезагрузка безопаснее
// всего: слушать он ещё не начал, терять нечего. Поэтому применяем сразу,
// если трек не выбран или стоит на паузе.
function tryApplyUpdateSilently() {
  if (updateReloading) return;
  if (!availableRelease) return;
  if (!canApplyUpdateSilently()) return;
  applyUpdateNow();
}


// Восстанавливаем место после обновления: трек, позицию и открытый жанр
function restoreAfterReload() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(LS_UPDATE_RESTORE) || "null");
  } catch {
    saved = null;
  }
  if (!saved) return;
  try {
    localStorage.removeItem(LS_UPDATE_RESTORE);
  } catch {
    // ignore
  }
  // Данные старше 10 минут уже неактуальны
  if (!saved.at || Date.now() - saved.at > 10 * 60 * 1000) return;

  const openSavedPlace = () => {
    if (saved.genre && saved.genre !== "all" && GENRES[saved.genre]) {
      openGenre(saved.genre);
    }
  };

  const track = saved.trackId ? state.tracks.find((t) => t.id === saved.trackId) : null;
  if (!track) {
    openSavedPlace();
    return;
  }

  // Трек доиграл до конца (или почти) — значит человек слушал очередь.
  // Возвращаем не его, а следующий: иначе после каждого обновления
  // музыка вставала на паузу у последней секунды той же песни.
  // Длительность в tracks.json хранится строкой вида "3:24" (или "--:--",
  // если ещё не определена), поэтому разбираем её сами.
  const dur = (() => {
    const raw = String(track.duration || "");
    const m = raw.match(/^(\d+):(\d{1,2})$/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
  })();
  const nearEnd =
    saved.continueNext === true ||
    (dur > 0 && Number(saved.trackTime) >= dur - 1);

  if (nearEnd) {
    state.currentTrackId = track.id; // чтобы getNextTrackInQueue знал, от чего считать
    const next = getNextTrackInQueue(1);
    if (next) {
      openSavedPlace();
      playTrack(next.id);
      // После перезагрузки браузер может не дать звуку заиграть сам:
      // без жеста пользователя автозапуск запрещён. Тогда честно готовим
      // трек и включаем его при первом касании экрана — иначе человек
      // видит «играет», а на деле тишина.
      armResumeOnFirstGesture(next.id);
      showToast(`Обновление установлено · играет «${next.title}»`);
      return;
    }
  }

  // Возвращаем песню на том же месте и на паузе: внезапно заиграть
  // из ниоткуда после обновления — хуже, чем не играть вовсе
  playTrack(track.id);
  const seek = () => {
    try {
      if (Number.isFinite(audio.duration) && audio.duration > 0 && saved.trackTime > 0) {
        audio.currentTime = Math.min(saved.trackTime, Math.max(0, audio.duration - 0.5));
      }
    } catch {
      // ignore
    }
    audio.pause();
    showToast(`Обновление установлено · «${track.title}» на паузе — продолжите с места`);
  };
  if (audio.readyState >= 1) seek();
  else audio.addEventListener("loadedmetadata", seek, { once: true });

  openSavedPlace();
}

// Автозапуск после перезагрузки браузер разрешает не всегда: без жеста
// пользователя play() отклоняется. Если это случилось — ждём первого
// касания и включаем трек тогда. Слушатели снимаются сразу после запуска.
function armResumeOnFirstGesture(trackId) {
  const events = ["pointerdown", "touchstart", "keydown"];
  let done = false;

  const cleanup = () => {
    done = true;
    events.forEach((name) => document.removeEventListener(name, onGesture, true));
  };

  const onGesture = () => {
    if (done) return;
    cleanup();
    if (state.isPlaying && !audio.paused) return;
    if (state.currentTrackId !== trackId) return;
    playTrack(trackId);
  };

  // Проверяем через мгновение, действительно ли звук пошёл.
  setTimeout(() => {
    if (done) return;
    if (state.isPlaying && !audio.paused) {
      cleanup();
      return;
    }
    events.forEach((name) => document.addEventListener(name, onGesture, true));
    showToast("Нажмите на экран, чтобы продолжить музыку");
  }, 900);
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  // На file:// service worker не работает вовсе.
  // На localhost он тоже мешает: кэширует оболочку, и правки в CSS/JS
  // приходится «пробивать» жёсткой перезагрузкой. Поэтому только реальный хост.
  if (!/^https?:$/.test(location.protocol)) return;
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return;

  // Ответ service worker на запрос «какой релиз выпущен?»
  navigator.serviceWorker.addEventListener("message", (event) => {
    const data = event.data;
    if (!data || typeof data !== "object") return;

    if (data.type === "RELEASE_STATUS") {
      if (data.current) currentRelease = data.current;
      if (data.available) availableRelease = data.available;
      emitUpdateUi();
      return;
    }

    if (data.type === "UPDATE_READY") {
      // SW скачал новую версию: она ждёт, когда её применят
      availableRelease = data.release || null;
      // emitUpdateUi сам покажет плашку, раз версия ждёт
      emitUpdateUi();
      if (!availableRelease) return;
      // Слушать ещё не начали — применяем сразу, ничего не теряем.
      // Играет музыка — не рвём её: плашка уже на экране и ждёт паузы
      // или нажатия кнопки, а сигнал прозвучит вместе с ней.
      tryApplyUpdateSilently();
    }
  });

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // Новый service worker занял место старого
    if (updateReloading) {
      location.reload();
    }
  });

  // Спрашиваем у service worker, не выпущен ли новый релиз
  function checkRelease() {
    const sw = navigator.serviceWorker;
    const target = sw.controller || sw.active;
    if (!target) return Promise.resolve(null);
    return new Promise((resolve) => {
      let done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        resolve(value);
      };
      const onMessage = (event) => {
        const data = event.data;
        if (!data || typeof data !== "object" || data.type !== "RELEASE_STATUS") return;
        sw.removeEventListener("message", onMessage);
        finish(data);
      };
      sw.addEventListener("message", onMessage);
      try {
        target.postMessage({ type: "CHECK_RELEASE" });
      } catch {
        finish(null);
      }
      setTimeout(() => {
        sw.removeEventListener("message", onMessage);
        finish(null);
      }, 6000);
    });
  }

  // Прямое чтение release.json с сайта, мимо service worker.
  //
  // Зачем: сообщения SW доходят до страницы, только если она им управляется.
  // При первом визите, после установки на рабочий стол и в Chrome при
  // обновлении service worker контроллер бывает null — SW отправляет
  // «вышло обновление», а страница этого не слышит. Гость не видит ни
  // баннера, ни кнопки, хотя версия на сайте уже новая.
  //
  // Этот запрос идёт напрямую в сеть и не зависит от SW вовсе.
  async function fetchDeployedReleaseDirect() {
    try {
      const url = new URL("release.json", window.location.href);
      url.searchParams.set("t", String(Date.now()));
      const res = await fetch(url.href, { cache: "no-store", credentials: "same-origin" });
      if (!res.ok) return null;
      const data = await res.json();
      const value = data && data.release;
      if (value === undefined || value === null) return null;
      return String(value).trim() || null;
    } catch {
      // офлайн или сеть недоступна — не беда, попробуем в следующий раз
      return null;
    }
  }

  async function pollRelease() {
    // Два независимых пути проверки. Это принципиально:
    //
    // checkRelease() ждёт ответа service worker до 6 секунд. Если SW молчит
    // (не управляет страницей, старый, зависший), раньше всё это время
    // гость не видел ни баннера, ни кнопки, а звук при этом уже играл.
    // Ждать SW в одном Promise.all нельзя: он тормозит весь результат
    // до своего таймаута.
    //
    // Поэтому прямой запрос release.json применяется САМ, не дожидаясь SW.
    // А ответ SW, если придёт позже, уточнит состояние.
    const directPromise = fetchDeployedReleaseDirect().then(applyDeployedRelease);

    const status = await checkRelease();
    if (status) {
      if (status.current) currentRelease = status.current;
      if (status.available) availableRelease = status.available;
      // «Что сейчас опубликовано на сайте» SW возвращает в поле deployed
      if (status.deployed) lastCheckedRelease = status.deployed;
      emitUpdateUi();
      tryApplyUpdateSilently();
    }

    await directPromise;
  }

  // Какую версию гость видит на самом деле — читаем прямо из Cache Storage.
  //
  // Service worker пишет номер применённого выпуска в кэш «neurodoza-meta»
  // под именем «./.current-release». Этот кэш странице доступен: Cache API
  // не требует, чтобы SW отвечал на сообщения. Значит версию можно узнать
  // даже если SW молчит, завис или не управляет страницей.
  //
  // Без этого получался ложный баннер: пока SW не ответил, текущая версия
  // была неизвестна, и любое совпадение выглядело как «на сайте новее».
  async function readCurrentReleaseFromCache() {
    try {
      if (!("caches" in window)) return null;
      const meta = await caches.open("neurodoza-meta");
      const res = await meta.match("./.current-release");
      if (!res) return null;
      const text = (await res.text()).trim();
      return text || null;
    } catch {
      return null;
    }
  }

  // Применяем номер, прочитанный напрямую с сайта, не дожидаясь service worker
  async function applyDeployedRelease(deployed) {
    if (!deployed) return;
    if (!currentRelease) {
      // Версию берём из кэша: его пишет service worker при каждом
      // применении. Если кэша нет вовсе — гость впервые на сайте,
      // и код пришёл прямо из сети, значит он равен выпущенному.
      const cached = await readCurrentReleaseFromCache();
      if (cached) {
        currentRelease = cached;
      } else if (!(navigator.serviceWorker && navigator.serviceWorker.controller)) {
        currentRelease = deployed;
      }
    }
    lastCheckedRelease = deployed;
    // На сайте новее, чем у нас — показываем баннер. Если текущая версия
    // так и осталась неизвестной, не гадаем: пусть ответит service worker.
    if (!availableRelease && currentRelease && deployed !== currentRelease) {
      availableRelease = deployed;
    }
    emitUpdateUi();
    tryApplyUpdateSilently();
  }

  // Проверяем релиз при запуске, при возврате в приложение и раз в 5 минут.
  // Это лёгкий запрос release.json (~50 байт) — музыку не трогает.
  // Раньше проверяли раз в 20 минут: гость мог полчаса сидеть на старой
  // версии, свернуть и вернуться — и обновления так и не увидеть.
  const MIN_POLL_GAP = 5 * 60 * 1000;
  let lastPollAt = 0;

  async function pollReleaseThrottled() {
    if (Date.now() - lastPollAt < MIN_POLL_GAP) return;
    lastPollAt = Date.now();
    await pollRelease();
  }

  pollReleaseThrottled();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    // Вернулись на экран: если баннер об обновлении уже ждёт, самое время
    // подать сигнал — при выключенном экране страница заморожена и звук
    // всё равно не вышел бы
    chimeWhenVisible();
    pollReleaseThrottled();
    // Долго висим на старой версии — выходим из этого состояния сами
    recoverStuckUpdate();
  });
  setInterval(() => {
    if (document.hidden) return;
    pollReleaseThrottled();
    recoverStuckUpdate();
  }, MIN_POLL_GAP);

  // Обновление самого service worker.
  //
  // Отдельная история, не связанная с release.json. Если файл sw.js
  // изменился на сайте, браузер ставит новый SW, но тот встаёт в состояние
  // waiting и ждёт, пока все вкладки закроются. Без skipWaiting() он может
  // ждать вечно: владелец обновил логику кэша, а работает старая.
  //
  // skipWaiting() рвать музыку не должен: страницы не перезагружаются
  // автоматически, а новая логика начинает применяться к новым запросам.
  // Но бережёмся: если прямо сейчас играет музыка, откладываем переключение
  // до паузы — гость не должен слышать рывок в середине песни.
  let swWaitingWorker = null;
  let swSwitchPending = false;

  function activateWaitingWorker() {
    if (!swWaitingWorker) return;
    const worker = swWaitingWorker;
    swWaitingWorker = null;
    swSwitchPending = false;
    try {
      worker.postMessage({ type: "SKIP_WAITING" });
    } catch {
      // не получилось — попробуем при следующем обновлении страницы
    }
  }

  navigator.serviceWorker
    .register("sw.js", { scope: "./" })
    .then((registration) => {
      // После регистрации SW уже может отвечать на запросы
      setTimeout(pollRelease, 500);

      // Новый SW уже ждёт (например, мы зашли, когда он был скачан ранее)
      if (registration.waiting) {
        swWaitingWorker = registration.waiting;
        if (state.isPlaying) swSwitchPending = true;
        else activateWaitingWorker();
      }

      // Новый SW нашёлся прямо сейчас
      registration.addEventListener("updatefound", () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener("statechange", () => {
          if (worker.state !== "installed") return;
          // Нет контроллера — это первый запуск, ждать нечего
          if (!navigator.serviceWorker.controller) return;
          swWaitingWorker = worker;
          if (state.isPlaying) swSwitchPending = true;
          else activateWaitingWorker();
        });
      });
    })
    .catch(() => {
      // Без service worker сайт работает как обычная страница
    });

  // Музыка встала на паузу — самое время переключить отложенный SW
  audio.addEventListener("pause", () => {
    if (swSwitchPending && swWaitingWorker) activateWaitingWorker();
  });

  // Сообщаем service worker, играет ли музыка в этой вкладке. Благодаря этому
  // выпуск не переключится у всех разом, пока кто-то слушает в соседней вкладке.
  function reportPlaybackState() {
    const target = navigator.serviceWorker && (navigator.serviceWorker.controller || navigator.serviceWorker.active);
    if (!target) return;
    try {
      target.postMessage({ type: "PLAYBACK_STATE", playing: canApplyUpdateSilently() === false });
    } catch {
      // SW мог ещё не встать — не страшно, сообщим в следующий раз
    }
  }

  // Безопасные моменты, когда перезагрузка никого не потревожит.
  //
  // Осторожно: браузер шлёт "pause" и тогда, когда трек доиграл до конца.
  // Это не пауза, а переход к следующей песне — перезагружаться здесь
  // нельзя, иначе очередь рвётся. Отдельно отсекаем случай, когда пауза
  // пришла во время смены src (новый файл ещё грузится).
  audio.addEventListener("pause", () => {
    reportPlaybackState();
    if (audio.ended) return;
    if (isTrackHandoff()) return;
    setTimeout(tryApplyUpdateSilently, 400);
  });
  audio.addEventListener("play", () => {
    reportPlaybackState();
    emitUpdateUi();
  });
  // Конец трека — плохой момент для перезагрузки.
  //
  // Раньше здесь стоял tryApplyUpdateSilently, и происходило вот что:
  // трек доигрывал, через секунду страница перезагружалась ради
  // обновления, restoreAfterReload возвращал ТОТ ЖЕ трек на сохранённую
  // позицию (то есть в самый конец) и ставил на паузу. Следующий трек
  // не включался — на телефоне с выключенным экраном это выглядело как
  // «музыка замолчала навсегда».
  //
  // Теперь обновление ждёт настоящей паузы: если очередь продолжается,
  // трогать страницу нельзя. Исключение — повтор одного трека и конец
  // очереди: там перезагрузка ничего не рвёт.
  audio.addEventListener("ended", () => {
    reportPlaybackState();
    if (state.isRepeat) return;
    if (getNextTrackInQueue(1)) return;
    setTimeout(tryApplyUpdateSilently, 1200);
  });
  // Закрывая вкладку, снимаем с себя «я играю» — иначе обновление
  // у остальных будет ждать до истечения запаса времени
  window.addEventListener("pagehide", () => {
    const target = navigator.serviceWorker && (navigator.serviceWorker.controller || navigator.serviceWorker.active);
    if (!target) return;
    try {
      target.postMessage({ type: "PLAYBACK_STATE", playing: false });
    } catch {
      // не критично
    }
  });
  window.addEventListener("online", () => setTimeout(() => pollRelease(), 600));
}


// --- Приглашение установить приложение (Android / Chrome / Edge) ---
let installPromptEvent = null;

window.addEventListener("beforeinstallprompt", (event) => {
  // Свой баннер вместо автоматического: показываем аккуратную кнопку в шапке
  event.preventDefault();
  installPromptEvent = event;
  document.getElementById("openInstallBtn")?.classList.remove("hidden");
  document.getElementById("installHeaderBtn")?.classList.remove("hidden");
  syncInstallBlockHint();
});

function hideInstallButtons() {
  document.getElementById("openInstallBtn")?.classList.add("hidden");
  document.getElementById("installHeaderBtn")?.classList.add("hidden");
  // Постоянный блок внизу списка: если приложение уже стоит, предлагать нечего
  document.getElementById("installBlock")?.classList.add("hidden");
}

// Инструкция для тех, у кого нет системного приглашения (в первую очередь iPhone)
function showIosInstallHint() {
  if (IS_IOS) {
    showToast(
      "Нажмите «Поделиться» внизу Safari → «На экран Домой». Приложение появится на рабочем столе."
    );
    return;
  }
  if (IS_STANDALONE()) {
    showToast("Приложение уже установлено — вы в нём");
    return;
  }
  showToast("Откройте меню браузера (⋮) и выберите «Установить приложение»");
}

// Текст под кнопкой в постоянном блоке: подсказываем путь заранее,
// чтобы человек не гадал, что произойдёт после нажатия
function syncInstallBlockHint() {
  const desc = document.getElementById("installBlockDesc");
  if (!desc) return;
  if (IS_IOS) {
    desc.textContent =
      "На iPhone: «Поделиться» → «На экран Домой». Иконка появится на рабочем столе.";
  } else if (installPromptEvent) {
    desc.textContent = "Приложение откроется на весь экран и будет работать без браузера.";
  } else {
    desc.textContent =
      "Откройте меню браузера (⋮) и выберите «Установить приложение» — или нажмите кнопку, покажем как.";
  }
}

async function promptInstall() {
  if (!installPromptEvent) {
    showIosInstallHint();
    return;
  }
  installPromptEvent.prompt();
  try {
    const { outcome } = await installPromptEvent.userChoice;
    if (outcome === "accepted") showToast("Приложение установлено — ищите иконку на рабочем столе");
  } catch {
    // человек закрыл окно — ничего не делаем
  }
  installPromptEvent = null;
  hideInstallButtons();
}

window.addEventListener("appinstalled", () => {
  installPromptEvent = null;
  hideInstallButtons();
  showToast("Готово: «НейроДоза» установлена");
});

document.getElementById("installHeaderBtn")?.addEventListener("click", promptInstall);
document.getElementById("openInstallBtn")?.addEventListener("click", promptInstall);
document.getElementById("installBlockBtn")?.addEventListener("click", promptInstall);
syncInstallBlockHint();

// Если приложение уже открыто как установленное — кнопки установки не нужны
if (IS_STANDALONE()) {
  window.addEventListener("beforeinstallprompt", hideInstallButtons);
  document.addEventListener("DOMContentLoaded", hideInstallButtons);
  // Оно и так полноэкранное: кнопка «на весь экран» только мешает
  document.getElementById("fullscreenBtn")?.classList.add("hidden");
} else if (IS_IOS) {
  // На iPhone системного приглашения не бывает — показываем кнопку сразу,
  // по нажатию она объяснит путь через «Поделиться»
  document.getElementById("openInstallBtn")?.classList.remove("hidden");
  // Постоянный блок внизу приглушаем: на iPhone установка через меню Safari,
  // поэтому он остаётся подсказкой, а не главным действием
  document.getElementById("installBlock")?.classList.add("is-hint-only");
}

// iOS 16.4+: говорим системе, что это музыкальный проигрыватель, а не
// вкладка. Без этого Safari на заблокированном экране усыпляет страницу
// и очередь обрывается после первого трека. На Android вызов безвреден
// (свойства нет — просто не выполнится).
try {
  if ("audioSession" in navigator) navigator.audioSession.type = "playback";
} catch {
  // ignore
}

// Старт приложения
initMediaSessionHandlers();
initLogoBurst();
initSnowfall();
initVisualizer();
// Восстанавливаем место после обновления и только потом грузим список:
// restoreAfterReload ждёт state.tracks, поэтому запускаем его после загрузки
loadTracksFromServer(false)
  .then(() => {
    restoreAfterReload();
  })
  .catch(() => {});
// Сколько накопилось с прошлого выпуска — считаем сразу при запуске,
// если мы владелец и есть токен. Раньше это делалось только при открытии
// панели, поэтому плашка выпуска на экране не знала счётчик и висела
// всегда. Без токена функция молча вернёт null — лишних запросов не будет.
if (IS_ADMIN && getGithubToken()) refreshPendingCommits();

startSocialSync();
registerServiceWorker();
