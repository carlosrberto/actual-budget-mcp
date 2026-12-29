// What the site's dialogs share.

/**
 * A click outside the dialog closes it, for browsers without `closedby`, which
 * says the same: such a click is on the dialog itself, outside its edges.
 */
export function closeOutside(dialog) {
  if ("closedBy" in HTMLDialogElement.prototype) return;
  dialog.addEventListener("click", ({ target, clientX, clientY }) => {
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    const inside =
      clientX >= left &&
      clientX <= right &&
      clientY >= top &&
      clientY <= bottom;
    if (target === dialog && !inside) dialog.close();
  });
}
