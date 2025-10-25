# backend/parser.py
import re
from typing import Dict, List, Optional
from urllib.parse import urljoin, urlparse

from bs4 import BeautifulSoup, Tag


CONTAINER_SELECTORS = [
    "article",
    "#content",
    "#page-content",
    "#content-wrap",
    ".article",
    ".item-page",
    ".component-content",
    ".page-content",
    ".wiki-content",
]

ALLOWED_TAGS = {
    "h1",
    "h2",
    "h3",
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
}

ALLOWED_ATTRS = {
    "a": {"href", "title"},
    "table": {"border", "cellpadding", "cellspacing"},
    "td": {"colspan", "rowspan"},
    "th": {"colspan", "rowspan"},
    "code": {"class"},
    "pre": {"class"},
    "div": {"class", "id", "role"},
}

HIDDEN_STYLES = ("display:none", "display: none", "visibility:hidden", "visibility: hidden")
UNWANTED_SELECTORS = [
    ".w-stars-rate-module",
    ".more-author-articles",
]


def _coerce_attr_value(value) -> Optional[str]:
    if isinstance(value, list):
        if not value:
            return None
        value = value[0]
    if value is None:
        return None
    return str(value).strip()


def _sanitize_href(href: Optional[str], base: str) -> Optional[str]:
    if not href:
        return None
    if href.startswith(("#", "mailto:", "javascript:", "data:")):
        return None
    if href.startswith(("http://", "https://")):
        return href
    if href.startswith("//"):
        parsed = urlparse(base)
        return f"{parsed.scheme}:{href}"
    return urljoin(base, href)


def _remove_hidden_elements(root: Tag) -> None:
    if root is None:
        return
    for tag in list(root.find_all(True)):
        if not isinstance(tag, Tag):
            continue
        attrs = tag.attrs or {}
        style = _coerce_attr_value(attrs.get("style"))
        aria_hidden = _coerce_attr_value(attrs.get("aria-hidden"))
        hidden_attr = "hidden" in attrs
        if aria_hidden == "true" or hidden_attr:
            tag.decompose()
            continue
        if style:
            lowered = style.replace(" ", "").lower()
            if any(rule in lowered for rule in HIDDEN_STYLES):
                tag.decompose()


def _unwrap_disallowed_tags(root: Tag) -> None:
    if root is None:
        return
    for tag in list(root.find_all(True)):
        if not isinstance(tag, Tag):
            continue
        if tag.name not in ALLOWED_TAGS:
            tag.unwrap()
            continue

        cleaned_attrs = {}
        allowed = ALLOWED_ATTRS.get(tag.name, set())
        base_attrs = tag.attrs or {}
        for attr, value in list(base_attrs.items()):
            attr_lower = attr.lower()
            if attr_lower.startswith("on"):
                continue
            coerced = _coerce_attr_value(value)
            if coerced is None:
                continue
            if attr_lower == "style":
                continue
            if attr_lower == "href":
                sanitized_href = _sanitize_href(coerced, root.base_url or "")
                if sanitized_href:
                    cleaned_attrs["href"] = sanitized_href
                continue
            if coerced and attr_lower in allowed:
                cleaned_attrs[attr_lower] = coerced

        tag.attrs = cleaned_attrs
        if tag.name == "a" and "href" in tag.attrs:
            tag.attrs["rel"] = "noopener"
            tag.attrs.setdefault("target", "_blank")


def _collect_images(root: Tag, base_url: str) -> List[str]:
    images: List[str] = []
    if root is None:
        return images
    for img in list(root.find_all("img")):
        if not isinstance(img, Tag):
            continue
        attrs = img.attrs or {}
        src = _coerce_attr_value(attrs.get("src"))
        if not src:
            img.decompose()
            continue
        absolute = urljoin(base_url, src)
        if absolute not in images:
            images.append(absolute)
        img.decompose()
    return images


def _remove_unwanted_sections(root: Tag) -> None:
    if root is None:
        return
    for selector in UNWANTED_SELECTORS:
        for node in list(root.select(selector)):
            parent = node.parent
            node.decompose()
            if isinstance(parent, Tag) and not parent.get_text(strip=True):
                parent.decompose()


def _preserve_lazy_content(root: Tag) -> None:
    if root is None:
        return
    for placeholder in list(root.select(".ajax-box, .collapsible-block-content")):
        if not isinstance(placeholder, Tag):
            continue
        text_content = placeholder.get_text(strip=True)
        if text_content and "Loading" in text_content:
            replacement = root.new_tag("div")
            replacement.string = (
                "Этот раздел требует включенного JavaScript и недоступен через прокси."
            )
            placeholder.replace_with(replacement)


def _select_container(soup: BeautifulSoup) -> Tag:
    page_content = soup.select_one("#page-content")
    if isinstance(page_content, Tag):
        return page_content
    for selector in CONTAINER_SELECTORS:
        node = soup.select_one(selector)
        if isinstance(node, Tag):
            return node
    if soup.body:
        return soup.body
    return soup


def _extract_title(container: Tag, soup: BeautifulSoup) -> str:
    heading = container.find(["h1", "h2"])
    if heading and heading.get_text(strip=True):
        return heading.get_text(strip=True)
    if soup.title and soup.title.string:
        return soup.title.string.strip()
    return "SCP Article"


def _detect_id(source_url: str, title: str) -> Optional[str]:
    patterns = [
        source_url,
        title,
    ]
    for source in patterns:
        if not source:
            continue
        match = re.search(r"(scp-\d+)", source, re.IGNORECASE)
        if match:
            return match.group(1).upper()
    return None


def parse_article(source_url: str, html: str) -> Dict[str, Optional[str]]:
    soup = BeautifulSoup(html, "html.parser")
    title_node = soup.select_one("#page-title")
    container = _select_container(soup)
    if isinstance(container, Tag):
        container.base_url = source_url
    if isinstance(title_node, Tag):
        extracted_title = title_node.get_text(strip=True)
    else:
        extracted_title = None

    for tag in container.find_all(["script", "style", "iframe"]):
        tag.decompose()

    _remove_hidden_elements(container)
    _remove_unwanted_sections(container)
    _preserve_lazy_content(container)
    images = _collect_images(container, source_url)
    _unwrap_disallowed_tags(container)

    html_fragment = container.decode_contents()
    title = extracted_title or _extract_title(container, soup)
    article_id = _detect_id(source_url, title)
    return {
        "title": title,
        "id": article_id,
        "html": html_fragment,
        "images": images,
    }
