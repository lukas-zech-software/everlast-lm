"use client";

import { createElement, useMemo, type ReactElement, type ReactNode } from "react";

/**
 * A server-built D9 diagram as React elements (FR-ST-12, FR-ST-17, NFR-SEC-02). Only static shape and text
 * elements and their presentation attributes survive; the markup is never written into the DOM as HTML.
 */

const TAGS = new Set([
  "svg",
  "g",
  "rect",
  "line",
  "path",
  "circle",
  "text",
  "tspan",
  "title",
  "polygon",
]);

/** Allowed attribute → React property name. */
const ATTRIBUTES: Readonly<Record<string, string>> = {
  xmlns: "xmlns",
  viewBox: "viewBox",
  width: "width",
  height: "height",
  role: "role",
  "aria-label": "aria-label",
  x: "x",
  y: "y",
  rx: "rx",
  ry: "ry",
  x1: "x1",
  y1: "y1",
  x2: "x2",
  y2: "y2",
  cx: "cx",
  cy: "cy",
  r: "r",
  d: "d",
  points: "points",
  fill: "fill",
  stroke: "stroke",
  "stroke-width": "strokeWidth",
  "font-family": "fontFamily",
  "font-size": "fontSize",
  "font-weight": "fontWeight",
};

function convert(node: Node, key: number): ReactNode {
  if (node.nodeType === node.TEXT_NODE) return node.textContent?.trim() ? node.textContent : null;
  if (node.nodeType !== node.ELEMENT_NODE) return null;
  const element = node as Element;
  const tag = element.localName;
  if (!TAGS.has(tag)) return null;
  const props: Record<string, string | number> = { key };
  for (const { name, value } of element.attributes) {
    const property = ATTRIBUTES[name];
    // `url(...)` references and script URLs never belong in a presentation attribute.
    if (property && !/url\s*\(|javascript:/i.test(value)) props[property] = value;
  }
  const children = [...element.childNodes].map(convert);
  return createElement(tag, props, ...children);
}

export function SafeSvg({ svg }: { svg: string }): ReactElement | null {
  const tree = useMemo(() => {
    const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
    return root.localName === "svg" ? convert(root, 0) : null;
  }, [svg]);
  return <>{tree}</>;
}
