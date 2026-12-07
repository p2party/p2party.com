/**
 * The SDK's volunteer link, loaded when a volunteer starts one. A dynamic
 * import of this module, not of `@p2party/rooms`: importing the SDK's room
 * barrel dynamically makes it an entry of its own, and the build then splits
 * the site's entry into many small chunks.
 */
export { createVolunteerEndpoint, createVolunteerRelay } from "@p2party/rooms";
