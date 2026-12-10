/** Pointy-top hexagon shared by the menu marker and the hive avatar. */
/** Lead-card number column. The prototype paints it #FAFAFB; it is not a token. */
export const LEAD_NUMBERS_WELL =
  "order-2 border-line max-[1099px]:mx-4 max-[1099px]:flex max-[1099px]:border-t max-[1099px]:py-2.5 min-[1100px]:col-start-2 min-[1100px]:row-span-2 min-[1100px]:row-start-1 min-[1100px]:border-l min-[1100px]:bg-[#FAFAFB]";

export const HEX_CLIP = "polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%)";

/** 9×10 menu marker. Inactive ink is currentColor at 25%. On the current pill it is solid white. */
export function MenuHex() {
  return (
    <span
      aria-hidden
      className="inline-block h-2.5 w-[9px] shrink-0 bg-current opacity-25 group-aria-[current=page]:bg-paper group-aria-[current=page]:opacity-100"
      style={{ clipPath: HEX_CLIP }}
    />
  );
}

/** Hive or firm initials in a 30px Cell Blue deep honeycomb cell. */
export function HiveCell({ initials }: { initials: string }) {
  return (
    <span
      aria-hidden
      className="grid h-[30px] w-[30px] shrink-0 place-items-center bg-blue-deep text-[11px] font-semibold leading-none text-paper"
      style={{ clipPath: HEX_CLIP }}
    >
      {initials}
    </span>
  );
}
