"use client";

import { useLayoutEffect, useRef } from "react";

/** A native modal keeps the rest of the page inert, including a parent modal. */
export function DialogFrame({
  title, descriptionId, confirm, closeDisabled, onClose, children,
}: {
  title: string;
  descriptionId?: string;
  confirm?: boolean;
  closeDisabled?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement;
    dialog.showModal();
    // A scrollable panel can become the first tab stop on a short viewport.
    dialog.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog ref={ref} className={confirm ? "dialog-back confirm-back" : "dialog-back"}
      aria-modal="true" aria-label={title} aria-describedby={descriptionId}
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (!closeDisabled) onClose();
      }}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!closeDisabled) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Tab" || event.defaultPrevented) return;
        event.stopPropagation();
        const dialog = event.currentTarget;
        const stops = [...dialog.querySelectorAll<HTMLElement>(
          'a[href],button,input,select,textarea,summary,[tabindex],[contenteditable="true"]',
        )].filter(el => el.tabIndex >= 0 && !el.matches(":disabled") && el.closest("dialog") === dialog &&
          el.getClientRects().length && getComputedStyle(el).visibility !== "hidden");
        const first = stops[0];
        const last = stops[stops.length - 1];
        // Wrap explicitly, including when the last active control was removed or disabled.
        if (!stops.includes(document.activeElement as HTMLElement) ||
          document.activeElement === (event.shiftKey ? first : last)) {
          event.preventDefault();
          ((event.shiftKey ? last : first) ?? dialog).focus();
        }
      }}>
      <div className={confirm ? "dialog confirm-dialog" : "dialog"}>{children}</div>
    </dialog>
  );
}
