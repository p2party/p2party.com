import { Link } from "../components/link";
import { blogPosts, blogSeries } from "../content/blog";

const BlogPage = () => (
  <main className='site-reading'>
    <header className='site-reading-header'>
      <h1 className='site-title'>Field notes</h1>
      <p className='site-intro'>{blogSeries.description}</p>
    </header>
    <div className='site-reading-grid'>
      <ol className='site-article-column site-post-list'>
        {blogPosts.toReversed().map((post) => (
          <li key={post.slug}>
            <div className='site-meta'>
              <time dateTime={post.date}>{post.date}</time>
            </div>
            <h2>
              <Link href={post.href}>
                {post.title}
                <span aria-hidden='true'> →</span>
              </Link>
            </h2>
            <p>{post.description}</p>
          </li>
        ))}
      </ol>
      <aside className='site-contents' aria-label='Suggested reading'>
        <h2>Start here</h2>
        <ul>
          <li>
            <Link href='/blog/the-64-kib-lie/'>
              What encrypted traffic reveals
            </Link>
          </li>
          <li>
            <Link href='/blog/how-to-delegate-one-vote/'>
              How delegated voting works
            </Link>
          </li>
          <li>
            <Link href='/blog/ai-math-and-p2party-keys/'>
              How to read a claim about a cryptographic break
            </Link>
          </li>
        </ul>
      </aside>
    </div>
  </main>
);

export default BlogPage;
