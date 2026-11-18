/**
 * The one year this deck covers. The query window, every card header, the share preview, the
 * stamp burnt into the exported PNG and its filename all come from here, so none of them can
 * disagree with the year the page actually asked for.
 *
 * The year is fixed rather than taken from the clock, on purpose: a year in review that rolled
 * over at midnight on 1 January would become a three-day review of a year nobody has lived yet.
 * Rolling it forward is this line plus the copy review that goes with it.
 */
export const UNWRAPPED_YEAR = 2026

/** The deck's name wherever it is printed: card headers, the share preview, the export. */
export const UNWRAPPED_LABEL = `Unwrapped ${UNWRAPPED_YEAR}`
