export const VOLUNTEER_OFFER_PREFIX = "p2party-volunteer-offer-v2.";
export const isVolunteerInviteFragment = (hash: string) =>
  hash.startsWith("#" + VOLUNTEER_OFFER_PREFIX) ||
  hash.startsWith("#p2party-volunteer-offer-v1.");
export const VOLUNTEER_SETTINGS_EVENT = "p2party:volunteer-settings";
export const VOLUNTEER_SETTINGS_FRAGMENT = "#volunteer-preferences";
export function openVolunteerSettings() {
  window.dispatchEvent(new Event(VOLUNTEER_SETTINGS_EVENT));
}
