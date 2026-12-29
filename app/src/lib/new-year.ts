export const NEW_YEAR_ACTIVATION_AT = '2026-12-29T00:00:00Z';
export const NEW_YEAR_EXPIRATION_AT = '2027-02-01T00:00:00Z';

export function isNewYearExperienceActive(now = new Date()) {
  const time = now.getTime();
  return time >= Date.parse(NEW_YEAR_ACTIVATION_AT)
    && time < Date.parse(NEW_YEAR_EXPIRATION_AT);
}

export function isDecorativeMotionEnabled() {
  try {
    return localStorage.getItem('campus-connect-new-year-motion') !== 'off'
      && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function setDecorativeMotionEnabled(enabled: boolean) {
  try {
    localStorage.setItem('campus-connect-new-year-motion', enabled ? 'on' : 'off');
  } catch {
    // The experience remains usable when storage is unavailable.
  }
}

export function isSeasonalThemeEnabled() {
  try {
    return isNewYearExperienceActive() && localStorage.getItem('campus-connect-new-year-theme') === 'on';
  } catch {
    return false;
  }
}

export function setSeasonalThemeEnabled(enabled: boolean) {
  try {
    localStorage.setItem('campus-connect-new-year-theme', enabled ? 'on' : 'off');
  } catch {
    // The experience remains usable when storage is unavailable.
  }
}
