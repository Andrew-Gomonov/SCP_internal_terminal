const ALLOWED_TAGS = new Set([
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "p",
  "ul",
  "ol",
  "li",
  "pre",
  "code",
  "table",
  "thead",
  "tbody",
  "tr",
  "td",
  "th",
  "a",
  "blockquote",
  "strong",
  "em",
  "div",
  "span",
  "br",
  "sup",
  "sub",
  "hr",
  "figure",
  "figcaption",
  "section",
]);

const ALLOWED_ATTRS = {
  a: ["href", "title", "class"],
  table: ["border", "cellpadding", "cellspacing", "class"],
  thead: ["class"],
  tbody: ["class"],
  tr: ["class"],
  td: ["colspan", "rowspan", "class"],
  th: ["colspan", "rowspan", "class"],
  code: ["class"],
  pre: ["class"],
  div: ["class", "id", "role"],
  span: ["class", "id", "role"],
  p: ["class", "id"],
  h1: ["class", "id"],
  h2: ["class", "id"],
  h3: ["class", "id"],
  h4: ["class", "id"],
  h5: ["class", "id"],
  ul: ["class", "id"],
  ol: ["class", "id"],
  li: ["class", "id"],
  blockquote: ["class", "id"],
  figure: ["class", "id"],
  figcaption: ["class", "id"],
  img: [
    "src",
    "alt",
    "title",
    "width",
    "height",
    "loading",
    "data-src",
    "data-image-caption",
    "data-image-credit",
    "class",
  ],
};

const parser = new DOMParser();

function sanitizeAttributes(element) {
  const allowed = new Set(ALLOWED_ATTRS[element.tagName.toLowerCase()] || []);
  [...element.attributes].forEach((attr) => {
    const name = attr.name.toLowerCase();
    if (name.startsWith("on") || name === "style") {
      element.removeAttribute(attr.name);
      return;
    }
    if (!allowed.has(name) && name !== "href" && name !== "src") {
      element.removeAttribute(attr.name);
      return;
    }
    if (name === "href") {
      const value = attr.value.trim();
      if (
        !value ||
        value.startsWith("javascript:") ||
        value.startsWith("data:") ||
        value.startsWith("mailto:")
      ) {
        element.removeAttribute(attr.name);
        return;
      }
      if (!/^https?:/i.test(value) && !value.startsWith("#")) {
        element.removeAttribute(attr.name);
        return;
      }
      element.setAttribute("rel", "noopener");
      if (!element.hasAttribute("target")) {
        element.setAttribute("target", "_blank");
      }
      return;
    }
    if (name === "src") {
      const value = attr.value.trim();
      if (!value || value.startsWith("javascript:") || value.startsWith("data:")) {
        element.removeAttribute(attr.name);
        return;
      }
    }
  });
}

function cleanse(node) {
  const children = [...node.childNodes];
  for (const child of children) {
    if (child.nodeType === Node.COMMENT_NODE) {
      child.remove();
      continue;
    }
    if (child.nodeType === Node.TEXT_NODE) {
      continue;
    }
    if (child.nodeType === Node.ELEMENT_NODE) {
      const tag = child.tagName.toLowerCase();
      if (!ALLOWED_TAGS.has(tag)) {
        child.replaceWith(...child.childNodes);
        continue;
      }
      if (child.hasAttribute("aria-hidden")) {
        child.remove();
        continue;
      }
      const style = child.getAttribute("style");
      if (style && /display\s*:\s*none|visibility\s*:\s*hidden/i.test(style)) {
        const shouldPreserve = child.classList?.contains("collapsible-block-unfolded") || child.classList?.contains("collapsible-content");
        if (!shouldPreserve) {
          child.remove();
          continue;
        }
      }
      sanitizeAttributes(child);
      cleanse(child);
    }
  }
}

export function sanitize(htmlString) {
  const doc = parser.parseFromString(htmlString || "", "text/html");
  const fragment = document.createDocumentFragment();
  const body = doc.body || doc;
  cleanse(body);
  [...body.childNodes].forEach((node) => fragment.appendChild(node.cloneNode(true)));
  return fragment;
}
