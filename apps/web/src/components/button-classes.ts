/** Coarse pointers only. min-h-11 is 2.75rem, about 40px at the 14.5px root, so the target is 44px. */
const TOUCH_MIN_H = "touch:min-h-[44px]";

export const PRIMARY_BUTTON_CLASS =
  `inline-flex min-h-11 items-center justify-center gap-2 rounded-[12px] border-0 bg-blue-deep px-[18px] py-2 text-[15px] font-semibold text-paper no-underline transition-colors hover:bg-blue-press disabled:cursor-not-allowed disabled:opacity-45 ${TOUCH_MIN_H}`;

export const SECONDARY_BUTTON_CLASS =
  `inline-flex min-h-11 items-center justify-center gap-2 rounded-[12px] border border-line bg-paper px-4 py-2 text-[15px] font-medium text-ink no-underline transition-colors hover:border-line-strong hover:bg-mist disabled:cursor-not-allowed disabled:opacity-45 ${TOUCH_MIN_H}`;

export const COMPACT_PRIMARY_BUTTON_CLASS =
  `inline-flex min-h-11 items-center justify-center gap-2 rounded-[12px] border-0 bg-blue-deep px-4 py-2 text-[15px] font-semibold text-paper no-underline transition-colors hover:bg-blue-press disabled:cursor-not-allowed disabled:opacity-45 ${TOUCH_MIN_H}`;

export const COMPACT_SECONDARY_BUTTON_CLASS =
  `inline-flex min-h-11 items-center justify-center gap-2 rounded-[12px] border border-line bg-paper px-4 py-2 text-[14px] font-medium text-ink no-underline transition-colors hover:border-line-strong hover:bg-mist disabled:cursor-not-allowed disabled:opacity-45 ${TOUCH_MIN_H}`;

export const TEXT_LINK_CLASS =
  "font-medium text-blue-deep underline underline-offset-2 hover:text-blue";

/** A link or link-styled button that stands alone, with a 44px target. */
export const QUIET_LINK_CLASS =
  "inline-flex min-h-11 items-center self-start rounded-control border-0 bg-transparent p-0 text-[15px] font-medium text-blue-deep no-underline hover:underline underline-offset-2 disabled:cursor-not-allowed disabled:opacity-45";

/** Signed-out header "Sign in" (DESIGN §3): quiet ink-2, hover fill. */
export const SIGNED_OUT_SIGN_IN_CLASS =
  "inline-flex min-h-11 items-center justify-center rounded-control border-0 bg-transparent px-4 text-[15px] font-medium text-ink-2 no-underline transition-colors hover:bg-mist";

/** Header Sign up while the hero Start is the filled button. */
export const SIGNED_OUT_SIGN_UP_OUTLINE_CLASS =
  "inline-flex min-h-11 items-center justify-center rounded-[12px] border border-blue-deep bg-paper px-4 text-[15px] font-semibold text-blue-deep no-underline transition-colors hover:bg-blue-wash";

/** Header Sign up once the hero Start has left the screen. */
export function signedOutSignUpClass(heroStartVisible: boolean): string {
  return heroStartVisible ? SIGNED_OUT_SIGN_UP_OUTLINE_CLASS : PRIMARY_BUTTON_CLASS;
}

export const QUIET_BUTTON_CLASS =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-control border-0 bg-mist px-[22px] text-[15px] font-medium text-ink no-underline transition-colors hover:bg-line disabled:cursor-not-allowed disabled:opacity-45";

export const PILL_PRIMARY_BUTTON_CLASS =
  "inline-flex min-h-11 items-center justify-center rounded-pill border-0 bg-blue-deep px-[22px] text-[15px] font-semibold text-paper no-underline transition-colors hover:bg-blue-press disabled:cursor-not-allowed disabled:opacity-45";

/** Hive workspace (D18): blue fill, white text, 8px radius, 44px tall below 900px. */
export const WORKSPACE_PRIMARY =
  "inline-flex min-h-11 min-[900px]:min-h-10 items-center justify-center gap-2 rounded-control border-0 bg-blue-deep px-[18px] py-2 text-small font-semibold text-paper no-underline transition-colors hover:bg-blue-press disabled:cursor-not-allowed disabled:opacity-45";

/** Hive workspace (D18): white with 1px line border. */
export const WORKSPACE_SECONDARY =
  "inline-flex min-h-11 min-[900px]:min-h-10 items-center justify-center gap-2 rounded-control border border-line bg-paper px-4 py-2 text-small font-medium text-ink no-underline transition-colors hover:border-line-strong hover:bg-mist disabled:cursor-not-allowed disabled:opacity-45";