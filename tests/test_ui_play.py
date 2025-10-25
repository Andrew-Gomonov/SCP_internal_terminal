# tests/test_ui_play.py
import os
import subprocess
import sys
import time
from pathlib import Path

import pytest
import requests
from playwright.sync_api import sync_playwright


ROOT_DIR = Path(__file__).resolve().parents[1]
BASE_URL = "http://127.0.0.1:5000"
ARTIFACT_DIR = Path(__file__).resolve().parent / "artifacts"


def wait_for_server(timeout=10.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            response = requests.get(BASE_URL, timeout=0.5)
        except requests.RequestException:
            time.sleep(0.2)
            continue
        if response.status_code < 500:
            return
    raise RuntimeError("Server did not start in time.")


@pytest.fixture(scope="session", autouse=True)
def server():
    env = os.environ.copy()
    env["TEST_MODE"] = "1"
    process = subprocess.Popen(
        [sys.executable, "backend/app.py"],
        cwd=ROOT_DIR,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    try:
        wait_for_server()
        yield
    finally:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()


def test_ui_happy_path(server):
  ARTIFACT_DIR.mkdir(exist_ok=True)
  with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    context = browser.new_context(accept_downloads=True)
    page = context.new_page()
    console_errors = []

    def handle_console(msg):
      if msg.type == "error":
        console_errors.append(msg.text)

    page.on("console", handle_console)

    page.goto(BASE_URL, wait_until="networkidle")
    page.screenshot(path=ARTIFACT_DIR / "desktop.png")

    shortcut = page.locator("#scp-viewer-shortcut")
    shortcut.dblclick()
    window_locator = page.locator("#scp-window")
    assert window_locator.is_visible()
    focus_box = window_locator.bounding_box()
    assert focus_box is not None

    minimize_button = page.locator('.window-controls button[data-action="minimize"]')
    taskbar_button = page.locator(".taskbar-button")

    minimize_button.click()
    page.wait_for_timeout(200)
    assert not window_locator.is_visible()

    taskbar_button.click()
    page.wait_for_timeout(200)
    assert window_locator.is_visible()

    maximize_button = page.locator('.window-controls button[data-action="maximize"]')
    maximize_button.click()
    page.wait_for_timeout(200)
    maximized_box = window_locator.bounding_box()
    assert maximized_box is not None
    assert maximized_box["width"] >= focus_box["width"]

    maximize_button.click()
    page.wait_for_timeout(200)
    focus_box = window_locator.bounding_box()
    assert focus_box is not None

    page.mouse.move(focus_box["x"] + 40, focus_box["y"] + 16)
    page.mouse.down()
    page.mouse.move(focus_box["x"] + 140, focus_box["y"] + 116, steps=10)
    page.mouse.up()
    moved_box = window_locator.bounding_box()
    assert moved_box is not None
    assert moved_box["x"] != focus_box["x"] or moved_box["y"] != focus_box["y"]

    box_before_resize = window_locator.bounding_box()
    page.mouse.move(
      box_before_resize["x"] + box_before_resize["width"] - 5,
      box_before_resize["y"] + box_before_resize["height"] - 5,
    )
    page.mouse.down()
    page.mouse.move(
      box_before_resize["x"] + box_before_resize["width"] + 60,
      box_before_resize["y"] + box_before_resize["height"] + 40,
      steps=10,
    )
    page.mouse.up()
    resized_box = window_locator.bounding_box()
    assert resized_box["width"] > box_before_resize["width"]

    close_button = page.locator('.window-controls button[data-action="close"]')
    close_button.click()
    assert not window_locator.is_visible()

    start_button = page.locator("#start-button")
    start_button.click()
    start_menu_item = page.locator('.start-menu-item[data-app="scp-viewer"]')
    start_menu_item.click()
    assert window_locator.is_visible()

    input_field = page.locator("#scp-input")
    open_button = page.locator("#scp-open-button")
    input_field.fill("test://scp-173")
    open_button.click()

    page.wait_for_selector("#scp-article h1", timeout=5000)
    heading_text = page.locator("#scp-article h1").inner_text()
    assert "SCP-173" in heading_text

    license_text = page.locator(".license-note").inner_text()
    assert "CC BY-SA 3.0" in license_text

    page.screenshot(path=ARTIFACT_DIR / "article.png")

    with page.expect_download() as download_info:
      page.locator("#scp-download-button").click()
    download = download_info.value
    assert download.suggested_filename.endswith(".txt")

    page.screenshot(path=ARTIFACT_DIR / "taskbar.png")

    start_button.click()
    explorer_menu_item = page.locator('.start-menu-item[data-app="explorer"]')
    explorer_menu_item.click()

    explorer_window = page.get_by_test_id("explorer-window")
    explorer_window.wait_for(state="visible")

    explorer_minimize = explorer_window.locator('.window-controls button[data-action="minimize"]')
    explorer_minimize.click()
    page.wait_for_timeout(200)
    assert not explorer_window.is_visible()

    explorer_taskbar_button = page.get_by_test_id("taskbar-button-explorer")
    explorer_taskbar_button.click()
    explorer_window.wait_for(state="visible")

    documents_node = page.locator('[data-testid="explorer-tree-node"][data-node-id="documents"]')
    documents_node.click()

    readme_item = page.locator('[data-testid="explorer-list-item"][data-node-id="readme"]')
    readme_item.wait_for(state="visible")
    readme_item.dblclick()

    notepad_window = page.locator("#notepad-window")
    notepad_window.wait_for(state="visible")

    explorer_back = page.get_by_test_id("explorer-nav-back")
    explorer_back.click()

    root_entry = page.locator('[data-testid="explorer-list-item"][data-node-id="documents"]')
    root_entry.wait_for(state="visible")

    assert not console_errors

    context.close()
    browser.close()
