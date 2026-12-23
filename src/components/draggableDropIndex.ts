export type ItemLayout = { y: number; h: number };

/**
 * Pick the drop index from the dragged item's leading edge.
 * Using the center would require a tall expanded block to travel most of
 * its own height before a swap; the leading edge only needs to pass the
 * neighbor's midpoint.
 */
export function dropTargetIndex(
  keys: string[],
  layouts: Record<string, ItemLayout>,
  index: number,
  translationY: number,
): number {
  'worklet';
  const me = layouts[keys[index]];
  if (!me) return index;

  const top = me.y + translationY;
  const bottom = me.y + me.h + translationY;
  let t = index;

  if (translationY < 0) {
    for (let i = index - 1; i >= 0; i--) {
      const l = layouts[keys[i]];
      if (!l) break;
      if (top < l.y + l.h / 2) t = i;
      else break;
    }
  } else if (translationY > 0) {
    for (let i = index + 1; i < keys.length; i++) {
      const l = layouts[keys[i]];
      if (!l) break;
      if (bottom > l.y + l.h / 2) t = i;
      else break;
    }
  }

  return t;
}
