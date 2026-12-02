"use client";

import { useState } from "react";

/**
 * Whether a card is hovered or focused (cards play their video then): spread `props` on the element.
 * Focus counts too, so keyboard users get the same preview.
 */
export function useHover() {
  const [hover, setHover] = useState(false);
  const on = () => setHover(true);
  const off = () => setHover(false);
  return { hover, props: { onMouseEnter: on, onMouseLeave: off, onFocus: on, onBlur: off } };
}
