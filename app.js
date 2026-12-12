(() => {
  const { pages, activities, dictionary } = window.STORY_DATA;
  const manifest = window.AUDIO_MANIFEST || { passages: {}, words: {} };

  const state = {
    showTransByPassage: {},
    showAllTrans: false,
    repeatPassageId: null,
    playingPassageId: null,
    isPlayingAll: false,
    playQueue: [],
    selectedWordKey: null,
    wordbook: JSON.parse(localStorage.getItem("crazy_computer_wordbook") || "[]"),
    rate: parseFloat(localStorage.getItem("crazy_computer_rate") || "1.0"),
    matchSelectedWord: null,
    matchedIds: new Set(),
    showVocabTransAll: false,
    showVocabTransByIdx: {},
    showMatchTrans: false
  };

  // Dedicated studio audio players
  const passageAudio = new Audio();
  const wordAudio = new Audio();
  let syncRafId = null;

  // DOM refs
  const storyContainer = document.getElementById("story-continuous-container");
  const playAllBtn = document.getElementById("play-all-btn");
  const playAllLabel = document.getElementById("play-all-label");
  const stopAllBtn = document.getElementById("stop-all-btn");
  const speedSelect = document.getElementById("speed-select");
  const autoSpeakCheckbox = document.getElementById("auto-speak-word");
  const showAllTransCheckbox = document.getElementById("show-all-trans");

  const popover = document.getElementById("word-popover");
  const popWord = document.getElementById("pop-word");
  const popPos = document.getElementById("pop-pos");
  const popAr = document.getElementById("pop-ar");
  const popEn = document.getElementById("pop-en");
  const popBase = document.getElementById("pop-base");
  const popSpeakBtn = document.getElementById("pop-speak-btn");
  const popSaveBtn = document.getElementById("pop-save-btn");
  const popCloseBtn = document.getElementById("pop-close-btn");

  const scanModal = document.getElementById("scan-modal");
  const scanModalImg = document.getElementById("scan-modal-img");
  const scanModalTitle = document.getElementById("scan-modal-title");
  const scanModalClose = document.getElementById("scan-modal-close");
  const scanModalBackdrop = document.getElementById("scan-modal-backdrop");

  const wordbookCount = document.getElementById("wordbook-count");
  const wordbookGrid = document.getElementById("wordbook-grid");
  const wordbookSearch = document.getElementById("wordbook-search");

  // Theme
  const themeToggle = document.getElementById("theme-toggle");
  if (localStorage.getItem("crazy_computer_theme") === "dark") {
    document.body.classList.add("theme-dark");
  }
  themeToggle.addEventListener("click", () => {
    const isDark = document.body.classList.toggle("theme-dark");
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

  // Speed & Global Translation Toggle
  speedSelect.value = String(state.rate);
  speedSelect.addEventListener("change", () => {
    state.rate = parseFloat(speedSelect.value);
    localStorage.setItem("crazy_computer_rate", String(state.rate));
    passageAudio.playbackRate = state.rate;
  });

  showAllTransCheckbox.addEventListener("change", () => {
    state.showAllTrans = showAllTransCheckbox.checked;
    pages.forEach((p) => p.passages.forEach((pas) => {
      state.showTransByPassage[pas.id] = state.showAllTrans;
    }));
    renderStory();
  });

  // Modal for original book page scan
  function openScanModal(src, title) {
    scanModalImg.src = src;
    scanModalTitle.textContent = title;
    scanModal.hidden = false;
  }
  function closeScanModal() {
    scanModal.hidden = true;
    scanModalImg.src = "";
  }
  scanModalClose.addEventListener("click", closeScanModal);
  scanModalBackdrop.addEventListener("click", closeScanModal);

  // Audio playback helpers (Studio Neural MP3s + exact millisecond word sync)
  function clearSpeakingHighlights() {
    if (syncRafId) {
      cancelAnimationFrame(syncRafId);
      syncRafId = null;
    }
    document.querySelectorAll(".word-token.speaking").forEach((el) => el.classList.remove("speaking"));
    document.querySelectorAll(".passage-box.playing").forEach((el) => el.classList.remove("playing"));
  }

  function stopAllAudio() {
    state.isPlayingAll = false;
    state.playQueue = [];
    state.playingPassageId = null;
    passageAudio.pause();
    passageAudio.currentTime = 0;
    wordAudio.pause();
    clearSpeakingHighlights();
    updateAudioButtons();
  }

  function playAudioFile(src, rate = 1.0) {
    wordAudio.pause();
    wordAudio.src = src;
    wordAudio.playbackRate = rate;
    wordAudio.play().catch(() => {});
  }

  function speakWord(rawWord) {
    const key = rawWord.replace(/\s*\(.*?\)/g, "").trim().toLowerCase();
    const mapped = manifest.words && manifest.words[key];
    if (mapped) {
      playAudioFile(mapped, 1.0);
    } else if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(key);
      utt.lang = "en-US";
      window.speechSynthesis.speak(utt);
    }
  }

  function playPassage(passageId, onComplete) {
    passageAudio.pause();
    clearSpeakingHighlights();

    state.playingPassageId = passageId;
    updateAudioButtons();

    const box = document.querySelector(`.passage-box[data-passage-id="${passageId}"]`);
    if (box) box.classList.add("playing");

    const tokens = box ? Array.from(box.querySelectorAll(".word-token")) : [];
    const timings = (manifest.passages && manifest.passages[passageId]) || [];

    // Align timing entries sequentially to rendered word tokens
    const aligned = [];
    let tokCursor = 0;
    for (const tm of timings) {
      const cleanT = tm.t.toLowerCase().replace(/[^a-z']/g, "");
      if (!cleanT) continue;
      for (let j = tokCursor; j < Math.min(tokCursor + 4, tokens.length); j++) {
        const cleanTok = tokens[j].dataset.key.replace(/[^a-z']/g, "");
        if (cleanTok === cleanT || cleanTok.startsWith(cleanT) || cleanT.startsWith(cleanTok)) {
          aligned.push({ el: tokens[j], start: tm.s, end: tm.s + Math.max(tm.d, 0.14) });
          tokCursor = j + 1;
          break;
        }
      }
    }

    passageAudio.src = `assets/audio/passages/${passageId}.mp3`;
    passageAudio.playbackRate = state.rate;

    const syncLoop = () => {
      if (state.playingPassageId !== passageId || passageAudio.paused) return;
      const t = passageAudio.currentTime;
      let activeEl = null;
      for (const item of aligned) {
        if (t >= item.start && t <= item.end + 0.06) {
          activeEl = item.el;
          break;
        }
      }
      if (activeEl) {
        tokens.forEach((el) => {
          if (el !== activeEl) el.classList.remove("speaking");
        });
        activeEl.classList.add("speaking");
      }
      syncRafId = requestAnimationFrame(syncLoop);
    };

    passageAudio.onplay = () => {
      syncRafId = requestAnimationFrame(syncLoop);
    };

    passageAudio.onended = () => {
      clearSpeakingHighlights();
      if (state.repeatPassageId === passageId && !state.isPlayingAll) {
        playPassage(passageId);
        return;
      }
      state.playingPassageId = null;
      updateAudioButtons();
      if (onComplete) onComplete();
    };

    passageAudio.onerror = () => {
      clearSpeakingHighlights();
      state.playingPassageId = null;
      updateAudioButtons();
    };

    passageAudio.play().catch(() => {
      clearSpeakingHighlights();
      state.playingPassageId = null;
      updateAudioButtons();
    });
  }

  function playFullStory() {
    if (state.isPlayingAll) {
      stopAllAudio();
      return;
    }
    state.isPlayingAll = true;
    state.playQueue = pages.flatMap((p) => p.passages.map((pas) => pas.id));
    playNextInQueue();
  }

  function playNextInQueue() {
    if (!state.isPlayingAll || !state.playQueue.length) {
      stopAllAudio();
      return;
    }
    const nextId = state.playQueue.shift();
    updateAudioButtons();
    const box = document.querySelector(`.passage-box[data-passage-id="${nextId}"]`);
    if (box) box.scrollIntoView({ behavior: "smooth", block: "center" });
    playPassage(nextId, playNextInQueue);
  }

  function updateAudioButtons() {
    if (state.isPlayingAll) {
      playAllLabel.textContent = "إيقاف القراءة";
      stopAllBtn.hidden = false;
    } else {
      playAllLabel.textContent = "الاستماع للقصة كاملة";
      stopAllBtn.hidden = !state.playingPassageId;
    }

    document.querySelectorAll(".play-passage-btn").forEach((btn) => {
      const id = btn.dataset.passageId;
      const isPlaying = state.playingPassageId === id;
      btn.textContent = isPlaying ? "إيقاف المقطع" : "استماع للمقطع";
      btn.classList.toggle("btn-primary", !isPlaying);
      btn.classList.toggle("btn-outline", isPlaying);
    });
  }

  playAllBtn.addEventListener("click", playFullStory);
  stopAllBtn.addEventListener("click", stopAllAudio);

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
      popAr.textContent = "استمعي للنطق";
      popEn.textContent = rawWord;
      popBase.hidden = true;
    }

    updateSaveBtnState();
    positionPopover(spanEl);

    if (autoSpeakCheckbox.checked) {
      speakWord(rawWord);
    }
  }

  function positionPopover(anchorEl) {
    popover.hidden = false;
    if (window.innerWidth <= 640) return;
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
    if (popWord.textContent) speakWord(popWord.textContent);
  });

  function updateSaveBtnState() {
    const saved = state.wordbook.includes(state.selectedWordKey);
    popSaveBtn.textContent = saved ? "محفوظة" : "حفظ";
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

  // Render ENTIRE story continuously (all 8 pages in one smooth flow)
  function renderStory() {
    storyContainer.innerHTML = "";
    let globalPassageNum = 0;

    pages.forEach((page) => {
      const section = document.createElement("section");
      section.className = "page-section";

      const divider = document.createElement("div");
      divider.className = "page-divider";
      divider.innerHTML = `
        <div class="page-divider-left">
          <span class="page-num-label">Page ${page.pageNumber}</span>
          <h2 class="page-section-title">${page.sceneTitle}</h2>
        </div>
        <button class="scan-link-btn" dir="rtl">عرض صفحة الكتاب (${page.pageNumber})</button>
      `;
      divider.querySelector(".scan-link-btn").addEventListener("click", () => {
        openScanModal(page.scanImage, `صفحة الكتاب الأصلية — صفحة ${page.pageNumber}`);
      });
      section.appendChild(divider);

      if (page.illustrationImage) {
        const fig = document.createElement("figure");
        fig.className = "story-figure";
        fig.innerHTML = `
          <img src="${page.illustrationImage}" alt="${page.sceneTitle}" loading="lazy" />
          ${page.illustrationCaption ? `<figcaption>${page.illustrationCaption}</figcaption>` : ""}
        `;
        section.appendChild(fig);
      }

      page.passages.forEach((pas) => {
        globalPassageNum++;
        const box = document.createElement("div");
        box.className = "passage-box";
        box.dataset.passageId = pas.id;
        if (state.playingPassageId === pas.id) box.classList.add("playing");

        const toolbar = document.createElement("div");
        toolbar.className = "passage-toolbar";
        toolbar.dir = "rtl";
        const isRepeat = state.repeatPassageId === pas.id;
        const showTrans = !!state.showTransByPassage[pas.id];

        toolbar.innerHTML = `
          <div class="passage-actions">
            <button class="btn btn-primary btn-xs play-passage-btn" data-passage-id="${pas.id}">استماع للمقطع</button>
            <button class="btn ${isRepeat ? "btn-primary" : "btn-outline"} btn-xs repeat-btn">${isRepeat ? "التكرار مفعّل" : "تكرار"}</button>
          </div>
          <div class="passage-actions">
            <span class="muted">المقطع ${globalPassageNum}</span>
            <button class="btn btn-outline btn-xs trans-btn">${showTrans ? "إخفاء الترجمة" : "الترجمة"}</button>
          </div>
        `;

        toolbar.querySelector(".play-passage-btn").addEventListener("click", () => {
          if (state.playingPassageId === pas.id) {
            stopAllAudio();
          } else {
            state.isPlayingAll = false;
            playPassage(pas.id);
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

        section.appendChild(box);
      });

      storyContainer.appendChild(section);
    });

    updateAudioButtons();
  }

  // Render Activities
  function renderVocabCards() {
    const vocabGrid = document.getElementById("vocab-cards-grid");
    const toggleBtn = document.getElementById("toggle-vocab-trans-btn");
    if (toggleBtn) {
      toggleBtn.textContent = state.showVocabTransAll ? "إخفاء الترجمة" : "إظهار الترجمة";
    }
    vocabGrid.innerHTML = "";
    activities.beforeReadingWords.forEach((item, idx) => {
      const showAr = state.showVocabTransAll || !!state.showVocabTransByIdx[idx];
      const card = document.createElement("div");
      card.className = "vocab-card";
      card.dir = "ltr";
      card.innerHTML = `
        <div class="vocab-top">
          <span class="vocab-word">${item.word}</span>
          <div class="control-group">
            <button class="btn btn-outline btn-xs speak-v-btn">استمع</button>
            <button class="btn btn-ghost btn-xs reveal-v-btn">${showAr ? "إخفاء" : "المعنى"}</button>
          </div>
        </div>
        <div class="vocab-pos">${item.pos}</div>
        ${showAr ? `<div class="vocab-ar" dir="rtl">${item.ar}</div>` : ""}
        <p class="vocab-ex">"${item.example}"</p>
      `;
      card.querySelector(".speak-v-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        speakWord(item.word);
      });
      card.querySelector(".reveal-v-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        state.showVocabTransByIdx[idx] = !showAr;
        renderVocabCards();
      });
      card.addEventListener("click", () => speakWord(item.word));
      vocabGrid.appendChild(card);
    });
  }

  function renderActivities() {
    document.getElementById("toggle-activity-scans").addEventListener("click", () => {
      const drawer = document.getElementById("activity-scans-drawer");
      drawer.hidden = !drawer.hidden;
    });

    document.getElementById("toggle-vocab-trans-btn").addEventListener("click", () => {
      state.showVocabTransAll = !state.showVocabTransAll;
      state.showVocabTransByIdx = {};
      renderVocabCards();
    });

    document.getElementById("toggle-match-trans-btn").addEventListener("click", () => {
      state.showMatchTrans = !state.showMatchTrans;
      document.getElementById("toggle-match-trans-btn").textContent = state.showMatchTrans ? "إخفاء الترجمة" : "إظهار الترجمة";
      document.querySelectorAll(".match-trans").forEach((el) => {
        el.hidden = !state.showMatchTrans;
      });
    });

    renderVocabCards();
    renderMatchingGame();

    const compList = document.getElementById("comprehension-list");
    compList.innerHTML = "";
    activities.comprehensionQuestions.forEach((q, idx) => {
      const item = document.createElement("div");
      item.className = "comp-item";
      item.innerHTML = `
        <p class="comp-q-en" dir="ltr">${idx + 1}. ${q.en}</p>
        <p class="comp-q-ar" hidden>${q.ar}</p>
        <input type="text" class="comp-input" dir="ltr" placeholder="Write your answer in English..." />
        <div class="control-group">
          <button class="btn btn-outline btn-xs listen-q-btn">استماع للسؤال</button>
          <button class="btn btn-ghost btn-xs trans-q-btn">ترجمة السؤال</button>
          <button class="btn btn-primary btn-xs show-ans-btn">عرض الإجابة النموذجية</button>
        </div>
        <div class="comp-answer" hidden>
          <p dir="ltr" style="margin:0 0 4px; font-weight:600;">${q.answerEn}</p>
          <p style="margin:0; font-size:0.9rem;">${q.answerAr}</p>
          <button class="btn btn-outline btn-xs listen-a-btn" style="margin-top:8px;">استماع للإجابة</button>
        </div>
      `;
      item.querySelector(".listen-q-btn").addEventListener("click", () => playAudioFile(`assets/audio/activities/${q.id}_q.mp3`, state.rate));
      const qArEl = item.querySelector(".comp-q-ar");
      const transQBtn = item.querySelector(".trans-q-btn");
      transQBtn.addEventListener("click", () => {
        qArEl.hidden = !qArEl.hidden;
        transQBtn.textContent = qArEl.hidden ? "ترجمة السؤال" : "إخفاء الترجمة";
      });
      const ansBox = item.querySelector(".comp-answer");
      item.querySelector(".show-ans-btn").addEventListener("click", () => {
        ansBox.hidden = !ansBox.hidden;
      });
      item.querySelector(".listen-a-btn").addEventListener("click", () => playAudioFile(`assets/audio/activities/${q.id}_a.mp3`, state.rate));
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
      btn.innerHTML = `<span>${w.word}</span><span class="muted match-trans" style="font-size:0.82rem;" ${state.showMatchTrans ? "" : "hidden"}>${w.wordAr}</span>`;
      btn.addEventListener("click", () => {
        if (state.matchedIds.has(w.id)) return;
        speakWord(w.word);
        leftCol.querySelectorAll(".match-item").forEach((b) => b.classList.remove("selected"));
        btn.classList.add("selected");
        state.matchSelectedWord = w;
      });
      leftCol.appendChild(btn);
    });

    options.forEach((opt) => {
      const btn = document.createElement("button");
      btn.className = "match-item";
      btn.innerHTML = `<span>${opt.text}</span><span class="muted match-trans" style="font-size:0.82rem;" ${state.showMatchTrans ? "" : "hidden"}>${opt.textAr}</span>`;
      btn.addEventListener("click", () => {
        if (!state.matchSelectedWord || btn.classList.contains("matched")) return;
        const target = state.matchSelectedWord;
        if (opt.id === target.answerId) {
          state.matchedIds.add(target.id);
          const leftBtn = leftCol.querySelector(`[data-id="${target.id}"]`);
          leftBtn.classList.remove("selected");
          leftBtn.classList.add("matched");
          btn.classList.add("matched");
          state.matchSelectedWord = null;
          scoreEl.textContent = `${state.matchedIds.size} / 5`;
          speakWord(opt.text);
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
          <p style="font-size:1rem; font-weight:600; margin:0 0 6px;">لا توجد كلمات محفوظة حالياً</p>
          <p style="margin:0;">اضغطي على أي كلمة أثناء القراءة ثم اختاري <strong>حفظ</strong> لإضافتها هنا.</p>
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
            <button class="btn btn-outline btn-xs speak-wb-btn">استمع</button>
            <button class="btn btn-ghost btn-xs del-wb-btn" title="حذف">&times;</button>
          </div>
        </div>
        <div class="vocab-pos">${entry.pos}</div>
        <div class="vocab-ar" dir="rtl">${entry.ar}</div>
        <p class="vocab-ex">${entry.en}</p>
      `;
      card.querySelector(".speak-wb-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        speakWord(k);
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
