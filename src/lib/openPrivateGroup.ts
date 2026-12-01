export const PRIVATE_GROUP_HOST_EVENT = "p2party:host-private-group";

export function openPrivateGroupHost(namedRoom: boolean, configure = false) {
  window.dispatchEvent(
    new CustomEvent(PRIVATE_GROUP_HOST_EVENT, {
      detail: { namedRoom, configure },
    }),
  );
}
