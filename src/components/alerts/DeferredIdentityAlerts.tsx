import { lazy, Suspense } from "react";
import type { IdentityBackupAlertProps } from "./IdentityBackupAlert";
import type { RestoreIdentityAlertProps } from "./RestoreIdentityAlert";
const load = () => import("./IdentityDialogs");
const Backup = lazy(async () => ({ default: (await load()).Backup }));
const Restore = lazy(async () => ({ default: (await load()).Restore }));
export function IdentityBackupAlert(props: IdentityBackupAlertProps) {
  return (
    props.isOpen && (
      <Suspense fallback={null}>
        <Backup {...props} />
      </Suspense>
    )
  );
}
export function RestoreIdentityAlert(props: RestoreIdentityAlertProps) {
  return (
    props.isOpen && (
      <Suspense fallback={null}>
        <Restore {...props} />
      </Suspense>
    )
  );
}
