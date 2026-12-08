import { Link } from "./link";
import { LOGO_TIGHT } from "../lib/logo";

export function SiteBrand({ current = false }: { current?: boolean }) {
  return (
    <Link
      href='/'
      className='site-brand'
      aria-label='p2party home'
      aria-current={current ? "page" : undefined}
    >
      <img src={LOGO_TIGHT} width='36' height='36' alt='' />
      p2party
    </Link>
  );
}
