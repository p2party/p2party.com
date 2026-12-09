import {
  ArrowUpOnSquareIcon,
  EllipsisHorizontalIcon,
} from "@heroicons/react/16/solid";
import { Button } from "./button";
import {
  Dialog,
  DialogActions,
  DialogBody,
  DialogDescription,
  DialogTitle,
} from "./dialog";

const icon = "mx-0.5 inline size-5 align-text-bottom";
const label = "font-semibold text-zinc-950 dark:text-white";

// Safari has no install button for a page to press, so the page says where
// Safari's own is. Headless UI comes with it, so it loads when a visitor asks.
export default function InstallSteps({
  title,
  onClose,
}: {
  title: string;
  onClose: () => void;
}) {
  return (
    <Dialog open onClose={onClose} size='sm'>
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription>
        Add p2party.com to your Home Screen from Safari and it opens like any
        other app.
      </DialogDescription>
      <DialogBody>
        <ol className='list-decimal space-y-3 pl-6 text-base/6 text-zinc-700 marker:font-semibold marker:text-zinc-950 dark:text-zinc-300 dark:marker:text-white'>
          <li>
            Tap the <span className={label}>Share</span> button{" "}
            <ArrowUpOnSquareIcon aria-hidden='true' className={icon} /> in
            Safari’s toolbar. If you can’t see it, tap the{" "}
            <span className={label}>More</span> button{" "}
            <EllipsisHorizontalIcon aria-hidden='true' className={icon} />{" "}
            first.
          </li>
          <li>
            Scroll down and tap{" "}
            <span className={label}>Add to Home Screen</span>. If it isn’t
            there, tap <span className={label}>Edit Actions</span> and add it.
          </li>
          <li>
            If you see <span className={label}>Open as Web App</span>, leave it
            on. Then tap <span className={label}>Add</span>.
          </li>
        </ol>
      </DialogBody>
      <DialogActions>
        <Button color='orange' onClick={onClose}>
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
}
