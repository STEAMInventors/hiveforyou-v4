"use client";

/** Drag handle for a phone bottom sheet. A downward swipe closes it. */
export function SheetHandle({ onClose, testId = "sheet-handle" }: { onClose: () => void; testId?: string }) {
  return (
    <div
      className="flex h-11 shrink-0 touch-none items-center justify-center min-[760px]:hidden"
      data-testid={testId}
      onPointerDown={(event) => {
        const startY = event.clientY;
        const move = (next: PointerEvent) => {
          if (next.clientY - startY > 48) {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", end);
            onClose();
          }
        };
        const end = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", end);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", end);
      }}
    >
      <span className="h-1 w-10 rounded-full bg-line-strong" aria-hidden />
    </div>
  );
}
