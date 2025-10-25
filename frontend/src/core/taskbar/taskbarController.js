export function createTaskbarController({ bus, windowManager, i18n }) {
  const container = document.getElementById("taskbar-buttons");
  const clockElement = document.getElementById("taskbar-clock");
  if (!container || !clockElement) {
    throw new Error("Taskbar requires taskbar containers to be present.");
  }

  const buttons = new Map();

  function addWindowButton({ id, taskbar }) {
    if (!taskbar || buttons.has(id)) {
      return;
    }

    const button = document.createElement("button");
    button.className = "taskbar-button";
    button.dataset.windowId = id;
    button.setAttribute("data-testid", `taskbar-button-${id}`);

    if (taskbar.iconClass) {
      const icon = document.createElement("span");
      icon.className = `taskbar-icon ${taskbar.iconClass}`;
      button.appendChild(icon);
    }

    const labelElement = document.createElement("span");
    labelElement.className = "taskbar-label";
    const initialLabel = taskbar.label ?? i18n.t(`app.${id}.label`);
    labelElement.textContent = initialLabel;
    button.appendChild(labelElement);

    button.addEventListener("click", () => windowManager.toggle(id));
    container.appendChild(button);
    buttons.set(id, {
      element: button,
      labelElement,
      hasCustomLabel: Boolean(taskbar.label),
    });
  }

  function setActive(id, isActive) {
    const meta = buttons.get(id);
    if (meta) {
      meta.element.classList.toggle("active", Boolean(isActive));
    }
  }

  function handleLocaleChange() {
    buttons.forEach((meta, id) => {
      if (!meta.hasCustomLabel) {
        meta.labelElement.textContent = i18n.t(`app.${id}.label`);
      }
    });
    updateClock();
  }

  function updateClock() {
    const locale = i18n.getLocale();
    const now = new Date();
    const time = now.toLocaleTimeString(locale === "ru" ? "ru-RU" : "en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });
    const date = now.toLocaleDateString(locale === "ru" ? "ru-RU" : "en-US", {
      year: "numeric",
      month: "short",
      day: "2-digit",
    });
    clockElement.textContent = `${time}\n${date}`;
  }

  const clockTimer = window.setInterval(updateClock, 30_000);
  updateClock();

  const subscriptions = [
    bus.on("window:registered", addWindowButton),
    bus.on("window:opened", ({ id }) => setActive(id, true)),
    bus.on("window:focused", ({ id }) => setActive(id, true)),
    bus.on("window:restored", ({ id }) => setActive(id, true)),
    bus.on("window:minimized", ({ id }) => setActive(id, false)),
    bus.on("window:closed", ({ id }) => setActive(id, false)),
    i18n.onLocaleChange(handleLocaleChange),
  ];

  function destroy() {
    subscriptions.forEach((unsubscribe) => unsubscribe && unsubscribe());
    window.clearInterval(clockTimer);
    buttons.forEach((meta) => meta.element.remove());
    buttons.clear();
  }

  return Object.freeze({
    destroy,
  });
}
