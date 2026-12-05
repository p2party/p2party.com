import { Alert, AlertActions } from "../alert";
import { Button } from "../button";

import type { ReactNode } from "react";

/** The room's invitation panel in a dialog, opened from the room's menu. */
export const InvitationAlert = ({
  isOpen,
  setIsOpen,
  children,
}: {
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  children: ReactNode;
}) => (
  <Alert open={isOpen} onClose={setIsOpen} size='lg'>
    {children}
    <AlertActions>
      <Button plain onClick={() => setIsOpen(false)}>
        Close
      </Button>
    </AlertActions>
  </Alert>
);
