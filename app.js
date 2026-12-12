(() => {
  const { meta, pages, activities, dictionary } = window.STORY_DATA;

  const state = {
    currentPage: 1,
    viewAllPages: false,
    showScanByPage: {},
    showTransByPassage: {},
    repeatPassageId: null,
    playingPassageId: null,
    isPlayingAll: false,
    playQueue: [],
    selectedWordKey: null,
    wordbook: JSON.parse(localStorage.getItem("crazy_computer_wordbook") || "[]"),
    voices: [],
    selectedVoiceURI: localStorage.getItem("crazy_computer_voice") || "",
    rate: parseFloat(localStorage.getItem("crazy_computer_rate") || "0.85"),
    matchSelectedWord: null,
    matchedIds: new Set()
  };

  // DOM refs
  const pagesContainer = document.getElementById("story-pages-container");
  const pagePills = document.getElementById("page-pills");
  const pageIndicator = document.getElementById("page-indicator");
  const prevPageBtn = document.getElementById("prev-page-btn");
  const nextPageBtn = document.getElementById("next-page-btn");
  const viewAllBtn = document.getElementById("view-all-pages-btn");
  const pageNavFooter = document.getElementById("page-nav-footer");

  const playAllBtn = document.getElementById("play-all-btn");
  const playAllIcon = document.getElementById("play-all-icon");
  const playAllLabel = document.getElementById("play-all-label");
  const stopAllBtn = document.getElementById("stop-all-btn");
  const speedSelect = document.getElementById("speed-select");
  const voiceSelect = document.getElementById("voice-select");
  const autoSpeakCheckbox = document.getElementById("auto-speak-word");

  const popover = document.getElementById("word-popover");
  const popWord = document.getElementById("pop-word");
  const popPos = document.getElementById("pop-pos");
  const popAr = document.getElementById("pop-ar");
  const popEn = document.getElementById("pop-en");
  const popBase = document.getElementById("pop-base");
  const popSpeakBtn = document.getElementById("pop-speak-btn");
  const popSaveBtn = document.getElementById("pop-save-btn");
  const popCloseBtn = document.getElementById("pop-close-btn");

  const wordbookCount = document.getElementById("wordbook-count");
  const wordbookGrid = document.getElementById("wordbook-grid");
  const wordbookSearch = document.getElementById("wordbook-search");

  // Theme
  const themeToggle = document.getElementById("theme-toggle");
  if (localStorage.getItem("crazy_computer_theme") === "dark") {
    document.body.classList.add("theme-dark");
    themeToggle.textContent = "☀️";
  }
  themeToggle.addEventListener("click", () => {
    const isDark = document.body.classList.toggle("theme-dark");
    themeToggle.textContent = isDark ? "☀️" : "🌙";
    localStorage.setItem("crazy_computer_theme", isDark ? "dark" : "paper");
  });

  // Tabs
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".nav-tab").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
      hidePopover();
    });
  });

  // Speech Synthesis setup
  speedSelect.value = String(state.rate);
  speedSelect.addEventListener("change", () => {
    state.rate = parseFloat(speedSelect.value);
    localStorage.setItem("crazy_computer_rate", String(state.rate));
  });

  function loadVoices() {
    if (!("speechSynthesis" in window)) return;
    const all = window.speechSynthesis.getVoices();
    const enVoices = all.filter((v) => v.lang.toLowerCase().startsWith("en"));
    state.voices = enVoices.length ? enVoices : all;
    voiceSelect.innerHTML = "";
    if (!state.voices.length) {
      voiceSelect.innerHTML = '<option value="">الصوت الافتراضي</option>';
      return;
    }
    state.voices.forEach((v) => {
      const opt = document.createElement("option");
      opt.value = v.voiceURI;
      opt.textContent = `${v.name} (${v.lang})`;
      voiceSelect.appendChild(opt);
    });
    const preferred =
      state.voices.find((v) => v.voiceURI === state.selectedVoiceURI) ||
      state.voices.find((v) => /gb|uk/i.test(v.lang) && /natural|google|libby|daniel|ryan/i.test(v.name)) ||
      state.voices.find((v) => /en-gb|en-us/i.test(v.lang)) ||
      state.voices[0];
    if (preferred) {
      voiceSelect.value = preferred.voiceURI;
      state.selectedVoiceURI = preferred.voiceURI;
    }
  }

  if ("speechSynthesis" in window) {
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
  }

  voiceSelect.addEventListener("change", () => {
    state.selectedVoiceURI = voiceSelect.value;
    localStorage.setItem("crazy_computer_voice", state.selectedVoiceURI);
  });

  function getSelectedVoice() {
    return state.voices.find((v) => v.voiceURI === state.selectedVoiceURI) || null;
  }

  let fallbackTimer = null;
  function clearSpeakingHighlights() {
    if (fallbackTimer) {
      clearInterval(fallbackTimer);
      fallbackTimer = null;
    }
    document.querySelectorAll(".word-token.speaking").forEach((el) => el.classList.remove("speaking"));
    document.querySelectorAll(".passage-box.playing").forEach((el) => el.classList.remove("playing"));
  }

  function stopSpeech() {
    state.isPlayingAll = false;
    state.playQueue = [];
    state.playingPassageId = null;
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    clearSpeakingHighlights();
    updateAudioButtons();
  }

  function speakText(text, rateMultiplier = 1.0) {
    if (!("speechSynthesis" in window)) return;
    stopSpeech();
    const utt = new SpeechSynthesisUtterance(text);
    const v = getSelectedVoice();
    if (v) utt.voice = v;
    utt.lang = v?.lang || "en-GB";
    utt.rate = Math.max(0.5, Math.min(1.5, state.rate * rateMultiplier));
    window.speechSynthesis.speak(utt);
  }

  function speakPassage(passageId, onComplete) {
    if (!("speechSynthesis" in window)) {
      alert("المتصفح الحالي لا يدعم النطق الصوتي (Web Speech API).");
      return;
    }
    const passageObj = pages.flatMap((p) => p.passages).find((pas) => pas.id === passageId);
    if (!passageObj) return;

    window.speechSynthesis.cancel();
    clearSpeakingHighlights();

    state.playingPassageId = passageId;
    updateAudioButtons();

    const box = document.querySelector(`.passage-box[data-passage-id="${passageId}"]`);
    if (box) box.classList.add("playing");

    const tokens = box ? Array.from(box.querySelectorAll(".word-token")) : [];
    const utt = new SpeechSynthesisUtterance(passageObj.en);
    const v = getSelectedVoice();
    if (v) utt.voice = v;
    utt.lang = v?.lang || "en-GB";
    utt.rate = state.rate;

    let boundaryFired = false;
    utt.onboundary = (ev) => {
      if (ev.name !== "word") return;
      boundaryFired = true;
      if (fallbackTimer) {
        clearInterval(fallbackTimer);
        fallbackTimer = null;
      }
      const charIdx = ev.charIndex;
      let match = null;
      for (const tok of tokens) {
        const start = parseInt(tok.dataset.start, 10);
        const end = parseInt(tok.dataset.end, 10);
        if (charIdx >= start && charIdx <= end) {
          match = tok;
          break;
        }
      }
      if (match) {
        tokens.forEach((t) => t.classList.remove("speaking"));
        match.classList.add("speaking");
      }
    };

    // Graceful fallback if browser voice doesn't emit word boundaries
    let idx = 0;
    const approxMsPerWord = Math.max(210, Math.round(350 / state.rate));
    fallbackTimer = setInterval(() => {
      if (boundaryFired || !tokens.length) return;
      tokens.forEach((t) => t.classList.remove("speaking"));
      if (idx < tokens.length) {
        tokens[idx].classList.add("speaking");
        idx++;
      }
    }, approxMsPerWord);

    utt.onend = () => {
      clearSpeakingHighlights();
      if (state.repeatPassageId === passageId && !state.isPlayingAll) {
        speakPassage(passageId);
        return;
      }
      state.playingPassageId = null;
      updateAudioButtons();
      if (onComplete) onComplete();
    };

    utt.onerror = () => {
      clearSpeakingHighlights();
      state.playingPassageId = null;
      updateAudioButtons();
    };

    window.speechSynthesis.speak(utt);
  }

  function playFullStory() {
    if (state.isPlayingAll) {
      stopSpeech();
      return;
    }
    state.isPlayingAll = true;
    state.playQueue = [];
    pages.forEach((p) => {
      p.passages.forEach((pas) => {
        state.playQueue.push({ pageNumber: p.pageNumber, passageId: pas.id });
      });
    });
    playNextInQueue();
  }

  function playNextInQueue() {
    if (!state.isPlayingAll || !state.playQueue.length) {
      stopSpeech();
      return;
    }
    const next = state.playQueue.shift();
    if (!state.viewAllPages && state.currentPage !== next.pageNumber) {
      state.currentPage = next.pageNumber;
      renderStory();
    }
    updateAudioButtons();
    const box = document.querySelector(`.passage-box[data-passage-id="${next.passageId}"]`);
    if (box) box.scrollIntoView({ behavior: "smooth", block: "center" });
    speakPassage(next.passageId, playNextInQueue);
  }

  function updateAudioButtons() {
    if (state.isPlayingAll) {
      playAllIcon.textContent = "⏹";
      playAllLabel.textContent = "إيقاف القصة";
      stopAllBtn.hidden = false;
    } else {
      playAllIcon.textContent = "▶";
      playAllLabel.textContent = "تشغيل القصة كاملة";
      stopAllBtn.hidden = !state.playingPassageId;
    }

    document.querySelectorAll(".play-passage-btn").forEach((btn) => {
      const id = btn.dataset.passageId;
      const isPlaying = state.playingPassageId === id;
      btn.textContent = isPlaying ? "⏹ إيقاف المقطع" : "▶ تشغيل المقطع";
      btn.classList.toggle("btn-primary", !isPlaying);
      btn.classList.toggle("btn-outline", isPlaying);
    });
  }

  playAllBtn.addEventListener("click", playFullStory);
  stopAllBtn.addEventListener("click", stopSpeech);

  // Word tokenization
  function renderTokenizedText(text) {
    const frag = document.createDocumentFragment();
    const regex = /([A-Za-z]+(?:'[A-Za-z]+)?)/g;
    let lastIndex = 0;
    let m;
    while ((m = regex.exec(text)) !== null) {
      if (m.index > lastIndex) {
        frag.appendChild(document.createTextNode(text.slice(lastIndex, m.index)));
      }
      const word = m[1];
      const span = document.createElement("span");
      span.className = "word-token";
      span.textContent = word;
      span.dataset.word = word;
      span.dataset.key = word.toLowerCase();
      span.dataset.start = String(m.index);
      span.dataset.end = String(m.index + word.length);
      span.addEventListener("click", (e) => {
        e.stopPropagation();
        onWordClick(span, word);
      });
      frag.appendChild(span);
      lastIndex = regex.lastIndex;
    }
    if (lastIndex < text.length) {
      frag.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
    return frag;
  }

  function onWordClick(spanEl, rawWord) {
    const key = rawWord.toLowerCase();
    const entry = dictionary[key];

    document.querySelectorAll(".word-token.selected").forEach((el) => el.classList.remove("selected"));
    spanEl.classList.add("selected");
    state.selectedWordKey = key;

    popWord.textContent = rawWord;
    if (entry) {
      popPos.textContent = entry.pos;
      popAr.textContent = entry.ar;
      popEn.textContent = entry.en;
      if (entry.base) {
        popBase.textContent = `الأصل: ${entry.base}`;
        popBase.hidden = false;
      } else {
        popBase.hidden = true;
      }
    } else {
      popPos.textContent = "كلمة";
      popAr.textContent = "اضغطي استمع لسماع النطق";
      popEn.textContent = rawWord;
      popBase.hidden = true;
    }

    updateSaveBtnState();
    positionPopover(spanEl);

    if (autoSpeakCheckbox.checked) {
      speakText(rawWord, 0.92);
    }
  }

  function positionPopover(anchorEl) {
    popover.hidden = false;
    if (window.innerWidth <= 640) return; // CSS handles mobile bottom sheet
    const rect = anchorEl.getBoundingClientRect();
    const popRect = popover.getBoundingClientRect();
    let top = rect.bottom + 10;
    if (top + popRect.height > window.innerHeight - 12) {
      top = Math.max(12, rect.top - popRect.height - 10);
    }
    let left = rect.left;
    if (left + popRect.width > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - popRect.width - 12);
    }
    popover.style.top = `${top}px`;
    popover.style.left = `${left}px`;
  }

  function hidePopover() {
    popover.hidden = true;
    document.querySelectorAll(".word-token.selected").forEach((el) => el.classList.remove("selected"));
  }

  popCloseBtn.addEventListener("click", hidePopover);
  document.addEventListener("click", (e) => {
    if (!popover.hidden && !popover.contains(e.target) && !e.target.classList.contains("word-token")) {
      hidePopover();
    }
  });

  popSpeakBtn.addEventListener("click", () => {
    if (popWord.textContent) speakText(popWord.textContent, 0.9);
  });

  function updateSaveBtnState() {
    const saved = state.wordbook.includes(state.selectedWordKey);
    popSaveBtn.textContent = saved ? "⭐ محفوظة" : "☆ حفظ";
  }

  popSaveBtn.addEventListener("click", () => {
    const k = state.selectedWordKey;
    if (!k) return;
    if (state.wordbook.includes(k)) {
      state.wordbook = state.wordbook.filter((w) => w !== k);
    } else {
      state.wordbook.unshift(k);
    }
    localStorage.setItem("crazy_computer_wordbook", JSON.stringify(state.wordbook));
    updateSaveBtnState();
    renderWordbook();
  });

  // Custom crisp SVG illustrations per page
  function getSceneSVG(type) {
    const scenes = {
      intro: `<svg viewBox="0 0 600 210" xmlns="http://www.w3.org/2000/svg"><rect width="600" height="210" fill="#EFF6FF"/><circle cx="510" cy="48" r="28" fill="#FDE68A"/><rect x="210" y="38" width="180" height="115" rx="14" fill="#1E293B"/><rect x="224" y="52" width="152" height="82" rx="8" fill="#38BDF8"/><text x="300" y="98" text-anchor="middle" font-size="22" font-weight="bold" fill="#0F172A">HELLO GEORGE!</text><path d="M210 95 Q165 80 155 110" stroke="#1E293B" stroke-width="10" fill="none" stroke-linecap="round"/><path d="M390 95 Q435 80 445 110" stroke="#1E293B" stroke-width="10" fill="none" stroke-linecap="round"/><path d="M260 153 L250 190 M340 153 L350 190" stroke="#1E293B" stroke-width="10" stroke-linecap="round"/><polygon points="110,165 170,145 160,185" fill="#F59E0B"/><circle cx="145" cy="162" r="5" fill="#DC2626"/></svg>`,
      goal: `<svg viewBox="0 0 600 210" xmlns="http://www.w3.org/2000/svg"><rect width="600" height="210" fill="#F0FDF4"/><rect x="190" y="35" width="220" height="130" rx="12" fill="#0F172A"/><rect x="204" y="48" width="192" height="96" rx="6" fill="#16A34A"/><circle cx="300" cy="96" r="26" fill="none" stroke="#fff" stroke-width="3"/><text x="300" y="104" text-anchor="middle" font-size="24" font-weight="bold" fill="#FEF08A">GOAL!!</text><circle cx="115" cy="115" r="34" fill="#FDBA74"/><circle cx="104" cy="108" r="4" fill="#1E293B"/><circle cx="126" cy="108" r="4" fill="#1E293B"/><path d="M103 125 Q115 135 127 125" stroke="#1E293B" stroke-width="3" fill="none"/></svg>`,
      talking: `<svg viewBox="0 0 600 210" xmlns="http://www.w3.org/2000/svg"><rect width="600" height="210" fill="#EEF2FF"/><rect x="220" y="40" width="170" height="120" rx="14" fill="#334155"/><rect x="234" y="54" width="142" height="84" rx="8" fill="#E0F2FE"/><circle cx="280" cy="88" r="7" fill="#1E293B"/><circle cx="330" cy="88" r="7" fill="#1E293B"/><path d="M278 114 Q305 130 332 114" stroke="#1E293B" stroke-width="4" fill="none" stroke-linecap="round"/><rect x="415" y="26" width="150" height="50" rx="14" fill="#fff" stroke="#2563EB" stroke-width="3"/><text x="490" y="57" text-anchor="middle" font-size="16" font-weight="bold" fill="#2563EB">I am your friend!</text></svg>`,
      pizza: `<svg viewBox="0 0 600 210" xmlns="http://www.w3.org/2000/svg"><rect width="600" height="210" fill="#FFFBEB"/><rect x="210" y="34" width="170" height="115" rx="14" fill="#1E293B"/><rect x="224" y="48" width="142" height="80" rx="8" fill="#FEF3C7"/><text x="295" y="96" text-anchor="middle" font-size="22" font-weight="bold" fill="#B45309">YUM! PIZZA!</text><path d="M210 90 L130 115" stroke="#1E293B" stroke-width="10" stroke-linecap="round"/><polygon points="80,105 140,95 125,145" fill="#F59E0B"/><circle cx="115" cy="115" r="6" fill="#DC2626"/><circle cx="128" cy="108" r="5" fill="#DC2626"/><path d="M255 149 L245 190 M335 149 L355 190" stroke="#1E293B" stroke-width="10" stroke-linecap="round"/></svg>`,
      "library-walk": `<svg viewBox="0 0 600 210" xmlns="http://www.w3.org/2000/svg"><rect width="600" height="210" fill="#F8FAFC"/><rect x="40" y="160" width="520" height="24" rx="6" fill="#CBD5E1"/><rect x="380" y="38" width="170" height="122" rx="8" fill="#E2E8F0" stroke="#94A3B8" stroke-width="3"/><text x="465" y="72" text-anchor="middle" font-size="18" font-weight="bold" fill="#334155">LIBRARY</text><rect x="445" y="102" width="40" height="58" fill="#2563EB"/><rect x="170" y="65" width="90" height="65" rx="10" fill="#1E293B"/><path d="M195 130 L185 162 M235 130 L250 162" stroke="#1E293B" stroke-width="8" stroke-linecap="round"/></svg>`,
      "evil-power": `<svg viewBox="0 0 600 210" xmlns="http://www.w3.org/2000/svg"><rect width="600" height="210" fill="#1E1B4B"/><polygon points="120,40 155,95 135,95 165,155 110,105 130,105" fill="#FACC15"/><polygon points="470,40 445,95 465,95 435,155 490,105 470,105" fill="#FACC15"/><rect x="215" y="36" width="170" height="124" rx="14" fill="#334155" stroke="#EF4444" stroke-width="4"/><rect x="230" y="50" width="140" height="86" rx="8" fill="#0F172A"/><path d="M258 78 L285 90 M342 78 L315 90" stroke="#EF4444" stroke-width="5" stroke-linecap="round"/><path d="M265 118 Q300 105 335 118" stroke="#EF4444" stroke-width="5" fill="none"/></svg>`,
      supercomputer: `<svg viewBox="0 0 600 210" xmlns="http://www.w3.org/2000/svg"><rect width="600" height="210" fill="#0F172A"/><rect x="150" y="22" width="300" height="156" rx="16" fill="#1E293B" stroke="#38BDF8" stroke-width="4"/><text x="300" y="88" text-anchor="middle" font-size="22" font-weight="bold" fill="#38BDF8">SUPERCOMPUTER</text><text x="300" y="122" text-anchor="middle" font-size="16" font-weight="bold" fill="#FACC15">OF THE WORLD</text><circle cx="90" cy="165" r="18" fill="#FDBA74"/><circle cx="510" cy="165" r="18" fill="#FDBA74"/></svg>`,
      ending: `<svg viewBox="0 0 600 210" xmlns="http://www.w3.org/2000/svg"><rect width="600" height="210" fill="#DCFCE7"/><circle cx="515" cy="48" r="28" fill="#FACC15"/><rect x="0" y="145" width="600" height="65" fill="#22C55E"/><circle cx="205" cy="115" r="24" fill="#FDBA74"/><circle cx="395" cy="115" r="24" fill="#FDBA74"/><circle cx="300" cy="158" r="18" fill="#FFFFFF" stroke="#0F172A" stroke-width="3"/><text x="300" y="62" text-anchor="middle" font-size="20" font-weight="bold" fill="#166534">George &amp; Tommy — Friends!</text></svg>`
    };
    return scenes[type] || scenes.intro;
  }

  // Render Story
  function renderStory() {
    pagePills.innerHTML = "";
    pages.forEach((p) => {
      const btn = document.createElement("button");
      btn.className = `page-pill ${!state.viewAllPages && state.currentPage === p.pageNumber ? "active" : ""}`;
      btn.textContent = String(p.pageNumber);
      btn.addEventListener("click", () => {
        state.viewAllPages = false;
        state.currentPage = p.pageNumber;
        renderStory();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
      pagePills.appendChild(btn);
    });

    viewAllBtn.textContent = state.viewAllPages ? "عرض صفحة واحدة" : "عرض كل الصفحات";
    pageNavFooter.style.display = state.viewAllPages ? "none" : "flex";
    pageIndicator.textContent = `صفحة ${state.currentPage} من ${pages.length}`;
    prevPageBtn.disabled = state.currentPage <= 1;
    nextPageBtn.disabled = state.currentPage >= pages.length;

    const pagesToShow = state.viewAllPages
      ? pages
      : pages.filter((p) => p.pageNumber === state.currentPage);

    pagesContainer.innerHTML = "";

    pagesToShow.forEach((page) => {
      const card = document.createElement("article");
      card.className = "page-card";

      const showScan = !!state.showScanByPage[page.pageNumber];
      const header = document.createElement("div");
      header.className = "page-card-header";
      header.innerHTML = `
        <div class="page-titles">
          <h2>${page.sceneTitle}</h2>
          <p dir="rtl">${page.sceneTitleAr}</p>
        </div>
        <div class="control-group">
          <button class="btn btn-outline btn-xs toggle-scan-btn">${showScan ? "🎨 عرض الرسم التوضيحي" : "📄 عرض صفحة الكتاب الأصلية"}</button>
          <span class="page-badge">Page ${page.pageNumber} / ${pages.length}</span>
        </div>
      `;
      header.querySelector(".toggle-scan-btn").addEventListener("click", () => {
        state.showScanByPage[page.pageNumber] = !state.showScanByPage[page.pageNumber];
        renderStory();
      });
      card.appendChild(header);

      const visual = document.createElement("div");
      visual.className = "page-visual";
      if (showScan) {
        visual.innerHTML = `<div class="scene-scan-box"><img src="${page.scanImage}" alt="Book page ${page.pageNumber}" loading="lazy" /></div>`;
      } else {
        visual.innerHTML = `<div class="scene-svg-box">${getSceneSVG(page.illustration)}</div>`;
      }
      card.appendChild(visual);

      const list = document.createElement("div");
      list.className = "passages-list";

      page.passages.forEach((pas, idx) => {
        const box = document.createElement("div");
        box.className = "passage-box";
        box.dataset.passageId = pas.id;

        const toolbar = document.createElement("div");
        toolbar.className = "passage-toolbar";
        toolbar.dir = "rtl";
        const isRepeat = state.repeatPassageId === pas.id;
        const showTrans = !!state.showTransByPassage[pas.id];

        toolbar.innerHTML = `
          <div class="passage-actions">
            <button class="btn btn-primary btn-xs play-passage-btn" data-passage-id="${pas.id}">▶ تشغيل المقطع</button>
            <button class="btn ${isRepeat ? "btn-primary" : "btn-outline"} btn-xs repeat-btn" title="تكرار المقطع">🔁 ${isRepeat ? "تكرار مفعّل" : "تكرار"}</button>
          </div>
          <div class="passage-actions">
            <span class="muted">المقطع ${idx + 1}</span>
            <button class="btn btn-outline btn-xs trans-btn">${showTrans ? "إخفاء الترجمة" : "🌐 ترجمة المقطع"}</button>
          </div>
        `;

        toolbar.querySelector(".play-passage-btn").addEventListener("click", () => {
          if (state.playingPassageId === pas.id) {
            stopSpeech();
          } else {
            state.isPlayingAll = false;
            speakPassage(pas.id);
          }
        });

        toolbar.querySelector(".repeat-btn").addEventListener("click", () => {
          state.repeatPassageId = state.repeatPassageId === pas.id ? null : pas.id;
          renderStory();
        });

        toolbar.querySelector(".trans-btn").addEventListener("click", () => {
          state.showTransByPassage[pas.id] = !state.showTransByPassage[pas.id];
          renderStory();
        });

        box.appendChild(toolbar);

        const pText = document.createElement("p");
        pText.className = "passage-text";
        pText.appendChild(renderTokenizedText(pas.en));
        box.appendChild(pText);

        if (showTrans) {
          const trans = document.createElement("div");
          trans.className = "passage-translation";
          trans.dir = "rtl";
          trans.textContent = pas.ar;
          box.appendChild(trans);
        }

        list.appendChild(box);
      });

      card.appendChild(list);
      pagesContainer.appendChild(card);
    });

    updateAudioButtons();
  }

  prevPageBtn.addEventListener("click", () => {
    if (state.currentPage > 1) {
      state.currentPage--;
      renderStory();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  });

  nextPageBtn.addEventListener("click", () => {
    if (state.currentPage < pages.length) {
      state.currentPage++;
      renderStory();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  });

  viewAllBtn.addEventListener("click", () => {
    state.viewAllPages = !state.viewAllPages;
    renderStory();
  });

  // Render Activities (Pages 9 & 10)
  function renderActivities() {
    document.getElementById("toggle-activity-scans").addEventListener("click", () => {
      const drawer = document.getElementById("activity-scans-drawer");
      drawer.hidden = !drawer.hidden;
    });

    // 1. Before You Read vocab cards
    const vocabGrid = document.getElementById("vocab-cards-grid");
    vocabGrid.innerHTML = "";
    activities.beforeReadingWords.forEach((item) => {
      const card = document.createElement("div");
      card.className = "vocab-card";
      card.dir = "ltr";
      const cleanSpeechWord = item.word.replace(/\s*\(.*?\)/g, "");
      card.innerHTML = `
        <div class="vocab-top">
          <span class="vocab-word">${item.word}</span>
          <button class="btn btn-outline btn-xs speak-vocab-btn">🔊</button>
        </div>
        <div class="vocab-pos">${item.pos}</div>
        <div class="vocab-ar" dir="rtl">${item.ar}</div>
        <p class="vocab-ex">"${item.example}"</p>
      `;
      card.addEventListener("click", () => speakText(cleanSpeechWord, 0.9));
      vocabGrid.appendChild(card);
    });

    // 2. Matching Game
    renderMatchingGame();

    // 3. Comprehension Questions
    const compList = document.getElementById("comprehension-list");
    compList.innerHTML = "";
    activities.comprehensionQuestions.forEach((q, idx) => {
      const item = document.createElement("div");
      item.className = "comp-item";
      item.innerHTML = `
        <p class="comp-q-en" dir="ltr">${idx + 1}. ${q.en}</p>
        <p class="comp-q-ar">${q.ar}</p>
        <input type="text" class="comp-input" dir="ltr" placeholder="Write your answer in English here..." />
        <div class="control-group">
          <button class="btn btn-outline btn-xs listen-q-btn">🔊 استمع للسؤال</button>
          <button class="btn btn-primary btn-xs show-ans-btn">👁️ إظهار الإجابة النموذجية</button>
        </div>
        <div class="comp-answer" hidden>
          <p dir="ltr" style="margin:0 0 4px; font-weight:700;">${q.answerEn}</p>
          <p style="margin:0; font-size:0.9rem;">${q.answerAr}</p>
          <button class="btn btn-outline btn-xs listen-a-btn" style="margin-top:6px;">🔊 استمع للإجابة</button>
        </div>
      `;
      item.querySelector(".listen-q-btn").addEventListener("click", () => speakText(q.en, 0.9));
      const ansBox = item.querySelector(".comp-answer");
      item.querySelector(".show-ans-btn").addEventListener("click", () => {
        ansBox.hidden = !ansBox.hidden;
      });
      item.querySelector(".listen-a-btn").addEventListener("click", () => speakText(q.answerEn, 0.9));
      compList.appendChild(item);
    });
  }

  function renderMatchingGame() {
    const container = document.getElementById("matching-game");
    const scoreEl = document.getElementById("match-score");
    state.matchSelectedWord = null;
    state.matchedIds = new Set();
    scoreEl.textContent = "0 / 5";

    const words = activities.matchingQuiz;
    const options = [...words[0].options].sort(() => Math.random() - 0.5);

    container.innerHTML = `
      <div class="match-col" id="match-left"></div>
      <div class="match-col" id="match-right"></div>
    `;
    const leftCol = container.querySelector("#match-left");
    const rightCol = container.querySelector("#match-right");

    words.forEach((w) => {
      const btn = document.createElement("button");
      btn.className = "match-item";
      btn.dataset.id = w.id;
      btn.dataset.answerId = w.answerId;
      btn.innerHTML = `<span>${w.word}</span><span class="muted" style="font-size:0.82rem;">${w.wordAr}</span>`;
      btn.addEventListener("click", () => {
        if (state.matchedIds.has(w.id)) return;
        speakText(w.word, 0.9);
        leftCol.querySelectorAll(".match-item").forEach((b) => b.classList.remove("selected"));
        btn.classList.add("selected");
        state.matchSelectedWord = w;
      });
      leftCol.appendChild(btn);
    });

    options.forEach((opt) => {
      const btn = document.createElement("button");
      btn.className = "match-item";
      btn.dataset.optId = opt.id;
      btn.innerHTML = `<span>${opt.text}</span><span class="muted" style="font-size:0.82rem;">${opt.textAr}</span>`;
      btn.addEventListener("click", () => {
        if (!state.matchSelectedWord || btn.classList.contains("matched")) return;
        const target = state.matchSelectedWord;
        if (opt.id === target.answerId) {
          state.matchedIds.add(target.id);
          leftCol.querySelector(`[data-id="${target.id}"]`).classList.remove("selected");
          leftCol.querySelector(`[data-id="${target.id}"]`).classList.add("matched");
          btn.classList.add("matched");
          state.matchSelectedWord = null;
          scoreEl.textContent = `${state.matchedIds.size} / 5`;
          speakText(opt.text, 0.9);
        } else {
          btn.classList.add("wrong");
          setTimeout(() => btn.classList.remove("wrong"), 450);
        }
      });
      rightCol.appendChild(btn);
    });
  }

  document.getElementById("reset-match-btn").addEventListener("click", renderMatchingGame);

  // Wordbook
  function renderWordbook() {
    wordbookCount.textContent = String(state.wordbook.length);
    const query = (wordbookSearch.value || "").trim().toLowerCase();
    const list = state.wordbook.filter((w) => {
      if (!query) return true;
      const entry = dictionary[w];
      return w.includes(query) || (entry && entry.ar.includes(query));
    });

    wordbookGrid.innerHTML = "";
    if (!list.length) {
      wordbookGrid.innerHTML = `
        <div class="empty-state">
          <p style="font-size:1.05rem; font-weight:700; margin:0 0 6px;">قاموسكِ الشخصي فارغ حالياً</p>
          <p style="margin:0;">اضغطي على أي كلمة في القصة ثم اختاري <strong>☆ حفظ</strong> لإضافتها هنا للمراجعة.</p>
        </div>
      `;
      return;
    }

    list.forEach((k) => {
      const entry = dictionary[k] || { pos: "كلمة", ar: "", en: "" };
      const card = document.createElement("div");
      card.className = "vocab-card";
      card.dir = "ltr";
      card.innerHTML = `
        <div class="vocab-top">
          <span class="vocab-word">${k}</span>
          <div class="control-group">
            <button class="btn btn-outline btn-xs speak-wb-btn">🔊</button>
            <button class="btn btn-ghost btn-xs del-wb-btn" title="حذف">✕</button>
          </div>
        </div>
        <div class="vocab-pos">${entry.pos}</div>
        <div class="vocab-ar" dir="rtl">${entry.ar}</div>
        <p class="vocab-ex">${entry.en}</p>
      `;
      card.querySelector(".speak-wb-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        speakText(k, 0.9);
      });
      card.querySelector(".del-wb-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        state.wordbook = state.wordbook.filter((w) => w !== k);
        localStorage.setItem("crazy_computer_wordbook", JSON.stringify(state.wordbook));
        renderWordbook();
      });
      wordbookGrid.appendChild(card);
    });
  }

  wordbookSearch.addEventListener("input", renderWordbook);
  document.getElementById("clear-wordbook-btn").addEventListener("click", () => {
    if (!state.wordbook.length) return;
    state.wordbook = [];
    localStorage.setItem("crazy_computer_wordbook", "[]");
    renderWordbook();
  });

  // Init
  renderStory();
  renderActivities();
  renderWordbook();
})();
