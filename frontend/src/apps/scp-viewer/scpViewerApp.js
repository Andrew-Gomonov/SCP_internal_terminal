import { sanitize } from "../../../sanitize.js";

const CACHE_TTL_MS = 10 * 60 * 1000;

export function createScpViewerApp({ bus, store, windowManager, cache, i18n }) {
  const windowElement = document.getElementById("scp-window");
  const header = document.getElementById("scp-window-header");
  const resizer = document.getElementById("scp-window-resizer");
  const openButton = document.getElementById("scp-open-button");
  const downloadButton = document.getElementById("scp-download-button");
  const backButton = document.getElementById("scp-back-button");
  const forwardButton = document.getElementById("scp-forward-button");
  const inputField = document.getElementById("scp-input");
  const statusPanel = document.getElementById("scp-status");
  const articleContainer = document.getElementById("scp-article");
  const licenseNote = document.getElementById("scp-license");

  if (
    !windowElement ||
    !header ||
    !resizer ||
    !openButton ||
    !downloadButton ||
    !backButton ||
    !forwardButton ||
    !inputField ||
    !statusPanel ||
    !articleContainer ||
    !licenseNote
  ) {
    throw new Error("SCP Viewer DOM structure is incomplete.");
  }

  const windowId = "scp-viewer";
  let currentArticle = null;
  let imageModal = null;
  const historyState = {
    back: [],
    forward: [],
    current: null,
  };
  const MAX_HISTORY_ENTRIES = 50;
  const subscriptions = [];

  windowManager.registerWindow(windowId, {
    element: windowElement,
    header,
    resizer,
    defaultBounds: { width: Math.min(window.innerWidth - 40, 960), height: Math.min(window.innerHeight - 80, 520) },
    taskbar: {
      label: i18n.t("app.scpViewer.label"),
      iconClass: "taskbar-icon-scp",
    },
  });

  initialize();

  return {
    destroy,
  };

  function initialize() {
    openButton.addEventListener("click", handleOpenRequest);
    downloadButton.addEventListener("click", handleDownload);
    backButton.addEventListener("click", handleBackNavigation);
    forwardButton.addEventListener("click", handleForwardNavigation);
    inputField.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        handleOpenRequest();
      }
    });
    windowElement.addEventListener("mousedown", () => windowManager.focus(windowId));
    articleContainer.addEventListener("click", handleArticleClick);

    subscriptions.push(
      bus.on("app:launch", ({ appId }) => {
        if (appId === windowId) {
          windowManager.open(windowId);
        }
      }),
      bus.on("desktop:icon-open", ({ iconId }) => {
        if (iconId === windowId) {
          windowManager.open(windowId);
        }
      }),
    );

    syncState({
      status: null,
      isError: false,
      history: {
        back: [],
        forward: [],
        current: null,
      },
    });
    toggleSection(articleContainer, false);
    toggleSection(licenseNote, false);
    updateHistoryButtons();
  }

  function destroy() {
    openButton.removeEventListener("click", handleOpenRequest);
    downloadButton.removeEventListener("click", handleDownload);
    articleContainer.removeEventListener("click", handleArticleClick);
    subscriptions.forEach((unsubscribe) => unsubscribe && unsubscribe());
  }

  async function handleOpenRequest() {
    try {
      const url = buildUrl(inputField.value);
      await loadArticleFromUrl(url, false);
    } catch (error) {
      console.error(error);
      setStatus(error.message, true);
    }
  }

  function handleDownload() {
    if (!currentArticle) {
      setStatus(i18n.t("viewer.status.noArticle"), true);
      return;
    }
    const text = htmlToText(currentArticle.html);
    const scpId = currentArticle.id || "SCP-ARTICLE";
    const blob = new Blob([text], { type: "text/plain" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${scpId}.txt`;
    document.body.appendChild(link);
    link.click();
    URL.revokeObjectURL(link.href);
    link.remove();
  }

  function handleArticleClick(event) {
    const link = event.target.closest("a[data-original-image]");
    if (!link) return;
    event.preventDefault();
    const src = link.dataset.fullImage || link.href;
    const alt = link.dataset.caption || link.textContent || "";
    openImageModal(src, alt);
  }

  async function loadArticleFromUrl(url, fromNav = false, options = {}) {
    const { historyAction = historyState.current ? "push" : "replace", historyPlan = null } = options;
    const plan = historyPlan || prepareHistory(historyAction);

    if ((historyAction === "back" || historyAction === "forward") && (!plan || !plan.target)) {
      updateHistoryButtons();
      return;
    }

    const requestedUrl =
      historyAction === "back" || historyAction === "forward"
        ? plan?.target?.url || url
        : url;

    try {
      toggleSection(articleContainer, false);
      toggleSection(licenseNote, false);
      articleContainer.innerHTML = "";
      currentArticle = null;
      setStatus(
        fromNav ? i18n.t("viewer.status.loadingAdjacent") : i18n.t("viewer.status.loading"),
        false,
      );
      windowManager.focus(windowId);
      const article = await fetchArticle(requestedUrl);
      currentArticle = article;
      renderArticle(article);
      const entryUrl = article.sourceUrl || requestedUrl;
      inputField.value = article.id || entryUrl;
      const title = article.title || article.id || "SCP";
      setStatus(
        article.cached
          ? i18n.t("viewer.status.readyCached", { title })
          : i18n.t("viewer.status.ready", { title }),
        false,
      );
      const historyEntry = {
        url: entryUrl,
        id: article.id || null,
        title: article.title || article.id || entryUrl,
      };
      if (plan) {
        historyState.back = plan.back;
        historyState.forward = plan.forward;
        historyState.current = historyEntry;
      } else {
        historyState.current = historyEntry;
      }
      updateHistoryButtons();
      syncState({
        currentArticle: serializeArticle(article),
        history: {
          back: historyState.back.map((entry) => ({ ...entry })),
          forward: historyState.forward.map((entry) => ({ ...entry })),
          current: historyState.current ? { ...historyState.current } : null,
        },
      });
    } catch (error) {
      console.error(error);
      setStatus(error.message, true);
      updateHistoryButtons();
    }
  }

  async function fetchArticle(url) {
    const cachedArticle = cache?.get(url);
    if (cachedArticle) {
      return { ...cachedArticle, cached: true };
    }
    const response = await fetch(`/api/fetch?url=${encodeURIComponent(url)}`);
    if (!response.ok) {
      let detail = "";
      try {
        const payload = await response.clone().json();
        detail = payload.message || payload.description || "";
      } catch {
        try {
          detail = await response.text();
        } catch {
          detail = "";
        }
      }
      throw new Error(translateError(response.status, detail));
    }
    const payload = await response.json();
    cache?.set(url, payload, CACHE_TTL_MS);
    return payload;
  }

  function renderArticle(article) {
    articleContainer.innerHTML = "";
    toggleSection(articleContainer, true);
    toggleSection(licenseNote, false);

    const header = document.createElement("div");
    header.className = "article-header";

    const titleRow = document.createElement("div");
    titleRow.className = "article-title-row";

    const titleEl = document.createElement("h1");
    titleEl.textContent = article.title || article.id || "SCP Article";
    titleRow.appendChild(titleEl);

    if (article.id) {
      const badge = document.createElement("span");
      badge.className = "scp-badge";
      badge.textContent = article.id;
      titleRow.appendChild(badge);
    }

    header.appendChild(titleRow);

    const body = document.createElement("div");
    body.className = "article-body";

    const contentWrapper = document.createElement("div");
    contentWrapper.className = "article-content";

    const fragment = sanitize(article.html);
    if (fragment.childNodes.length) {
      expandCollapsibles(fragment);
      contentWrapper.appendChild(fragment);
    } else {
      const empty = document.createElement("div");
      empty.className = "article-empty";
      empty.textContent = i18n.t("viewer.content.empty");
      contentWrapper.appendChild(empty);
    }

    const galleryItems = extractGalleryItems(contentWrapper, article.images || []);
    const navLinks = extractNavigationLinks(contentWrapper, article);

    attachArticleLinkHandlers(contentWrapper, article);
    body.appendChild(contentWrapper);

    if (galleryItems.length) {
      body.appendChild(renderGallery(galleryItems));
    }

    if (navLinks) {
      const pagination = renderPagination(navLinks, article);
      if (pagination) {
        body.appendChild(pagination);
      }
    }

    articleContainer.append(header, body);
  }

  function attachArticleLinkHandlers(container, article) {
    const navLinks = container.querySelectorAll("a[href]");
    navLinks.forEach((link) => {
      const rawHref = link.getAttribute("href") || "";
      if (!rawHref || rawHref.startsWith("#")) {
        return;
      }
      const targetUrl = resolveArticleUrl(rawHref, article.sourceUrl);
      if (!targetUrl) {
        return;
      }
      if (isInternalArticleUrl(targetUrl)) {
        link.addEventListener("click", (event) => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
            return;
          }
          event.preventDefault();
          loadArticleFromUrl(targetUrl.href, true);
        });
      } else {
        link.setAttribute("target", "_blank");
        link.setAttribute("rel", "noopener");
      }
    });
  }

  function extractGalleryItems(container, images) {
    const figures = Array.from(
      container.querySelectorAll(
        ".scp-image-block, figure, .image-block, .rimg, .scp-image-container",
      ),
    );
    const uniqueImages = Array.isArray(images)
      ? Array.from(new Set(images.filter(Boolean)))
      : [];
    if (!figures.length && uniqueImages.length === 0) {
      return [];
    }

    const metadata = [];

    figures.forEach((figure) => {
      const captionNode = figure.querySelector(
        ".scp-image-caption, figcaption, .scp-image-caption-content, span, p",
      );
      const creditNode = figure.querySelector(".scp-image-credit, .image-credit");
      const caption = normalizeCaptionText(captionNode);
      const credit = normalizeCaptionText(creditNode);
      metadata.push({ caption, credit });
      figure.remove();
    });

    return uniqueImages.map((src, index) => {
      const info = metadata[index] || { caption: "", credit: "" };
      return {
        src,
        caption: info.caption,
        credit: info.credit,
      };
    });
  }

  function renderGallery(items) {
    const gallery = document.createElement("section");
    gallery.className = "article-gallery";

    const title = document.createElement("h2");
    title.textContent = i18n.t("viewer.gallery.title");
    gallery.appendChild(title);

    const grid = document.createElement("div");
    grid.className = "gallery-grid";

    items.forEach((item, index) => {
      const card = document.createElement("figure");
      card.className = "gallery-card";
      card.tabIndex = 0;
      card.setAttribute("role", "button");
      card.setAttribute(
        "aria-label",
        i18n.t("viewer.gallery.open", { index: index + 1 }),
      );

      const img = document.createElement("img");
      img.src = item.src;
      img.alt = item.caption || item.credit || i18n.t("viewer.gallery.itemLabel", { index: index + 1 });
      img.loading = "lazy";
      card.appendChild(img);

      if (item.caption || item.credit) {
        const figcaption = document.createElement("figcaption");
        if (item.caption) {
          const captionSpan = document.createElement("span");
          captionSpan.textContent = item.caption;
          figcaption.appendChild(captionSpan);
        }
        if (item.credit) {
          const creditSpan = document.createElement("span");
          creditSpan.textContent = item.credit;
          figcaption.appendChild(creditSpan);
        }
        card.appendChild(figcaption);
      }

      const openImage = () => openImageModal(item.src, item.caption);
      card.addEventListener("click", openImage);
      card.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openImage();
        }
      });

      grid.appendChild(card);
    });

    gallery.appendChild(grid);
    return gallery;
  }

  function handleBackNavigation() {
    const plan = prepareHistory("back");
    if (!plan || !plan.target?.url) {
      updateHistoryButtons();
      return;
    }
    loadArticleFromUrl(plan.target.url, true, { historyAction: "back", historyPlan: plan });
  }

  function handleForwardNavigation() {
    const plan = prepareHistory("forward");
    if (!plan || !plan.target?.url) {
      updateHistoryButtons();
      return;
    }
    loadArticleFromUrl(plan.target.url, true, { historyAction: "forward", historyPlan: plan });
  }

  function updateHistoryButtons() {
    if (backButton) {
      backButton.disabled = historyState.back.length === 0;
    }
    if (forwardButton) {
      forwardButton.disabled = historyState.forward.length === 0;
    }
  }

  function prepareHistory(action) {
    const previous = historyState.current;
    const back = [...historyState.back];
    const forward = action === "push" ? [] : [...historyState.forward];
    let target = null;

    switch (action) {
      case "push":
        if (previous) {
          back.push(previous);
          if (back.length > MAX_HISTORY_ENTRIES) {
            back.shift();
          }
        }
        break;
      case "replace":
        break;
      case "back":
        target = back.pop() || null;
        if (!target) {
          return null;
        }
        if (previous) {
          forward.push(previous);
        }
        break;
      case "forward":
        target = forward.pop() || null;
        if (!target) {
          return null;
        }
        if (previous) {
          back.push(previous);
          if (back.length > MAX_HISTORY_ENTRIES) {
            back.shift();
          }
        }
        break;
      default:
        break;
    }

    return { back, forward, target, action };
  }

  const BLOCK_TAGS = new Set([
    "P",
    "DIV",
    "SECTION",
    "FIGCAPTION",
    "LI",
  ]);

  function normalizeCaptionText(node) {
    if (!node) {
      return "";
    }
    const parts = [];
    node.childNodes.forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) {
        parts.push(child.textContent || "");
        return;
      }
      if (child.nodeType === Node.ELEMENT_NODE) {
        if (child.tagName === "BR") {
          parts.push("\n");
          return;
        }
        parts.push(normalizeCaptionText(child));
        if (BLOCK_TAGS.has(child.tagName)) {
          parts.push("\n");
        }
      }
    });
    const raw = parts.join("");
    return raw.replace(/[\u00A0\s]*\n+[\u00A0\s]*/g, " ").replace(/\s{2,}/g, " ").trim();
  }

  function expandCollapsibles(fragment) {
    const collapsibles = fragment.querySelectorAll(
      ".w-collapsible, .collapsible-block, .collapsible"
    );
    collapsibles.forEach((block) => {
      const content =
        block.querySelector(".collapsible-block-content") ||
        block.querySelector(".collapsible-content");
      if (!content) {
        block.replaceWith(...block.childNodes);
        return;
      }

      const labelNode =
        block.querySelector(".collapsible-block-folded .collapsible-block-link") ||
        block.querySelector(".collapsible-block-folded") ||
        block.querySelector(".collapsible-block-link");
      const labelText = labelNode?.textContent?.trim();

      const replacement = fragment.ownerDocument.createDocumentFragment();
      if (labelText) {
        const heading = fragment.ownerDocument.createElement("p");
        const strong = fragment.ownerDocument.createElement("strong");
        strong.textContent = labelText;
        heading.appendChild(strong);
        replacement.appendChild(heading);
      }

      Array.from(content.childNodes).forEach((node) => {
        replacement.appendChild(node.cloneNode(true));
      });

      block.replaceWith(replacement);
    });
  }

  function resolveArticleUrl(href, baseUrl) {
    if (!href) {
      return null;
    }
    try {
      return new URL(href, baseUrl || currentArticle?.sourceUrl || window.location.href);
    } catch (error) {
      return null;
    }
  }

  function isInternalArticleUrl(url) {
    if (!url) {
      return false;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return false;
    }
    return url.hostname.endsWith("scpfoundation.net");
  }

  function extractNavigationLinks(container, article) {
    const paragraphs = Array.from(container.querySelectorAll("p"));
    for (let index = paragraphs.length - 1; index >= 0; index -= 1) {
      const paragraph = paragraphs[index];
      const links = Array.from(paragraph.querySelectorAll("a[href]"));
      if (!links.length) {
        continue;
      }
      const containsScpLink = links.some((link) => /scp-\d+/i.test(link.textContent || link.href));
      if (!containsScpLink) {
        continue;
      }
      const text = paragraph.textContent?.trim() || "";
      const cleaned = text.replace(/[«»]/g, "").trim();
      if (!cleaned) {
        continue;
      }
      paragraph.remove();
      return links
        .map((link) => {
          const resolved = resolveArticleUrl(link.getAttribute("href"), article?.sourceUrl);
          if (!resolved) {
            return null;
          }
          return {
            href: resolved.href,
            label: link.textContent?.trim() || resolved.href,
          };
        })
        .filter(Boolean);
    }
    return null;
  }

  function renderPagination(links, article) {
    if (!Array.isArray(links) || links.length === 0) {
      return null;
    }
    const pagination = document.createElement("div");
    pagination.className = "article-pagination";

    const first = links[0];
    const last = links[links.length - 1];

    if (first && links.length > 1) {
      const prevButton = createNavButton(first, "prev");
      if (prevButton) {
        pagination.appendChild(prevButton);
      }
    }

    const middleIndex = links.length >= 3 ? Math.floor(links.length / 2) : -1;
    if (middleIndex >= 0) {
      const current = document.createElement("span");
      current.className = "article-pagination__current";
      current.textContent = links[middleIndex].label;
      pagination.appendChild(current);
    } else {
      const current = document.createElement("span");
      current.className = "article-pagination__current";
      const title = article?.id || article?.title || inputField.value || "SCP";
      current.textContent = i18n.t("viewer.pagination.current", { title });
      pagination.appendChild(current);
    }

    if (last && links.length > 1) {
      const nextButton = createNavButton(last, "next");
      if (nextButton) {
        pagination.appendChild(nextButton);
      }
    }

    return pagination.childElementCount ? pagination : null;
  }

  function createNavButton(link, direction) {
    if (!link?.href) {
      return null;
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = "article-pagination__nav";
    if (direction) {
      button.classList.add(`article-pagination__nav--${direction}`);
    }
    button.textContent = link.label || link.href;
    button.addEventListener("click", () => loadArticleFromUrl(link.href, true));
    return button;
  }

  function translateError(status, message) {
    switch (status) {
      case 400:
        return i18n.t("viewer.error.invalidHost");
      case 403:
        return i18n.t("viewer.error.forbidden");
      case 404:
        return i18n.t("viewer.error.notFound");
      case 429:
        return i18n.t("viewer.error.rateLimited");
      case 502:
        return i18n.t("viewer.error.badGateway");
      default:
        return message || i18n.t("viewer.error.unknown");
    }
  }

  function setStatus(message, isError = false) {
    statusPanel.textContent = message || "";
    statusPanel.classList.toggle("error", isError);
    toggleSection(statusPanel, Boolean(message));
    syncState({ status: message, isError });
  }

  function toggleSection(element, show) {
    element.classList.toggle("hidden-section", !show);
  }

  function buildUrl(input) {
    const raw = (input || "").trim();
    if (!raw) {
      throw new Error(i18n.t("viewer.error.emptyInput"));
    }
    if (/^test:\/\//i.test(raw)) {
      return raw;
    }
    if (/^https?:\/\//i.test(raw)) {
      return raw;
    }
    const normalized = raw.replace(/\s+/g, "").toLowerCase();
    if (/^scp-\d+$/i.test(normalized)) {
      return `https://scpfoundation.net/${normalized}`;
    }
    return `https://scpfoundation.net/${encodeURIComponent(normalized)}`;
  }

  function formatDate(value) {
    if (!value) return null;
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      return null;
    }
    return parsed.toLocaleString(i18n.getLocale() === "ru" ? "ru-RU" : "en-US", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  }

  function htmlToText(html) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html || "", "text/html");
    const lines = [];

    function walk(node, depth = 0) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent || "";
        if (text.trim()) {
          lines.push(text.replace(/\s+/g, " ").trim());
        }
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) {
        return;
      }
      if (node.tagName === "BR") {
        lines.push("");
        return;
      }
      if (/^H[1-6]$/.test(node.tagName)) {
        const heading = `${"#".repeat(Number(node.tagName[1]))} ${node.textContent.trim()}`;
        lines.push("", heading, "");
      } else if (node.tagName === "P") {
        lines.push(node.textContent.trim(), "");
      } else if (node.tagName === "LI") {
        lines.push(`${"  ".repeat(depth)}- ${node.textContent.trim()}`);
      } else if (node.tagName === "PRE") {
        lines.push("", node.textContent, "");
      } else if (node.tagName === "TABLE") {
        const rows = node.querySelectorAll("tr");
        rows.forEach((row) => {
          const cells = Array.from(row.children).map((cell) => (cell.textContent || "").trim());
          lines.push(cells.join(" | "));
        });
        lines.push("");
        return;
      }
      Array.from(node.childNodes).forEach((child) => walk(child, depth + 1));
    }

    Array.from(doc.body.childNodes).forEach((child) => walk(child, 0));
    const attribution = `\n${i18n.t("viewer.download.attribution")}`;
    return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + attribution;
  }

  function serializeArticle(article) {
    if (!article) return null;
    return {
      id: article.id,
      title: article.title,
      sourceUrl: article.sourceUrl,
      dateFetched: article.dateFetched,
      cached: article.cached,
    };
  }

  function openImageModal(src, alt) {
    ensureImageModal();
    imageModal.image.src = src;
    imageModal.image.alt = alt || "";
    imageModal.caption.textContent = alt || "";
    imageModal.overlay.style.display = "flex";
  }

  function ensureImageModal() {
    if (imageModal) {
      return;
    }
    const overlay = document.createElement("div");
    overlay.className = "image-modal-overlay";
    overlay.style.display = "none";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");

    const modal = document.createElement("div");
    modal.className = "image-modal";

    const figure = document.createElement("figure");
    const modalImage = document.createElement("img");
    modalImage.alt = "";
    const caption = document.createElement("figcaption");
    figure.append(modalImage, caption);

    const actions = document.createElement("div");
    actions.className = "image-modal-actions";
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "modal-close-btn";
    closeBtn.textContent = i18n.t("viewer.modal.close");

    actions.append(closeBtn);
    modal.append(figure, actions);
    overlay.append(modal);
    document.body.appendChild(overlay);

    const closeModal = () => {
      overlay.style.display = "none";
    };

    closeBtn.addEventListener("click", closeModal);
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) {
        closeModal();
      }
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && overlay.style.display === "flex") {
        closeModal();
      }
    });

    imageModal = {
      overlay,
      image: modalImage,
      caption,
      close: closeModal,
    };
  }

  function syncState(patch = {}) {
    store.setState((current) => ({
      ...current,
      viewer: {
        ...(current.viewer || {}),
        ...patch,
      },
    }));
  }
}
