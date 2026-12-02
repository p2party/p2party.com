import { lazy, Suspense } from "react";
import type { IdentityBackupAlertProps } from "./IdentityBackupAlert";
import type { RestoreIdentityAlertProps } from "./RestoreIdentityAlert";
const Backup = lazy(() => import("./IdentityBackupAlert"));
const Restore = lazy(() => import("./RestoreIdentityAlert"));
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
