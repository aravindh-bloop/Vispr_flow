/** Short vibration on every tap, where the device supports it. */
export function buzz(ms = 30): void {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(ms);
}
