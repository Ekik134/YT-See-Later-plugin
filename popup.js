const STORAGE_KEY = "watchLaterItems";

const pullBtn = document.getElementById("pullBtn");
const saveBtn = document.getElementById("saveBtn");
const urlInput = document.getElementById("url");
const titleInput = document.getElementById("title");
const noteInput = document.getElementById("note");
const statusEl = document.getElementById("status");
const countEl = document.getElementById("count");

const formScreen = document.getElementById("formScreen");
const listScreen = document.getElementById("listScreen");
const openListBtn = document.getElementById("openListBtn");
const backBtn = document.getElementById("backBtn");
const clearBtn = document.getElementById("clearBtn");

const cardsEl = document.getElementById("cards");
const emptyEl = document.getElementById("empty");

function setStatus(text, type = "") {
  statusEl.textContent = text;
  statusEl.className = "status " + type;
}

// ---------- 1. Подтягивание ссылки и названия ----------
pullBtn.addEventListener("click", async () => {
  setStatus("Читаю вкладку...");
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) {
      setStatus("Не удалось получить активную вкладку", "err");
      return;
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

        function clean(s) {
          return (s || "")
            .replace(/\s*-\s*YouTube\s*$/i, "")
            .replace(/\s+/g, " ")
            .trim();
        }

        function getTitleCandidates() {
          const out = [];
          const h1 = document.querySelector(
            "ytd-watch-metadata h1 yt-formatted-string, ytd-watch-metadata h1"
          );
          if (h1?.textContent) out.push(clean(h1.textContent));
          const meta = document.querySelector('meta[name="title"]');
          if (meta?.content) out.push(clean(meta.content));
          if (document.title) out.push(clean(document.title));
          return out.filter(Boolean);
        }

        let last = "";
        let stableCount = 0;
        let result = "";

        for (let i = 0; i < 20; i++) {
          const candidates = getTitleCandidates();

          if (candidates.length >= 2) {
            const unique = [...new Set(candidates)];
            if (unique.length === 1) {
              result = unique[0];
              break;
            }
          }

          const primary = candidates[0] || "";
          if (primary && primary === last) {
            stableCount++;
            if (stableCount >= 3) {
              result = primary;
              break;
            }
          } else {
            stableCount = 0;
            last = primary;
          }

          await sleep(100);
        }

        if (!result) {
          const candidates = getTitleCandidates();
          result = candidates[0] || "";
        }

        return { title: result, href: location.href };
      },
    });

    const data = results?.[0]?.result;
    if (!data) {
      setStatus("Скрипт не вернул данные", "err");
      return;
    }

    urlInput.value = data.href;
    titleInput.value = data.title || "";

    if (!/youtube\.com|youtu\.be/i.test(data.href)) {
      setStatus("Страница не похожа на YouTube", "err");
    } else {
      setStatus("Готово", "ok");
    }
  } catch (err) {
    console.error(err);
    setStatus("Ошибка: " + err.message, "err");
  }
});

// ---------- 2. Сохранение ----------
saveBtn.addEventListener("click", async () => {
  const url = urlInput.value.trim();
  const title = titleInput.value.trim();
  const note = noteInput.value.trim();

  if (!url) {
    setStatus("Нужна хотя бы ссылка", "err");
    return;
  }

  const item = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    url,
    title: title || url,
    note,
    savedAt: new Date().toISOString(),
  };

  try {
    const stored = await chrome.storage.local.get(STORAGE_KEY);
    const items = stored[STORAGE_KEY] || [];

    if (items.some((x) => x.url === item.url)) {
      setStatus("Это видео уже в списке", "err");
      return;
    }

    items.push(item);
    await chrome.storage.local.set({ [STORAGE_KEY]: items });

    setStatus("Сохранено ✓", "ok");
    noteInput.value = "";
    await updateCount();
  } catch (err) {
    console.error(err);
    setStatus("Ошибка сохранения: " + err.message, "err");
  }
});

// ---------- 3. Счётчик ----------
async function updateCount() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  const items = stored[STORAGE_KEY] || [];
  countEl.textContent = `В списке: ${items.length}`;
}

// ---------- 4. Рендер списка ----------
function formatDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d)) return "";
  return d.toLocaleDateString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function render(items) {
  cardsEl.innerHTML = "";

  const sorted = [...items].sort(
    (a, b) => new Date(b.savedAt) - new Date(a.savedAt)
  );

  if (sorted.length === 0) {
    emptyEl.hidden = false;
    return;
  }
  emptyEl.hidden = true;

  for (const item of sorted) {
    // Карточка — контейнер div
    const card = document.createElement("div");
    card.className = "card";
    card.dataset.id = item.id;

    // Ссылка на видео (занимает всю верхнюю часть карточки)
    const link = document.createElement("a");
    link.className = "card-link";
    link.href = item.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";

    const title = document.createElement("div");
    title.className = "card-title";
    title.textContent = item.title || item.url;
    link.appendChild(title);

    if (item.note) {
      const note = document.createElement("div");
      note.className = "card-note";
      note.textContent = item.note;
      link.appendChild(note);
    }

    card.appendChild(link);

    // Нижняя строка: url + дата + кнопка удаления
    const meta = document.createElement("div");
    meta.className = "card-meta";

    const url = document.createElement("span");
    url.className = "card-url";
    url.textContent = item.url;

    const date = document.createElement("span");
    date.textContent = formatDate(item.savedAt);

    const delBtn = document.createElement("button");
    delBtn.className = "delete";
    delBtn.textContent = "Удалить";
    delBtn.title = "Удалить из списка";
    delBtn.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      await deleteItem(item);
    });

    meta.appendChild(url);
    meta.appendChild(date);
    meta.appendChild(delBtn);
    card.appendChild(meta);

    cardsEl.appendChild(card);
  }
}

async function loadAndRender() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  render(stored[STORAGE_KEY] || []);
}

// ---------- 5. Удаление одного элемента ----------
async function deleteItem(item) {
  // Простое подтверждение (можно заменить на кастомное окно)
  const ok = confirm(`Удалить «${item.title || item.url}» из списка?`);
  if (!ok) return;

  try {
    const stored = await chrome.storage.local.get(STORAGE_KEY);
    const items = stored[STORAGE_KEY] || [];
    const next = items.filter((x) => x.id !== item.id);
    await chrome.storage.local.set({ [STORAGE_KEY]: next });
    render(next);
    await updateCount();
  } catch (err) {
    console.error(err);
  }
}

// ---------- 6. Очистка всего списка ----------
clearBtn.addEventListener("click", async () => {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  const items = stored[STORAGE_KEY] || [];
  if (items.length === 0) return;

  const ok = confirm(`Очистить весь список (${items.length} видео)?`);
  if (!ok) return;

  try {
    await chrome.storage.local.set({ [STORAGE_KEY]: [] });
    render([]);
    await updateCount();
  } catch (err) {
    console.error(err);
  }
});

// ---------- 7. Переключение экранов ----------
openListBtn.addEventListener("click", async () => {
  formScreen.hidden = true;
  listScreen.hidden = false;
  await loadAndRender();
});

backBtn.addEventListener("click", () => {
  listScreen.hidden = true;
  formScreen.hidden = false;
  updateCount();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[STORAGE_KEY] && !listScreen.hidden) {
    render(changes[STORAGE_KEY].newValue || []);
  }
});

updateCount();