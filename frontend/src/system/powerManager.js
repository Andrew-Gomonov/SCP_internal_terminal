export function createPowerManager({ bus, windowManager, store, i18n }) {
  let shutdownOverlay = null;
  let shutdownCaption = null;
  let shutdownProgress = null;
  let shutdownBar = null;
  let powerOnControl = null;
  let loginSequence = null;
  let bootAudio = null;
  let audioReady = false;

  prepareStartupAudio();
  runInitialStartup();

  const subscriptions = [
    bus.on("system:shutdown", () => beginShutdownSequence()),
    bus.on("system:restart", () => initiateRestartSequence()),
  ];

  return {
    destroy: () => subscriptions.forEach((unsubscribe) => unsubscribe && unsubscribe()),
  };

  function ensureShutdownOverlay() {
    if (shutdownOverlay) {
      return;
    }

    shutdownOverlay = document.createElement("div");
    shutdownOverlay.className = "shutdown-overlay is-hidden";
    shutdownOverlay.innerHTML = `
      <div class="shutdown-display">
        <div class="shutdown-logo">SCP FOUNDATION</div>
        <div class="shutdown-progress">
          <span class="shutdown-bar"></span>
        </div>
        <div class="shutdown-caption">${i18n.t("power.caption.shutdown")}</div>
        <button type="button" class="power-on-button is-hidden">${i18n.t(
          "power.action.powerOn",
        )}</button>
        <div class="login-sequence is-hidden" aria-live="polite"></div>
      </div>
    `;

    document.body.appendChild(shutdownOverlay);

    shutdownCaption = shutdownOverlay.querySelector(".shutdown-caption");
    shutdownProgress = shutdownOverlay.querySelector(".shutdown-progress");
    shutdownBar = shutdownOverlay.querySelector(".shutdown-bar");
    powerOnControl = shutdownOverlay.querySelector(".power-on-button");
    loginSequence = shutdownOverlay.querySelector(".login-sequence");

    powerOnControl.addEventListener("click", beginStartupSequence);
  }

  function beginShutdownSequence() {
    ensureShutdownOverlay();
    closeAllWindows();
    document.body.classList.remove("terminal-ready");
    document.body.classList.add("booting");

    shutdownOverlay.classList.remove("fade-out", "is-hidden");
    shutdownOverlay.classList.add("active");

    shutdownCaption.textContent = i18n.t("power.caption.shutdown");
    shutdownProgress.classList.remove("is-hidden");
    powerOnControl.classList.add("is-hidden");
    powerOnControl.disabled = false;
    loginSequence.classList.add("is-hidden");
    loginSequence.innerHTML = "";

    shutdownBar.style.animation = "none";
    void shutdownBar.offsetWidth;
    shutdownBar.style.animation = "shutdownBar 1.6s ease-in forwards";

    setTimeout(() => {
      shutdownProgress.classList.add("is-hidden");
      shutdownCaption.textContent = i18n.t("power.caption.poweredOff");
      powerOnControl.classList.remove("is-hidden");
    }, 1800);
  }

  function beginStartupSequence() {
    if (!shutdownOverlay) {
      return;
    }

    playStartupAudio();
    if (bootAudio) {
      bootAudio.currentTime = 0;
    }

    powerOnControl.disabled = true;
    powerOnControl.classList.add("is-hidden");
    shutdownCaption.textContent = i18n.t("power.caption.identification");
    shutdownProgress.classList.add("is-hidden");
    loginSequence.classList.remove("is-hidden");
    loginSequence.innerHTML = "";

    const lines = [
      i18n.t("power.login.line1"),
      i18n.t("power.login.line2"),
      i18n.t("power.login.line3"),
      i18n.t("power.login.line4"),
      i18n.t("power.login.line5"),
    ];

    const totalDuration = queueTypedLines(loginSequence, lines, 120);

    setTimeout(() => {
      shutdownCaption.textContent = i18n.t("power.caption.loadingUI");
    }, totalDuration + 400);

    setTimeout(() => {
      shutdownOverlay.classList.add("fade-out");
    }, totalDuration + 1200);

    setTimeout(() => {
      shutdownOverlay.classList.remove("active");
      shutdownOverlay.classList.remove("fade-out");
      shutdownOverlay.classList.add("is-hidden");
      loginSequence.classList.add("is-hidden");
      powerOnControl.disabled = false;
      shutdownProgress.classList.remove("is-hidden");
      shutdownBar.style.animation = "none";
      document.body.classList.remove("booting");
      document.body.classList.add("terminal-ready");
    }, totalDuration + 1900);
  }

  function runInitialStartup() {
    document.body.classList.add("booting");
    ensureShutdownOverlay();
    shutdownOverlay.classList.remove("fade-out", "is-hidden");
    shutdownOverlay.classList.add("active");
    shutdownCaption.textContent = i18n.t("power.caption.initializing");
    shutdownProgress.classList.add("is-hidden");
    powerOnControl.classList.remove("is-hidden");
    powerOnControl.disabled = true;
    loginSequence.classList.add("is-hidden");
    loginSequence.innerHTML = "";
    shutdownBar.style.animation = "none";

    setTimeout(() => {
      beginStartupSequence();
    }, 600);
  }

  function initiateRestartSequence() {
    ensureShutdownOverlay();
    shutdownCaption.textContent = i18n.t("power.caption.restart");
    shutdownOverlay.classList.remove("fade-out", "is-hidden");
    shutdownOverlay.classList.add("active");
    powerOnControl.classList.add("is-hidden");
    loginSequence.classList.add("is-hidden");
    loginSequence.innerHTML = "";
    shutdownBar.style.animation = "none";
    restartShutdownPhase();
  }

  function restartShutdownPhase() {
    closeAllWindows();
    document.body.classList.remove("terminal-ready");
    document.body.classList.add("booting");
    shutdownProgress.classList.remove("is-hidden");
    shutdownBar.style.animation = "none";
    void shutdownBar.offsetWidth;
    shutdownBar.style.animation = "shutdownBar 1.2s ease-in forwards";

    setTimeout(() => {
      shutdownProgress.classList.add("is-hidden");
      beginStartupSequence();
    }, 1200);
  }

  function appendTypedLine(container, text, offset) {
    setTimeout(() => {
      const entry = document.createElement("p");
      entry.className = "login-sequence__line";
      container.appendChild(entry);
      let index = 0;
      const step = Math.min(45, Math.max(18, Math.ceil(1200 / Math.max(text.length, 1))));
      entry.classList.add("typing");
      const typer = setInterval(() => {
        index += 1;
        entry.textContent = text.slice(0, index);
        if (index >= text.length) {
          clearInterval(typer);
          entry.classList.remove("typing");
        }
      }, step);
    }, offset);
  }

  function queueTypedLines(container, lines, baseDelay) {
    let cumulative = baseDelay;
    lines.forEach((line) => {
      appendTypedLine(container, line, cumulative);
      cumulative += line.length * 30 + 180;
    });
    return cumulative;
  }

  function prepareStartupAudio() {
    if (bootAudio || audioReady) {
      return;
    }
    try {
      bootAudio = new Audio("/static/start.m4a");
      bootAudio.preload = "auto";
      bootAudio.volume = 0.6;
    } catch (error) {
      console.warn("Failed to initialize startup audio", error);
      bootAudio = null;
    }
  }

  function playStartupAudio() {
    prepareStartupAudio();
    if (!bootAudio) {
      return;
    }
    const playPromise = bootAudio.play();
    if (playPromise && typeof playPromise.then === "function") {
      playPromise
        .then(() => {
          audioReady = true;
        })
        .catch(() => {
          const resume = () => {
            bootAudio.play().catch(() => {});
            document.removeEventListener("pointerdown", resume);
            document.removeEventListener("keydown", resume);
          };
          document.addEventListener("pointerdown", resume, { once: true });
          document.addEventListener("keydown", resume, { once: true });
        });
    }
  }

  function closeAllWindows() {
    const windowsState = store.getState().windows || {};
    Object.keys(windowsState).forEach((id) => windowManager.close(id));
  }
}
