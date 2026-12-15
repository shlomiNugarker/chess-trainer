/**
 * "Reduce motion" in the device's settings (prefers-reduced-motion): the pieces land at once on every board and the
 * page jumps where it would glide. Read once, as the app starts.
 */
export const STILL = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The behavior of a scroll the app makes by itself: smooth, unless motion is reduced. */
export const glide = (): ScrollBehavior => (STILL ? 'auto' : 'smooth');
