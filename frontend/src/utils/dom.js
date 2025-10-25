export function qs(selector, root = document) {
  const element = root.querySelector(selector);
  if (!element) {
    throw new Error(`Element not found for selector "${selector}"`);
  }
  return element;
}

export function qsa(selector, root = document) {
  return Array.from(root.querySelectorAll(selector));
}

export function px(value) {
  return `${Math.round(value)}px`;
}

export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

export function isPointerEvent(event) {
  return Boolean(event) && typeof event === "object" && "clientX" in event && "clientY" in event;
}

export function getBoundingRect(element) {
  return element.getBoundingClientRect();
}
