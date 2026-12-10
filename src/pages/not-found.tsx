import { Link } from "../components/link";
import { useNotFoundHead } from "../hooks/useNotFoundHead";
import { NOT_FOUND_VIEW } from "../lib/prerenderedRoute";
import { ROOM_PATH } from "./routeTable";

const destinations = [
  {
    href: "/",
    title: "Home",
    text: "What p2party does, and a room you can start in this browser.",
  },
  {
    href: ROOM_PATH,
    title: "Rooms",
    text: "Create a room, or join one with its link or its words.",
  },
  {
    href: "/blog/",
    title: "Blog",
    text: "Release reports and experiments.",
  },
  {
    href: "/protocol/",
    title: "Protocol",
    text: "How a room connects, and how peers encrypt and recover messages.",
  },
];

/**
 * Any address the route table does not know. The host answers it with a 404
 * status; this is what the visitor reads.
 */
const NotFoundPage = () => {
  useNotFoundHead("Page not found · p2party");
  return (
    <main className='site-reading' {...{ [NOT_FOUND_VIEW]: "" }}>
      <header className='site-reading-header'>
        <h1 className='site-title'>Page not found</h1>
        <p className='site-intro'>
          There is no page at this address. The link may be mistyped, or the
          page may have moved.
        </p>
      </header>
      <div className='site-reading-grid'>
        <nav
          aria-label='Pages you can open'
          className='site-article-column site-post-list'
        >
          <ul>
            {destinations.map(({ href, title, text }) => (
              <li key={href}>
                <h2>
                  <Link href={href}>
                    {title}
                    <span aria-hidden='true'> →</span>
                  </Link>
                </h2>
                <p>{text}</p>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </main>
  );
};

export default NotFoundPage;
